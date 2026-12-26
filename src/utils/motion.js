// Resortes amortiguados, péndulo para colgantes y cinemática inversa (IK) analítica de 2 huesos
// Cero asignaciones por frame en el bucle de renderizado.
import * as THREE from 'three';

export class Spring1D {
  constructor(stiffness = 180, damping = 18, value = 0) {
    this.k = stiffness;
    this.c = damping;
    this.value = value;
    this.target = value;
    this.vel = 0;
  }

  reset(v = 0) {
    this.value = v;
    this.target = v;
    this.vel = 0;
  }

  impulse(dv) {
    this.vel += dv;
  }

  update(dt) {
    let rem = Math.min(0.05, Math.max(0, dt));
    while (rem > 0) {
      const h = Math.min(0.016, rem);
      const acc = -this.k * (this.value - this.target) - this.c * this.vel;
      this.vel += acc * h;
      this.value += this.vel * h;
      rem -= h;
    }
    return this.value;
  }
}

export class Spring3D {
  constructor(stiffness = 220, damping = 22) {
    this.k = stiffness;
    this.c = damping;
    this.x = 0; this.y = 0; this.z = 0;
    this.tx = 0; this.ty = 0; this.tz = 0;
    this.vx = 0; this.vy = 0; this.vz = 0;
  }

  setTarget(x, y, z) {
    this.tx = x;
    this.ty = y;
    this.tz = z;
  }

  impulse(ix, iy, iz) {
    this.vx += ix;
    this.vy += iy;
    this.vz += iz;
  }

  reset(x = 0, y = 0, z = 0) {
    this.x = x; this.y = y; this.z = z;
    this.tx = x; this.ty = y; this.tz = z;
    this.vx = 0; this.vy = 0; this.vz = 0;
  }

  update(dt) {
    let rem = Math.min(0.05, Math.max(0, dt));
    while (rem > 0) {
      const h = Math.min(0.016, rem);
      const ax = -this.k * (this.x - this.tx) - this.c * this.vx;
      const ay = -this.k * (this.y - this.ty) - this.c * this.vy;
      const az = -this.k * (this.z - this.tz) - this.c * this.vz;
      this.vx += ax * h; this.vy += ay * h; this.vz += az * h;
      this.x += this.vx * h; this.y += this.vy * h; this.z += this.vz * h;
      rem -= h;
    }
    return this;
  }
}

export class Pendulum2D {
  constructor(stiffness = 90, damping = 6.2) {
    this.k = stiffness;
    this.c = damping;
    this.ax = 0; this.az = 0;
    this.vx = 0; this.vz = 0;
  }

  impulse(ix, iz) {
    this.vx = Math.max(-14, Math.min(14, this.vx + ix));
    this.vz = Math.max(-14, Math.min(14, this.vz + iz));
  }

  reset() {
    this.ax = 0; this.az = 0;
    this.vx = 0; this.vz = 0;
  }

  update(dt) {
    let rem = Math.min(0.05, Math.max(0, dt));
    while (rem > 0) {
      const h = Math.min(0.016, rem);
      const fx = -this.k * this.ax - this.c * this.vx;
      const fz = -this.k * this.az - this.c * this.vz;
      this.vx += fx * h;
      this.vz += fz * h;
      this.ax = Math.max(-0.95, Math.min(0.95, this.ax + this.vx * h));
      this.az = Math.max(-0.95, Math.min(0.95, this.az + this.vz * h));
      rem -= h;
    }
    return this;
  }
}

// Scratch objects for zero-allocation 2-bone analytical IK
const _dir = new THREE.Vector3();
const _poleVec = new THREE.Vector3();
const _elbow = new THREE.Vector3();
const _up = new THREE.Vector3();
const _side = new THREE.Vector3();
const _m4 = new THREE.Matrix4();
const _parentInvQ = new THREE.Quaternion();
const _upperWorldQ = new THREE.Quaternion();
const _foreWorldQ = new THREE.Quaternion();
const _upperInvQ = new THREE.Quaternion();
const _foreInvQ = new THREE.Quaternion();
const _tmpVec = new THREE.Vector3();

/**
 * Analytical 2-bone IK solver for canonical -Z local bone chains:
 * upperBone -> foreBone at (0, 0, -l1) -> handBone at (0, 0, -l2).
 * All positions/quaternions are in WORLD space (or common root space after updateMatrixWorld).
 */
