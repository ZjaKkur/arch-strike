// Gestor de los 7 modos de juego + 3 Rachas de bajas (UAV, Dron Mortero, AC-130)
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { audio } from '../audio/audioEngine.js';
import { WEAPON_CATALOG } from '../weapons/weaponCatalog.js';
import { disposeObject3D } from '../utils/dispose3d.js';

const _lootMat4 = new THREE.Matrix4();
const _lootPos = new THREE.Vector3();
const _lootQuat = new THREE.Quaternion();
const _lootEuler = new THREE.Euler();
const _lootScale = new THREE.Vector3();
const _lootColor = new THREE.Color();

function mkGeo(rawGeo, x = 0, y = 0, z = 0, rx = 0, ry = 0, rz = 0) {
  const g = rawGeo.index ? rawGeo.toNonIndexed() : rawGeo.clone();
  rawGeo.dispose();
  const m = new THREE.Matrix4().compose(
    new THREE.Vector3(x, y, z),
    new THREE.Quaternion().setFromEuler(new THREE.Euler(rx, ry, rz)),
    new THREE.Vector3(1, 1, 1)
  );
  g.applyMatrix4(m);
  if (!g.attributes.normal) g.computeVertexNormals();
  if (!g.attributes.uv) {
    g.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(g.attributes.position.count * 2), 2));
  }
  for (const attr of Object.keys(g.attributes)) {
    if (attr !== 'position' && attr !== 'normal' && attr !== 'uv') g.deleteAttribute(attr);
  }
  return g;
}

function mergeBucket(geos) {
  if (!geos.length) return null;
  const merged = mergeGeometries(geos, false);
  for (const g of geos) g.dispose();
  return merged;
}

function makeModePbrMat(color, opts = {}, perf = false) {
  if (perf) {
    return new THREE.MeshLambertMaterial({
      color,
      emissive: opts.emissive || '#000000',
      emissiveIntensity: opts.emissiveIntensity || 0,
    });
  }
  return new THREE.MeshStandardMaterial({
    color,
    roughness: opts.roughness ?? 0.56,
    metalness: opts.metalness ?? 0.35,
    emissive: opts.emissive || '#000000',
    emissiveIntensity: opts.emissiveIntensity || 0,
  });
}

