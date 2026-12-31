// Sistema de combate: raycast balístico con headshots, perdigones, FMJ, fuego incendiario,
// trazadores, impactos, cuerpo a cuerpo, y física 3D de granadas/molotov/flash/humo/semtex/stim.
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { audio } from '../audio/audioEngine.js';
import { disposeObject3D } from '../utils/dispose3d.js';
import { sampleGroundHeight } from '../maps/mapBuilder.js';

function isEnemyTarget(bot, ownerTeam = 'blue') {
  if (!bot.alive) return false;
  if (bot.isZombie || bot.ffaEnemy) return true;
  return bot.team !== ownerTeam;
}

export class CombatSystem {
  constructor(scene, mapData, fxPool = null) {
    this.scene = scene;
    this.mapData = mapData;
    this.fxPool = fxPool;
    this.tracers = [];
    this.impacts = [];
    this.projectiles = [];
    this.fireZones = [];
    this.smokeZones = [];
    this.particlesEnabled = true;
    this.particleBudget = 64;
    this.particleMult = 1.0;
  }

  setFxPool(pool) {
    this.fxPool = pool;
    if (this.fxPool) {
      this.fxPool.setBudget(this.particlesEnabled, this.particleBudget, this.particleMult);
    }
  }

  setParticleBudget(enabled, budget = 64, mult = 1.0) {
    this.particlesEnabled = Boolean(enabled);
    this.particleBudget = Math.max(0, Math.round(Number(budget) || 0));
    this.particleMult = Math.max(0.25, Math.min(1.0, Number(mult) || 1.0));
    if (this.fxPool) {
      this.fxPool.setBudget(this.particlesEnabled, this.particleBudget, this.particleMult);
    }
  }

  enforceParticleBudget(preferDropImpact = true) {
    const effBudget = this.particlesEnabled ? Math.max(0, Math.round(this.particleBudget * this.particleMult)) : 0;
    const cap = effBudget > 0 ? effBudget : 6;
    while (this.tracers.length + this.impacts.length >= cap) {
      if (preferDropImpact && this.impacts.length > 0) {
        const idx = this.impacts.findIndex((im) => !im.expand);
        if (idx >= 0) {
          const [old] = this.impacts.splice(idx, 1);
          this.scene.remove(old.mesh);
          disposeObject3D(old.mesh);
          continue;
        }
      }
      if (this.tracers.length > 0) {
        const old = this.tracers.shift();
        this.scene.remove(old.mesh);
        disposeObject3D(old.mesh);
      } else if (this.impacts.length > 0) {
        const old = this.impacts.shift();
        this.scene.remove(old.mesh);
        disposeObject3D(old.mesh);
      } else {
        break;
      }
    }
  }

  hasLineOfSight(a, b, checkSmoke = true) {
    const start = new THREE.Vector3(a.x, a.y + 1.45, a.z);
    const end = new THREE.Vector3(b.x, b.y + 1.35, b.z);
    const dir = new THREE.Vector3().subVectors(end, start);
    const maxLen = dir.length();
    if (maxLen < 0.2) return true;
    dir.normalize();

    // Wall check
    for (const c of this.mapData.colliders) {
      const hitT = rayIntersectAABB(start, dir, c);
      if (hitT !== null && hitT > 0 && hitT < maxLen - 0.1) return false;
    }

    // Smoke cloud check
    if (checkSmoke) {
      for (const s of this.smokeZones) {
        if (raySphereDist(start, dir, maxLen, s.pos, s.radius * 0.85)) return false;
      }
    }
    return true;
  }

