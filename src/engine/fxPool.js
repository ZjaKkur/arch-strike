// Motor de efectos agrupados con InstancedMesh y object pooling (cero asignaciones por disparo)
// Maneja trazadores, casquillos con gravedad/rebote, chispas de pared, destellos de impacto y explosiones multicapa.
import * as THREE from 'three';
import { audio } from '../audio/audioEngine.js';

const MAX_TRACERS = 64;
const MAX_SHELLS = 48;
const MAX_SPARKS = 96;
const MAX_HIT_FLASHES = 32;
const MAX_FIREBALLS = 24;
const MAX_SHOCKWAVES = 8;
const MAX_SMOKE = 40;

const _mat4 = new THREE.Matrix4();
const _pos = new THREE.Vector3();
const _dir = new THREE.Vector3();
const _quat = new THREE.Quaternion();
const _euler = new THREE.Euler();
const _scale = new THREE.Vector3();
const _color = new THREE.Color();
const _zAxis = new THREE.Vector3(0, 0, 1);

function makePoolMesh(geo, mat, maxCount) {
  const mesh = new THREE.InstancedMesh(geo, mat, maxCount);
  mesh.count = 0;
  mesh.frustumCulled = false;
  mesh.castShadow = false;
  mesh.receiveShadow = false;
  mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  // Seed instanceColor buffer once so swaps stay allocation-free
  const initCol = new THREE.Color(0xffffff);
  for (let i = 0; i < maxCount; i++) {
    mesh.setColorAt(i, initCol);
  }
  if (mesh.instanceColor) mesh.instanceColor.setUsage(THREE.DynamicDrawUsage);
  mesh.userData = { isFxPool: true };
  return mesh;
}

function createSoftSpherePoolMat({ opacity = 0.65, additive = false, power = 1.6 } = {}) {
  return new THREE.ShaderMaterial({
    uniforms: {
      uOpacity: { value: opacity },
      uPower: { value: power },
    },
    vertexShader: `
      varying vec3 vNormalV;
      varying vec3 vViewPos;
      varying vec3 vCol;
      void main() {
        #ifdef USE_INSTANCING_COLOR
          vCol = instanceColor;
        #else
          vCol = vec3(1.0);
        #endif
        vec4 localPos = vec4(position, 1.0);
        vec3 localNrm = normal;
        #ifdef USE_INSTANCING
          localPos = instanceMatrix * localPos;
          localNrm = mat3(instanceMatrix) * localNrm;
        #endif
        vec4 mvPos = modelViewMatrix * localPos;
        vViewPos = mvPos.xyz;
        vNormalV = normalize(normalMatrix * localNrm);
        gl_Position = projectionMatrix * mvPos;
      }
    `,
    fragmentShader: `
      uniform float uOpacity;
      uniform float uPower;
      varying vec3 vNormalV;
      varying vec3 vViewPos;
      varying vec3 vCol;
      void main() {
        float facing = clamp(abs(dot(normalize(vNormalV), normalize(-vViewPos))), 0.0, 1.0);
        float edge = pow(facing, uPower);
        gl_FragColor = vec4(vCol, edge * uOpacity);
      }
    `,
    transparent: true,
    depthWrite: false,
    blending: additive ? THREE.AdditiveBlending : THREE.NormalBlending,
  });
}

