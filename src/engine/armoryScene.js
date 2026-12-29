// Escena 3D interactiva para Armería y Taller Gunsmith (órbita por arrastre, zoom y foco por ranura)
import * as THREE from 'three';
import { buildWeaponModel } from '../weapons/weaponBuilder.js';
import { buildEnvironmentTexture } from './lightingRig.js';
import { probeHardware } from './hardwareProbe.js';
import { getState } from '../state/gameState.js';
import { disposeObject3D } from '../utils/dispose3d.js';

const SLOT_FOCUS = {
  overview: { dist: 1.98, target: new THREE.Vector3(0, 0.01, 0), yaw: 1.08, pitch: 0.14 },
  optic: { dist: 0.72, target: new THREE.Vector3(0, 0.09, 0.02), yaw: 1.25, pitch: 0.12 },
  muzzle: { dist: 0.72, target: new THREE.Vector3(0, 0.02, -0.58), yaw: 1.0, pitch: 0.08 },
  barrel: { dist: 0.92, target: new THREE.Vector3(0, 0.01, -0.34), yaw: 1.2, pitch: 0.1 },
  underbarrel: { dist: 0.78, target: new THREE.Vector3(0, -0.07, -0.25), yaw: 1.35, pitch: -0.08 },
  laser: { dist: 0.75, target: new THREE.Vector3(0.06, 0.01, -0.28), yaw: 0.85, pitch: 0.12 },
  magazine: { dist: 0.78, target: new THREE.Vector3(0, -0.1, -0.06), yaw: 1.32, pitch: -0.04 },
  stock: { dist: 1.32, target: new THREE.Vector3(0, -0.01, 0.24), yaw: 1.2, pitch: 0.12 },
};

