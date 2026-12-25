// Modelos 3D estilizados (soldados tácticos + 5 variantes de zombies) e IA consciente del modo
import * as THREE from 'three';
import { buildWeaponModel } from '../weapons/weaponBuilder.js';
import { WEAPON_BY_ID } from '../weapons/weaponCatalog.js';
import { sampleGroundHeight } from '../maps/mapBuilder.js';

const ZOMBIE_TYPES = {
  walker: { hp: 85, speed: 3.3, dmg: 16, scale: 1.0, body: '#4d6b47', head: '#6a8f63', points: 100 },
  runner: { hp: 58, speed: 6.1, dmg: 13, scale: 0.94, body: '#5a4e3c', head: '#7a684d', points: 120 },
  brute: { hp: 230, speed: 2.7, dmg: 28, scale: 1.24, body: '#3e3038', head: '#5c4452', points: 220 },
  explosive: { hp: 70, speed: 4.1, dmg: 38, scale: 1.04, body: '#6e7b24', head: '#a3e635', points: 180 },
  boss: { hp: 680, speed: 3.2, dmg: 35, scale: 1.52, body: '#7f1d1d', head: '#ef4444', points: 600 },
};

const BOT_NAMES = [
  'Ghost', 'Soap', 'Price', 'Viper', 'Kestrel', 'Shadow', 'Maverick', 'Nomad',
  'Reaper', 'Spectre', 'Valkyrie', 'Hawk', 'Falcon', 'Frost', 'Warden', 'Echo',
  'Zero', 'Blaze', 'Titan', 'Raptor', 'Phoenix', 'Cobra', 'Nova', 'Apex',
];

let sharedBlobGeo = null;
let sharedBlobMat = null;

