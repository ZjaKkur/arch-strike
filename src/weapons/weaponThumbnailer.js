// Generador offscreen de miniaturas 3D de armas (un único contexto WebGL reutilizado)
// Evita superar el límite de contextos WebGL del navegador y cachea por firma de personalización.
import * as THREE from 'three';
import { buildWeaponModel } from './weaponBuilder.js';
import { getState } from '../state/gameState.js';
import { probeHardware } from '../engine/hardwareProbe.js';
import { disposeObject3D } from '../utils/dispose3d.js';

let sharedRenderer = null;
let sharedScene = null;
let sharedCamera = null;
let currentW = 260;
let currentH = 146;
let webglFailed = false;
let idleReleaseTimer = null;
let onThumbContextLost = null;
const thumbCache = new Map();

function getThumbnailTier() {
  const s = getState()?.settings || {};
  const preset = s.graphicsPreset || 'balanced';
  const texQ = Number(s.textureQuality) || 512;
  const hw = probeHardware();
  if (preset === 'ultra_low' || preset === 'performance' || texQ <= 256) {
    return { w: 260, h: 146, perf: Boolean(s.performanceMode), texQ: 256, aniso: 1 };
  }
  if (preset === 'high' || preset === 'ultra' || texQ >= 1024) {
    return {
      w: 520,
      h: 292,
      perf: false,
      texQ: 1024,
      aniso: Math.min(s.anisotropy || 4, hw.maxAnisotropy || 1),
    };
  }
  return {
    w: 390,
    h: 219,
    perf: Boolean(s.performanceMode),
    texQ: 512,
    aniso: Math.min(s.anisotropy || 2, hw.maxAnisotropy || 1),
  };
}

export function releaseThumbnailerContext() {
  if (idleReleaseTimer) {
    clearTimeout(idleReleaseTimer);
    idleReleaseTimer = null;
  }
  if (sharedRenderer) {
    const el = sharedRenderer.domElement;
    if (onThumbContextLost && el) {
      el.removeEventListener('webglcontextlost', onThumbContextLost);
    }
    onThumbContextLost = null;
    if (sharedScene) {
      disposeObject3D(sharedScene);
      sharedScene = null;
    }
    sharedCamera = null;
    try {
      sharedRenderer.dispose();
    } catch (_e) { /* ignore */ }
    try {
      sharedRenderer.forceContextLoss?.();
    } catch (_e) { /* ignore */ }
    if (el) {
      el.width = 0;
      el.height = 0;
    }
    sharedRenderer = null;
  }
  webglFailed = false;
}

function scheduleIdleRelease() {
  if (idleReleaseTimer) clearTimeout(idleReleaseTimer);
  idleReleaseTimer = setTimeout(() => {
    idleReleaseTimer = null;
    releaseThumbnailerContext();
  }, 120);
}

function ensureOffscreen(w, h) {
  if (sharedRenderer?.getContext?.()?.isContextLost?.()) {
    releaseThumbnailerContext();
  }
  if (webglFailed) return false;
  if (!sharedRenderer) {
    try {
      const canvas = document.createElement('canvas');
      canvas.width = w;
      canvas.height = h;
      sharedRenderer = new THREE.WebGLRenderer({
        canvas,
        antialias: true,
        alpha: true,
        preserveDrawingBuffer: true,
        powerPreference: 'low-power',
      });
      onThumbContextLost = (e) => {
        e.preventDefault();
        releaseThumbnailerContext();
      };
      canvas.addEventListener('webglcontextlost', onThumbContextLost, false);
      sharedRenderer.setSize(w, h, false);
      sharedRenderer.setPixelRatio(1);
      sharedRenderer.outputColorSpace = THREE.SRGBColorSpace;
      sharedRenderer.toneMapping = THREE.ACESFilmicToneMapping;
      sharedRenderer.toneMappingExposure = 1.18;
      sharedRenderer.setClearColor(0x000000, 0);

      sharedScene = new THREE.Scene();
      const amb = new THREE.AmbientLight(0xf1f5f9, 1.9);
      sharedScene.add(amb);
      const key = new THREE.DirectionalLight(0xffffff, 2.8);
      key.position.set(3, 4, 4);
      sharedScene.add(key);
      const rim = new THREE.DirectionalLight(0x7dd3fc, 1.7);
      rim.position.set(-4, 2, -3);
      sharedScene.add(rim);
      const front = new THREE.DirectionalLight(0xe2e8f0, 1.35);
      front.position.set(0, -1, 5);
      sharedScene.add(front);

      sharedCamera = new THREE.PerspectiveCamera(34, w / h, 0.05, 30);
      currentW = w;
      currentH = h;
      return true;
    } catch (_err) {
      webglFailed = true;
      return false;
    }
  }
  if (currentW !== w || currentH !== h) {
    sharedRenderer.setSize(w, h, false);
    sharedCamera.aspect = w / h;
    sharedCamera.updateProjectionMatrix();
    currentW = w;
    currentH = h;
  }
  return true;
}

export function getWeaponSignature(weaponDef, customConfig, tierTag = '') {
  const prefix = tierTag ? `${weaponDef.id}:@${tierTag}:` : `${weaponDef.id}:`;
  if (!customConfig) return `${prefix}default`;
  return `${prefix}${JSON.stringify({
    a: customConfig.attachments,
    z: customConfig.zones,
    c: customConfig.camo,
    f: customConfig.finish,
    ch: customConfig.charm,
  })}`;
}

export function renderWeaponThumbnail(weaponDef, customConfig = null) {
  const tier = getThumbnailTier();
  const tierTag = `${tier.w}x${tier.h}`;
  const sig = getWeaponSignature(weaponDef, customConfig, tierTag);
  if (thumbCache.has(sig)) return thumbCache.get(sig);

  if (!ensureOffscreen(tier.w, tier.h)) {
    return null;
  }

  const holder = new THREE.Group();
  const model = buildWeaponModel(weaponDef, customConfig, {
    performanceMode: tier.perf,
    showLaserBeam: false,
    textureQuality: tier.texQ,
    anisotropy: tier.aniso,
  });
  model.rotation.y = Math.PI * 0.42;
  model.rotation.x = 0.08;
  model.rotation.z = -0.14;
  holder.add(model);

  const box = new THREE.Box3().setFromObject(holder);
  const size = new THREE.Vector3();
  const center = new THREE.Vector3();
  box.getSize(size);
  box.getCenter(center);
  holder.position.sub(center);

  sharedScene.add(holder);

  const maxDim = Math.max(size.x * 0.62, size.y * 1.1, size.z * 0.65, 0.28);
  const dist = maxDim * 2.15;
  sharedCamera.position.set(0, 0.04, dist);
  sharedCamera.lookAt(0, 0, 0);

  sharedRenderer.render(sharedScene, sharedCamera);
  const dataUrl = sharedRenderer.domElement.toDataURL('image/png');

  sharedScene.remove(holder);
  disposeObject3D(holder);

  if (thumbCache.size > 160) {
    const firstKey = thumbCache.keys().next().value;
    thumbCache.delete(firstKey);
  }
  thumbCache.set(sig, dataUrl);
  scheduleIdleRelease();
  return dataUrl;
}

export function invalidateWeaponThumbnail(weaponId) {
  for (const key of Array.from(thumbCache.keys())) {
    if (key.startsWith(`${weaponId}:`)) thumbCache.delete(key);
  }
}

export function invalidateAllWeaponThumbnails() {
  thumbCache.clear();
}

export function disposeThumbnailer() {
  releaseThumbnailerContext();
  thumbCache.clear();
}