function createContactShadowTexture() {
  if (typeof document === 'undefined') return null;
  const c = document.createElement('canvas');
  c.width = 256;
  c.height = 128;
  const ctx = c.getContext('2d');
  ctx.save();
  ctx.scale(1, 0.5);
  const grad = ctx.createRadialGradient(128, 128, 8, 128, 128, 118);
  grad.addColorStop(0, 'rgba(0,0,0,0.58)');
  grad.addColorStop(0.5, 'rgba(0,0,0,0.22)');
  grad.addColorStop(1, 'rgba(0,0,0,0.0)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 256, 256);
  ctx.restore();
  const tex = new THREE.CanvasTexture(c);
  tex.generateMipmaps = false;
  tex.minFilter = THREE.LinearFilter;
  return tex;
}

function createStudioBackdropTexture() {
  if (typeof document === 'undefined') return null;
  const c = document.createElement('canvas');
  c.width = 512;
  c.height = 256;
  const ctx = c.getContext('2d');
  const grad = ctx.createRadialGradient(256, 134, 18, 256, 134, 248);
  grad.addColorStop(0, 'rgba(46, 72, 102, 0.92)');
  grad.addColorStop(0.5, 'rgba(34, 54, 79, 0.56)');
  grad.addColorStop(1, 'rgba(16, 24, 36, 0.0)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 512, 256);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.generateMipmaps = false;
  tex.minFilter = THREE.LinearFilter;
  return tex;
}

export class ArmoryScene {
  constructor(container) {
    this.container = container;
    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color('#101824');
    this.scene.fog = new THREE.Fog('#101824', 6.5, 18);

    const w = container.clientWidth || 800;
    const h = container.clientHeight || 500;
    this.camera = new THREE.PerspectiveCamera(36, w / h, 0.04, 40);

    const s = getState()?.settings || {};
    this.hw = probeHardware();
    const useShadows = s.shadows === 'medium' || s.shadows === 'high';

    this.renderer = new THREE.WebGLRenderer({
      antialias: s.antialiasMode !== 'off',
      powerPreference: s.performanceMode ? 'low-power' : 'default',
    });
    this.renderer.setSize(w, h);
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.5));
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.24;
    this.renderer.shadowMap.enabled = useShadows;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    container.appendChild(this.renderer.domElement);

    // Three-point studio lighting + calibrated hemisphere bounce + grazing top-back edge rim
    this.envRT = null;
    this.currentIblQ = null;
    this.hemi = new THREE.HemisphereLight(0xe0efff, 0x2a384b, 1.05);
    this.scene.add(this.hemi);

    this.keyLight = new THREE.DirectionalLight(0xfffaf0, 2.45);
    this.keyLight.position.set(2.5, 3.8, 3.2);
    this.keyLight.castShadow = useShadows;
    this.keyLight.shadow.mapSize.set(1024, 1024);
    this.keyLight.shadow.camera.near = 0.5;
    this.keyLight.shadow.camera.far = 12;
    this.keyLight.shadow.camera.left = -1.6;
    this.keyLight.shadow.camera.right = 1.6;
    this.keyLight.shadow.camera.top = 1.6;
    this.keyLight.shadow.camera.bottom = -1.6;
    this.keyLight.shadow.bias = -0.0005;
    this.keyLight.shadow.normalBias = 0.015;
    this.scene.add(this.keyLight);

    const fill = new THREE.DirectionalLight(0x93c5fd, 1.6);
    fill.position.set(-3.2, 1.4, -2.0);
    this.scene.add(fill);
    const rim = new THREE.DirectionalLight(0xf59e0b, 0.9);
    rim.position.set(0.4, 1.8, -3.5);
    this.scene.add(rim);
    const topEdgeRim = new THREE.DirectionalLight(0xdbeafe, 1.85);
    topEdgeRim.position.set(0.7, 3.1, -3.1);
    this.scene.add(topEdgeRim);
    const frontFill = new THREE.DirectionalLight(0xe2e8f0, 1.12);
    frontFill.position.set(0.6, 0.9, 3.4);
    this.scene.add(frontFill);

    // Subtle vertical studio backdrop glow plane behind turntable for dark weapon silhouettes
    this.backdropTex = createStudioBackdropTexture();
    this.backdrop = new THREE.Mesh(
      new THREE.PlaneGeometry(7.2, 4.0),
      new THREE.MeshBasicMaterial({
        map: this.backdropTex || undefined,
        color: this.backdropTex ? '#ffffff' : '#22364f',
        transparent: true,
        opacity: this.backdropTex ? 1.0 : 0.25,
        depthWrite: false,
      })
    );
    this.backdrop.position.set(0, 0.18, -2.35);
    this.scene.add(this.backdrop);

    // Tactical turntable grid floor
    this.floor = new THREE.Mesh(
      new THREE.CylinderGeometry(1.6, 1.7, 0.08, 48),
      new THREE.MeshStandardMaterial({ color: '#1b2636', roughness: 0.56, metalness: 0.32 })
    );
    this.floor.position.y = -0.36;
    this.floor.receiveShadow = true;
    this.scene.add(this.floor);

    const contactTex = createContactShadowTexture();
    this.contactShadow = new THREE.Mesh(
      new THREE.PlaneGeometry(1.9, 0.95),
      new THREE.MeshBasicMaterial({
        map: contactTex || undefined,
        color: contactTex ? '#ffffff' : '#000000',
        transparent: true,
        opacity: contactTex ? 0.85 : 0.32,
        depthWrite: false,
      })
    );
    this.contactShadow.rotation.x = -Math.PI / 2;
    this.contactShadow.position.y = -0.312;
    this.scene.add(this.contactShadow);

    const ring = new THREE.Mesh(
      new THREE.RingGeometry(1.38, 1.42, 48),
      new THREE.MeshBasicMaterial({ color: '#38bdf8', transparent: true, opacity: 0.42, side: THREE.DoubleSide })
    );
    ring.rotation.x = -Math.PI / 2;
    ring.position.y = -0.315;
    this.scene.add(ring);

    this.holder = new THREE.Group();
    this.scene.add(this.holder);
    this.currentModel = null;
    this.overviewDist = SLOT_FOCUS.overview.dist;
    this.currentFocusSlot = 'overview';

    this.syncLightingFromSettings();

    // Orbit camera state
    this.yaw = SLOT_FOCUS.overview.yaw;
    this.pitch = SLOT_FOCUS.overview.pitch;
    this.dist = SLOT_FOCUS.overview.dist;
    this.target = SLOT_FOCUS.overview.target.clone();
    this.goalYaw = this.yaw;
    this.goalPitch = this.pitch;
    this.goalDist = this.dist;
    this.goalTarget = this.target.clone();
    this.autoSpin = true;
    this.dragging = false;
    this.lastX = 0;
    this.lastY = 0;
    this.rafId = null;
    this.active = false;
    this.time = 0;
    this.contextLost = false;
    this.contextLossCount = 0;
    this.lastWeaponArgs = null;

    this.bindEvents();
    this.resize();
  }

  syncLightingFromSettings() {
    const s = getState()?.settings || {};
    const iblQ = s.iblQuality || (s.performanceMode ? 'off' : 'low');
    if (this.currentIblQ !== iblQ) {
      if (this.envRT) {
        if (this.scene.environment === this.envRT.texture) this.scene.environment = null;
        this.envRT.dispose();
        this.envRT = null;
      }
      this.currentIblQ = iblQ;
      if (iblQ !== 'off') {
        this.envRT = buildEnvironmentTexture(this.renderer, 'studio', null, iblQ);
        if (this.envRT) {
          this.scene.environment = this.envRT.texture;
          if ('environmentIntensity' in this.scene) {
            this.scene.environmentIntensity = iblQ === 'high' ? 0.92 : 0.68;
          }
        }
      }
      this.hemi.intensity = iblQ !== 'off' ? 0.88 : 1.48;
      this.keyLight.intensity = iblQ !== 'off' ? 2.38 : 2.68;
    }
    const useShadows = s.shadows === 'medium' || s.shadows === 'high';
    this.renderer.shadowMap.enabled = useShadows;
    this.keyLight.castShadow = useShadows;
  }

  bindEvents() {
    const el = this.renderer.domElement;
    this.onDown = (e) => {
      this.dragging = true;
      this.autoSpin = false;
      this.lastX = e.clientX;
      this.lastY = e.clientY;
    };
    this.onMove = (e) => {
      if (!this.dragging) return;
      const dx = e.clientX - this.lastX;
      const dy = e.clientY - this.lastY;
      this.lastX = e.clientX;
      this.lastY = e.clientY;
      this.goalYaw -= dx * 0.0085;
      this.goalPitch = Math.max(-0.55, Math.min(0.85, this.goalPitch + dy * 0.006));
    };
    this.onUp = () => { this.dragging = false; };
    this.onWheel = (e) => {
      e.preventDefault();
      this.goalDist = Math.max(0.55, Math.min(3.4, this.goalDist + e.deltaY * 0.0012));
    };
    this.onResize = () => this.resize();
    this.onContextLost = (e) => {
      e.preventDefault();
      this.contextLost = true;
      this.contextLossCount += 1;
    };
    this.onContextRestored = () => {
      this.contextLost = false;
      this.currentIblQ = null;
      this.syncLightingFromSettings();
      if (this.lastWeaponArgs) {
        this.setWeapon(...this.lastWeaponArgs);
      }
    };

    el.addEventListener('pointerdown', this.onDown);
    window.addEventListener('pointermove', this.onMove);
    window.addEventListener('pointerup', this.onUp);
    el.addEventListener('wheel', this.onWheel, { passive: false });
    window.addEventListener('resize', this.onResize);
    el.addEventListener('webglcontextlost', this.onContextLost, false);
    el.addEventListener('webglcontextrestored', this.onContextRestored, false);
  }

  resize() {
    const w = this.container.clientWidth || window.innerWidth;
    const h = this.container.clientHeight || window.innerHeight;
    if (w <= 0 || h <= 0) return;
    this.camera.aspect = w / h;
    // Offset frustum center into the open gap between left (330px) and right (290px) Gunsmith panels
    if (w >= 960) {
      this.camera.setViewOffset(w, h, -24, 0, w, h);
    } else {
      this.camera.clearViewOffset();
    }
    this.camera.updateProjectionMatrix();
    this.renderer.setSize(w, h, false);
    this.renderer.domElement.style.width = '100%';
    this.renderer.domElement.style.height = '100%';
  }

  setWeapon(weaponDef, customConfig, performanceMode = false) {
    this.lastWeaponArgs = [weaponDef, customConfig, performanceMode];
    if (this.contextLost) return;
    this.syncLightingFromSettings();
    const hadModel = Boolean(this.currentModel);
    if (this.currentModel) {
      this.holder.remove(this.currentModel);
      disposeObject3D(this.currentModel);
      this.currentModel = null;
    }
    if (!weaponDef) return;
    const s = getState()?.settings || {};
    const useShadows = s.shadows === 'medium' || s.shadows === 'high';
    this.currentModel = buildWeaponModel(weaponDef, customConfig, {
      performanceMode,
      showLaserBeam: true,
      textureQuality: s.textureQuality || 512,
      anisotropy: Math.min(s.anisotropy || 1, this.hw.maxAnisotropy || 1),
    });
    // Slightly scale up pistols & melee for dramatic Gunsmith view (keep long katana nicely framed)
    const scale = weaponDef.slot === 'secondary' ? 1.55 : weaponDef.slot === 'melee' ? (weaponDef.id === 'katana' ? 1.08 : 1.45) : 1.05;
    this.currentModel.scale.setScalar(scale);
    // Center around origin excluding long laser beam mesh
    const laserBeam = this.currentModel.userData?.laserBeam;
    if (laserBeam) laserBeam.visible = false;
    this.currentModel.updateMatrixWorld(true);
    const box = new THREE.Box3();
    this.currentModel.traverse((o) => {
      if (o.isMesh && o.visible && o !== laserBeam) {
        o.castShadow = useShadows;
        o.receiveShadow = useShadows;
        box.expandByObject(o);
      }
    });
    if (laserBeam) laserBeam.visible = true;
    const center = new THREE.Vector3();
    const size = new THREE.Vector3();
    box.getCenter(center);
    box.getSize(size);
    this.currentModel.position.sub(center);
    this.holder.add(this.currentModel);

    // Adjust overview distance dynamically so long rifles/snipers/silencers never touch left panel
    this.overviewDist = Math.max(1.92, Math.max(size.x, size.y * 1.4, size.z) * 2.15);
    if (this.contactShadow) {
      const span = Math.max(0.85, Math.min(2.1, size.z * 1.15));
      this.contactShadow.scale.set(span / 1.4, 1, 1);
    }
    if (this.currentFocusSlot === 'overview') {
      this.goalDist = this.overviewDist;
      if (!hadModel) this.dist = this.overviewDist;
    }
  }

  focusSlot(slotId = 'overview', autoSpin = false) {
    this.currentFocusSlot = slotId;
    const preset = SLOT_FOCUS[slotId] || SLOT_FOCUS.overview;
    this.goalDist = slotId === 'overview' ? (this.overviewDist || preset.dist) : preset.dist;
    this.goalTarget.copy(preset.target);
    this.goalYaw = preset.yaw;
    this.goalPitch = preset.pitch;
    this.autoSpin = autoSpin;
  }

  start() {
    if (this.active) return;
    this.active = true;
    this.syncLightingFromSettings();
    this.resize();
    let prev = performance.now();
    const tick = (now) => {
      if (!this.active) return;
      const dt = Math.min(0.05, (now - prev) / 1000);
      prev = now;
      this.time += dt;
      if (this.autoSpin && !this.dragging) {
        this.goalYaw += dt * 0.22;
      }
      this.yaw += (this.goalYaw - this.yaw) * Math.min(1, dt * 8);
      this.pitch += (this.goalPitch - this.pitch) * Math.min(1, dt * 8);
      this.dist += (this.goalDist - this.dist) * Math.min(1, dt * 8);
      this.target.lerp(this.goalTarget, Math.min(1, dt * 8));

      const cx = this.target.x + Math.sin(this.yaw) * Math.cos(this.pitch) * this.dist;
      const cy = this.target.y + Math.sin(this.pitch) * this.dist;
      const cz = this.target.z + Math.cos(this.yaw) * Math.cos(this.pitch) * this.dist;
      this.camera.position.set(cx, cy, cz);
      this.camera.lookAt(this.target);

      if (this.backdrop) {
        const backDist = 2.4;
        this.backdrop.position.set(
          this.target.x - Math.sin(this.yaw) * backDist,
          this.target.y + 0.16,
          this.target.z - Math.cos(this.yaw) * backDist
        );
        this.backdrop.rotation.set(0, this.yaw, 0);
      }

      this.holder.position.y = Math.sin(this.time * 1.4) * 0.018;
      if (this.contactShadow) {
        this.contactShadow.rotation.z = this.yaw - Math.PI * 0.5;
      }
      if (!this.contextLost) {
        this.renderer.render(this.scene, this.camera);
      }
      this.rafId = requestAnimationFrame(tick);
    };
    this.rafId = requestAnimationFrame(tick);
  }

  isContextLost() {
    return Boolean(this.contextLost || this.renderer?.getContext?.()?.isContextLost?.());
  }

  isHealthy() {
    return Boolean(this.renderer && !this.isContextLost());
  }

  stop() {
    this.active = false;
    if (this.rafId) {
      cancelAnimationFrame(this.rafId);
      this.rafId = null;
    }
  }

  dispose() {
    this.stop();
    const el = this.renderer.domElement;
    el.removeEventListener('pointerdown', this.onDown);
    window.removeEventListener('pointermove', this.onMove);
    window.removeEventListener('pointerup', this.onUp);
    el.removeEventListener('wheel', this.onWheel);
    window.removeEventListener('resize', this.onResize);
    if (this.onContextLost) el.removeEventListener('webglcontextlost', this.onContextLost, false);
    if (this.onContextRestored) el.removeEventListener('webglcontextrestored', this.onContextRestored, false);
    if (this.envRT) {
      if (this.scene.environment === this.envRT.texture) this.scene.environment = null;
      this.envRT.dispose();
      this.envRT = null;
    }
    if (this.keyLight?.shadow?.map) {
      this.keyLight.shadow.map.dispose();
      this.keyLight.shadow.map = null;
    }
    if (this.backdropTex) {
      this.backdropTex.dispose();
      this.backdropTex = null;
    }
    if (this.contactShadow?.material?.map) {
      this.contactShadow.material.map.dispose();
    }
    disposeObject3D(this.scene);
    this.renderer.dispose();
    try { this.renderer.forceContextLoss?.(); } catch (_e) { /* ignore */ }
    if (el.parentNode) el.parentNode.removeChild(el);
  }
}
