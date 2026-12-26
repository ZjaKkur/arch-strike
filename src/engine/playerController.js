// Controlador FPS estilo Krunker.io / CoD: WASD, sprint, agacharse, slide-hop, salto,
// rampas, colisiones AABB con deslizamiento, pointer lock + fallback drag/flechas.
import * as THREE from 'three';
import { sampleGroundHeight } from '../maps/mapBuilder.js';
import { audio } from '../audio/audioEngine.js';

const EYE_STAND = 1.68;
const EYE_CROUCH = 1.08;
const EYE_SLIDE = 0.85;
const RADIUS = 0.48;
const GRAVITY = 24.0;
const JUMP_VEL = 9.4;

export class PlayerController {
  constructor(mapData, camera, settings) {
    this.mapData = mapData;
    this.camera = camera;
    this.settings = settings;

    this.pos = new THREE.Vector3(0, 0, 20);
    this.vel = new THREE.Vector3();
    this.yaw = 0;
    this.pitch = 0;
    this.grounded = true;
    this.wasGrounded = true;
    this.sprinting = false;
    this.strafeAmount = 0;
    this.landingImpact = 0;
    this.cameraRoll = 0;
    this.crouching = false;
    this.sliding = false;
    this.slideTimer = 0;
    this.slideDir = new THREE.Vector3();
    this.slideCooldown = 0;
    this.eyeHeight = EYE_STAND;
    this.bobPhase = 0;
    this.stepTimer = 0;

    // Vitality
    this.health = 100;
    this.maxHealth = 100;
    this.armor = 50;
    this.maxArmor = 100;
    this.alive = true;
    this.regenDelay = 0;
    this.respawnTimer = 0;
    this.stimBoost = 0;
    this.flashIntensity = 0;
    this.stunTimer = 0;
    this.damageDir = null;
    this.damageFlash = 0;

    // Speed perks (Zombies Stamin-Up)
    this.speedPerkMult = 1.0;

    this.keys = new Set();
    this.speed = 0;
  }

  spawnAt(x, y, z, lookAtX = 0, lookAtZ = 0) {
    this.pos.set(x, y, z);
    this.vel.set(0, 0, 0);
    this.yaw = Math.atan2(-(lookAtX - x), -(lookAtZ - z));
    this.pitch = 0;
    this.health = this.maxHealth;
    this.armor = 50;
    this.alive = true;
    this.regenDelay = 0;
    this.sliding = false;
    this.sprinting = false;
    this.strafeAmount = 0;
    this.landingImpact = 0;
    this.cameraRoll = 0;
    this.wasGrounded = true;
    this.flashIntensity = 0;
    this.stunTimer = 0;
    this.damageFlash = 0;
  }

  applyLookDelta(dx, dy, isAds = false) {
    const sens = 0.0022 * (this.settings.sensitivity || 1.0) * (isAds ? (this.settings.adsSensMult || 0.65) : 1.0);
    const inv = this.settings.invertY ? -1 : 1;
    this.yaw -= dx * sens;
    this.pitch = Math.max(-1.46, Math.min(1.46, this.pitch - dy * sens * inv));
  }

  takeDamage(amount, fromPos = null, armorPen = 0.45) {
    if (!this.alive) return false;
    let remaining = amount;
    if (this.armor > 0) {
      const absorbed = remaining * (1 - armorPen * 0.55);
      const armorLoss = Math.min(this.armor, absorbed);
      this.armor -= armorLoss;
      remaining -= armorLoss * 0.85;
    }
    this.health = Math.max(0, this.health - remaining);
    this.regenDelay = 4.2;
    this.damageFlash = 1.0;
    if (fromPos) {
      const dx = fromPos.x - this.pos.x;
      const dz = fromPos.z - this.pos.z;
      const angleToAttacker = Math.atan2(dx, dz);
      this.damageDir = angleToAttacker - this.yaw;
    }
    audio.playDamageTaken();
    if (this.health <= 0) {
      this.alive = false;
      this.respawnTimer = 2.6;
      return true;
    }
    return false;
  }

  heal(amount) {
    this.health = Math.min(this.maxHealth, this.health + amount);
  }