function getSharedBlobShadow() {
  if (sharedBlobGeo && sharedBlobMat) return { geo: sharedBlobGeo, mat: sharedBlobMat };
  if (typeof document === 'undefined') return null;
  const size = 64;
  const c = document.createElement('canvas');
  c.width = size;
  c.height = size;
  const ctx = c.getContext('2d');
  const grad = ctx.createRadialGradient(size / 2, size / 2, 2, size / 2, size / 2, size / 2);
  grad.addColorStop(0, 'rgba(0, 0, 0, 0.52)');
  grad.addColorStop(0.55, 'rgba(0, 0, 0, 0.24)');
  grad.addColorStop(1, 'rgba(0, 0, 0, 0.0)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, size, size);
  const tex = new THREE.CanvasTexture(c);
  tex.generateMipmaps = false;
  tex.minFilter = THREE.LinearFilter;
  sharedBlobGeo = new THREE.PlaneGeometry(1.18, 1.18);
  sharedBlobGeo.rotateX(-Math.PI / 2);
  sharedBlobGeo.userData.sharedAsset = true;
  sharedBlobMat = new THREE.MeshBasicMaterial({
    map: tex,
    transparent: true,
    depthWrite: false,
    polygonOffset: true,
    polygonOffsetFactor: -1,
  });
  sharedBlobMat.userData.sharedAsset = true;
  return { geo: sharedBlobGeo, mat: sharedBlobMat };
}

function makeHumanoidMesh(opts = {}) {
  const {
    isZombie = false,
    zombieType = 'walker',
    team = 'red',
    weaponId = 'm4a1',
    perf = false,
    castShadows = false,
    shadowMode = 'off',
  } = opts;
  const g = new THREE.Group();

  const Mat = perf ? THREE.MeshLambertMaterial : THREE.MeshStandardMaterial;
  let bodyCol, accentCol, skinCol, visorCol, scale = 1.0;

  if (isZombie) {
    const zt = ZOMBIE_TYPES[zombieType] || ZOMBIE_TYPES.walker;
    bodyCol = zt.body;
    skinCol = zt.head;
    accentCol = zombieType === 'explosive' ? '#bef264' : zombieType === 'boss' ? '#facc15' : '#2d3a29';
    visorCol = zombieType === 'boss' ? '#fde047' : '#ef4444';
    scale = zt.scale;
  } else {
    bodyCol = team === 'blue' ? '#1e40af' : team === 'red' ? '#991b1b' : '#4b5563';
    accentCol = team === 'blue' ? '#38bdf8' : team === 'red' ? '#f87171' : '#eab308';
    skinCol = '#d2b494';
    visorCol = team === 'blue' ? '#22d3ee' : '#f97316';
  }

  const mBody = new Mat({ color: bodyCol });
  const mAccent = new Mat({ color: accentCol });
  const mSkin = new Mat({ color: skinCol });
  const mDark = new Mat({ color: '#1f2329' });
  const mVisor = new THREE.MeshBasicMaterial({ color: visorCol });

  const shadowMeshes = [];
  const registerBodyPart = (mesh) => {
    mesh.castShadow = castShadows;
    mesh.receiveShadow = false;
    shadowMeshes.push(mesh);
    return mesh;
  };

  // Legs
  const leftLeg = registerBodyPart(new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.78, 0.24), mDark));
  leftLeg.position.set(-0.14, 0.39, 0);
  g.add(leftLeg);
  const rightLeg = registerBodyPart(new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.78, 0.24), mDark));
  rightLeg.position.set(0.14, 0.39, 0);
  g.add(rightLeg);

  // Torso + tactical vest (vest skips shadow casting to avoid overlapping shadow draw calls)
  const torso = registerBodyPart(new THREE.Mesh(new THREE.BoxGeometry(0.56, 0.68, 0.30), mBody));
  torso.position.set(0, 1.12, 0);
  g.add(torso);
  const vest = new THREE.Mesh(new THREE.BoxGeometry(0.60, 0.44, 0.34), mAccent);
  vest.position.set(0, 1.16, 0);
  g.add(vest);

  // Head + helmet + glowing visor / zombie eyes (helmet skips shadow casting)
  const head = registerBodyPart(new THREE.Mesh(new THREE.BoxGeometry(0.36, 0.36, 0.36), mSkin));
  head.position.set(0, 1.66, 0);
  g.add(head);
  if (!isZombie) {
    const helmet = new THREE.Mesh(new THREE.BoxGeometry(0.41, 0.20, 0.41), mDark);
    helmet.position.set(0, 1.79, 0);
    g.add(helmet);
    const visor = new THREE.Mesh(new THREE.BoxGeometry(0.30, 0.10, 0.04), mVisor);
    visor.position.set(0, 1.67, -0.19);
    g.add(visor);
  } else {
    const eyeL = new THREE.Mesh(new THREE.BoxGeometry(0.07, 0.05, 0.04), mVisor);
    eyeL.position.set(-0.08, 1.68, -0.19);
    g.add(eyeL);
    const eyeR = eyeL.clone();
    eyeR.position.x = 0.08;
    g.add(eyeR);
  }

  // Arms
  const armL = registerBodyPart(new THREE.Mesh(new THREE.BoxGeometry(0.18, 0.56, 0.18), mBody));
  const armR = registerBodyPart(new THREE.Mesh(new THREE.BoxGeometry(0.18, 0.56, 0.18), mBody));
  if (isZombie) {
    armL.position.set(-0.36, 1.28, -0.22);
    armL.rotation.x = Math.PI * 0.42;
    armR.position.set(0.36, 1.28, -0.22);
    armR.rotation.x = Math.PI * 0.42;
  } else {
    armL.position.set(-0.36, 1.15, -0.10);
    armL.rotation.x = Math.PI * 0.32;
    armR.position.set(0.36, 1.15, -0.16);
    armR.rotation.x = Math.PI * 0.45;
    // Weapon held in right hand
    const wDef = WEAPON_BY_ID[weaponId] || WEAPON_BY_ID.m4a1;
    const gun = buildWeaponModel(wDef, null, { performanceMode: true });
    gun.position.set(0.24, 1.16, -0.45);
    gun.scale.setScalar(0.82);
    g.add(gun);
  }
  g.add(armL, armR);

  // Floating team / ally marker above head for clarity
  if (!isZombie) {
    const marker = new THREE.Mesh(
      new THREE.OctahedronGeometry(0.11, 0),
      new THREE.MeshBasicMaterial({ color: team === 'blue' ? '#38bdf8' : team === 'red' ? '#ef4444' : '#facc15' })
    );
    marker.position.set(0, 2.15, 0);
    g.add(marker);
  }

  // Lightweight shared blob shadow for ultra_low / performance presets
  let blobShadow = null;
  const blobAssets = getSharedBlobShadow();
  if (blobAssets) {
    blobShadow = new THREE.Mesh(blobAssets.geo, blobAssets.mat);
    blobShadow.position.set(0, 0.025, 0);
    blobShadow.renderOrder = -1;
    blobShadow.castShadow = false;
    blobShadow.receiveShadow = false;
    blobShadow.visible = shadowMode === 'blob';
    blobShadow.userData.isBlobShadow = true;
    blobShadow.userData.sharedAsset = true;
    g.add(blobShadow);
  }

  g.scale.setScalar(scale);

  // Collect materials for thermal FLIR highlight (exclude blob shadows!)
  const thermalMats = [];
  g.traverse((o) => {
    if (o.isMesh && o.material && o.material.color && !o.userData?.isBlobShadow) {
      thermalMats.push({ mesh: o, origMat: o.material });
    }
  });

  return { group: g, leftLeg, rightLeg, armL, armR, head, torso, thermalMats, blobShadow, shadowMeshes };
}