  spawnTracer(from, to, color = '#fde68a', dur = 0.08, camOffset = null) {
    if (this.fxPool) {
      this.fxPool.spawnTracer(from, to, color, dur, camOffset);
      return;
    }
    const dist = from.distanceTo(to);
    if (dist < 0.5) return;
    this.enforceParticleBudget(true);
    const geo = new THREE.CylinderGeometry(0.018, 0.018, dist, 4);
    geo.rotateX(Math.PI / 2);
    const mat = new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.85 });
    const mesh = new THREE.Mesh(geo, mat);
    mesh.position.copy(from).lerp(to, 0.5);
    mesh.lookAt(to);
    this.scene.add(mesh);
    this.tracers.push({ mesh, life: dur, maxLife: dur });
  }

  spawnImpact(pos, color = '#fbbf24', size = 0.16) {
    if (this.fxPool) {
      if (color === '#ef4444' || color === '#facc15') {
        this.fxPool.spawnEnemyHitFlash(pos, color === '#facc15');
      } else {
        this.fxPool.spawnWallSparks(pos, 5, color);
      }
      return;
    }
    const effBudget = this.particlesEnabled ? Math.round(this.particleBudget * this.particleMult) : 0;
    if (effBudget === 0) return;
    this.enforceParticleBudget(true);
    const mesh = new THREE.Mesh(
      new THREE.BoxGeometry(size, size, size),
      new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.9 })
    );
    mesh.position.copy(pos);
    this.scene.add(mesh);
    this.impacts.push({ mesh, life: 0.22, maxLife: 0.22 });
  }

  fireWeapon({ origin, direction, stats, weaponDef, muzzleWorld, muzzleCamOffset = null, bots, player = null, isAds, moving, crouching = false, onHitBot, onPlayerDamage = null }) {
    const pellets = stats.pellets || 1;
    const baseSpread = (100 - stats.accuracy) * 0.0009;
    const bipodBonus = stats.hasBipod && crouching && !moving ? 0.52 : 1.0;
    const spread = baseSpread
      * (isAds ? 0.22 : 1.0)
      * (moving ? 1.35 : 0.9)
      * (stats.hasLaser ? 0.72 : 1.0)
      * bipodBonus;
    let anyHit = false;
    let anyHeadshot = false;
    let anyKill = false;
    let barrelExploded = false;
    const barrelsHitThisShot = new Set();

    for (let p = 0; p < pellets; p++) {
      const dir = direction.clone();
      dir.x += (Math.random() - 0.5) * spread * 2;
      dir.y += (Math.random() - 0.5) * spread * 2;
      dir.z += (Math.random() - 0.5) * spread * 2;
      dir.normalize();

      // Check closest wall (allow 1 penetrable wood crate if FMJ)
      let wallDist = stats.range;
      let hitPenetrable = false;
      for (const c of this.mapData.colliders) {
        const t = rayIntersectAABB(origin, dir, c);
        if (t !== null && t > 0.15 && t < wallDist) {
          if (c.penetrable && stats.hasFMJ && !hitPenetrable) {
            hitPenetrable = true;
            continue;
          }
          wallDist = t;
        }
      }

      // Check explosive barrels along ray
      let bestBarrel = null;
      let bestT = wallDist;
      const barrels = this.mapData.explosiveBarrels;
      if (barrels && barrels.length > 0) {
        for (const bar of barrels) {
          if (!bar.alive) continue;
          const r = (bar.radius || 0.42) * 1.15;
          const box = {
            minX: bar.pos.x - r, maxX: bar.pos.x + r,
            minY: bar.pos.y, maxY: bar.pos.y + (bar.height || 1.24),
            minZ: bar.pos.z - r, maxZ: bar.pos.z + r,
          };
          const t = rayIntersectAABB(origin, dir, box);
          if (t !== null && t > 0.15 && t < bestT) {
            bestT = t;
            bestBarrel = bar;
          }
        }
      }

      // Check bots along ray
      let bestBot = null;
      let bestHead = false;
      for (const b of bots) {
        if (!isEnemyTarget(b, 'blue')) continue;
        // Cylinder-ish check + head check
        const hit = rayIntersectBot(origin, dir, b, bestT);
        if (hit) {
          bestBot = b;
          bestT = hit.t;
          bestHead = hit.headshot;
          bestBarrel = null;
        }
      }

      const endPoint = origin.clone().addScaledVector(dir, bestT);
      const tStart = muzzleWorld || origin.clone().addScaledVector(dir, 0.7);
      this.spawnTracer(tStart, endPoint, stats.tracerColor || '#fde68a', 0.085, muzzleCamOffset);

      if (bestBot) {
        anyHit = true;
        if (bestHead) anyHeadshot = true;
        // Distance damage dropoff
        const falloff = bestT > stats.range * 0.6
          ? Math.max(0.55, 1 - (bestT - stats.range * 0.6) / (stats.range * 0.9))
          : 1.0;
        const penMult = hitPenetrable ? 0.75 : 1.0;
        const dmg = Math.round(stats.damage * (bestHead ? stats.headshotMult : 1.0) * falloff * penMult);
        if (stats.isIncendiary) {
          bestBot.burnTimer = 3.2;
          bestBot.burnTick = 0.25;
        }
        const killed = onHitBot(bestBot, dmg, bestHead, weaponDef.name);
        if (killed) anyKill = true;
        this.spawnImpact(endPoint, bestHead ? '#facc15' : '#ef4444', bestHead ? 0.22 : 0.16);
      } else if (bestBarrel) {
        anyHit = true;
        this.spawnImpact(endPoint, '#f97316', 0.18);
        if (!barrelsHitThisShot.has(bestBarrel.id)) {
          barrelsHitThisShot.add(bestBarrel.id);
          const boom = this.damageBarrel(bestBarrel, 1, { bots, player, onHitBot, onPlayerDamage });
          if (boom) {
            barrelExploded = true;
            anyKill = anyKill || boom.killedAny;
          }
        }
      } else if (bestT < stats.range) {
        this.spawnImpact(endPoint, '#cbd5e1', 0.13);
      }
    }

    if (anyHit) {
      audio.playHitmarker(anyHeadshot, anyKill);
    }
    return { anyHit, anyHeadshot, anyKill, barrelExploded };
  }

  meleeAttack({ origin, direction, meleeDef, bots, onHitBot }) {
    audio.playMelee();
    const reach = meleeDef.stats.range || 3.1;
    let best = null;
    let bestD = reach;
    for (const b of bots) {
      if (!isEnemyTarget(b, 'blue')) continue;
      const to = new THREE.Vector3(b.pos.x - origin.x, (b.pos.y + 1.1) - origin.y, b.pos.z - origin.z);
      const d = to.length();
      if (d <= bestD && to.normalize().dot(direction) > 0.45) {
        best = b;
        bestD = d;
      }
    }
    if (best) {
      const killed = onHitBot(best, meleeDef.stats.damage, false, meleeDef.name);
      audio.playHitmarker(false, killed);
      this.spawnImpact(best.pos.clone().add(new THREE.Vector3(0, 1.2, 0)), '#ef4444', 0.26);
      return true;
    }
    return false;
  }

  throwEquipment(eqDef, origin, direction, ownerTeam = 'blue') {
    if (eqDef.id === 'stim') {
      audio.playStim();
      return { instantHeal: eqDef.heal || 65, boostDuration: eqDef.boostDuration || 4 };
    }

    const speed = eqDef.id === 'throwing_knife' ? 32 : 20;
    const geo = eqDef.id === 'throwing_knife'
      ? new THREE.BoxGeometry(0.06, 0.08, 0.42)
      : new THREE.SphereGeometry(0.16, 8, 8);
    const mat = new THREE.MeshBasicMaterial({ color: eqDef.color || '#f59e0b' });
    const mesh = new THREE.Mesh(geo, mat);
    mesh.position.copy(origin).addScaledVector(direction, 0.7);
    this.scene.add(mesh);

    const vel = direction.clone().multiplyScalar(speed);
    vel.y += eqDef.id === 'throwing_knife' ? 1.5 : 4.2;

    this.projectiles.push({
      eqDef,
      mesh,
      pos: mesh.position.clone(),
      vel,
      ownerTeam,
      fuse: eqDef.fuse ?? 1.8,
      stuck: false,
      age: 0,
    });
    return { thrown: true };
  }

  createFireZone(pos, radius, duration, ownerTeam = 'blue') {
    const groundY = sampleGroundHeight(this.mapData, pos.x, pos.z, pos.y);
    const zonePos = new THREE.Vector3(pos.x, groundY, pos.z);
    const isPerf = Boolean(this.fxPool?.perf);

    const group = new THREE.Group();
    group.position.copy(zonePos);
    group.userData = { isLayeredMolotov: true, uTime: 0 };

    // 1) Ground-hugging scorched ember glow disc
    const groundGeo = new THREE.CircleGeometry(radius * 1.04, 24);
    groundGeo.rotateX(-Math.PI / 2);
    const groundMat = new THREE.ShaderMaterial({
      uniforms: {
        uTime: { value: 0 },
        uFade: { value: 1.0 },
      },
      vertexShader: `
        varying vec2 vUv;
        void main() {
          vUv = uv * 2.0 - 1.0;
          gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
        }
      `,
      fragmentShader: `
        uniform float uTime;
        uniform float uFade;
        varying vec2 vUv;
        float hash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453123); }
        float noise(vec2 p) {
          vec2 i = floor(p);
          vec2 f = fract(p);
          f = f * f * (3.0 - 2.0 * f);
          return mix(
            mix(hash(i), hash(i + vec2(1.0, 0.0)), f.x),
            mix(hash(i + vec2(0.0, 1.0)), hash(i + vec2(1.0, 1.0)), f.x),
            f.y
          );
        }
        void main() {
          float r = length(vUv);
          if (r > 1.0) discard;
          float n = noise(vUv * 4.5 + vec2(uTime * 0.4, -uTime * 0.5)) * 0.65
                  + noise(vUv * 9.5 - vec2(uTime * 0.7, uTime * 0.35)) * 0.35;
          float edge = smoothstep(1.0, 0.38, r + (n - 0.5) * 0.22);
          float core = smoothstep(0.75, 0.0, r) * (0.65 + n * 0.55);
          float cracks = smoothstep(0.56, 0.85, n) * smoothstep(0.95, 0.2, r);
          vec3 charCol = vec3(0.08, 0.04, 0.02);
          vec3 emberCol = vec3(0.95, 0.32, 0.04);
          vec3 hotCol = vec3(1.0, 0.82, 0.24);
          vec3 col = mix(charCol, emberCol, clamp(core * 0.85 + cracks * 0.9, 0.0, 1.0));
          col = mix(col, hotCol, clamp(cracks * 0.7 + pow(max(0.0, core), 2.2) * 0.5, 0.0, 1.0));
          gl_FragColor = vec4(col, edge * 0.84 * uFade);
        }
      `,
      transparent: true,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -1,
    });
    const groundMesh = new THREE.Mesh(groundGeo, groundMat);
    groundMesh.position.y = 0.035;
    group.add(groundMesh);

    // 2) Merged turbulent flame tongues (filtered against nearby AABB colliders so flames never pierce walls)
    const isInsideWall = (wx, wz) => {
      const checkY = groundY + 0.55;
      for (const c of this.mapData.colliders || []) {
        if (checkY > c.minY + 0.05 && checkY < c.maxY - 0.05
          && wx > c.minX + 0.05 && wx < c.maxX - 0.05
          && wz > c.minZ + 0.05 && wz < c.maxZ - 0.05) {
          return true;
        }
      }
      return false;
    };
    const flameCount = isPerf ? 10 : 18;
    const tongueGeos = [];
    for (let i = 0; i < flameCount; i++) {
      const ringT = i / flameCount;
      const ang = i * 2.39996 + Math.random() * 0.25;
      const dist = Math.pow(ringT, 0.65) * radius * 0.78;
      const lx = Math.cos(ang) * dist;
      const lz = Math.sin(ang) * dist;
      if (isInsideWall(zonePos.x + lx, zonePos.z + lz)) continue;
      const h = (1.15 + (1 - ringT * 0.45) * 1.15) * (0.85 + Math.random() * 0.35);
      const w = (0.78 + Math.random() * 0.42);
      const quadA = new THREE.PlaneGeometry(w, h, 1, 3);
      quadA.translate(0, h * 0.5, 0);
      quadA.rotateY(ang);
      quadA.translate(lx, 0.02, lz);
      const quadB = new THREE.PlaneGeometry(w, h, 1, 3);
      quadB.translate(0, h * 0.5, 0);
      quadB.rotateY(ang + Math.PI * 0.5);
      quadB.translate(lx, 0.02, lz);
      tongueGeos.push(quadA.index ? quadA.toNonIndexed() : quadA);
      tongueGeos.push(quadB.index ? quadB.toNonIndexed() : quadB);
      quadA.dispose();
      quadB.dispose();
    }
    if (tongueGeos.length === 0) {
      const q = new THREE.PlaneGeometry(radius * 1.1, 1.4, 1, 3);
      q.translate(0, 0.7, 0);
      tongueGeos.push(q.index ? q.toNonIndexed() : q);
      q.dispose();
    }
    const flameGeo = mergeGeometries(tongueGeos, false);
    tongueGeos.forEach((g) => g.dispose());

    const flameMat = new THREE.ShaderMaterial({
      uniforms: {
        uTime: { value: 0 },
        uFade: { value: 1.0 },
      },
      vertexShader: `
        uniform float uTime;
        varying vec2 vUv;
        varying float vSeed;
        void main() {
          vUv = uv;
          vSeed = position.x * 1.73 + position.z * 2.19;
          vec3 p = position;
          float sway = pow(clamp(uv.y, 0.0, 1.0), 1.6);
          p.x += sin(uTime * 6.5 + vSeed + uv.y * 4.0) * 0.16 * sway;
          p.z += cos(uTime * 5.8 + vSeed * 1.3 + uv.y * 3.5) * 0.14 * sway;
          gl_Position = projectionMatrix * modelViewMatrix * vec4(p, 1.0);
        }
      `,
      fragmentShader: `
        uniform float uTime;
        uniform float uFade;
        varying vec2 vUv;
        varying float vSeed;
        float hash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453123); }
        float noise(vec2 p) {
          vec2 i = floor(p);
          vec2 f = fract(p);
          f = f * f * (3.0 - 2.0 * f);
          return mix(
            mix(hash(i), hash(i + vec2(1.0, 0.0)), f.x),
            mix(hash(i + vec2(0.0, 1.0)), hash(i + vec2(1.0, 1.0)), f.x),
            f.y
          );
        }
        void main() {
          float xDist = abs(vUv.x - 0.5) * 2.0;
          float n = noise(vec2(vUv.x * 3.4 + vSeed, vUv.y * 4.2 - uTime * 3.8)) * 0.65
                  + noise(vec2(vUv.x * 7.2 - vSeed, vUv.y * 8.5 - uTime * 6.2)) * 0.35;
          float shape = (1.0 - smoothstep(0.05, 0.96, xDist + vUv.y * 0.55)) * smoothstep(0.0, 0.16, vUv.y);
          float flame = smoothstep(0.24, 0.72, shape + (n - 0.42) * 0.78) * (1.0 - smoothstep(0.76, 1.0, vUv.y));
          if (flame < 0.04) discard;
          // Blackbody thermal gradient: white-yellow base -> vivid orange -> crimson tip
          vec3 col = mix(vec3(0.95, 0.16, 0.03), vec3(1.0, 0.56, 0.08), clamp(flame * 1.15 - vUv.y * 0.25, 0.0, 1.0));
          col = mix(col, vec3(1.0, 0.95, 0.62), clamp((1.0 - vUv.y * 1.35) * flame * 0.95, 0.0, 1.0));
          gl_FragColor = vec4(col, flame * 0.78 * uFade);
        }
      `,
      transparent: true,
      depthWrite: false,
      side: THREE.DoubleSide,
      blending: THREE.AdditiveBlending,
    });
    const flameMesh = new THREE.Mesh(flameGeo, flameMat);
    group.add(flameMesh);

    this.scene.add(group);
    this.fireZones.push({
      mesh: group,
      mats: [groundMat, flameMat],
      pos: zonePos,
      radius,
      life: duration,
      age: 0,
      tick: 0.2,
      emitTick: 0.02,
      ownerTeam,
    });
    audio.playMolotov();
  }

  createSmokeZone(pos, radius, duration) {
    const g = new THREE.Group();
    const mat = new THREE.MeshBasicMaterial({ color: '#cbd5e1', transparent: true, opacity: 0.78, depthWrite: false });
    for (let i = 0; i < 6; i++) {
      const s = new THREE.Mesh(new THREE.SphereGeometry(radius * (0.48 + (i % 2) * 0.16), 8, 8), mat);
      const ang = (i / 6) * Math.PI * 2;
      s.position.set(Math.cos(ang) * radius * 0.32, 1.8 + (i % 3) * 0.9, Math.sin(ang) * radius * 0.32);
      g.add(s);
    }
    g.position.copy(pos);
    this.scene.add(g);
    this.smokeZones.push({ mesh: g, pos: pos.clone(), radius, life: duration });
  }

  spawnExplosionFx(pos, radius, color = '#f97316') {
    if (this.fxPool) {
      this.fxPool.spawnExplosion(pos, radius, color);
      audio.playExplosion();
      return;
    }
    const mesh = new THREE.Mesh(
      new THREE.SphereGeometry(radius * 0.65, 12, 10),
      new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.82 })
    );
    mesh.position.copy(pos);
    this.scene.add(mesh);
    this.impacts.push({ mesh, life: 0.35, maxLife: 0.35, expand: true });
    audio.playExplosion();
  }

  update(dt, { bots, player, camera = null, cameraPos = null, onHitBot, onPlayerDamage }) {
    if (this.fxPool) {
      this.fxPool.update(dt, camera || cameraPos);
    }
    // Update tracers (fallback path)
    for (let i = this.tracers.length - 1; i >= 0; i--) {
      const t = this.tracers[i];
      t.life -= dt;
      if (t.life <= 0) {
        this.scene.remove(t.mesh);
        disposeObject3D(t.mesh);
        this.tracers.splice(i, 1);
      } else {
        t.mesh.material.opacity = (t.life / t.maxLife) * 0.85;
      }
    }

    // Update impact flashes
    for (let i = this.impacts.length - 1; i >= 0; i--) {
      const im = this.impacts[i];
      im.life -= dt;
      if (im.life <= 0) {
        this.scene.remove(im.mesh);
        disposeObject3D(im.mesh);
        this.impacts.splice(i, 1);
      } else {
        const ratio = im.life / im.maxLife;
        im.mesh.material.opacity = ratio * 0.85;
        if (im.expand) im.mesh.scale.setScalar(1 + (1 - ratio) * 1.4);
      }
    }

    // Update thrown projectiles
    for (let i = this.projectiles.length - 1; i >= 0; i--) {
      const p = this.projectiles[i];
      p.age += dt;
      p.fuse -= dt;

      if (!p.stuck) {
        p.vel.y -= 20 * dt;
        const prev = p.pos.clone();
        p.pos.addScaledVector(p.vel, dt);
        if (p.eqDef.id === 'throwing_knife') {
          p.mesh.lookAt(p.pos.clone().add(p.vel));
        }

        // Check direct bot hit for throwing knife or semtex
        for (const b of bots) {
          if (!isEnemyTarget(b, p.ownerTeam)) continue;
          const d = Math.hypot(p.pos.x - b.pos.x, p.pos.z - b.pos.z);
          if (d < b.radius + 0.35 && p.pos.y >= b.pos.y && p.pos.y <= b.pos.y + b.height) {
            if (p.eqDef.id === 'throwing_knife') {
              const killed = onHitBot(b, p.eqDef.damage, true, p.eqDef.name);
              audio.playHitmarker(true, killed);
              p.fuse = -1;
              break;
            } else if (p.eqDef.id === 'semtex') {
              p.stuck = true;
              p.stuckBot = b;
              p.vel.set(0, 0, 0);
              break;
            }
          }
        }

        // Floor / wall bounce
        if (p.pos.y <= 0.16) {
          p.pos.y = 0.16;
          if (p.eqDef.id === 'molotov' || p.eqDef.id === 'throwing_knife') {
            p.fuse = -1;
          } else if (p.eqDef.id === 'semtex') {
            p.stuck = true;
            p.vel.set(0, 0, 0);
          } else {
            p.vel.y *= -0.45;
            p.vel.x *= 0.65;
            p.vel.z *= 0.65;
          }
        } else {
          for (const c of this.mapData.colliders) {
            if (p.pos.x > c.minX && p.pos.x < c.maxX && p.pos.z > c.minZ && p.pos.z < c.maxZ && p.pos.y > c.minY && p.pos.y < c.maxY) {
              if (p.eqDef.id === 'molotov' || p.eqDef.id === 'throwing_knife') {
                p.fuse = -1;
              } else if (p.eqDef.id === 'semtex') {
                p.stuck = true;
                p.vel.set(0, 0, 0);
              } else {
                p.pos.copy(prev);
                p.vel.x *= -0.4;
                p.vel.z *= -0.4;
              }
              break;
            }
          }
        }
        p.mesh.position.copy(p.pos);
      } else if (p.stuckBot && p.stuckBot.alive) {
        p.pos.set(p.stuckBot.pos.x, p.stuckBot.pos.y + 1.15, p.stuckBot.pos.z);
        p.mesh.position.copy(p.pos);
      }

      if (p.fuse <= 0 || p.age > 6) {
        this.detonateProjectile(p, { bots, player, onHitBot, onPlayerDamage });
        this.scene.remove(p.mesh);
        disposeObject3D(p.mesh);
        this.projectiles.splice(i, 1);
      }
    }

    // Update layered Molotov fire zones
    for (let i = this.fireZones.length - 1; i >= 0; i--) {
      const f = this.fireZones[i];
      f.life -= dt;
      f.age = (f.age || 0) + dt;
      f.tick -= dt;
      f.emitTick = (f.emitTick ?? 0.09) - dt;
      const fade = Math.max(0, Math.min(1.0, f.life / 1.1));
      if (Array.isArray(f.mats)) {
        for (const m of f.mats) {
          if (m?.uniforms?.uTime) m.uniforms.uTime.value = f.age;
          if (m?.uniforms?.uFade) m.uniforms.uFade.value = fade;
        }
      }
      if (f.emitTick <= 0 && f.life > 0.25) {
        f.emitTick = 0.09;
        this.fxPool?.emitFireZoneParticles?.(f.pos, f.radius);
      }
      if (f.tick <= 0) {
        f.tick = 0.45;
        for (const b of bots) {
          if (!isEnemyTarget(b, f.ownerTeam || 'blue')) continue;
          if (Math.hypot(b.pos.x - f.pos.x, b.pos.z - f.pos.z) <= f.radius) {
            b.burnTimer = 2.0;
            b.burnTick = 0.4;
            onHitBot(b, 20, false, 'Incendiaria');
          }
        }
      }
      if (f.life <= 0) {
        this.scene.remove(f.mesh);
        disposeObject3D(f.mesh);
        this.fireZones.splice(i, 1);
      }
    }

    // Update Smoke zones
    for (let i = this.smokeZones.length - 1; i >= 0; i--) {
      const s = this.smokeZones[i];
      s.life -= dt;
      if (s.life < 1.5) {
        s.mesh.traverse((o) => { if (o.material) o.material.opacity = Math.max(0, (s.life / 1.5) * 0.78); });
      }
      if (s.life <= 0) {
        this.scene.remove(s.mesh);
        disposeObject3D(s.mesh);
        this.smokeZones.splice(i, 1);
      }
    }
  }

  detonateProjectile(p, { bots, player, onHitBot, onPlayerDamage }) {
    const eq = p.eqDef;
    if (eq.id === 'throwing_knife') return;
    if (eq.id === 'molotov') {
      this.createFireZone(p.pos, eq.radius, eq.duration || 6, p.ownerTeam);
      return;
    }
    if (eq.id === 'smoke') {
      this.createSmokeZone(p.pos, eq.radius, eq.duration || 9);
      return;
    }
    if (eq.id === 'flashbang') {
      audio.playFlashbang();
      this.spawnExplosionFx(p.pos, 4.5, '#f8fafc');
      for (const b of bots) {
        if (!isEnemyTarget(b, p.ownerTeam)) continue;
        if (Math.hypot(b.pos.x - p.pos.x, b.pos.z - p.pos.z) <= eq.radius) {
          b.flashTimer = 3.2;
        }
      }
      const pd = player.pos.distanceTo(p.pos);
      if (pd < eq.radius && this.hasLineOfSight(player.pos, p.pos, false)) {
        player.flashIntensity = Math.min(1, (1 - pd / eq.radius) * 0.95);
      }
      return;
    }
    if (eq.id === 'stun') {
      this.spawnExplosionFx(p.pos, 6.0, '#38bdf8');
      for (const b of bots) {
        if (!isEnemyTarget(b, p.ownerTeam)) continue;
        if (Math.hypot(b.pos.x - p.pos.x, b.pos.z - p.pos.z) <= eq.radius) {
          b.stunTimer = 3.5;
          onHitBot(b, eq.damage, false, eq.name);
        }
      }
      return;
    }

    // Explosive (F1 Frag, Semtex)
    this.spawnExplosionFx(p.pos, eq.radius, eq.id === 'semtex' ? '#facc15' : '#f97316');
    for (const b of bots) {
      if (!isEnemyTarget(b, p.ownerTeam)) continue;
      const d = Math.hypot(b.pos.x - p.pos.x, b.pos.z - p.pos.z);
      if (d <= eq.radius) {
        const dmg = Math.round(eq.damage * (1 - d / (eq.radius * 1.15)));
        onHitBot(b, Math.max(15, dmg), false, eq.name);
      }
    }
    // Chain-detonate nearby explosive barrels
    if (this.mapData.explosiveBarrels) {
      for (const bar of this.mapData.explosiveBarrels) {
        if (!bar.alive) continue;
        if (Math.hypot(bar.pos.x - p.pos.x, bar.pos.z - p.pos.z) <= eq.radius + 1.2) {
          this.detonateBarrel(bar, { bots, player, onHitBot, onPlayerDamage });
        }
      }
    }
    // Mild self-damage if standing right on grenade
    const pd = player.pos.distanceTo(p.pos);
    if (pd < eq.radius * 0.65 && onPlayerDamage) {
      onPlayerDamage(Math.round(eq.damage * 0.25 * (1 - pd / eq.radius)), p.pos);
    }
  }

  damageBarrel(barrel, hits = 1, ctx = {}) {
    if (!barrel || !barrel.alive) return null;
    barrel.hits = Math.min(barrel.maxHits || 3, (barrel.hits || 0) + hits);
    const bodyInst = this.mapData.explosiveBarrelBodyInst;
    if (barrel.hits < (barrel.maxHits || 3)) {
      if (bodyInst && typeof bodyInst.setColorAt === 'function') {
        const col = new THREE.Color(barrel.hits === 1 ? '#f97316' : '#facc15');
        bodyInst.setColorAt(barrel.index, col);
        if (bodyInst.instanceColor) bodyInst.instanceColor.needsUpdate = true;
      }
      return null;
    }
    return this.detonateBarrel(barrel, ctx);
  }

  detonateBarrel(barrel, { bots = [], player = null, onHitBot = null, onPlayerDamage = null } = {}) {
    if (!barrel || !barrel.alive) return null;
    barrel.alive = false;
    const hideMat = new THREE.Matrix4().makeScale(0, 0, 0);
    const bodyInst = this.mapData.explosiveBarrelBodyInst;
    const bandInst = this.mapData.explosiveBarrelBandInst;
    if (bodyInst) {
      bodyInst.setMatrixAt(barrel.index, hideMat);
      bodyInst.instanceMatrix.needsUpdate = true;
    }
    if (bandInst) {
      bandInst.setMatrixAt(barrel.index, hideMat);
      bandInst.instanceMatrix.needsUpdate = true;
    }
    const boomPos = new THREE.Vector3(barrel.pos.x, barrel.pos.y + 0.65, barrel.pos.z);
    const radius = 6.8;
    this.spawnExplosionFx(boomPos, radius, '#ef4444');
    let killedAny = false;
    if (onHitBot) {
      for (const b of bots) {
        if (!b.alive) continue;
        const d = Math.hypot(b.pos.x - barrel.pos.x, b.pos.z - barrel.pos.z);
        if (d <= radius) {
          const dmg = Math.max(25, Math.round(145 * (1 - d / (radius * 1.15))));
          if (onHitBot(b, dmg, false, 'Barril Explosivo')) killedAny = true;
        }
      }
    }
    if (player && onPlayerDamage) {
      const pd = player.pos.distanceTo(boomPos);
      if (pd < radius * 0.72) {
        onPlayerDamage(Math.round(55 * (1 - pd / (radius * 0.85))), boomPos);
      }
    }
    // Chain reaction
    if (this.mapData.explosiveBarrels) {
      for (const other of this.mapData.explosiveBarrels) {
        if (!other.alive || other.id === barrel.id) continue;
        if (Math.hypot(other.pos.x - barrel.pos.x, other.pos.z - barrel.pos.z) <= 5.5) {
          const sub = this.detonateBarrel(other, { bots, player, onHitBot, onPlayerDamage });
          if (sub && sub.killedAny) killedAny = true;
        }
      }
    }
    return { exploded: true, killedAny };
  }

  clearAll() {
    if (this.fxPool) this.fxPool.clear();
    for (const list of [this.tracers, this.impacts, this.projectiles, this.fireZones, this.smokeZones]) {
      for (const it of list) {
        if (it.mesh) {
          this.scene.remove(it.mesh);
          disposeObject3D(it.mesh);
        }
      }
      list.length = 0;
    }
  }
}

