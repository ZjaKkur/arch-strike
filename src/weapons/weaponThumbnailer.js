// Generador offscreen de miniaturas 3D de armas (un único contexto WebGL reutilizado)
// Evita superar el límite de contextos WebGL del navegador y cachea por firma de personalización.
import * as THREE from 'three';
import { buildWeaponModel } from './weaponBuilder.js';

let sharedRenderer = null;
let sharedScene = null;
let sharedCamera = null;
let webglFailed = false;
const thumbCache = new Map();

function ensureOffscreen() {
  if (webglFailed) return false;
  if (sharedRenderer) return true;
  try {
    const canvas = document.createElement('canvas');
    canvas.width = 260;
    canvas.height = 146;
    sharedRenderer = new THREE.WebGLRenderer({
      canvas,
      antialias: true,
      alpha: true,
      preserveDrawingBuffer: true,
      powerPreference: 'low-power',
    });
    sharedRenderer.setSize(260, 146, false);
    sharedRenderer.setPixelRatio(1);
    sharedRenderer.outputColorSpace = THREE.SRGBColorSpace;
    sharedRenderer.setClearColor(0x000000, 0);

    sharedScene = new THREE.Scene();
    const amb = new THREE.AmbientLight(0xf1f5f9, 2.1);
    sharedScene.add(amb);
    const key = new THREE.DirectionalLight(0xffffff, 3.0);
    key.position.set(3, 4, 4);
    sharedScene.add(key);
    const rim = new THREE.DirectionalLight(0x7dd3fc, 1.8);
    rim.position.set(-4, 2, -3);
    sharedScene.add(rim);
    const front = new THREE.DirectionalLight(0xe2e8f0, 1.4);
    front.position.set(0, -1, 5);
    sharedScene.add(front);

    sharedCamera = new THREE.PerspectiveCamera(34, 260 / 146, 0.05, 30);
    return true;
  } catch (_err) {
    webglFailed = true;
    return false;
  }
}

export function getWeaponSignature(weaponDef, customConfig) {
  if (!customConfig) return `${weaponDef.id}:default`;
  return `${weaponDef.id}:${JSON.stringify({
    a: customConfig.attachments,
    z: customConfig.zones,
    c: customConfig.camo,
    f: customConfig.finish,
    ch: customConfig.charm,
  })}`;
}

export function renderWeaponThumbnail(weaponDef, customConfig = null) {
  const sig = getWeaponSignature(weaponDef, customConfig);
  if (thumbCache.has(sig)) return thumbCache.get(sig);

  if (!ensureOffscreen()) {
    return null;
  }

  const holder = new THREE.Group();
  const model = buildWeaponModel(weaponDef, customConfig, { performanceMode: false, showLaserBeam: false });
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
  holder.traverse((obj) => {
    if (obj.geometry) obj.geometry.dispose();
    if (obj.material) {
      if (Array.isArray(obj.material)) obj.material.forEach((m) => m.dispose());
      else obj.material.dispose();
    }
  });

  if (thumbCache.size > 160) {
    const firstKey = thumbCache.keys().next().value;
    thumbCache.delete(firstKey);
  }
  thumbCache.set(sig, dataUrl);
  return dataUrl;
}

export function invalidateWeaponThumbnail(weaponId) {
  for (const key of Array.from(thumbCache.keys())) {
    if (key.startsWith(`${weaponId}:`)) thumbCache.delete(key);
  }
}

export function disposeThumbnailer() {
  if (sharedRenderer) {
    sharedRenderer.dispose();
    sharedRenderer = null;
  }
  thumbCache.clear();
}