export class BotEntity {
  constructor(id, opts) {
    this.id = id;
    this.name = opts.name || BOT_NAMES[id % BOT_NAMES.length];
    this.team = opts.team || 'red'; // 'blue' | 'red' | 'ffa' | 'zombie'
    this.isZombie = Boolean(opts.isZombie);
    this.zombieType = opts.zombieType || 'walker';
    this.isSupportBot = Boolean(opts.isSupportBot);
    this.weaponId = opts.weaponId || 'm4a1';
    this.difficulty = opts.difficulty || 'normal';

    const zDef = this.isZombie ? (ZOMBIE_TYPES[this.zombieType] || ZOMBIE_TYPES.walker) : null;
    this.maxHealth = zDef ? zDef.hp * (opts.waveMult || 1) : 100;
    this.health = this.maxHealth;
    this.armor = this.isZombie ? 0 : (opts.brMode ? 50 : 25);
    this.speed = zDef ? zDef.speed : (this.isSupportBot ? 6.6 : 6.1);
    this.damage = zDef ? zDef.dmg : (this.difficulty === 'hard' ? 14 : this.difficulty === 'easy' ? 7 : 10);
    this.pointsValue = zDef ? zDef.points : 100;
    this.radius = 0.52 * (zDef ? zDef.scale : 1);
    this.height = 1.9 * (zDef ? zDef.scale : 1);

    this.pos = new THREE.Vector3();
    this.yaw = 0;
    this.alive = true;
    this.respawnTimer = 0;
    this.ragdollTimer = 0;
    this.fireCooldown = 0.4 + Math.random() * 0.5;
    this.attackCooldown = 0;
    this.burnTimer = 0;
    this.burnTick = 0;
    this.flashTimer = 0;
    this.stunTimer = 0;
    this.walkPhase = Math.random() * 6.28;
    this.waypointIdx = -1;
    this.stuckTimer = 0;
    this.lastPos = new THREE.Vector3();
    this.strafeDir = Math.random() < 0.5 ? -1 : 1;
    this.strafeTimer = 1.2 + Math.random() * 1.5;

    this.kills = 0;
    this.deaths = 0;
    this.carryingFlag = null;
    this.isBot = true;

    const rig = makeHumanoidMesh({
      isZombie: this.isZombie,
      zombieType: this.zombieType,
      team: this.team,
      weaponId: this.weaponId,
      perf: Boolean(opts.perf),
      castShadows: Boolean(opts.castShadows),
      shadowMode: opts.shadowMode || (opts.castShadows ? 'low' : 'off'),
    });
    this.mesh = rig.group;
    this.rig = rig;
    this.mesh.userData.botRef = this;
  }