export function solveTwoBoneIK(upperBone, foreBone, handBone, shoulderWorld, targetWorld, poleWorld, targetHandWorldQuat, l1, l2) {
  if (!upperBone || !foreBone || !upperBone.parent) return;

  _dir.subVectors(targetWorld, shoulderWorld);
  const rawDist = _dir.length();
  const minDist = Math.abs(l1 - l2) + 0.008;
  const maxDist = Math.max(minDist + 0.005, l1 + l2 - 0.006);
  const d = Math.max(minDist, Math.min(maxDist, rawDist));

  if (rawDist > 1e-5) _dir.divideScalar(rawDist);
  else _dir.set(0, 0, -1);

  // Project pole direction perpendicular to shoulder->target axis
  _poleVec.subVectors(poleWorld, shoulderWorld);
  const proj = _poleVec.dot(_dir);
  _poleVec.addScaledVector(_dir, -proj);
  if (_poleVec.lengthSq() < 1e-6) _poleVec.set(0, -1, 0);
  else _poleVec.normalize();

  // Law of cosines for shoulder angle
  const cosA = Math.max(-1, Math.min(1, (l1 * l1 + d * d - l2 * l2) / (2 * l1 * d)));
  const sinA = Math.sqrt(Math.max(0, 1 - cosA * cosA));

  _elbow.copy(shoulderWorld)
    .addScaledVector(_dir, l1 * cosA)
    .addScaledVector(_poleVec, l1 * sinA);

  // Side vector perpendicular to bend plane keeps elbow orientation natural
  _side.crossVectors(_dir, _poleVec);
  if (_side.lengthSq() < 1e-6) _side.set(1, 0, 0);
  else _side.normalize();

  // Upper bone world orientation: -Z points shoulder -> elbow
  _tmpVec.subVectors(_elbow, shoulderWorld).normalize();
  _up.crossVectors(_side, _tmpVec).normalize();
  if (_up.lengthSq() < 1e-6) _up.set(0, 1, 0);
  _m4.lookAt(shoulderWorld, _elbow, _up);
  _upperWorldQ.setFromRotationMatrix(_m4);

  upperBone.parent.getWorldQuaternion(_parentInvQ);
  _parentInvQ.invert();
  upperBone.quaternion.copy(_parentInvQ).multiply(_upperWorldQ);

  // Fore bone world orientation: -Z points elbow -> target
  _up.copy(targetWorld).sub(_elbow);
  if (_up.lengthSq() < 1e-6) _up.set(0, 0, -1);
  else _up.normalize();
  // Use elbow->target & bend side for orthogonal up
  const foreTarget = _m4;
  const _foreUp = _poleVec;
  _foreUp.crossVectors(_side, _up).normalize();
  if (_foreUp.lengthSq() < 1e-6) _foreUp.set(0, 1, 0);
  foreTarget.lookAt(_elbow, targetWorld, _foreUp);
  _foreWorldQ.setFromRotationMatrix(foreTarget);

  _upperInvQ.copy(_upperWorldQ).invert();
  foreBone.quaternion.copy(_upperInvQ).multiply(_foreWorldQ);

  if (handBone && targetHandWorldQuat) {
    _foreInvQ.copy(_foreWorldQ).invert();
    handBone.quaternion.copy(_foreInvQ).multiply(targetHandWorldQuat);
  }
}