  update(dt, weaponMobility = 80, isAds = false, activeGameplay = true) {
    if (!activeGameplay) return;

    this.flashIntensity = Math.max(0, this.flashIntensity - dt * 0.35);
    this.stunTimer = Math.max(0, this.stunTimer - dt);
    this.stimBoost = Math.max(0, this.stimBoost - dt);
    this.damageFlash = Math.max(0, this.damageFlash - dt * 2.4);
    this.slideCooldown = Math.max(0, this.slideCooldown - dt);
    this.landingImpact *= Math.pow(0.002, dt);

    if (!this.alive) {
      this.respawnTimer = Math.max(0, this.respawnTimer - dt);
      return;
    }

    if (this.regenDelay > 0) {
      this.regenDelay -= dt;
    } else if (this.health < this.maxHealth) {
      this.health = Math.min(this.maxHealth, this.health + 16 * dt);
    }

    const arrowSpeed = 2.1;
    if (this.keys.has('ArrowLeft')) this.yaw += arrowSpeed * dt;
    if (this.keys.has('ArrowRight')) this.yaw -= arrowSpeed * dt;
    if (this.keys.has('ArrowUp')) this.pitch = Math.min(1.46, this.pitch + arrowSpeed * 0.7 * dt);
    if (this.keys.has('ArrowDown')) this.pitch = Math.max(-1.46, this.pitch - arrowSpeed * 0.7 * dt);

    let f = 0, r = 0;
    if (this.keys.has('KeyW')) f += 1;
    if (this.keys.has('KeyS')) f -= 1;
    if (this.keys.has('KeyD')) r += 1;
    if (this.keys.has('KeyA')) r -= 1;
    this.strafeAmount += (r - this.strafeAmount) * Math.min(1, dt * 10);

    const fwd = new THREE.Vector3(-Math.sin(this.yaw), 0, -Math.cos(this.yaw));
    const right = new THREE.Vector3(Math.cos(this.yaw), 0, -Math.sin(this.yaw));
    const wish = new THREE.Vector3();
    wish.addScaledVector(fwd, f);
    wish.addScaledVector(right, r);
    if (wish.lengthSq() > 0) wish.normalize();

    const wantSprint = (this.keys.has('ShiftLeft') || this.keys.has('ShiftRight')) && f > 0 && !isAds && !this.crouching;
    const wantCrouch = this.keys.has('KeyC') || this.keys.has('ControlLeft');

    const horizSpeed = Math.hypot(this.vel.x, this.vel.z);
    if (wantCrouch && this.grounded && !this.sliding && this.slideCooldown <= 0 && horizSpeed > 7.4 && wish.lengthSq() > 0) {
      this.sliding = true;
      this.slideTimer = 0.56;
      this.slideCooldown = 0.85;
      this.slideDir.copy(wish);
      const boost = Math.min(17.5, horizSpeed + 5.2);
      this.vel.x = wish.x * boost;
      this.vel.z = wish.z * boost;
      audio.playStep(true);
    }
    this.crouching = wantCrouch && !this.sliding;
    this.sprinting = wantSprint && !this.sliding && horizSpeed > 4.0 && this.grounded;

    const mobFactor = Math.max(0.62, Math.min(1.22, weaponMobility / 80));
    const stunMult = this.stunTimer > 0 ? 0.5 : 1.0;
    const stimMult = this.stimBoost > 0 ? 1.28 : 1.0;
    let maxSpd = 9.0 * mobFactor * stunMult * stimMult * this.speedPerkMult;
    if (wantSprint) maxSpd *= 1.38;
    if (this.crouching) maxSpd *= 0.56;
    if (isAds) maxSpd *= 0.72;

    if (this.sliding) {
      this.slideTimer -= dt;
      const decel = Math.pow(0.28, dt);
      this.vel.x *= decel;
      this.vel.z *= decel;
      if (this.slideTimer <= 0 || !wantCrouch) {
        this.sliding = false;
      }
    } else {
      const accel = this.grounded ? 14.0 : 5.2;
      const targetVx = wish.x * maxSpd;
      const targetVz = wish.z * maxSpd;
      this.vel.x += (targetVx - this.vel.x) * Math.min(1, accel * dt);
      this.vel.z += (targetVz - this.vel.z) * Math.min(1, accel * dt);
    }

    if (this.keys.has('Space') && this.grounded) {
      this.vel.y = JUMP_VEL;
      this.grounded = false;
      if (this.sliding) {
        this.sliding = false;
        this.vel.x *= 1.18;
        this.vel.z *= 1.18;
      }
    }

    this.vel.y -= GRAVITY * dt;
    this.moveAxis('x', this.vel.x * dt);
    this.moveAxis('z', this.vel.z * dt);

    const prevY = this.pos.y;
    const prevVy = this.vel.y;
    const bodyHeight = this.sliding ? 1.0 : this.crouching ? 1.25 : 1.8;
    this.pos.y += this.vel.y * dt;
    if (this.vel.y > 0) {
      for (const c of this.mapData.colliders) {
        if (prevY + bodyHeight <= c.minY + 0.08 && this.pos.y + bodyHeight > c.minY) {
          const inX = this.pos.x + RADIUS * 0.85 > c.minX && this.pos.x - RADIUS * 0.85 < c.maxX;
          const inZ = this.pos.z + RADIUS * 0.85 > c.minZ && this.pos.z - RADIUS * 0.85 < c.maxZ;
          if (inX && inZ) {
            this.pos.y = c.minY - bodyHeight - 0.01;
            this.vel.y = 0;
          }
        }
      }
    }
    const groundY = sampleGroundHeight(this.mapData, this.pos.x, this.pos.z, prevY);
    this.wasGrounded = this.grounded;
    if (this.pos.y <= groundY) {
      if (!this.wasGrounded && prevVy < -4.5) {
        this.landingImpact = Math.min(1.0, Math.abs(prevVy) / 14.0);
      }
      this.pos.y = groundY;
      this.vel.y = 0;
      this.grounded = true;
    } else {
      this.grounded = false;
    }

    const bound = this.mapData.halfSize - 0.8;
    this.pos.x = Math.max(-bound, Math.min(bound, this.pos.x));
    this.pos.z = Math.max(-bound, Math.min(bound, this.pos.z));

    this.speed = Math.hypot(this.vel.x, this.vel.z);

    const targetEye = this.sliding ? EYE_SLIDE : this.crouching ? EYE_CROUCH : EYE_STAND;
    this.eyeHeight += (targetEye - this.eyeHeight) * Math.min(1, dt * 13);

    let bobY = 0;
    if (this.grounded && this.speed > 1.2 && !this.sliding && !isAds) {
      this.bobPhase += dt * (this.speed * 1.18);
      bobY = Math.sin(this.bobPhase) * 0.045;
      this.stepTimer -= dt;
      if (this.stepTimer <= 0) {
        this.stepTimer = wantSprint ? 0.3 : 0.44;
        audio.playStep(false);
      }
    }

    const targetRoll = isAds ? 0 : (-this.strafeAmount * 0.024 + (this.sliding ? 0.055 : 0));
    this.cameraRoll += (targetRoll - this.cameraRoll) * Math.min(1, dt * 10);

    this.camera.position.set(this.pos.x, this.pos.y + this.eyeHeight + bobY - this.landingImpact * 0.14, this.pos.z);
    this.camera.rotation.order = 'YXZ';
    this.camera.rotation.y = this.yaw;
    this.camera.rotation.x = this.pitch;
    this.camera.rotation.z = this.cameraRoll;
  }

  moveAxis(axis, delta) {
    if (delta === 0) return;
    this.pos[axis] += delta;
    const height = this.sliding ? 1.0 : this.crouching ? 1.25 : 1.8;
    for (const c of this.mapData.colliders) {
      if (this.pos.y + height <= c.minY + 0.05 || this.pos.y >= c.maxY - 0.62) continue;
      const inX = this.pos.x + RADIUS > c.minX && this.pos.x - RADIUS < c.maxX;
      const inZ = this.pos.z + RADIUS > c.minZ && this.pos.z - RADIUS < c.maxZ;
      if (inX && inZ) {
        if (axis === 'x') {
          if (delta > 0) this.pos.x = c.minX - RADIUS;
          else this.pos.x = c.maxX + RADIUS;
          this.vel.x = 0;
        } else {
          if (delta > 0) this.pos.z = c.minZ - RADIUS;
          else this.pos.z = c.maxZ + RADIUS;
          this.vel.z = 0;
        }
      }
    }
  }
}