  setShadowMode(mode) {
    const dynamic = mode === 'low' || mode === 'medium' || mode === 'high';
    if (this.rig.blobShadow) {
      this.rig.blobShadow.visible = mode === 'blob' && this.alive;
    }
    if (this.rig.shadowMeshes) {
      for (const m of this.rig.shadowMeshes) {
        m.castShadow = dynamic;
        m.receiveShadow = false;
      }
    }
  }

  spawnAt(x, y, z) {
    this.pos.set(x, y, z);
    this.lastPos.copy(this.pos);
    this.health = this.maxHealth;
    this.armor = this.isZombie ? 0 : 25;
    this.alive = true;
    this.carryingFlag = null;
    this.ragdollTimer = 0;
    this.burnTimer = 0;
    this.flashTimer = 0;
    this.stunTimer = 0;
    this.mesh.rotation.set(0, this.yaw, 0);
    this.mesh.position.copy(this.pos);
    this.mesh.visible = true;
  }

  takeDamage(amount, armorPen = 0.45) {
    if (!this.alive) return false;
    let rem = amount;
    if (this.armor > 0) {
      const abs = rem * (1 - armorPen * 0.5);
      const lost = Math.min(this.armor, abs);
      this.armor -= lost;
      rem -= lost * 0.8;
    }
    this.health -= rem;
    if (this.health <= 0) {
      this.health = 0;
      this.alive = false;
      this.deaths += 1;
      this.ragdollTimer = 0.75;
      this.respawnTimer = this.isZombie ? 999 : 3.2;
      return true;
    }
    return false;
  }

  setThermalHighlight(enabled, thermalMat) {
    for (const entry of this.rig.thermalMats) {
      entry.mesh.material = enabled ? thermalMat : entry.origMat;
    }
  }