const MOTION_PROFILES = {
  pistol: {
    id: 'pistol',
    drawDuration: 0.20,
    hipPos: [0.17, -0.18, -0.40],
    adsZ: -0.31,
    swayScale: 1.15,
    bobAmp: 0.008,
    breathAmp: 0.0022,
    sprintOffset: [-0.05, -0.065, 0.03],
    sprintRot: [-0.42, 0.24, -0.18],
    recoilKickZ: 0.042,
    recoilImpulse: [0.28, 0.36, 0.95],
    recoilRot: 2.4,
    landDip: 0.032,
    reloadTilt: [-0.04, -0.06, 0.03, 0.34, -0.22, -0.36],
    inspectStyle: 'pistol',
  },
  revolver: {
    id: 'revolver',
    drawDuration: 0.24,
    hipPos: [0.18, -0.18, -0.41],
    adsZ: -0.32,
    swayScale: 0.96,
    bobAmp: 0.009,
    breathAmp: 0.0026,
    sprintOffset: [-0.055, -0.07, 0.035],
    sprintRot: [-0.38, 0.28, -0.22],
    recoilKickZ: 0.062,
    recoilImpulse: [0.34, 0.56, 1.35],
    recoilRot: 3.6,
    landDip: 0.04,
    reloadTilt: [-0.05, -0.055, 0.04, 0.24, -0.26, 0.48],
    inspectStyle: 'revolver',
  },
  smg: {
    id: 'smg',
    drawDuration: 0.22,
    hipPos: [0.20, -0.20, -0.46],
    adsZ: -0.33,
    swayScale: 1.10,
    bobAmp: 0.011,
    breathAmp: 0.0028,
    sprintOffset: [-0.065, -0.045, 0.04],
    sprintRot: [-0.26, 0.52, -0.26],
    recoilKickZ: 0.038,
    recoilImpulse: [0.22, 0.14, 0.88],
    recoilRot: 1.15,
    landDip: 0.036,
    reloadTilt: [-0.035, -0.055, 0.03, 0.22, -0.26, 0.36],
    inspectStyle: 'rifle',
  },
  ar: {
    id: 'ar',
    drawDuration: 0.28,
    hipPos: [0.22, -0.21, -0.50],
    adsZ: -0.34,
    swayScale: 1.0,
    bobAmp: 0.013,
    breathAmp: 0.0034,
    sprintOffset: [-0.075, -0.045, 0.04],
    sprintRot: [-0.22, 0.58, -0.28],
    recoilKickZ: 0.052,
    recoilImpulse: [0.18, 0.16, 1.25],
    recoilRot: 1.35,
    landDip: 0.042,
    reloadTilt: [-0.04, -0.065, 0.035, 0.26, -0.32, 0.42],
    inspectStyle: 'rifle',
  },
  shotgun: {
    id: 'shotgun',
    drawDuration: 0.33,
    hipPos: [0.22, -0.22, -0.51],
    adsZ: -0.35,
    swayScale: 0.88,
    bobAmp: 0.014,
    breathAmp: 0.0036,
    sprintOffset: [-0.08, -0.055, 0.045],
    sprintRot: [-0.24, 0.62, -0.30],
    recoilKickZ: 0.085,
    recoilImpulse: [0.28, 0.44, 2.05],
    recoilRot: 2.8,
    landDip: 0.05,
    reloadTilt: [-0.05, -0.07, 0.04, 0.30, -0.28, 0.36],
    inspectStyle: 'rifle',
  },
  dmr_sniper: {
    id: 'dmr_sniper',
    drawDuration: 0.36,
    hipPos: [0.23, -0.215, -0.53],
    adsZ: -0.34,
    swayScale: 0.82,
    bobAmp: 0.015,
    breathAmp: 0.0040,
    sprintOffset: [-0.085, -0.05, 0.05],
    sprintRot: [-0.18, 0.64, -0.26],
    recoilKickZ: 0.09,
    recoilImpulse: [0.20, 0.38, 1.95],
    recoilRot: 2.6,
    landDip: 0.052,
    reloadTilt: [-0.045, -0.072, 0.045, 0.28, -0.34, 0.44],
    inspectStyle: 'rifle',
  },
  lmg: {
    id: 'lmg',
    drawDuration: 0.42,
    hipPos: [0.24, -0.235, -0.52],
    adsZ: -0.36,
    swayScale: 0.72,
    bobAmp: 0.016,
    breathAmp: 0.0045,
    sprintOffset: [-0.095, -0.075, 0.055],
    sprintRot: [-0.26, 0.60, -0.34],
    recoilKickZ: 0.062,
    recoilImpulse: [0.30, 0.22, 1.48],
    recoilRot: 1.65,
    landDip: 0.062,
    reloadTilt: [-0.05, -0.085, 0.045, 0.16, -0.24, 0.28],
    inspectStyle: 'heavy',
  },
  melee: {
    id: 'melee',
    drawDuration: 0.18,
    hipPos: [0.24, -0.22, -0.44],
    adsZ: -0.40,
    swayScale: 1.25,
    bobAmp: 0.012,
    breathAmp: 0.0028,
    sprintOffset: [-0.04, -0.05, 0.03],
    sprintRot: [-0.30, 0.18, -0.14],
    recoilKickZ: 0,
    recoilImpulse: [0, 0, 0],
    recoilRot: 0,
    landDip: 0.035,
    reloadTilt: [0, 0, 0, 0, 0, 0],
    inspectStyle: 'melee',
  },
};

export function getWeaponMotionProfile(weaponDef) {
  if (!weaponDef) return MOTION_PROFILES.ar;
  if (weaponDef.slot === 'melee') return MOTION_PROFILES.melee;
  const shape = weaponDef.blueprint?.shape || '';
  if (shape === 'revolver') return MOTION_PROFILES.revolver;
  if (weaponDef.category === 'pistol' || shape === 'pistol') return MOTION_PROFILES.pistol;
  if (weaponDef.category === 'smg' || shape === 'smg' || shape === 'mac' || shape === 'p90') return MOTION_PROFILES.smg;
  if (weaponDef.category === 'shotgun' || shape === 'shotgun' || shape === 'double_barrel') return MOTION_PROFILES.shotgun;
  if (weaponDef.category === 'sniper' || weaponDef.category === 'dmr') return MOTION_PROFILES.dmr_sniper;
  if (weaponDef.category === 'lmg') return MOTION_PROFILES.lmg;
  return MOTION_PROFILES.ar;
}