function rayIntersectAABB(origin, dir, c) {
  let tmin = -Infinity;
  let tmax = Infinity;
  const axes = [['x', 'minX', 'maxX'], ['y', 'minY', 'maxY'], ['z', 'minZ', 'maxZ']];
  for (const [a, mn, mx] of axes) {
    if (Math.abs(dir[a]) < 1e-6) {
      if (origin[a] < c[mn] || origin[a] > c[mx]) return null;
    } else {
      let t1 = (c[mn] - origin[a]) / dir[a];
      let t2 = (c[mx] - origin[a]) / dir[a];
      if (t1 > t2) { const tmp = t1; t1 = t2; t2 = tmp; }
      tmin = Math.max(tmin, t1);
      tmax = Math.min(tmax, t2);
      if (tmin > tmax) return null;
    }
  }
  return tmin >= 0 ? tmin : tmax >= 0 ? tmax : null;
}

function rayIntersectBot(origin, dir, bot, maxT) {
  const r = bot.radius * 1.12;
  const c = {
    minX: bot.pos.x - r, maxX: bot.pos.x + r,
    minY: bot.pos.y, maxY: bot.pos.y + bot.height * 1.05,
    minZ: bot.pos.z - r, maxZ: bot.pos.z + r,
  };
  const t = rayIntersectAABB(origin, dir, c);
  if (t === null || t > maxT) return null;
  const hy = origin.y + dir.y * t;
  const headshot = hy >= bot.pos.y + bot.height * 0.78;
  return { t, headshot };
}

function raySphereDist(origin, dir, maxLen, center, radius) {
  const oc = new THREE.Vector3().subVectors(center, origin);
  const proj = oc.dot(dir);
  if (proj < 0 || proj > maxLen) return false;
  const closest = origin.clone().addScaledVector(dir, proj);
  return closest.distanceTo(center) <= radius;
}