  updateAI(dt, ctx) {
    // Handle death ragdoll animation
    if (!this.alive) {
      if (this.ragdollTimer > 0) {
        this.ragdollTimer = Math.max(0, this.ragdollTimer - dt);
        this.mesh.rotation.x = Math.min(Math.PI / 2, this.mesh.rotation.x + dt * 4.5);
        this.mesh.position.y = Math.max(this.pos.y - 0.1, this.mesh.position.y - dt * 0.4);
      } else if (this.isZombie) {
        this.mesh.visible = false;
      }
      if (!this.isZombie && !ctx.brMode) {
        this.respawnTimer -= dt;
      }
      return;
    }

    // Status effects
    if (this.burnTimer > 0) {
      this.burnTimer -= dt;
      this.burnTick -= dt;
      if (this.burnTick <= 0) {
        this.burnTick = 0.45;
        const died = this.takeDamage(12, 0.9);
        if (died && ctx.onBotKilled) ctx.onBotKilled(this, 'player', false, 'Incendiaria');
        if (!this.alive) return;
      }
    }
    this.flashTimer = Math.max(0, this.flashTimer - dt);
    this.stunTimer = Math.max(0, this.stunTimer - dt);
    this.fireCooldown = Math.max(0, this.fireCooldown - dt);
    this.attackCooldown = Math.max(0, this.attackCooldown - dt);

    const effSpeed = this.speed * (this.stunTimer > 0 ? 0.45 : 1.0);

    // Find best enemy target
    const target = ctx.findTarget(this);
    const distToTarget = target ? Math.hypot(target.pos.x - this.pos.x, target.pos.z - this.pos.z) : Infinity;

    // Can see target? (blocked by walls or smoke clouds!)
    const canSee = target && !this.flashTimer && distToTarget < (this.isZombie ? 90 : 54)
      && ctx.hasLineOfSight(this.pos, target.pos, true);

    // Determine movement goal
    let goalX = null, goalZ = null;
    if (this.isZombie && target) {
      goalX = target.pos.x;
      goalZ = target.pos.z;
    } else if (this.isSupportBot && ctx.player.alive) {
      // Escort player loosely while engaging zombies
      const pd = Math.hypot(ctx.player.pos.x - this.pos.x, ctx.player.pos.z - this.pos.z);
      if (pd > 9) {
        goalX = ctx.player.pos.x + (this.id % 2 === 0 ? 3.5 : -3.5);
        goalZ = ctx.player.pos.z + 2.5;
      } else if (target && distToTarget > 12) {
        goalX = target.pos.x;
        goalZ = target.pos.z;
      }
    } else if (ctx.getModeGoal) {
      const mg = ctx.getModeGoal(this);
      if (mg) {
        goalX = mg.x;
        goalZ = mg.z;
      }
    }

    if (goalX === null && target) {
      goalX = target.pos.x;
      goalZ = target.pos.z;
    }

    // Waypoint steering fallback when line to goal is obstructed or far
    let moveX = 0, moveZ = 0;
    if (goalX !== null && goalZ !== null) {
      const gd = Math.hypot(goalX - this.pos.x, goalZ - this.pos.z);
      let steerX = goalX, steerZ = goalZ;
      const needWaypoints = ctx.mapData.waypoints.length > 0
        && (this.isZombie ? (!canSee && gd > 8) : gd > 14);
      if (needWaypoints) {
        if (this.waypointIdx < 0 || this.stuckTimer > 0.7) {
          this.waypointIdx = pickNearestWaypoint(ctx.mapData.waypoints, this.pos.x, this.pos.z);
          this.stuckTimer = 0;
        }
        const wp = ctx.mapData.waypoints[this.waypointIdx];
        if (wp) {
          const wd = Math.hypot(wp.x - this.pos.x, wp.z - this.pos.z);
          if (wd < 3.4 && wp.neighbors.length > 0) {
            // Choose neighbor closer to goal
            let bestN = wp.neighbors[0];
            let bestScore = Infinity;
            for (const ni of wp.neighbors) {
              const nw = ctx.mapData.waypoints[ni];
              const s = Math.hypot(nw.x - goalX, nw.z - goalZ) + Math.random() * (this.isZombie ? 4 : 8);
              if (s < bestScore) { bestScore = s; bestN = ni; }
            }
            this.waypointIdx = bestN;
          }
          steerX = wp.x;
          steerZ = wp.z;
        }
      }
      const dx = steerX - this.pos.x;
      const dz = steerZ - this.pos.z;
      const dl = Math.hypot(dx, dz) || 1;
      moveX = dx / dl;
      moveZ = dz / dl;
    }

    // Combat engagement
    if (this.isZombie && target && distToTarget < (this.zombieType === 'boss' ? 3.2 : 2.35)) {
      if (this.attackCooldown <= 0) {
        this.attackCooldown = 0.95;
        ctx.applyZombieHit(this, target);
      }
      moveX = 0; moveZ = 0;
    } else if (!this.isZombie && canSee && target && this.flashTimer <= 0) {
      // Strafe while shooting
      this.strafeTimer -= dt;
      if (this.strafeTimer <= 0) {
        this.strafeDir = -this.strafeDir;
        this.strafeTimer = 1.1 + Math.random() * 1.4;
      }
      const toX = target.pos.x - this.pos.x;
      const toZ = target.pos.z - this.pos.z;
      const targetYaw = Math.atan2(-toX, -toZ);
      this.yaw = lerpAngle(this.yaw, targetYaw, dt * 8);

      const perpX = -Math.cos(this.yaw) * this.strafeDir;
      const perpZ = Math.sin(this.yaw) * this.strafeDir;
      if (distToTarget < 16) {
        moveX = perpX * 0.72;
        moveZ = perpZ * 0.72;
      } else {
        moveX = moveX * 0.65 + perpX * 0.45;
        moveZ = moveZ * 0.65 + perpZ * 0.45;
      }

      if (this.fireCooldown <= 0) {
        const diffRate = this.difficulty === 'hard' ? 0.24 : this.difficulty === 'easy' ? 0.62 : 0.4;
        this.fireCooldown = this.isSupportBot ? 0.28 + Math.random() * 0.14 : diffRate + Math.random() * 0.22;
        ctx.botShoot(this, target);
      }
    } else if (Math.hypot(moveX, moveZ) > 0.1) {
      const targetYaw = Math.atan2(-moveX, -moveZ);
      this.yaw = lerpAngle(this.yaw, targetYaw, dt * 6);
    }

    // Apply movement with simple AABB avoidance
    const nextX = this.pos.x + moveX * effSpeed * dt;
    const nextZ = this.pos.z + moveZ * effSpeed * dt;
    const bound = ctx.mapData.halfSize - 1.0;

    if (!collidesWall(ctx.mapData, nextX, this.pos.y, this.pos.z, this.radius)) {
      this.pos.x = Math.max(-bound, Math.min(bound, nextX));
    } else {
      this.stuckTimer += dt;
    }
    if (!collidesWall(ctx.mapData, this.pos.x, this.pos.y, nextZ, this.radius)) {
      this.pos.z = Math.max(-bound, Math.min(bound, nextZ));
    } else {
      this.stuckTimer += dt;
    }

    // If stuck, nudge randomly
    if (this.stuckTimer > 1.2) {
      this.stuckTimer = 0;
      const rx = this.pos.x + (Math.random() - 0.5) * 2.2;
      const rz = this.pos.z + (Math.random() - 0.5) * 2.2;
      if (!collidesWall(ctx.mapData, rx, this.pos.y, rz, this.radius)) {
        this.pos.x = rx;
        this.pos.z = rz;
      }
    }

    // Vertical ramp / ground snap
    const gy = sampleGroundHeight(ctx.mapData, this.pos.x, this.pos.z, this.pos.y);
    this.pos.y += (gy - this.pos.y) * Math.min(1, dt * 12);

    // Animate walk cycle
    const moved = Math.hypot(this.pos.x - this.lastPos.x, this.pos.z - this.lastPos.z);
    this.lastPos.copy(this.pos);
    if (moved > 0.008) {
      this.walkPhase += dt * (this.isZombie ? 7.5 : 10.5);
      this.rig.leftLeg.rotation.x = Math.sin(this.walkPhase) * 0.52;
      this.rig.rightLeg.rotation.x = -Math.sin(this.walkPhase) * 0.52;
    } else {
      this.rig.leftLeg.rotation.x *= 0.85;
      this.rig.rightLeg.rotation.x *= 0.85;
    }

    this.mesh.position.copy(this.pos);
    this.mesh.rotation.set(0, this.yaw, 0);
  }
}

function collidesWall(mapData, x, y, z, r) {
  for (const c of mapData.colliders) {
    if (y + 1.6 <= c.minY + 0.1 || y >= c.maxY - 0.65) continue;
    if (x + r > c.minX && x - r < c.maxX && z + r > c.minZ && z - r < c.maxZ) return true;
  }
  return false;
}

function pickNearestWaypoint(waypoints, x, z) {
  let best = 0, bestD = Infinity;
  for (let i = 0; i < waypoints.length; i++) {
    const d = Math.hypot(waypoints[i].x - x, waypoints[i].z - z);
    if (d < bestD) { bestD = d; best = i; }
  }
  return best;
}

function lerpAngle(a, b, t) {
  let diff = ((b - a + Math.PI) % (Math.PI * 2)) - Math.PI;
  if (diff < -Math.PI) diff += Math.PI * 2;
  return a + diff * Math.min(1, t);
}

export function pickZombieTypeForWave(wave) {
  const r = Math.random();
  if (wave >= 5 && r < 0.08) return 'boss';
  if (wave >= 3 && r < 0.2) return 'brute';
  if (wave >= 2 && r < 0.34) return 'explosive';
  if (r < 0.62 && wave >= 2) return 'runner';
  return 'walker';
}