export class FxPool {
  constructor(scene, opts = {}) {
    this.scene = scene;
    this.perf = Boolean(opts.performanceMode);
    this.enabled = true;
    this.budget = 64;
    this.mult = 1.0;

    // 1) Ballistic tracers
    const tracerGeo = new THREE.BoxGeometry(0.022, 0.022, 1.0);
    const tracerMat = new THREE.MeshBasicMaterial({
      color: 0xffffff,
      transparent: true,
      opacity: 0.9,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
    this.tracerMesh = makePoolMesh(tracerGeo, tracerMat, MAX_TRACERS);
    this.tracers = [];

    // 2) Brass shell casings (slimmer to stay discreet near camera/ADS)
    const shellGeo = new THREE.CylinderGeometry(0.0062, 0.0062, 0.028, 6);
    shellGeo.rotateX(Math.PI / 2);
    const shellMat = this.perf
      ? new THREE.MeshLambertMaterial({ color: '#eab308' })
      : new THREE.MeshStandardMaterial({ color: '#eab308', roughness: 0.28, metalness: 0.88 });
    this.shellMesh = makePoolMesh(shellGeo, shellMat, MAX_SHELLS);
    this.shells = [];

    // 3) Wall sparks / debris
    const sparkGeo = new THREE.BoxGeometry(0.020, 0.020, 0.125);
    const sparkMat = new THREE.MeshBasicMaterial({
      color: 0xffffff,
      transparent: true,
      opacity: 0.92,
      depthWrite: false,
    });
    this.sparkMesh = makePoolMesh(sparkGeo, sparkMat, MAX_SPARKS);
    this.sparks = [];

    // 4) Stylized enemy hit streaks (slender shards oriented along velocity)
    const hitGeo = new THREE.OctahedronGeometry(0.032, 0);
    const hitMat = new THREE.MeshBasicMaterial({
      color: 0xffffff,
      transparent: true,
      opacity: 0.92,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
    this.hitMesh = makePoolMesh(hitGeo, hitMat, MAX_HIT_FLASHES);
    this.hits = [];

    // 5) Multi-layer explosion: soft Fresnel fireballs, shockwave rings, soft smoke puffs
    const fbGeo = new THREE.SphereGeometry(0.55, 16, 12);
    const fbMat = createSoftSpherePoolMat({ opacity: 0.68, additive: true, power: 1.75 });
    this.fireballMesh = makePoolMesh(fbGeo, fbMat, MAX_FIREBALLS);
    this.fireballs = [];

    const swGeo = new THREE.RingGeometry(0.76, 1.0, 28);
    swGeo.rotateX(-Math.PI / 2);
    const swMat = new THREE.MeshBasicMaterial({
      color: 0xffffff,
      transparent: true,
      opacity: 0.68,
      depthWrite: false,
      side: THREE.DoubleSide,
    });
    this.shockwaveMesh = makePoolMesh(swGeo, swMat, MAX_SHOCKWAVES);
    this.shockwaves = [];

    const smokeGeo = new THREE.IcosahedronGeometry(0.45, 2);
    const smokeMat = createSoftSpherePoolMat({ opacity: 0.36, additive: false, power: 1.45 });
    this.smokeMesh = makePoolMesh(smokeGeo, smokeMat, MAX_SMOKE);
    this.smokes = [];

    this.allMeshes = [
      this.tracerMesh,
      this.shellMesh,
      this.sparkMesh,
      this.hitMesh,
      this.fireballMesh,
      this.shockwaveMesh,
      this.smokeMesh,
    ];
    for (const m of this.allMeshes) {
      this.scene.add(m);
    }
  }

  setBudget(enabled, budget = 64, mult = 1.0) {
    this.enabled = Boolean(enabled);
    this.budget = Math.max(0, Math.round(Number(budget) || 0));
    this.mult = Math.max(0.25, Math.min(1.0, Number(mult) || 1.0));
  }

  _budgetScale() {
    if (!this.enabled || this.budget <= 0) return 0;
    return Math.min(1.0, (this.budget / 64) * this.mult);
  }

  spawnTracer(from, to, color = '#fde68a', dur = 0.08, camOffset = null) {
    const dist = from.distanceTo(to);
    if (dist < 0.45) return;
    if (this.tracers.length >= MAX_TRACERS) this.tracers.shift();
    this.tracers.push({
      fx: from.x,
      fy: from.y,
      fz: from.z,
      tx: to.x,
      ty: to.y,
      tz: to.z,
      camOffset: camOffset ? { x: camOffset.x, y: camOffset.y, z: camOffset.z } : null,
      color,
      life: dur,
      maxLife: dur,
    });
  }

  spawnShellCasing(pos, rightVec, upVec, fwdVec, isPistol = false, adsBlend = 0) {
    const scale = this._budgetScale();
    if (scale <= 0) return;
    const cap = Math.max(6, Math.round(MAX_SHELLS * scale));
    if (this.shells.length >= cap) this.shells.shift();
    const spd = isPistol ? 2.4 + Math.random() * 0.9 : 2.9 + Math.random() * 1.1;
    const upSpd = 2.0 + Math.random() * 0.9;
    const fwdSpd = (Math.random() - 0.35) * 1.1;
    const sideShift = 0.032 * adsBlend;
    this.shells.push({
      x: pos.x + rightVec.x * sideShift,
      y: pos.y + rightVec.y * sideShift,
      z: pos.z + rightVec.z * sideShift,
      vx: rightVec.x * spd + upVec.x * upSpd + fwdVec.x * fwdSpd,
      vy: rightVec.y * spd + upVec.y * upSpd + fwdVec.y * fwdSpd,
      vz: rightVec.z * spd + upVec.z * upSpd + fwdVec.z * fwdSpd,
      rx: Math.random() * 6.28,
      ry: Math.random() * 6.28,
      rz: Math.random() * 6.28,
      avx: (Math.random() - 0.5) * 26,
      avy: (Math.random() - 0.5) * 20,
      avz: (Math.random() - 0.5) * 26,
      size: (isPistol ? 0.80 : 0.96) * (1 - adsBlend * 0.34),
      bounced: 0,
      life: 1.65,
      maxLife: 1.65,
      floorY: Math.max(0.02, pos.y - 1.55),
    });
  }

  spawnWallSparks(pos, count = 5, baseColor = '#fde047') {
    const scale = this._budgetScale();
    if (scale <= 0) return;
    const n = Math.max(1, Math.round(count * Math.max(0.35, scale)));
    for (let i = 0; i < n; i++) {
      if (this.sparks.length >= MAX_SPARKS) this.sparks.shift();
      const ang = Math.random() * Math.PI * 2;
      const spd = 2.6 + Math.random() * 5.2;
      const isDebris = i === 0 && baseColor === '#cbd5e1';
      this.sparks.push({
        x: pos.x,
        y: pos.y,
        z: pos.z,
        vx: Math.cos(ang) * spd,
        vy: 1.8 + Math.random() * 4.4,
        vz: Math.sin(ang) * spd,
        color: isDebris ? '#cbd5e1' : i % 2 === 0 ? '#fde047' : '#f97316',
        size: isDebris ? 1.35 : 0.75 + Math.random() * 0.5,
        life: 0.22 + Math.random() * 0.16,
        maxLife: 0.36,
      });
    }
  }

  spawnEnemyHitFlash(pos, headshot = false) {
    const scale = this._budgetScale();
    if (scale <= 0) return;
    const n = headshot ? 5 : 3;
    const col = headshot ? '#facc15' : '#ef4444';
    for (let i = 0; i < n; i++) {
      if (this.hits.length >= MAX_HIT_FLASHES) this.hits.shift();
      const ang = Math.random() * Math.PI * 2;
      const spd = headshot ? 2.4 + Math.random() * 2.2 : 1.5 + Math.random() * 1.4;
      this.hits.push({
        x: pos.x,
        y: pos.y,
        z: pos.z,
        vx: Math.cos(ang) * spd,
        vy: (Math.random() - 0.15) * spd,
        vz: Math.sin(ang) * spd,
        color: i === 0 && headshot ? '#fef9c3' : col,
        size: headshot ? 1.35 : 0.95,
        life: 0.16,
        maxLife: 0.16,
      });
    }
  }

  spawnExplosion(pos, radius = 6.0, color = '#f97316') {
    const rScale = Math.max(0.6, radius * 0.55);
    // Core flash + fireball lobes
    if (this.fireballs.length >= MAX_FIREBALLS - 3) this.fireballs.splice(0, 4);
    this.fireballs.push({
      x: pos.x, y: pos.y + 0.35, z: pos.z,
      vx: 0, vy: 0.6, vz: 0,
      startS: rScale * 0.35, endS: rScale * 1.35,
      color: '#fff7ed',
      life: 0.18, maxLife: 0.18,
    });
    for (let i = 0; i < 3; i++) {
      const a = (i / 3) * Math.PI * 2 + Math.random() * 0.5;
      this.fireballs.push({
        x: pos.x + Math.cos(a) * 0.5,
        y: pos.y + 0.4 + Math.random() * 0.4,
        z: pos.z + Math.sin(a) * 0.5,
        vx: Math.cos(a) * 2.4,
        vy: 1.6 + Math.random() * 1.8,
        vz: Math.sin(a) * 2.4,
        startS: rScale * 0.45,
        endS: rScale * (1.55 + i * 0.2),
        color: i === 0 ? '#facc15' : color,
        life: 0.38 + i * 0.06,
        maxLife: 0.50,
      });
    }

    // Ground shockwave ring
    if (this.shockwaves.length >= MAX_SHOCKWAVES) this.shockwaves.shift();
    this.shockwaves.push({
      x: pos.x, y: Math.max(0.08, pos.y + 0.12), z: pos.z,
      startS: 0.4, endS: Math.max(3.5, radius * 1.15),
      color: color === '#f8fafc' ? '#e2e8f0' : color === '#38bdf8' ? '#38bdf8' : '#fde68a',
      life: 0.36, maxLife: 0.36,
    });

    // Smoke puffs & shrapnel sparks (scaled by budget)
    const bScale = Math.max(0.3, this._budgetScale());
    const puffCount = Math.max(2, Math.round(7 * bScale));
    for (let i = 0; i < puffCount; i++) {
      if (this.smokes.length >= MAX_SMOKE) this.smokes.shift();
      const a = Math.random() * Math.PI * 2;
      const spd = 1.1 + Math.random() * 2.8;
      this.smokes.push({
        x: pos.x + Math.cos(a) * 0.4,
        y: pos.y + 0.45 + Math.random() * 0.5,
        z: pos.z + Math.sin(a) * 0.4,
        vx: Math.cos(a) * spd,
        vy: 1.8 + Math.random() * 2.2,
        vz: Math.sin(a) * spd,
        startS: 0.65,
        endS: rScale * (1.3 + Math.random() * 0.7),
        color: i % 2 === 0 ? '#475569' : '#64748b',
        life: 0.9 + Math.random() * 0.45,
        maxLife: 1.35,
      });
    }
    this.spawnWallSparks(pos, Math.max(4, Math.round(14 * bScale)), '#f97316');
  }

  emitFireZoneParticles(pos, radius = 3.2) {
    const scale = this._budgetScale();
    if (scale <= 0) return;
    const emberCount = Math.max(1, Math.round(3 * scale));
    for (let i = 0; i < emberCount; i++) {
      if (this.sparks.length >= MAX_SPARKS) this.sparks.shift();
      const ang = Math.random() * Math.PI * 2;
      const dist = Math.sqrt(Math.random()) * radius * 0.84;
      this.sparks.push({
        x: pos.x + Math.cos(ang) * dist,
        y: pos.y + 0.14 + Math.random() * 0.35,
        z: pos.z + Math.sin(ang) * dist,
        vx: (Math.random() - 0.5) * 0.9,
        vy: 1.4 + Math.random() * 1.9,
        vz: (Math.random() - 0.5) * 0.9,
        color: i % 2 === 0 ? '#fef08a' : '#f97316',
        size: 0.72 + Math.random() * 0.45,
        buoyant: true,
        phase: Math.random() * Math.PI * 2,
        life: 0.75 + Math.random() * 0.55,
        maxLife: 1.3,
      });
    }
    if (Math.random() < 0.42 * scale + 0.12) {
      if (this.smokes.length >= MAX_SMOKE) this.smokes.shift();
      const ang = Math.random() * Math.PI * 2;
      const dist = Math.sqrt(Math.random()) * radius * 0.58;
      this.smokes.push({
        x: pos.x + Math.cos(ang) * dist,
        y: pos.y + 0.75 + Math.random() * 0.4,
        z: pos.z + Math.sin(ang) * dist,
        vx: (Math.random() - 0.5) * 0.55,
        vy: 1.6 + Math.random() * 1.1,
        vz: (Math.random() - 0.5) * 0.55,
        startS: 0.58,
        endS: 1.55 + Math.random() * 0.55,
        color: Math.random() > 0.5 ? '#27272a' : '#3f3f46',
        life: 1.15 + Math.random() * 0.55,
        maxLife: 1.7,
      });
    }
  }

  update(dt, cameraOrPos = null) {
    const camObj = cameraOrPos && cameraOrPos.isCamera ? cameraOrPos : null;
    const cameraPos = camObj ? camObj.position : cameraOrPos;
    // 1) Tracers
    for (let i = this.tracers.length - 1; i >= 0; i--) {
      const t = this.tracers[i];
      t.life -= dt;
      if (t.life <= 0) {
        this.tracers[i] = this.tracers[this.tracers.length - 1];
        this.tracers.pop();
      }
    }
    for (let i = 0; i < this.tracers.length; i++) {
      const t = this.tracers[i];
      const r = Math.max(0.05, t.life / t.maxLife);
      const progress = 1 - Math.max(0, t.life / t.maxLife);
      const tailT = Math.min(0.55, progress * 0.55);
      let fx = t.fx;
      let fy = t.fy;
      let fz = t.fz;
      if (t.camOffset && camObj) {
        _pos.set(t.camOffset.x, t.camOffset.y, t.camOffset.z).applyQuaternion(camObj.quaternion).add(camObj.position);
        fx = _pos.x;
        fy = _pos.y;
        fz = _pos.z;
      }
      const rx = t.tx - fx;
      const ry = t.ty - fy;
      const rz = t.tz - fz;
      const dist = Math.hypot(rx, ry, rz);
      if (dist < 0.05) {
        _pos.set(t.tx, t.ty, t.tz);
        _dir.set(0, 0, -1);
        _scale.set(0.001, 0.001, 0.001);
      } else {
        const inv = 1 / dist;
        _dir.set(rx * inv, ry * inv, rz * inv);
        const startX = fx + rx * tailT;
        const startY = fy + ry * tailT;
        const startZ = fz + rz * tailT;
        _pos.set((startX + t.tx) * 0.5, (startY + t.ty) * 0.5, (startZ + t.tz) * 0.5);
        _scale.set(0.6 + r * 0.8, 0.6 + r * 0.8, Math.max(0.15, dist * (1 - tailT)));
      }
      _quat.setFromUnitVectors(_zAxis, _dir);
      _mat4.compose(_pos, _quat, _scale);
      this.tracerMesh.setMatrixAt(i, _mat4);
      _color.set(t.color).multiplyScalar(r);
      this.tracerMesh.setColorAt(i, _color);
    }
    this.tracerMesh.count = this.tracers.length;
    if (this.tracers.length > 0) {
      this.tracerMesh.instanceMatrix.needsUpdate = true;
      if (this.tracerMesh.instanceColor) this.tracerMesh.instanceColor.needsUpdate = true;
    }

    // 2) Shell casings
    for (let i = this.shells.length - 1; i >= 0; i--) {
      const s = this.shells[i];
      s.life -= dt;
      if (s.life <= 0) {
        this.shells[i] = this.shells[this.shells.length - 1];
        this.shells.pop();
        continue;
      }
      s.vy -= 18.0 * dt;
      s.x += s.vx * dt;
      s.y += s.vy * dt;
      s.z += s.vz * dt;
      if (s.y <= s.floorY) {
        s.y = s.floorY;
        if (s.bounced < 2 && Math.abs(s.vy) > 0.6) {
          if (s.bounced === 0 && typeof audio.playShellBounce === 'function') {
            audio.playShellBounce(s.size < 0.82);
          }
          s.vy = -s.vy * 0.42;
          s.vx *= 0.62;
          s.vz *= 0.62;
          s.avx *= 0.55;
          s.avz *= 0.55;
          s.bounced += 1;
        } else {
          s.vy = 0;
          s.vx *= Math.pow(0.1, dt);
          s.vz *= Math.pow(0.1, dt);
          s.avx *= 0.8;
          s.avy *= 0.8;
          s.avz *= 0.8;
        }
      }
      s.rx += s.avx * dt;
      s.ry += s.avy * dt;
      s.rz += s.avz * dt;
    }
    for (let i = 0; i < this.shells.length; i++) {
      const s = this.shells[i];
      const fade = s.life < 0.3 ? Math.max(0.01, s.life / 0.3) : 1.0;
      let camFactor = 1.0;
      if (cameraPos) {
        const dx = s.x - cameraPos.x;
        const dy = s.y - cameraPos.y;
        const dz = s.z - cameraPos.z;
        const dSq = dx * dx + dy * dy + dz * dz;
        if (dSq < 0.64) {
          camFactor = 0.54 + 0.46 * (Math.sqrt(dSq) / 0.8);
        }
      }
      _pos.set(s.x, s.y, s.z);
      _euler.set(s.rx, s.ry, s.rz);
      _quat.setFromEuler(_euler);
      _scale.setScalar(s.size * fade * camFactor);
      _mat4.compose(_pos, _quat, _scale);
      this.shellMesh.setMatrixAt(i, _mat4);
    }
    this.shellMesh.count = this.shells.length;
    if (this.shells.length > 0) {
      this.shellMesh.instanceMatrix.needsUpdate = true;
    }

    // 3) Wall sparks + buoyant rising fire embers
    for (let i = this.sparks.length - 1; i >= 0; i--) {
      const p = this.sparks[i];
      p.life -= dt;
      if (p.life <= 0) {
        this.sparks[i] = this.sparks[this.sparks.length - 1];
        this.sparks.pop();
        continue;
      }
      if (p.buoyant) {
        p.phase = (p.phase || 0) + dt * 5.2;
        p.vx += Math.sin(p.phase) * 1.4 * dt;
        p.vz += Math.cos(p.phase * 1.15) * 1.4 * dt;
        p.vy = Math.min(4.2, p.vy + 1.8 * dt);
        p.x += p.vx * dt;
        p.y += p.vy * dt;
        p.z += p.vz * dt;
      } else {
        p.vy -= 16.0 * dt;
        p.x += p.vx * dt;
        p.y += p.vy * dt;
        p.z += p.vz * dt;
        if (p.y < 0.03) {
          p.y = 0.03;
          p.vy *= -0.35;
          p.vx *= 0.6;
          p.vz *= 0.6;
        }
      }
    }
    for (let i = 0; i < this.sparks.length; i++) {
      const p = this.sparks[i];
      const r = Math.max(0.05, p.life / p.maxLife);
      _pos.set(p.x, p.y, p.z);
      _dir.set(p.vx, p.vy, p.vz);
      if (_dir.lengthSq() > 1e-4) _dir.normalize();
      else _dir.set(0, 1, 0);
      _quat.setFromUnitVectors(_zAxis, _dir);
      _scale.set(p.size * r, p.size * r, p.size * (0.6 + r * 1.4));
      _mat4.compose(_pos, _quat, _scale);
      this.sparkMesh.setMatrixAt(i, _mat4);
      _color.set(p.color).multiplyScalar(r);
      this.sparkMesh.setColorAt(i, _color);
    }
    this.sparkMesh.count = this.sparks.length;
    if (this.sparks.length > 0) {
      this.sparkMesh.instanceMatrix.needsUpdate = true;
      if (this.sparkMesh.instanceColor) this.sparkMesh.instanceColor.needsUpdate = true;
    }

    // 4) Stylized enemy hit streaks
    for (let i = this.hits.length - 1; i >= 0; i--) {
      const h = this.hits[i];
      h.life -= dt;
      if (h.life <= 0) {
        this.hits[i] = this.hits[this.hits.length - 1];
        this.hits.pop();
        continue;
      }
      h.x += h.vx * dt;
      h.y += h.vy * dt;
      h.z += h.vz * dt;
    }
    for (let i = 0; i < this.hits.length; i++) {
      const h = this.hits[i];
      const r = Math.max(0.05, h.life / h.maxLife);
      _pos.set(h.x, h.y, h.z);
      _dir.set(h.vx, h.vy, h.vz);
      if (_dir.lengthSq() > 1e-4) _dir.normalize();
      else _dir.set(0, 1, 0);
      _quat.setFromUnitVectors(_zAxis, _dir);
      _scale.set(h.size * 0.55 * r, h.size * 0.55 * r, h.size * (1.2 + r * 1.4));
      _mat4.compose(_pos, _quat, _scale);
      this.hitMesh.setMatrixAt(i, _mat4);
      _color.set(h.color).multiplyScalar(r);
      this.hitMesh.setColorAt(i, _color);
    }
    this.hitMesh.count = this.hits.length;
    if (this.hits.length > 0) {
      this.hitMesh.instanceMatrix.needsUpdate = true;
      if (this.hitMesh.instanceColor) this.hitMesh.instanceColor.needsUpdate = true;
    }

    // 5a) Fireballs
    for (let i = this.fireballs.length - 1; i >= 0; i--) {
      const f = this.fireballs[i];
      f.life -= dt;
      if (f.life <= 0) {
        this.fireballs[i] = this.fireballs[this.fireballs.length - 1];
        this.fireballs.pop();
        continue;
      }
      f.x += f.vx * dt;
      f.y += f.vy * dt;
      f.z += f.vz * dt;
      f.vy *= Math.pow(0.25, dt);
    }
    for (let i = 0; i < this.fireballs.length; i++) {
      const f = this.fireballs[i];
      const p = 1 - Math.max(0, f.life / f.maxLife);
      _pos.set(f.x, f.y, f.z);
      _quat.identity();
      _scale.setScalar(f.startS + (f.endS - f.startS) * Math.sqrt(p));
      _mat4.compose(_pos, _quat, _scale);
      this.fireballMesh.setMatrixAt(i, _mat4);
      _color.set(f.color).multiplyScalar(1 - p * 0.85);
      this.fireballMesh.setColorAt(i, _color);
    }
    this.fireballMesh.count = this.fireballs.length;
    if (this.fireballs.length > 0) {
      this.fireballMesh.instanceMatrix.needsUpdate = true;
      if (this.fireballMesh.instanceColor) this.fireballMesh.instanceColor.needsUpdate = true;
    }

    // 5b) Shockwaves
    for (let i = this.shockwaves.length - 1; i >= 0; i--) {
      const sw = this.shockwaves[i];
      sw.life -= dt;
      if (sw.life <= 0) {
        this.shockwaves[i] = this.shockwaves[this.shockwaves.length - 1];
        this.shockwaves.pop();
      }
    }
    for (let i = 0; i < this.shockwaves.length; i++) {
      const sw = this.shockwaves[i];
      const p = 1 - Math.max(0, sw.life / sw.maxLife);
      _pos.set(sw.x, sw.y, sw.z);
      _quat.identity();
      _scale.setScalar(sw.startS + (sw.endS - sw.startS) * Math.sqrt(p));
      _mat4.compose(_pos, _quat, _scale);
      this.shockwaveMesh.setMatrixAt(i, _mat4);
      _color.set(sw.color).multiplyScalar(Math.max(0.05, 1 - p));
      this.shockwaveMesh.setColorAt(i, _color);
    }
    this.shockwaveMesh.count = this.shockwaves.length;
    if (this.shockwaves.length > 0) {
      this.shockwaveMesh.instanceMatrix.needsUpdate = true;
      if (this.shockwaveMesh.instanceColor) this.shockwaveMesh.instanceColor.needsUpdate = true;
    }

    // 5c) Smoke puffs
    for (let i = this.smokes.length - 1; i >= 0; i--) {
      const sm = this.smokes[i];
      sm.life -= dt;
      if (sm.life <= 0) {
        this.smokes[i] = this.smokes[this.smokes.length - 1];
        this.smokes.pop();
        continue;
      }
      sm.x += sm.vx * dt;
      sm.y += sm.vy * dt;
      sm.z += sm.vz * dt;
      sm.vx *= Math.pow(0.28, dt);
      sm.vz *= Math.pow(0.28, dt);
    }
    for (let i = 0; i < this.smokes.length; i++) {
      const sm = this.smokes[i];
      const p = 1 - Math.max(0, sm.life / sm.maxLife);
      _pos.set(sm.x, sm.y, sm.z);
      _quat.identity();
      _scale.setScalar(sm.startS + (sm.endS - sm.startS) * p);
      _mat4.compose(_pos, _quat, _scale);
      this.smokeMesh.setMatrixAt(i, _mat4);
      _color.set(sm.color).multiplyScalar(Math.max(0.08, 1 - p * 0.75));
      this.smokeMesh.setColorAt(i, _color);
    }
    this.smokeMesh.count = this.smokes.length;
    if (this.smokes.length > 0) {
      this.smokeMesh.instanceMatrix.needsUpdate = true;
      if (this.smokeMesh.instanceColor) this.smokeMesh.instanceColor.needsUpdate = true;
    }
  }

  getActiveCounts() {
    return {
      tracers: this.tracers.length,
      shells: this.shells.length,
      sparks: this.sparks.length,
      hits: this.hits.length,
      fireballs: this.fireballs.length,
      shockwaves: this.shockwaves.length,
      smokes: this.smokes.length,
    };
  }

  clear() {
    this.tracers.length = 0;
    this.shells.length = 0;
    this.sparks.length = 0;
    this.hits.length = 0;
    this.fireballs.length = 0;
    this.shockwaves.length = 0;
    this.smokes.length = 0;
    for (const m of this.allMeshes) m.count = 0;
  }

  dispose() {
    this.clear();
    for (const m of this.allMeshes) {
      this.scene.remove(m);
      m.geometry.dispose();
      m.material.dispose();
      if (typeof m.dispose === 'function') m.dispose();
    }
  }
}
