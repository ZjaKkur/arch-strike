// Escena 3D interactiva para Armería y Taller Gunsmith (órbita por arrastre, zoom y foco por ranura)
import * as THREE from 'three';
import { buildWeaponModel } from '../weapons/weaponBuilder.js';

const SLOT_FOCUS = {
  overview: { dist: 1.42, target: new THREE.Vector3(0, 0, -0.05), yaw: 1.15, pitch: 0.14 },
  optic: { dist: 0.72, target: new THREE.Vector3(0, 0.09, 0.02), yaw: 1.25, pitch: 0.12 },
  muzzle: { dist: 0.72, target: new THREE.Vector3(0, 0.02, -0.58), yaw: 1.0, pitch: 0.08 },
  barrel: { dist: 0.92, target: new THREE.Vector3(0, 0.01, -0.34), yaw: 1.2, pitch: 0.1 },
  underbarrel: { dist: 0.78, target: new THREE.Vector3(0, -0.07, -0.25), yaw: 1.35, pitch: -0.08 },
  laser: { dist: 0.75, target: new THREE.Vector3(0.06, 0.01, -0.28), yaw: 0.85, pitch: 0.12 },
  magazine: { dist: 0.78, target: new THREE.Vector3(0, -0.1, -0.06), yaw: 1.32, pitch: -0.04 },
  stock: { dist: 0.88, target: new THREE.Vector3(0, -0.02, 0.3), yaw: 1.2, pitch: 0.12 },
};

export class ArmoryScene {
  constructor(container) {
    this.container = container;
    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color('#0c1118');
    this.scene.fog = new THREE.Fog('#0c1118', 5, 16);

    const w = container.clientWidth || 800;
    const h = container.clientHeight || 500;
    this.camera = new THREE.PerspectiveCamera(36, w / h, 0.04, 40);

    this.renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'default' });
    this.renderer.setSize(w, h);
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.5));
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    container.appendChild(this.renderer.domElement);

    // Three-point studio lighting
    this.scene.add(new THREE.AmbientLight(0xe2e8f0, 1.35));
    const key = new THREE.DirectionalLight(0xffffff, 2.6);
    key.position.set(2.5, 3.8, 3.2);
    this.scene.add(key);
    const fill = new THREE.DirectionalLight(0x7dd3fc, 1.45);
    fill.position.set(-3.2, 1.2, -2.0);
    this.scene.add(fill);
    const rim = new THREE.DirectionalLight(0xf59e0b, 0.85);
    rim.position.set(0.5, -1.5, -3.5);
    this.scene.add(rim);

    // Tactical turntable grid floor
    const floor = new THREE.Mesh(
      new THREE.CylinderGeometry(1.6, 1.7, 0.08, 48),
      new THREE.MeshStandardMaterial({ color: '#141b25', roughness: 0.72, metalness: 0.25 })
    );
    floor.position.y = -0.36;
    this.scene.add(floor);
    const ring = new THREE.Mesh(
      new THREE.RingGeometry(1.38, 1.42, 48),
      new THREE.MeshBasicMaterial({ color: '#38bdf8', transparent: true, opacity: 0.35, side: THREE.DoubleSide })
    );
    ring.rotation.x = -Math.PI / 2;
    ring.position.y = -0.315;
    this.scene.add(ring);

    this.holder = new THREE.Group();
    this.scene.add(this.holder);
    this.currentModel = null;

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

    this.bindEvents();
    this.resize();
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
      this.goalDist = Math.max(0.55, Math.min(2.6, this.goalDist + e.deltaY * 0.0012));
    };
    this.onResize = () => this.resize();

    el.addEventListener('pointerdown', this.onDown);
    window.addEventListener('pointermove', this.onMove);
    window.addEventListener('pointerup', this.onUp);
    el.addEventListener('wheel', this.onWheel, { passive: false });
    window.addEventListener('resize', this.onResize);
  }

  resize() {
    const w = this.container.clientWidth || window.innerWidth;
    const h = this.container.clientHeight || window.innerHeight;
    if (w <= 0 || h <= 0) return;
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    this.renderer.setSize(w, h, false);
    this.renderer.domElement.style.width = '100%';
    this.renderer.domElement.style.height = '100%';
  }

  setWeapon(weaponDef, customConfig, performanceMode = false) {
    if (this.currentModel) {
      this.holder.remove(this.currentModel);
      this.currentModel.traverse((o) => {
        if (o.geometry) o.geometry.dispose();
        if (o.material) {
          if (Array.isArray(o.material)) o.material.forEach((m) => m.dispose());
          else o.material.dispose();
        }
      });
    }
    if (!weaponDef) return;
    this.currentModel = buildWeaponModel(weaponDef, customConfig, {
      performanceMode,
      showLaserBeam: true,
    });
    // Slightly scale up pistols & melee for dramatic Gunsmith view
    const scale = weaponDef.slot === 'secondary' ? 1.55 : weaponDef.slot === 'melee' ? 1.45 : 1.05;
    this.currentModel.scale.setScalar(scale);
    // Center around origin excluding long laser beam mesh
    const laserBeam = this.currentModel.userData?.laserBeam;
    if (laserBeam) laserBeam.visible = false;
    this.currentModel.updateMatrixWorld(true);
    const box = new THREE.Box3();
    this.currentModel.traverse((o) => {
      if (o.isMesh && o.visible && o !== laserBeam) {
        box.expandByObject(o);
      }
    });
    if (laserBeam) laserBeam.visible = true;
    const center = new THREE.Vector3();
    box.getCenter(center);
    this.currentModel.position.sub(center);
    this.holder.add(this.currentModel);
  }

  focusSlot(slotId = 'overview', autoSpin = false) {
    const preset = SLOT_FOCUS[slotId] || SLOT_FOCUS.overview;
    this.goalDist = preset.dist;
    this.goalTarget.copy(preset.target);
    this.goalYaw = preset.yaw;
    this.goalPitch = preset.pitch;
    this.autoSpin = autoSpin;
  }

  start() {
    if (this.active) return;
    this.active = true;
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

      this.holder.position.y = Math.sin(this.time * 1.4) * 0.018;
      this.renderer.render(this.scene, this.camera);
      this.rafId = requestAnimationFrame(tick);
    };
    this.rafId = requestAnimationFrame(tick);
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
    this.renderer.dispose();
    if (el.parentNode) el.parentNode.removeChild(el);
  }
}
