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