function createDomRingMat(colorHex) {
  return new THREE.ShaderMaterial({
    uniforms: {
      uTime: { value: 0 },
      uColor: { value: new THREE.Color(colorHex) },
      uProgress: { value: 0 },
    },
    vertexShader: `
      varying vec2 vUv;
      void main() {
        vUv = uv;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: `
      uniform float uTime;
      uniform vec3 uColor;
      uniform float uProgress;
      varying vec2 vUv;
      void main() {
        vec2 p = vUv - vec2(0.5);
        float r = length(p) * 2.0;
        float ang = atan(p.y, p.x);
        float outer = smoothstep(0.99, 0.94, r) * smoothstep(0.84, 0.89, r);
        float dashes = step(0.15, fract((ang + uTime * 0.45) / 0.523598));
        float inner = smoothstep(0.82, 0.78, r) * smoothstep(0.68, 0.72, r) * 0.42;
        float sweep = smoothstep(0.0, 0.05, abs(uProgress) - ((ang + 3.1415926) / 6.2831852));
        float fill = smoothstep(0.76, 0.0, r) * (0.07 + 0.14 * abs(uProgress));
        float alpha = clamp(outer * (0.52 + 0.48 * dashes) + inner * (0.5 + 0.5 * sweep) + fill, 0.0, 0.9);
        gl_FragColor = vec4(uColor, alpha);
      }
    `,
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
  });
}

function createDomBeamMat(colorHex) {
  return new THREE.ShaderMaterial({
    uniforms: {
      uTime: { value: 0 },
      uColor: { value: new THREE.Color(colorHex) },
    },
    vertexShader: `
      varying vec2 vUv;
      void main() {
        vUv = uv;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: `
      uniform float uTime;
      uniform vec3 uColor;
      varying vec2 vUv;
      void main() {
        float fade = pow(1.0 - vUv.y, 1.55);
        float pulse = 0.75 + 0.25 * sin(uTime * 3.0 - vUv.y * 8.0);
        gl_FragColor = vec4(uColor, fade * pulse * 0.48);
      }
    `,
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
    blending: THREE.AdditiveBlending,
  });
}

function createFlagClothMat(mainColor, accentColor) {
  return new THREE.ShaderMaterial({
    uniforms: {
      uTime: { value: 0 },
      uColor: { value: new THREE.Color(mainColor) },
      uAccent: { value: new THREE.Color(accentColor) },
    },
    vertexShader: `
      uniform float uTime;
      varying vec2 vUv;
      varying float vShade;
      void main() {
        vUv = uv;
        vec3 p = position;
        float pin = smoothstep(0.0, 1.0, uv.x);
        float wave = sin(uv.x * 7.5 - uTime * 5.2 + uv.y * 1.4) * 0.16 * pin
                   + sin(uv.x * 13.0 - uTime * 8.0) * 0.04 * pin;
        p.z += wave;
        p.y += cos(uv.x * 5.5 - uTime * 4.2) * 0.03 * pin;
        vShade = 0.78 + 0.22 * cos(uv.x * 7.5 - uTime * 5.2);
        gl_Position = projectionMatrix * modelViewMatrix * vec4(p, 1.0);
      }
    `,
    fragmentShader: `
      uniform vec3 uColor;
      uniform vec3 uAccent;
      varying vec2 vUv;
      varying float vShade;
      void main() {
        float stripe = step(0.42, vUv.y) * step(vUv.y, 0.58);
        float border = max(step(vUv.y, 0.08), step(0.92, vUv.y));
        float emblem = step(length(vec2((vUv.x - 0.36) * 1.35, vUv.y - 0.5)), 0.18);
        vec3 col = mix(uColor, uAccent, clamp(stripe * 0.75 + border * 0.85 + emblem, 0.0, 1.0));
        gl_FragColor = vec4(col * vShade, 1.0);
      }
    `,
    side: THREE.DoubleSide,
  });
}

function createStormBarrierMat() {
  return new THREE.ShaderMaterial({
    uniforms: {
      uTime: { value: 0 },
      uColor: { value: new THREE.Color('#22c55e') },
      uAccent: { value: new THREE.Color('#22d3ee') },
    },
    vertexShader: `
      varying vec2 vUv;
      void main() {
        vUv = uv;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: `
      uniform float uTime;
      uniform vec3 uColor;
      uniform vec3 uAccent;
      varying vec2 vUv;
      void main() {
        float gridX = abs(fract(vUv.x * 42.0 + uTime * 0.12) - 0.5);
        float gridY = abs(fract(vUv.y * 14.0 - uTime * 0.22) - 0.5);
        float diag = abs(fract((vUv.x * 28.0 + vUv.y * 12.0) - uTime * 0.35) - 0.5);
        float lattice = smoothstep(0.46, 0.50, max(gridX, gridY)) + smoothstep(0.45, 0.50, diag) * 0.55;
        float baseGlow = smoothstep(0.24, 0.0, vUv.y) * 0.65;
        float topFade = smoothstep(1.0, 0.42, vUv.y);
        float pulse = 0.82 + 0.18 * sin(uTime * 2.4 + vUv.x * 18.0);
        vec3 col = mix(uColor, uAccent, clamp(lattice * 0.6 + baseGlow, 0.0, 1.0));
        float alpha = clamp((0.18 + lattice * 0.28 + baseGlow) * topFade * pulse, 0.0, 0.68);
        gl_FragColor = vec4(col, alpha);
      }
    `,
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
  });
}

function buildZombieStationVisual(st, color, perf, castShadows) {
  const g = new THREE.Group();
  g.position.set(st.x, st.y, st.z);

  const bodyGeos = [];
  const glowGeos = [];
  let bodyColor = '#27303c';
  let core = null;

  if (st.type === 'mystery') {
    bodyColor = '#4a321f';
    // Reinforced mystery chest body + corner iron brackets + hinged lid
    bodyGeos.push(mkGeo(new THREE.BoxGeometry(2.1, 0.88, 1.1), 0, 0.44, 0));
    bodyGeos.push(mkGeo(new THREE.BoxGeometry(2.2, 0.16, 1.2), 0, 0.96, 0));
    for (const sx of [-1.02, 1.02]) {
      for (const sz of [-0.52, 0.52]) {
        bodyGeos.push(mkGeo(new THREE.BoxGeometry(0.14, 1.08, 0.14), sx, 0.54, sz));
      }
    }
    glowGeos.push(mkGeo(new THREE.BoxGeometry(1.75, 0.09, 0.08), 0, 0.78, 0.58));
    glowGeos.push(mkGeo(new THREE.BoxGeometry(1.75, 0.09, 0.08), 0, 0.78, -0.58));
    glowGeos.push(mkGeo(new THREE.BoxGeometry(0.32, 0.32, 0.12), 0, 0.58, 0.60));
    core = new THREE.Mesh(
      new THREE.OctahedronGeometry(0.24, 0),
      new THREE.MeshBasicMaterial({ color: '#fde047', transparent: true, opacity: 0.9 })
    );
    core.position.set(0, 1.52, 0);
  } else if (st.type === 'pap') {
    bodyColor = '#262b38';
    // Pack-a-Punch futuristic upgrade tower with stepped base, side coils, arched canopy
    bodyGeos.push(mkGeo(new THREE.BoxGeometry(1.9, 0.35, 1.45), 0, 0.175, 0));
    bodyGeos.push(mkGeo(new THREE.BoxGeometry(1.55, 1.65, 1.12), 0, 1.15, 0));
    bodyGeos.push(mkGeo(new THREE.BoxGeometry(1.95, 0.38, 1.38), 0, 2.12, 0));
    bodyGeos.push(mkGeo(new THREE.CylinderGeometry(0.18, 0.22, 1.45, 8), -0.92, 1.15, 0));
    bodyGeos.push(mkGeo(new THREE.CylinderGeometry(0.18, 0.22, 1.45, 8), 0.92, 1.15, 0));
    glowGeos.push(mkGeo(new THREE.BoxGeometry(1.12, 0.72, 0.10), 0, 1.28, 0.58));
    glowGeos.push(mkGeo(new THREE.BoxGeometry(1.48, 0.22, 0.10), 0, 2.12, 0.71));
    glowGeos.push(mkGeo(new THREE.BoxGeometry(1.48, 0.22, 0.10), 0, 2.12, -0.71));
    core = new THREE.Mesh(
      new THREE.TorusGeometry(0.28, 0.06, 8, 16),
      new THREE.MeshBasicMaterial({ color: '#d8b4fe' })
    );
    core.position.set(0, 2.72, 0);
  } else if (st.type === 'ammo') {
    bodyColor = '#334139';
    // Military ammo footlocker with lid ribs and side handles
    bodyGeos.push(mkGeo(new THREE.BoxGeometry(1.65, 0.72, 1.05), 0, 0.36, 0));
    bodyGeos.push(mkGeo(new THREE.BoxGeometry(1.74, 0.26, 1.12), 0, 0.85, 0));
    bodyGeos.push(mkGeo(new THREE.BoxGeometry(0.16, 0.20, 0.42), -0.88, 0.48, 0));
    bodyGeos.push(mkGeo(new THREE.BoxGeometry(0.16, 0.20, 0.42), 0.88, 0.48, 0));
    glowGeos.push(mkGeo(new THREE.BoxGeometry(1.42, 0.10, 0.08), 0, 0.85, 0.58));
    glowGeos.push(mkGeo(new THREE.BoxGeometry(1.42, 0.10, 0.08), 0, 0.85, -0.58));
  } else {
    bodyColor = '#28303d';
    // Retro-tactical Perk vending cabinet with marquee header & bottle window
    bodyGeos.push(mkGeo(new THREE.BoxGeometry(1.32, 0.32, 1.08), 0, 0.16, 0));
    bodyGeos.push(mkGeo(new THREE.BoxGeometry(1.16, 1.78, 0.92), 0, 1.21, 0));
    bodyGeos.push(mkGeo(new THREE.BoxGeometry(1.30, 0.40, 1.04), 0, 2.24, 0));
    glowGeos.push(mkGeo(new THREE.BoxGeometry(0.86, 0.84, 0.08), 0, 1.38, 0.48));
    glowGeos.push(mkGeo(new THREE.BoxGeometry(1.06, 0.24, 0.08), 0, 2.24, 0.54));
    glowGeos.push(mkGeo(new THREE.BoxGeometry(1.06, 0.24, 0.08), 0, 2.24, -0.54));
  }

  const bodyMesh = new THREE.Mesh(mergeBucket(bodyGeos), makeModePbrMat(bodyColor, { roughness: 0.58, metalness: 0.42 }, perf));
  bodyMesh.castShadow = castShadows;
  bodyMesh.receiveShadow = castShadows;
  g.add(bodyMesh);

  const glowMat = new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.92 });
  const glowMesh = new THREE.Mesh(mergeBucket(glowGeos), glowMat);
  g.add(glowMesh);

  const auraMat = new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.46, side: THREE.DoubleSide, depthWrite: false });
  const aura = new THREE.Mesh(new THREE.RingGeometry(1.25, 1.55, 24), auraMat);
  aura.rotation.x = -Math.PI / 2;
  aura.position.y = 0.06;
  g.add(aura);

  if (core) g.add(core);
  return { group: g, aura, core, glowMat };
}

export class ModeManager {
  constructor(modeId, mapData, scene, options = {}) {
    this.modeId = modeId;
    this.mapData = mapData;
    this.scene = scene;
    this.zombieBotsCount = options.zombieBots ?? 2;
    this.perf = Boolean(options.performanceMode);
    this.castShadows = Boolean(options.castShadows);
    this.animTime = 0;

    this.scores = { blue: 0, red: 0 };
    this.playerKills = 0;
    this.playerDeaths = 0;
    this.playerScore = 0;
    this.playerPoints = 500; // Zombies / Cash display
    this.streak = 0;
    this.streakReady = { uav: false, mortar_drone: false, ac130: false };
    this.uavActiveTimer = 0;
    this.scheduledStrikes = [];
    this.matchTimeLeft = options.timeLimit || 480;
    this.matchEnded = false;
    this.winner = null; // 'blue' | 'red' | 'player' | 'defeat'

    // Domination state
    this.zones = [];
    // CTF state
    this.flags = { blue: null, red: null };
    // Kill Confirmed dogtags
    this.dogtags = [];
    // Battle Royale state
    this.storm = null;
    this.lootBoxes = [];
    this.lootBodyInst = null;
    this.lootGlowInst = null;
    this.brAliveCount = 16;
    // Zombies state
    this.zombieWave = 1;
    this.zombiesToSpawn = 0;
    this.zombieSpawnTimer = 0;
    this.zombieStationMeshes = [];
    this.powerups = [];
    this.playerPerks = new Set();
    this.instaKillTimer = 0;
    this.doublePointsTimer = 0;
    this.interactPrompt = null;
    this.supplyBodyInst = null;
    this.supplyGlowInst = null;
    this.supplyStations = [];

    this.initModeWorld();
  }

  initModeWorld() {
    if (this.modeId === 'domination') {
      const pylonMat = makeModePbrMat('#334155', { roughness: 0.44, metalness: 0.65 }, this.perf);
      this.zones = this.mapData.dominationZones.map((z) => {
        const ringMat = createDomRingMat('#cbd5e1');
        const ring = new THREE.Mesh(
          new THREE.PlaneGeometry(z.radius * 2, z.radius * 2),
          ringMat
        );
        ring.rotation.x = -Math.PI / 2;
        ring.position.set(z.x, z.y + 0.08, z.z);
        this.scene.add(ring);

        const beamMat = createDomBeamMat('#cbd5e1');
        const beam = new THREE.Mesh(
          new THREE.CylinderGeometry(0.14, 0.36, 12.5, 14, 1, true),
          beamMat
        );
        beam.position.set(z.x, z.y + 6.25, z.z);
        this.scene.add(beam);

        const pylonGeo = mergeBucket([
          mkGeo(new THREE.CylinderGeometry(0.46, 0.62, 0.30, 8), 0, 0.15, 0),
          mkGeo(new THREE.CylinderGeometry(0.10, 0.16, 2.4, 8), 0, 1.45, 0),
          mkGeo(new THREE.BoxGeometry(0.44, 0.22, 0.44), 0, 2.68, 0),
        ]);
        const pylon = new THREE.Mesh(pylonGeo, pylonMat.clone());
        pylon.position.set(z.x, z.y, z.z);
        this.scene.add(pylon);

        return { ...z, owner: 'neutral', progress: 0, ring, beam, pylon };
      });
      pylonMat.dispose();
    } else if (this.modeId === 'ctf') {
      for (const team of ['blue', 'red']) {
        const home = this.mapData.ctfFlags[team].clone();
        const mainCol = team === 'blue' ? '#2563eb' : '#dc2626';
        const accCol = team === 'blue' ? '#38bdf8' : '#fde047';

        const poleGeo = mergeBucket([
          mkGeo(new THREE.CylinderGeometry(0.32, 0.44, 0.22, 10), 0, 0.11, 0),
          mkGeo(new THREE.CylinderGeometry(0.06, 0.09, 4.35, 8), 0, 2.28, 0),
          mkGeo(new THREE.SphereGeometry(0.14, 10, 8), 0, 4.52, 0),
        ]);
        const pole = new THREE.Mesh(poleGeo, makeModePbrMat('#cbd5e1', { roughness: 0.30, metalness: 0.85 }, this.perf));

        const clothGeo = new THREE.PlaneGeometry(1.65, 1.0, 14, 5);
        clothGeo.translate(0.825, 0, 0);
        const clothMat = createFlagClothMat(mainCol, accCol);
        const cloth = new THREE.Mesh(clothGeo, clothMat);
        cloth.position.set(0.04, 3.85, 0);

        const baseRing = new THREE.Mesh(
          new THREE.RingGeometry(1.55, 2.02, 28),
          new THREE.MeshBasicMaterial({
            color: team === 'blue' ? '#38bdf8' : '#ef4444',
            side: THREE.DoubleSide,
            transparent: true,
            opacity: 0.62,
            depthWrite: false,
          })
        );
        baseRing.rotation.x = -Math.PI / 2;
        baseRing.position.set(home.x, home.y + 0.06, home.z);
        this.scene.add(baseRing);

        const g = new THREE.Group();
        g.add(pole, cloth);
        g.position.copy(home);
        this.scene.add(g);
        this.flags[team] = {
          team,
          home,
          pos: home.clone(),
          carrier: null, // 'player' | BotEntity | null
          mesh: g,
          clothMat,
          baseRing,
          atHome: true,
          returnTimer: 0,
        };
      }
    } else if (this.modeId === 'battle_royale') {
      const startR = this.mapData.halfSize * 0.95;
      const stormGeo = new THREE.CylinderGeometry(startR, startR, 64, 48, 1, true);
      const stormMat = createStormBarrierMat();
      const stormMesh = new THREE.Mesh(stormGeo, stormMat);
      stormMesh.position.set(0, 28, 0);
      this.scene.add(stormMesh);
      const phases = [
        { targetR: startR * 0.72, waitSec: 20, shrinkSec: 35, dps: 3 },
        { targetR: startR * 0.48, waitSec: 18, shrinkSec: 35, dps: 5 },
        { targetR: startR * 0.28, waitSec: 15, shrinkSec: 30, dps: 8 },
        { targetR: 10, waitSec: 12, shrinkSec: 30, dps: 12 },
      ];
      this.storm = {
        mesh: stormMesh,
        center: new THREE.Vector3((Math.random() - 0.5) * 18, 0, (Math.random() - 0.5) * 18),
        radius: startR,
        startRadius: startR,
        shrinkFromR: startR,
        minRadius: 10,
        shrinkRate: 0.6,
        damagePerSec: phases[0].dps,
        phase: 0,
        state: 'waiting',
        phaseTimer: phases[0].waitSec,
        phases,
        tick: 0.5,
      };

      // Instanced tactical loot chests (2 draw calls total for ALL chests on the map!)
      const spots = this.mapData.lootSpots || [];
      const rarities = ['common', 'rare', 'epic', 'legendary'];
      const cols = { common: '#94a3b8', rare: '#22c55e', epic: '#a855f7', legendary: '#eab308' };
      if (spots.length > 0) {
        const bodyGeo = mergeBucket([
          mkGeo(new THREE.BoxGeometry(1.16, 0.48, 0.78), 0, 0.24, 0),
          mkGeo(new THREE.BoxGeometry(1.22, 0.22, 0.84), 0, 0.58, 0),
          mkGeo(new THREE.BoxGeometry(0.14, 0.72, 0.14), -0.56, 0.36, -0.36),
          mkGeo(new THREE.BoxGeometry(0.14, 0.72, 0.14), 0.56, 0.36, -0.36),
          mkGeo(new THREE.BoxGeometry(0.14, 0.72, 0.14), -0.56, 0.36, 0.36),
          mkGeo(new THREE.BoxGeometry(0.14, 0.72, 0.14), 0.56, 0.36, 0.36),
          mkGeo(new THREE.BoxGeometry(0.10, 0.14, 0.34), -0.64, 0.38, 0),
          mkGeo(new THREE.BoxGeometry(0.10, 0.14, 0.34), 0.64, 0.38, 0),
        ]);
        const glowGeo = mergeBucket([
          mkGeo(new THREE.BoxGeometry(1.04, 0.08, 0.08), 0, 0.48, 0.42),
          mkGeo(new THREE.BoxGeometry(1.04, 0.08, 0.08), 0, 0.48, -0.42),
          mkGeo(new THREE.BoxGeometry(0.24, 0.18, 0.08), 0, 0.48, 0.44),
          mkGeo(new THREE.RingGeometry(0.84, 1.02, 18), 0, 0.05, 0, -Math.PI / 2),
        ]);
        const bodyMat = makeModePbrMat('#2c3542', { roughness: 0.52, metalness: 0.52 }, this.perf);
        const glowMat = new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.9, side: THREE.DoubleSide });
        this.lootBodyInst = new THREE.InstancedMesh(bodyGeo, bodyMat, spots.length);
        this.lootGlowInst = new THREE.InstancedMesh(glowGeo, glowMat, spots.length);
        this.lootBodyInst.castShadow = this.castShadows;
        this.lootBodyInst.receiveShadow = this.castShadows;
        this.lootBodyInst.frustumCulled = false;
        this.lootGlowInst.frustumCulled = false;
        this.lootBodyInst.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
        this.lootGlowInst.instanceMatrix.setUsage(THREE.DynamicDrawUsage);

        spots.forEach((pt, idx) => {
          const rarity = rarities[idx % rarities.length];
          const wPool = WEAPON_CATALOG.filter((w) => w.slot === 'primary' && w.rarity === rarity);
          const lootWeapon = (wPool.length ? wPool : WEAPON_CATALOG)[idx % Math.max(1, wPool.length || WEAPON_CATALOG.length)];
          const pos = new THREE.Vector3(pt[0], pt[1] || 0, pt[2]);
          const yaw = idx * 0.7;
          _lootEuler.set(0, yaw, 0);
          _lootQuat.setFromEuler(_lootEuler);
          _lootScale.setScalar(1);
          _lootMat4.compose(pos, _lootQuat, _lootScale);
          this.lootBodyInst.setMatrixAt(idx, _lootMat4);
          this.lootGlowInst.setMatrixAt(idx, _lootMat4);
          _lootColor.set(cols[rarity]);
          this.lootGlowInst.setColorAt(idx, _lootColor);
          this.lootBoxes.push({ idx, pos, yaw, rarity, color: cols[rarity], weaponId: lootWeapon.id, collected: false });
        });
        this.lootBodyInst.instanceMatrix.needsUpdate = true;
        this.lootGlowInst.instanceMatrix.needsUpdate = true;
        if (this.lootGlowInst.instanceColor) this.lootGlowInst.instanceColor.needsUpdate = true;
        this.scene.add(this.lootBodyInst, this.lootGlowInst);
      }
    } else if (this.modeId === 'zombies') {
      const zs = this.mapData.zombieStations;
      const addStation = (st, color) => {
        const vis = buildZombieStationVisual(st, color, this.perf, this.castShadows);
        this.scene.add(vis.group);
        this.zombieStationMeshes.push({ mesh: vis.group, aura: vis.aura, core: vis.core, glowMat: vis.glowMat, ...st, color });
      };
      if (zs.mysteryBox) addStation({ ...zs.mysteryBox, type: 'mystery' }, '#eab308');
      if (zs.packAPunch) addStation({ ...zs.packAPunch, type: 'pap' }, '#a855f7');
      if (zs.ammoCrate) addStation({ ...zs.ammoCrate, type: 'ammo' }, '#38bdf8');
      (zs.perks || []).forEach((pk) => addStation({ ...pk, type: 'perk' }, pk.color));

      this.zombieWave = 1;
      this.zombiesToSpawn = 6;
      this.zombieSpawnTimer = 0.8;
      this.playerPoints = 1000;
      audio.playRoundStart();
    }

    // Build instanced supply/resupply stations in ALL 7 modes (2 draw calls total!)
    const supCoords = this.mapData.supplyStations || [];
    if (supCoords.length > 0) {
      const supBodyGeo = mergeBucket([
        mkGeo(new THREE.BoxGeometry(1.45, 0.78, 0.92), 0, 0.39, 0),
        mkGeo(new THREE.BoxGeometry(1.52, 0.16, 0.98), 0, 0.86, 0),
        mkGeo(new THREE.BoxGeometry(0.18, 0.56, 0.18), -0.62, 1.18, -0.34),
        mkGeo(new THREE.BoxGeometry(0.18, 0.56, 0.18), 0.62, 1.18, -0.34),
        mkGeo(new THREE.BoxGeometry(1.42, 0.42, 0.12), 0, 1.56, -0.34),
      ]);
      const supGlowGeo = mergeBucket([
        mkGeo(new THREE.BoxGeometry(1.22, 0.24, 0.08), 0, 1.56, -0.26),
        mkGeo(new THREE.BoxGeometry(1.22, 0.24, 0.08), 0, 1.56, -0.42),
        mkGeo(new THREE.BoxGeometry(1.18, 0.10, 0.08), 0, 0.76, 0.48),
        mkGeo(new THREE.BoxGeometry(1.18, 0.10, 0.08), 0, 0.76, -0.48),
        mkGeo(new THREE.RingGeometry(1.18, 1.42, 24), 0, 0.05, 0, -Math.PI / 2),
      ]);
      const supBodyMat = makeModePbrMat('#1f2f38', { roughness: 0.46, metalness: 0.56 }, this.perf);
      const supGlowMat = new THREE.MeshBasicMaterial({ color: '#10b981', transparent: true, opacity: 0.88, side: THREE.DoubleSide });
      this.supplyBodyInst = new THREE.InstancedMesh(supBodyGeo, supBodyMat, supCoords.length);
      this.supplyGlowInst = new THREE.InstancedMesh(supGlowGeo, supGlowMat, supCoords.length);
      this.supplyBodyInst.castShadow = this.castShadows;
      this.supplyBodyInst.receiveShadow = this.castShadows;
      this.supplyBodyInst.frustumCulled = false;
      this.supplyGlowInst.frustumCulled = false;
      supCoords.forEach((st, idx) => {
        const pos = new THREE.Vector3(st.x, st.y || 0, st.z);
        _lootQuat.identity();
        _lootScale.setScalar(1);
        _lootMat4.compose(pos, _lootQuat, _lootScale);
        this.supplyBodyInst.setMatrixAt(idx, _lootMat4);
        this.supplyGlowInst.setMatrixAt(idx, _lootMat4);
        this.supplyStations.push({ ...st, pos, idx });
      });
      this.supplyBodyInst.instanceMatrix.needsUpdate = true;
      this.supplyGlowInst.instanceMatrix.needsUpdate = true;
      this.scene.add(this.supplyBodyInst, this.supplyGlowInst);
    }
  }

  onKill({ killerIsPlayer, killerBot = null, victimBot, victimIsPlayer, victimPos = null }) {
    if (this.matchEnded) return;

    if (killerIsPlayer && victimBot) {
      this.playerKills += 1;
      this.streak += 1;
      if (this.streak >= 3) this.streakReady.uav = true;
      if (this.streak >= 5) this.streakReady.mortar_drone = true;
      if (this.streak >= 8) this.streakReady.ac130 = true;
      const mult = this.doublePointsTimer > 0 ? 2 : 1;
      this.playerScore += 100 * mult;
      this.playerPoints += (this.modeId === 'zombies' ? victimBot.pointsValue : 150) * mult;

      if (this.modeId === 'tdm') {
        this.scores.blue += 1;
        if (this.scores.blue >= 50) this.endMatch('blue');
      } else if (this.modeId === 'ffa') {
        if (this.playerKills >= 25) this.endMatch('player');
      } else if (this.modeId === 'kill_confirmed') {
        this.spawnDogtag(victimBot.pos, 'enemy');
      } else if (this.modeId === 'zombies' && Math.random() < 0.14) {
        this.spawnPowerup(victimBot.pos);
      }
    } else if (victimBot && !killerIsPlayer) {
      if (this.modeId === 'tdm') {
        if (victimBot.team === 'red') this.scores.blue += 1;
        else if (victimBot.team === 'blue') this.scores.red += 1;
        if (this.scores.blue >= 50) this.endMatch('blue');
        if (this.scores.red >= 50) this.endMatch('red');
      } else if (this.modeId === 'ffa') {
        if (killerBot && killerBot.kills >= 25) this.endMatch('defeat');
      } else if (this.modeId === 'kill_confirmed') {
        this.spawnDogtag(victimBot.pos, victimBot.team === 'red' ? 'enemy' : 'ally');
      }
    } else if (victimIsPlayer) {
      this.playerDeaths += 1;
      this.streak = 0;
      if (this.modeId === 'tdm') {
        this.scores.red += 1;
        if (this.scores.red >= 50) this.endMatch('red');
      } else if (this.modeId === 'ffa') {
        if (killerBot && killerBot.kills >= 25) this.endMatch('defeat');
      } else if (this.modeId === 'kill_confirmed') {
        this.spawnDogtag(victimPos || victimBot?.pos || new THREE.Vector3(), 'ally');
      } else if (this.modeId === 'battle_royale') {
        this.endMatch('defeat');
      } else if (this.modeId === 'zombies') {
        this.endMatch('defeat');
      }
    }
  }

  spawnDogtag(pos, kind) {
    const color = kind === 'enemy' ? '#ef4444' : '#38bdf8';
    const g = new THREE.Group();
    const plate = new THREE.Mesh(
      new THREE.BoxGeometry(0.36, 0.50, 0.06),
      makeModePbrMat('#cbd5e1', { roughness: 0.25, metalness: 0.85, emissive: color, emissiveIntensity: 0.45 }, this.perf)
    );
    const ring = new THREE.Mesh(
      new THREE.TorusGeometry(0.36, 0.04, 6, 14),
      new THREE.MeshBasicMaterial({ color })
    );
    g.add(plate, ring);
    g.position.set(pos.x, pos.y + 0.95, pos.z);
    this.scene.add(g);
    this.dogtags.push({ mesh: g, pos: pos.clone(), kind, life: 22, baseY: pos.y + 0.95 });
  }

  spawnPowerup(pos) {
    const types = [
      { id: 'max_ammo', label: 'MUNICIÓN MÁXIMA', color: '#38bdf8' },
      { id: 'insta_kill', label: 'MUERTE INSTANTÁNEA', color: '#ef4444' },
      { id: 'double_points', label: 'PUNTOS DOBLES', color: '#facc15' },
      { id: 'nuke', label: 'BOMBA NUCLEAR', color: '#a855f7' },
    ];
    const t = types[Math.floor(Math.random() * types.length)];
    const g = new THREE.Group();
    const core = new THREE.Mesh(
      new THREE.OctahedronGeometry(0.38, 0),
      makeModePbrMat(t.color, { roughness: 0.2, metalness: 0.7, emissive: t.color, emissiveIntensity: 0.85 }, this.perf)
    );
    const halo = new THREE.Mesh(
      new THREE.TorusGeometry(0.56, 0.04, 6, 16),
      new THREE.MeshBasicMaterial({ color: t.color, transparent: true, opacity: 0.85 })
    );
    halo.rotation.x = Math.PI / 2;
    g.add(core, halo);
    g.position.set(pos.x, pos.y + 1.05, pos.z);
    this.scene.add(g);
    this.powerups.push({ ...t, mesh: g, pos: pos.clone(), life: 20, baseY: pos.y + 1.05 });
  }

  activateStreak(streakId, { bots, onKillBot, onNotify }) {
    if (!this.streakReady[streakId] || this.matchEnded) return false;
    this.streakReady[streakId] = false;
    if (streakId === 'uav') {
      this.uavActiveTimer = 18;
      audio.playUav();
      onNotify('RADAR PERSONAL (UAV) ACTIVO — 18s');
    } else if (streakId === 'mortar_drone') {
      onNotify('DRON DE MORTERO EN CAMINO');
      const enemies = bots.filter((b) => b.alive && (b.team === 'red' || b.isZombie || b.ffaEnemy));
      const target = (enemies[0]?.pos || new THREE.Vector3(0, 0, 0)).clone();
      for (let i = 0; i < 5; i++) {
        this.scheduledStrikes.push({
          delay: i * 0.38,
          kind: 'mortar',
          center: target,
          onKillBot,
        });
      }
    } else if (streakId === 'ac130') {
      onNotify('AC-130 EN EL AIRE — FUEGO A DISCRECIÓN');
      const enemies = bots.filter((b) => b.alive && (b.team === 'red' || b.isZombie || b.ffaEnemy));
      enemies.slice(0, 8).forEach((b, idx) => {
        this.scheduledStrikes.push({
          delay: idx * 0.42,
          kind: 'ac130',
          targetBot: b,
          onKillBot,
        });
      });
    }
    return true;
  }

  getModeGoalForBot(bot) {
    if (this.modeId === 'domination' && this.zones.length) {
      const target = this.zones.find((z) => z.owner !== bot.team) || this.zones[bot.id % this.zones.length];
      return { x: target.x + (Math.random() - 0.5) * 3, z: target.z + (Math.random() - 0.5) * 3 };
    }
    if (this.modeId === 'ctf' && this.flags.blue && this.flags.red) {
      const myTeam = bot.team === 'blue' ? 'blue' : 'red';
      const enemyTeam = myTeam === 'blue' ? 'red' : 'blue';
      const myFlag = this.flags[myTeam];
      const enemyFlag = this.flags[enemyTeam];
      if (bot.carryingFlag) {
        return { x: myFlag.home.x, z: myFlag.home.z };
      }
      if (!myFlag.atHome && !myFlag.carrier) {
        return { x: myFlag.pos.x, z: myFlag.pos.z };
      }
      if (!enemyFlag.carrier) {
        return { x: enemyFlag.pos.x, z: enemyFlag.pos.z };
      }
      return { x: myFlag.home.x, z: myFlag.home.z };
    }
    if (this.modeId === 'kill_confirmed' && this.dogtags.length) {
      const tag = this.dogtags[0];
      return { x: tag.pos.x, z: tag.pos.z };
    }
    if (this.modeId === 'battle_royale' && this.storm) {
      const d = Math.hypot(bot.pos.x - this.storm.center.x, bot.pos.z - this.storm.center.z);
      if (d > this.storm.radius * 0.72) return { x: this.storm.center.x, z: this.storm.center.z };
    }
    return null;
  }

  update(dt, { player, bots, combat, onNotify, onEquipLoot, onPowerup, onSpawnZombie }) {
    if (this.matchEnded) return;
    this.animTime += dt;

    this.uavActiveTimer = Math.max(0, this.uavActiveTimer - dt);
    this.instaKillTimer = Math.max(0, this.instaKillTimer - dt);
    this.doublePointsTimer = Math.max(0, this.doublePointsTimer - dt);

    // Pause-aware scheduled killstreak strikes
    for (let i = this.scheduledStrikes.length - 1; i >= 0; i--) {
      const st = this.scheduledStrikes[i];
      st.delay -= dt;
      if (st.delay <= 0) {
        this.scheduledStrikes.splice(i, 1);
        if (st.kind === 'mortar') {
          const p = st.center.clone().add(new THREE.Vector3((Math.random() - 0.5) * 14, 0.3, (Math.random() - 0.5) * 14));
          combat.spawnExplosionFx(p, 8, '#f97316');
          for (const b of bots) {
            if (!b.alive || (b.team === 'blue' && !b.isZombie && !b.ffaEnemy)) continue;
            if (b.pos.distanceTo(p) < 10) st.onKillBot(b, 140, false, 'Dron de Mortero');
          }
        } else if (st.kind === 'ac130' && st.targetBot?.alive) {
          combat.spawnExplosionFx(st.targetBot.pos.clone().add(new THREE.Vector3(0, 0.5, 0)), 9, '#facc15');
          st.onKillBot(st.targetBot, 260, false, 'AC-130');
        }
      }
    }
    if (this.matchEnded) return;

    if (this.modeId !== 'zombies' && this.modeId !== 'battle_royale') {
      this.matchTimeLeft = Math.max(0, this.matchTimeLeft - dt);
      if (this.matchTimeLeft <= 0) {
        if (this.modeId === 'ffa') {
          const topBotKills = bots.reduce((mx, b) => Math.max(mx, b.kills || 0), 0);
          this.endMatch(this.playerKills >= topBotKills ? 'player' : 'defeat');
        } else {
          this.endMatch(this.scores.blue >= this.scores.red ? 'blue' : 'red');
        }
        return;
      }
    }

    // Domination tick
    if (this.modeId === 'domination') {
      for (const z of this.zones) {
        let blueC = 0, redC = 0;
        if (player.alive && Math.hypot(player.pos.x - z.x, player.pos.z - z.z) <= z.radius) blueC += 1;
        for (const b of bots) {
          if (!b.alive) continue;
          if (Math.hypot(b.pos.x - z.x, b.pos.z - z.z) <= z.radius) {
            if (b.team === 'blue') blueC += 1;
            else redC += 1;
          }
        }
        if (blueC > redC) z.progress = Math.min(1, z.progress + dt * 0.4);
        else if (redC > blueC) z.progress = Math.max(-1, z.progress - dt * 0.4);
        if (z.progress >= 1 && z.owner !== 'blue') {
          z.owner = 'blue';
          this.playerPoints += 75;
          onNotify(`ZONA ${z.id} CAPTURADA (+75 pts)`);
        }
        if (z.progress <= -1 && z.owner !== 'red') { z.owner = 'red'; onNotify(`ENEMIGO TOMÓ ZONA ${z.id}`); }
        const col = z.owner === 'blue' ? '#38bdf8' : z.owner === 'red' ? '#ef4444' : '#cbd5e1';
        if (z.ring.material.uniforms) {
          z.ring.material.uniforms.uTime.value = this.animTime;
          z.ring.material.uniforms.uColor.value.set(col);
          z.ring.material.uniforms.uProgress.value = z.progress;
        }
        if (z.beam.material.uniforms) {
          z.beam.material.uniforms.uTime.value = this.animTime;
          z.beam.material.uniforms.uColor.value.set(col);
        }
        if (z.owner === 'blue') this.scores.blue += dt * 1.4;
        if (z.owner === 'red') this.scores.red += dt * 1.4;
      }
      if (this.scores.blue >= 200) this.endMatch('blue');
      if (this.scores.red >= 200) this.endMatch('red');
    }

    // CTF tick (full player + bot steal, drop, return, and capture!)
    if (this.modeId === 'ctf' && this.flags.blue && this.flags.red) {
      const fB = this.flags.blue;
      const fR = this.flags.red;

      // 1) Handle carrier deaths (drop flag on ground where carrier died)
      if (fR.carrier === 'player' && !player.alive) {
        fR.carrier = null;
        fR.pos.set(player.pos.x, player.pos.y, player.pos.z);
        fR.returnTimer = 18;
        onNotify('SOLTASTE LA BANDERA ENEMIGA');
      }
      for (const fl of [fB, fR]) {
        if (fl.carrier && fl.carrier !== 'player' && !fl.carrier.alive) {
          const deadBot = fl.carrier;
          deadBot.carryingFlag = null;
          fl.carrier = null;
          fl.pos.set(deadBot.pos.x, deadBot.pos.y, deadBot.pos.z);
          fl.returnTimer = 18;
          onNotify(fl.team === 'blue' ? 'BANDERA ALIADA SUELTA' : 'BANDERA ENEMIGA SUELTA');
        }
      }

      // 2) Auto-return timer for dropped flags & touch-return by teammates
      for (const fl of [fB, fR]) {
        if (!fl.atHome && !fl.carrier) {
          fl.returnTimer -= dt;
          let returned = fl.returnTimer <= 0;
          if (!returned && fl.team === 'blue' && player.alive && player.pos.distanceTo(fl.pos) < 2.6) {
            returned = true;
            this.playerScore += 50;
            this.playerPoints += 75;
          }
          if (!returned) {
            for (const b of bots) {
              if (b.alive && b.team === fl.team && b.pos.distanceTo(fl.pos) < 2.4) {
                returned = true;
                break;
              }
            }
          }
          if (returned) {
            fl.pos.copy(fl.home);
            fl.atHome = true;
            fl.returnTimer = 0;
            audio.playPickup();
            onNotify(fl.team === 'blue' ? '¡BANDERA ALIADA RECUPERADA!' : 'BANDERA ENEMIGA REGRESÓ A SU BASE');
          }
        }
      }

      // 3) Pickups (player & bots)
      if (player.alive && !fR.carrier && player.pos.distanceTo(fR.pos) < 2.6) {
        fR.carrier = 'player';
        fR.atHome = false;
        audio.playPickup();
        onNotify('¡TIENES LA BANDERA ENEMIGA! Llévala a tu base.');
      }
      for (const b of bots) {
        if (!b.alive || b.carryingFlag) continue;
        const targetFlag = b.team === 'blue' ? fR : fB;
        if (!targetFlag.carrier && b.pos.distanceTo(targetFlag.pos) < 2.4) {
          targetFlag.carrier = b;
          targetFlag.atHome = false;
          b.carryingFlag = targetFlag.team;
          onNotify(b.team === 'blue' ? `${b.name} TOMÓ LA BANDERA ENEMIGA` : `¡ALERTA! ${b.name} ROBÓ NUESTRA BANDERA`);
        }
      }

      // 4) Follow carriers & check captures at home base
      if (fR.carrier === 'player' && player.alive) {
        fR.pos.set(player.pos.x, player.pos.y + 1.4, player.pos.z);
        if (player.pos.distanceTo(fB.home) < 3.4) {
          this.scores.blue += 1;
          this.playerScore += 250;
          this.playerPoints += 150;
          fR.carrier = null;
          fR.atHome = true;
          fR.pos.copy(fR.home);
          audio.playPickup();
          onNotify('¡BANDERA CAPTURADA! (+1 AZUL, +150 pts)');
          if (this.scores.blue >= 3) this.endMatch('blue');
        }
      } else if (fR.carrier && fR.carrier !== 'player' && fR.carrier.alive) {
        const cb = fR.carrier;
        const backX = Math.sin(cb.yaw || 0) * 0.38;
        const backZ = Math.cos(cb.yaw || 0) * 0.38;
        fR.pos.set(cb.pos.x + backX, cb.pos.y + 1.15, cb.pos.z + backZ);
        if (cb.pos.distanceTo(fB.home) < 3.2) {
          this.scores.blue += 1;
          cb.carryingFlag = null;
          fR.carrier = null;
          fR.atHome = true;
          fR.pos.copy(fR.home);
          audio.playPickup();
          onNotify(`${cb.name} CAPTURÓ LA BANDERA (+1 AZUL)`);
          if (this.scores.blue >= 3) this.endMatch('blue');
        }
      }

      if (fB.carrier && fB.carrier !== 'player' && fB.carrier.alive) {
        const cb = fB.carrier;
        const backX = Math.sin(cb.yaw || 0) * 0.38;
        const backZ = Math.cos(cb.yaw || 0) * 0.38;
        fB.pos.set(cb.pos.x + backX, cb.pos.y + 1.15, cb.pos.z + backZ);
        if (cb.pos.distanceTo(fR.home) < 3.2) {
          this.scores.red += 1;
          cb.carryingFlag = null;
          fB.carrier = null;
          fB.atHome = true;
          fB.pos.copy(fB.home);
          audio.playDamageTaken();
          onNotify(`¡EL ENEMIGO CAPTURÓ NUESTRA BANDERA! (+1 ROJO)`);
          if (this.scores.red >= 3) this.endMatch('red');
        }
      }

      fB.mesh.position.copy(fB.pos);
      fR.mesh.position.copy(fR.pos);
      fB.mesh.visible = !(fB.carrier === 'player' && player.alive);
      fR.mesh.visible = !(fR.carrier === 'player' && player.alive);
      for (const fl of [fB, fR]) {
        if (fl.clothMat?.uniforms?.uTime) {
          fl.clothMat.uniforms.uTime.value = this.animTime;
        }
        if (fl.baseRing?.material) {
          fl.baseRing.material.opacity = 0.45 + 0.22 * Math.sin(this.animTime * 3.2);
        }
      }
    }

    // Kill Confirmed dogtags
    if (this.modeId === 'kill_confirmed') {
      for (let i = this.dogtags.length - 1; i >= 0; i--) {
        const tag = this.dogtags[i];
        tag.life -= dt;
        tag.mesh.rotation.y += dt * 2.8;
        if (tag.baseY !== undefined) {
          tag.mesh.position.y = tag.baseY + Math.sin(this.animTime * 3.2 + i) * 0.14;
        }
        const picked = player.alive && player.pos.distanceTo(tag.pos) < 2.5;
        let botPicked = null;
        for (const b of bots) {
          if (b.alive && b.pos.distanceTo(tag.pos) < 2.0) { botPicked = b; break; }
        }
        if (picked) {
          if (tag.kind === 'enemy') {
            this.scores.blue += 1;
            this.playerScore += 50;
            this.playerPoints += 75;
            onNotify('BAJA CONFIRMADA (+50, +75 pts)');
          } else {
            this.playerScore += 25;
            this.playerPoints += 35;
            onNotify('BAJA DENEGADA (+25, +35 pts)');
          }
          audio.playPickup();
          tag.life = -1;
        } else if (botPicked) {
          if (botPicked.team === 'red' && tag.kind === 'ally') this.scores.red += 1;
          if (botPicked.team === 'blue' && tag.kind === 'enemy') this.scores.blue += 1;
          tag.life = -1;
        }
        if (tag.life <= 0) {
          this.scene.remove(tag.mesh);
          disposeObject3D(tag.mesh);
          this.dogtags.splice(i, 1);
        }
      }
      if (this.scores.blue >= 40) this.endMatch('blue');
      if (this.scores.red >= 40) this.endMatch('red');
    }

    // Battle Royale 4-phase slower storm & instanced loot chests
    if (this.modeId === 'battle_royale' && this.storm) {
      const ph = this.storm.phases[this.storm.phase];
      if (ph) {
        this.storm.damagePerSec = ph.dps;
        this.storm.phaseTimer -= dt;
        if (this.storm.state === 'waiting') {
          if (this.storm.phaseTimer <= 0) {
            this.storm.state = 'shrinking';
            this.storm.shrinkFromR = this.storm.radius;
            this.storm.phaseTimer = ph.shrinkSec;
            this.storm.shrinkRate = (this.storm.shrinkFromR - ph.targetR) / Math.max(1, ph.shrinkSec);
            onNotify(`¡TORMENTA FASE ${this.storm.phase + 1} CERRÁNDOSE!`);
          }
        } else if (this.storm.state === 'shrinking') {
          const p = 1 - Math.max(0, this.storm.phaseTimer / Math.max(1, ph.shrinkSec));
          this.storm.radius = Math.max(ph.targetR, this.storm.shrinkFromR + (ph.targetR - this.storm.shrinkFromR) * p);
          if (this.storm.phaseTimer <= 0) {
            this.storm.radius = ph.targetR;
            if (this.storm.phase + 1 < this.storm.phases.length) {
              this.storm.phase += 1;
              this.storm.state = 'waiting';
              this.storm.phaseTimer = this.storm.phases[this.storm.phase].waitSec;
              onNotify(`ZONA SEGURA ESTABLE — FASE ${this.storm.phase + 1} EN ${Math.round(this.storm.phaseTimer)}s`);
            } else {
              this.storm.state = 'closed';
              this.storm.phaseTimer = 0;
            }
          }
        }
      }
      const scale = this.storm.radius / Math.max(1, this.storm.startRadius || this.mapData.halfSize * 0.95);
      this.storm.mesh.scale.set(scale, 1, scale);
      this.storm.mesh.position.set(this.storm.center.x, 28, this.storm.center.z);
      if (this.storm.mesh.material?.uniforms?.uTime) {
        this.storm.mesh.material.uniforms.uTime.value = this.animTime;
      }

      this.storm.tick -= dt;
      if (this.storm.tick <= 0) {
        this.storm.tick = 0.8;
        const pd = Math.hypot(player.pos.x - this.storm.center.x, player.pos.z - this.storm.center.z);
        if (player.alive && pd > this.storm.radius) {
          if (player.takeDamage(this.storm.damagePerSec, null, 1.0)) {
            this.onKill({ victimIsPlayer: true, victimPos: player.pos });
          }
        }
        for (const b of bots) {
          if (!b.alive) continue;
          const bd = Math.hypot(b.pos.x - this.storm.center.x, b.pos.z - this.storm.center.z);
          if (bd > this.storm.radius) b.takeDamage(this.storm.damagePerSec * 1.4, 1.0);
        }
      }

      // Instanced Loot chests (pulse glow by rarity, hide via zero-scale on pickup)
      let dirtyGlowMat = false;
      let dirtyBodyMat = false;
      let dirtyGlowCol = false;
      for (const lb of this.lootBoxes) {
        if (lb.collected) continue;
        if (this.lootGlowInst) {
          const pulse = 0.72 + 0.28 * Math.sin(this.animTime * 3.4 + lb.idx * 0.9);
          _lootColor.set(lb.color).multiplyScalar(lb.rarity === 'legendary' ? pulse * 1.25 : pulse);
          this.lootGlowInst.setColorAt(lb.idx, _lootColor);
          dirtyGlowCol = true;
        }
        if (player.alive && player.pos.distanceTo(lb.pos) < 2.6) {
          lb.collected = true;
          if (this.lootBodyInst && this.lootGlowInst) {
            _lootPos.copy(lb.pos);
            _lootQuat.identity();
            _lootScale.setScalar(0);
            _lootMat4.compose(_lootPos, _lootQuat, _lootScale);
            this.lootBodyInst.setMatrixAt(lb.idx, _lootMat4);
            this.lootGlowInst.setMatrixAt(lb.idx, _lootMat4);
            dirtyBodyMat = true;
            dirtyGlowMat = true;
          }
          audio.playPickup();
          onEquipLoot(lb);
        }
      }
      if (dirtyBodyMat && this.lootBodyInst) this.lootBodyInst.instanceMatrix.needsUpdate = true;
      if (dirtyGlowMat && this.lootGlowInst) this.lootGlowInst.instanceMatrix.needsUpdate = true;
      if (dirtyGlowCol && this.lootGlowInst?.instanceColor) this.lootGlowInst.instanceColor.needsUpdate = true;

      const aliveBots = bots.filter((b) => b.alive).length;
      this.brAliveCount = aliveBots + (player.alive ? 1 : 0);
      if (player.alive && aliveBots === 0) {
        this.endMatch('player');
      }
    }

    // Zombies waves, powerups & station proximity/pulse
    if (this.modeId === 'zombies') {
      const aliveZombies = bots.filter((b) => b.isZombie && b.alive).length;
      if (this.zombiesToSpawn > 0) {
        this.zombieSpawnTimer -= dt;
        if (this.zombieSpawnTimer <= 0 && aliveZombies < 18) {
          this.zombieSpawnTimer = Math.max(0.5, 1.8 - this.zombieWave * 0.08);
          this.zombiesToSpawn -= 1;
          onSpawnZombie(this.zombieWave);
        }
      } else if (aliveZombies === 0) {
        this.zombieWave += 1;
        this.zombiesToSpawn = 5 + this.zombieWave * 3;
        this.zombieSpawnTimer = 2.6;
        audio.playRoundStart();
        onNotify(`¡RONDA ${this.zombieWave}!`);
      }

      // Station beacon pulse & floating core rotation
      for (let i = 0; i < this.zombieStationMeshes.length; i++) {
        const st = this.zombieStationMeshes[i];
        const pulse = 0.72 + 0.28 * Math.sin(this.animTime * 2.8 + i * 1.1);
        if (st.glowMat) st.glowMat.opacity = pulse;
        if (st.aura) st.aura.material.opacity = 0.28 + 0.26 * pulse;
        if (st.core) {
          st.core.rotation.y += dt * 1.9;
          st.core.position.y = (st.type === 'pap' ? 2.72 : 1.52) + Math.sin(this.animTime * 2.6 + i) * 0.12;
        }
      }

      // Powerups
      for (let i = this.powerups.length - 1; i >= 0; i--) {
        const pw = this.powerups[i];
        pw.life -= dt;
        pw.mesh.rotation.y += dt * 2.5;
        if (pw.baseY !== undefined) {
          pw.mesh.position.y = pw.baseY + Math.sin(this.animTime * 3.5 + i) * 0.16;
        }
        if (player.alive && player.pos.distanceTo(pw.pos) < 2.6) {
          audio.playPickup();
          onPowerup(pw);
          pw.life = -1;
        }
        if (pw.life <= 0) {
          this.scene.remove(pw.mesh);
          disposeObject3D(pw.mesh);
          this.powerups.splice(i, 1);
        }
      }

      // Station interaction prompt
      this.interactPrompt = null;
      for (const st of this.zombieStationMeshes) {
        const d = Math.hypot(player.pos.x - st.x, player.pos.z - st.z);
        if (d < 3.4) {
          this.interactPrompt = st;
          break;
        }
      }
    }

    // Pulse supply station glow in all modes
    if (this.supplyGlowInst?.material) {
      this.supplyGlowInst.material.opacity = 0.68 + 0.24 * Math.sin(this.animTime * 3.0);
    }
  }

  endMatch(winner) {
    if (this.matchEnded) return;
    this.matchEnded = true;
    this.winner = winner;
    this.scheduledStrikes.length = 0;
  }

  dispose() {
    this.scheduledStrikes.length = 0;
    for (const z of this.zones) {
      this.scene.remove(z.ring);
      this.scene.remove(z.beam);
      disposeObject3D(z.ring);
      disposeObject3D(z.beam);
      if (z.pylon) {
        this.scene.remove(z.pylon);
        disposeObject3D(z.pylon);
      }
    }
    for (const fl of [this.flags.blue, this.flags.red]) {
      if (!fl) continue;
      this.scene.remove(fl.mesh);
      disposeObject3D(fl.mesh);
      if (fl.baseRing) {
        this.scene.remove(fl.baseRing);
        disposeObject3D(fl.baseRing);
      }
    }
    for (const t of this.dogtags) {
      this.scene.remove(t.mesh);
      disposeObject3D(t.mesh);
    }
    if (this.storm) {
      this.scene.remove(this.storm.mesh);
      disposeObject3D(this.storm.mesh);
    }
    if (this.lootBodyInst) {
      this.scene.remove(this.lootBodyInst);
      disposeObject3D(this.lootBodyInst);
      this.lootBodyInst = null;
    }
    if (this.lootGlowInst) {
      this.scene.remove(this.lootGlowInst);
      disposeObject3D(this.lootGlowInst);
      this.lootGlowInst = null;
    }
    this.lootBoxes.length = 0;
    if (this.supplyBodyInst) {
      this.scene.remove(this.supplyBodyInst);
      disposeObject3D(this.supplyBodyInst);
      this.supplyBodyInst = null;
    }
    if (this.supplyGlowInst) {
      this.scene.remove(this.supplyGlowInst);
      disposeObject3D(this.supplyGlowInst);
      this.supplyGlowInst = null;
    }
    this.supplyStations.length = 0;
    for (const st of this.zombieStationMeshes) {
      this.scene.remove(st.mesh);
      disposeObject3D(st.mesh);
    }
    for (const pw of this.powerups) {
      this.scene.remove(pw.mesh);
      disposeObject3D(pw.mesh);
    }
  }
}
