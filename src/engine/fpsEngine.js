// Motor principal FPS 3D con Three.js: escena del mundo + escena separada de viewmodel (sin clipping),
// pipeline PBR/IBL, skydome, sombras PCFSoft/blob, EffectComposer opcional, escalado dinámico y benchmark real.
import * as THREE from 'three';
import { Pass } from 'three/examples/jsm/postprocessing/Pass.js';
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/examples/jsm/postprocessing/RenderPass.js';
import { ShaderPass } from 'three/examples/jsm/postprocessing/ShaderPass.js';
import { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/examples/jsm/postprocessing/OutputPass.js';
import { FXAAShader } from 'three/examples/jsm/shaders/FXAAShader.js';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { buildMap } from '../maps/mapBuilder.js';
import { buildWeaponModel } from '../weapons/weaponBuilder.js';
import { WEAPON_BY_ID, MELEE_BY_ID, EQUIPMENT_BY_ID, WEAPON_CATALOG } from '../weapons/weaponCatalog.js';
import { computeWeaponStats } from '../weapons/attachmentCatalog.js';
import { getWeaponConfig, getActiveLoadout, getState, addReward, getWeaponDisplayInfo } from '../state/gameState.js';
import { PlayerController } from './playerController.js';
import { CombatSystem } from './combatSystem.js';
import { BotEntity, pickZombieTypeForWave, getSharedBotWeaponAsset, clearBotWeaponCache } from './botAI.js';
import { ModeManager } from './modeManager.js';
import { audio } from '../audio/audioEngine.js';
import { disposeObject3D } from '../utils/dispose3d.js';
import { probeHardware } from './hardwareProbe.js';
import { PerfMonitor } from './perfMonitor.js';
import { setupWorldLighting } from './lightingRig.js';
import { FxPool } from './fxPool.js';
import { assetManager } from '../assets/assetManager.js';
import { Spring1D, Spring3D, Pendulum2D, solveTwoBoneIK, getWeaponMotionProfile } from '../utils/motion.js';

function buildVariedBotWeaponPool(mapId = 'dust_arena', modeId = 'tdm') {
  const seedStr = `${mapId}|${modeId}`;
  let h = 2166136261;
  for (let i = 0; i < seedStr.length; i++) {
    h ^= seedStr.charCodeAt(i);
    h = Math.imul(h, 16777619) >>> 0;
  }
  const rng = () => {
    h = (Math.imul(h, 1664525) + 1013904223) >>> 0;
    return h / 4294967296;
  };
  const cats = ['ar', 'smg', 'shotgun', 'sniper', 'dmr', 'lmg', 'pistol'];
  const buckets = new Map(cats.map((c) => [c, []]));
  for (const w of WEAPON_CATALOG) {
    const key = buckets.has(w.category) ? w.category : 'ar';
    buckets.get(key).push(w.id);
  }
  for (const arr of buckets.values()) {
    for (let i = arr.length - 1; i > 0; i--) {
      const j = Math.floor(rng() * (i + 1));
      const tmp = arr[i];
      arr[i] = arr[j];
      arr[j] = tmp;
    }
  }
  const out = [];
  let added = true;
  while (added) {
    added = false;
    for (const c of cats) {
      const arr = buckets.get(c);
      if (arr.length > 0) {
        out.push(arr.shift());
        added = true;
      }
    }
  }
  return out.length > 0 ? out : ['m4a1'];
}

function createCarriedFlagClothMat(mainColor, accentColor) {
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
        float wave = sin(uv.x * 8.0 - uTime * 5.8 + uv.y * 1.6) * 0.035 * pin
                   + sin(uv.x * 14.0 - uTime * 9.0) * 0.01 * pin;
        p.z += wave;
        p.y += cos(uv.x * 6.0 - uTime * 4.5) * 0.008 * pin;
        vShade = 0.78 + 0.22 * cos(uv.x * 8.0 - uTime * 5.8);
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
        float border = max(step(vUv.y, 0.09), step(0.91, vUv.y));
        float emblem = step(length(vec2((vUv.x - 0.36) * 1.35, vUv.y - 0.5)), 0.18);
        vec3 col = mix(uColor, uAccent, clamp(stripe * 0.75 + border * 0.85 + emblem, 0.0, 1.0));
        gl_FragColor = vec4(col * vShade, 1.0);
      }
    `,
    side: THREE.DoubleSide,
  });
}

function createMuzzleFlashGeometry() {
  const parts = [];
  const pushPlane = (w, h, d, rz = 0, zOff = 0) => {
    const g = new THREE.BoxGeometry(w, h, d);
    if (rz) g.rotateZ(rz);
    if (zOff) g.translate(0, 0, zOff);
    const nonIdx = g.index ? g.toNonIndexed() : g.clone();
    g.dispose();
    parts.push(nonIdx);
  };
  pushPlane(0.082, 0.016, 0.004, 0, -0.008);
  pushPlane(0.016, 0.082, 0.004, 0, -0.008);
  pushPlane(0.066, 0.014, 0.004, Math.PI / 4, -0.01);
  pushPlane(0.066, 0.014, 0.004, -Math.PI / 4, -0.01);
  pushPlane(0.014, 0.014, 0.052, 0, -0.026);
  const merged = mergeGeometries(parts, false);
  for (const p of parts) p.dispose();
  return merged || new THREE.OctahedronGeometry(0.036, 0);
}

class ViewmodelRenderPass extends Pass {
  constructor(scene, camera) {
    super();
    this.scene = scene;
    this.camera = camera;
    this.needsSwap = false;
  }

  render(renderer, _writeBuffer, readBuffer) {
    const prevAutoClear = renderer.autoClear;
    renderer.autoClear = false;
    // Set render target BEFORE clearDepth so depth clears on the composer buffer
    renderer.setRenderTarget(this.renderToScreen ? null : readBuffer);
    renderer.clearDepth();
    renderer.render(this.scene, this.camera);
    renderer.autoClear = prevAutoClear;
  }
}

export class FpsEngine {
  constructor(container, callbacks = {}) {
    this.container = container;
    this.cb = callbacks;
    this.state = getState();
    const s = this.state.settings;

    this.hw = probeHardware();
    this.perfMonitor = new PerfMonitor();
    this.lightingRig = null;
    this.composer = null;
    this.fxaaPass = null;
    this.bloomPass = null;
    this.composerSig = '';

    const wantMsaa = s.antialiasMode === 'msaa' && s.postProcessing === 'off';
    this.renderer = new THREE.WebGLRenderer({
      antialias: wantMsaa,
      powerPreference: s.performanceMode ? 'low-power' : 'default',
    });
    this.msaaCreated = wantMsaa;
    this.renderer.autoClear = false;
    this.renderer.info.autoReset = false;
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.04;
    this.renderer.shadowMap.enabled = s.shadows === 'low' || s.shadows === 'medium' || s.shadows === 'high';
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    this.renderer.shadowMap.autoUpdate = false;
    container.appendChild(this.renderer.domElement);

    this.scene = new THREE.Scene();
    this.vmScene = new THREE.Scene();
    this.camera = new THREE.PerspectiveCamera(s.fov || 86, 16 / 9, 0.1, s.viewDistance || 220);
    this.vmCamera = new THREE.PerspectiveCamera(62, 16 / 9, 0.02, 20);

    // Tactical flashlight SpotLight attached to camera
    this.flashlight = new THREE.SpotLight(0xfef9c3, 0, 32, Math.PI / 6.2, 0.48, 1.1);
    this.flashlight.position.set(0.15, -0.1, 0);
    this.flashlight.target.position.set(0, -0.05, -12);
    this.camera.add(this.flashlight);
    this.camera.add(this.flashlight.target);

    // Viewmodel lights (calibrated for ACESFilmic + PBR camos)
    this.vmHemi = new THREE.HemisphereLight(0xe0f2fe, 0x334155, 1.05);
    this.vmScene.add(this.vmHemi);
    const vmKey = new THREE.DirectionalLight(0xfffaf0, 1.75);
    vmKey.position.set(1.5, 2.2, 2.0);
    this.vmScene.add(vmKey);
    const vmFill = new THREE.DirectionalLight(0xcbd5e1, 0.9);
    vmFill.position.set(-1.2, 0.6, 1.8);
    this.vmScene.add(vmFill);

    this.thermalBotMat = new THREE.MeshBasicMaterial({ color: '#ff6a00' });
    this.thermalActive = false;

    this.mapData = null;
    this.player = null;
    this.combat = null;
    this.fxPool = null;
    this.mode = null;
    this.bots = [];
    this.vmGroup = null;
    this.vmWeaponMesh = null;
    this.vmArms = null;
    this.muzzleFlashMesh = null;

    // Equipped weapons state
    this.slots = []; // [{slot, id, def, config, stats, mag, reserve, pap}]
    this.activeSlotIdx = 0;
    this.lethalState = { id: 'f1_frag', def: EQUIPMENT_BY_ID.f1_frag, count: 2 };
    this.tacticalState = { id: 'flashbang', def: EQUIPMENT_BY_ID.flashbang, count: 2 };

    // Weapon feel timers & spring physics
    this.firing = false;
    this.fireCooldown = 0;
    this.burstRemaining = 0;
    this.reloading = false;
    this.reloadTimer = 0;
    this.reloadDuration = 1.6;
    this.inspectTimer = 0;
    this.inspectDuration = 2.6;
    this.drawTimer = 0;
    this.drawDuration = 0.28;
    this.pumpCycleTimer = 0;
    this.boltCycleTimer = 0;
    this.cylinderAngle = 0;
    this.sprintPoseBlend = 0;
    this.sprintFireSuppressTimer = 0;
    this.isAds = false;
    this.adsBlend = 0;
    this.recoilPitch = 0;
    this.recoilKickZ = 0;
    this.muzzleFlashTimer = 0;
    this.meleeSwingTimer = 0;
    this.hitmarkerTimer = 0;
    this.hitmarkerHead = false;
    this.hitmarkerKill = false;
    this.killfeed = [];
    this.bannerMsg = '';
    this.bannerTimer = 0;
    this.damageNumbers = [];
    this.bobTime = 0;
    this.prevYaw = 0;
    this.prevPitch = 0;
    this.swayPos = new Spring3D(210, 22);
    this.swayRot = new Spring3D(190, 20);
    this.recoilSpring = new Spring3D(320, 24);
    this.recoilRotSpring = new Spring1D(260, 20);
    this.charmPendulum = new Pendulum2D(95, 6.5);
    this.vmScratch = {
      shoulderL: new THREE.Vector3(),
      shoulderR: new THREE.Vector3(),
      targetL: new THREE.Vector3(),
      targetR: new THREE.Vector3(),
      poleL: new THREE.Vector3(),
      poleR: new THREE.Vector3(),
      handQuatL: new THREE.Quaternion(),
      handQuatR: new THREE.Quaternion(),
      handBaseQ: new THREE.Quaternion(),
      handOffsetQ: new THREE.Quaternion(),
      wPos: new THREE.Vector3(),
      wRight: new THREE.Vector3(),
      wUp: new THREE.Vector3(),
      wFwd: new THREE.Vector3(),
      tmpE: new THREE.Euler(),
      tmpV: new THREE.Vector3(),
      magWorld: new THREE.Vector3(),
      boltWorld: new THREE.Vector3(),
    };

    // Weapon wheel state (works seamlessly under Pointer Lock)
    this.wheelOpen = false;
    this.wheelHoverIdx = 0;
    this.wheelVecX = 0;
    this.wheelVecY = 0;

    // Loop, telemetry & dynamic scaling state
    this.running = false;
    this.paused = false;
    this.matchRewarded = false;
    this.rafId = null;
    this.fps = 0;
    this.lastFrameTime = 0;
    this.prevWallTime = 0;
    this.lastHudPush = 0;
    this.frameCounter = 0;
    this.lastCalls = 0;
    this.lastTris = 0;
    this.activeRenderScale = s.renderScale || 0.85;
    this.dynParticleMult = 1.0;
    this.dynFogMult = 1.0;
    this.shadowCadence = s.shadows === 'low' ? 2 : 1;
    this.dynBelowTimer = 0;
    this.dynAboveTimer = 0;
    this.benchBaseYaw = 0;
    this.pointerLocked = false;
    this.dragLook = false;
    this.lastPointerX = 0;
    this.lastPointerY = 0;
    this.contextLost = false;
    this.contextLossCount = 0;
    this.flashlightOn = false;
    this.lastSlotIdx = 1;
    this.droppedWeapons = [];
    this.activeInteractPrompt = null;
    this.emergencySupplyCooldown = 0;
    this.lastShotDebug = null;
    this.botResupplyTotal = 0;
    this.botPickupTotal = 0;
    this.vmCarriedFlag = null;
    this.vmLeftGroup = null;
    this.vmWeaponLeftMesh = null;
    this.muzzleFlashLeftMesh = null;
    this.akimboNextHand = 'right';
    this.akimboKickL = 0;
    this.akimboKickR = 0;
    this.muzzleFlashLeftTimer = 0;
    this.burstCooldown = 0;

    this.bindInputs();
    this.resize();
  }

  startMatch({ modeId, mapId, zombieBots = 2 }) {
    this.clearWorld();
    const s = this.state.settings;
    audio.setVolumes({ master: s.audioMaster, sfx: s.audioSfx, muted: s.audioMuted });
    audio.unlock();

    this.activeRenderScale = s.renderScale || 0.85;
    this.dynParticleMult = 1.0;
    this.dynFogMult = 1.0;
    this.shadowCadence = s.shadows === 'low' ? 2 : 1;
    this.dynBelowTimer = 0;
    this.dynAboveTimer = 0;
    this.frameCounter = 0;
    this.perfMonitor.reset();

    const useDynamicShadows = s.shadows === 'low' || s.shadows === 'medium' || s.shadows === 'high';
    const maxAniso = Math.min(s.anisotropy || 1, this.hw.maxAnisotropy || 1);

    this.mapData = buildMap(mapId, {
      performanceMode: s.performanceMode,
      textureQuality: s.textureQuality || 512,
      anisotropy: maxAniso,
      castShadows: useDynamicShadows,
      propDensity: s.propDensity || 'medium',
      particles: s.particles !== false,
      lodBias: s.lodBias || 1.0,
    });
    this.scene.background = new THREE.Color(this.mapData.def.skyColor);
    this.scene.fog = new THREE.Fog(
      this.mapData.def.fogColor,
      this.mapData.def.fogNear,
      Math.min(this.mapData.def.fogFar, s.viewDistance || 220)
    );
    this.scene.add(this.mapData.group);
    this.scene.add(this.camera);

    // PBR/IBL lighting, skydome & calibrated PCFSoft shadows
    this.lightingRig = setupWorldLighting(this.scene, this.renderer, this.mapData.def, this.mapData, s, this.hw);
    if (this.lightingRig.envRT) {
      this.vmScene.environment = this.lightingRig.envRT.texture;
      if ('environmentIntensity' in this.vmScene) {
        this.vmScene.environmentIntensity = s.iblQuality === 'high' ? 0.68 : 0.48;
      }
      this.vmHemi.intensity = 0.68;
    } else {
      this.vmScene.environment = null;
      this.vmHemi.intensity = 1.15;
    }

    this.player = new PlayerController(this.mapData, this.camera, s);
    this.fxPool = new FxPool(this.scene, { performanceMode: s.performanceMode });
    this.combat = new CombatSystem(this.scene, this.mapData, this.fxPool);
    this.combat.setParticleBudget(s.particles !== false, s.particleBudget ?? 64, 1.0);
    this.mode = new ModeManager(modeId, this.mapData, this.scene, {
      zombieBots,
      timeLimit: s.matchTimeLimit || 480,
      performanceMode: s.performanceMode,
      castShadows: this.lightingRig.useShadowMap,
    });

    // Load active loadout
    const lo = getActiveLoadout();
    this.slots = [
      this.buildSlotEntry('primary', lo.primary),
      this.buildSlotEntry('secondary', lo.secondary),
      this.buildSlotEntry('melee', lo.melee),
    ];
    this.activeSlotIdx = 0;
    this.lastSlotIdx = 1;
    this.flashlightOn = Boolean(this.slots[0]?.stats?.hasFlashlight);
    this.emergencySupplyCooldown = 0;
    this.botResupplyTotal = 0;
    this.botPickupTotal = 0;
    this.lastShotDebug = null;
    this.activeInteractPrompt = null;
    this.lethalState = { id: lo.lethal, def: EQUIPMENT_BY_ID[lo.lethal] || EQUIPMENT_BY_ID.f1_frag, count: 2 };
    this.tacticalState = { id: lo.tactical, def: EQUIPMENT_BY_ID[lo.tactical] || EQUIPMENT_BY_ID.flashbang, count: 2 };

    // Spawn player (use ffaSpawns[0] for FFA/BR so bots use indices 1..N without overlapping!)
    const playerSpawnPool = (modeId === 'battle_royale' || modeId === 'ffa')
      ? this.mapData.ffaSpawns
      : this.mapData.teamSpawns.blue;
    const sp = playerSpawnPool[0] || [0, 0, 20];
    this.player.spawnAt(sp[0], sp[1] || 0, sp[2], 0, 0);
    this.prevYaw = this.player.yaw;
    this.prevPitch = this.player.pitch;
    this.sprintPoseBlend = 0;
    this.sprintFireSuppressTimer = 0;
    this.pumpCycleTimer = 0;
    this.boltCycleTimer = 0;
    this.cylinderAngle = 0;
    this.swayPos.reset();
    this.swayRot.reset();
    this.recoilSpring.reset();
    this.recoilRotSpring.reset(0);
    this.charmPendulum.reset();
    if (this.lightingRig.useShadowMap) {
      this.lightingRig.updateSunShadowFrustum(this.player.pos);
    }

    // Spawn bots based on mode
    this.spawnInitialBots(modeId, zombieBots);
    this.equipSlot(0, true);

    this.killfeed = [];
    this.damageNumbers = [];
    this.bannerMsg = '';
    this.bannerTimer = 0;
    this.wheelOpen = false;
    this.paused = false;
    this.matchRewarded = false;
    this.running = true;
    this.resize();
    this.configureComposer();
    const now = performance.now();
    this.lastFrameTime = now;
    this.prevWallTime = now;
    this.requestLoop();
    this.pushHud(true);
  }

  buildSlotEntry(slot, weaponId) {
    const def = slot === 'melee'
      ? (MELEE_BY_ID[weaponId] || MELEE_BY_ID.kabar)
      : (WEAPON_BY_ID[weaponId] || WEAPON_BY_ID.m4a1);
    const config = getWeaponConfig(def.id);
    const stats = computeWeaponStats(def, config);
    const fireMode = stats.defaultFireMode || (stats.semi ? 'semi' : stats.burst > 0 ? 'burst' : 'auto');
    return {
      slot,
      id: def.id,
      def,
      config,
      stats,
      fireMode,
      mag: stats.magSize,
      reserve: stats.reserve,
      pap: false,
    };
  }

  spawnInitialBots(modeId, zombieBots) {
    const s = this.state.settings;
    const perf = s.performanceMode;
    const shadowMode = s.shadows || 'off';
    const castShadows = shadowMode === 'low' || shadowMode === 'medium' || shadowMode === 'high';
    const commonOpts = {
      perf,
      shadowMode,
      castShadows,
      graphicsPreset: s.graphicsPreset,
      settings: s,
      hw: this.hw,
    };
    const totalBots = Math.max(4, Math.min(20, s.botCount || 10));
    const gunPool = buildVariedBotWeaponPool(this.mapData?.id || 'dust_arena', modeId);

    if (modeId === 'zombies') {
      for (let i = 0; i < zombieBots; i++) {
        const b = new BotEntity(i, {
          name: `Apoyo-${i + 1}`,
          team: 'blue',
          isSupportBot: true,
          weaponId: gunPool[i % gunPool.length],
          difficulty: 'normal',
          ...commonOpts,
        });
        const sp = this.mapData.teamSpawns.blue[(i + 1) % this.mapData.teamSpawns.blue.length];
        b.spawnAt(sp[0] + (i - 1) * 1.6, sp[1] || 0, sp[2]);
        this.scene.add(b.mesh);
        this.bots.push(b);
      }
      return;
    }

    if (modeId === 'battle_royale') {
      const ffaLen = Math.max(1, this.mapData.ffaSpawns.length);
      const count = Math.min(Math.max(8, ffaLen - 1), s.brBotCount || 15);
      for (let i = 0; i < count; i++) {
        const spIdx = (i + 1) % ffaLen;
        const sp = this.mapData.ffaSpawns[spIdx];
        const jitter = i + 1 >= ffaLen ? (Math.random() - 0.5) * 4.5 : 0;
        const b = new BotEntity(i, {
          team: `br_${i}`,
          weaponId: gunPool[i % gunPool.length],
          difficulty: s.botDifficulty,
          brMode: true,
          ...commonOpts,
        });
        b.ffaEnemy = true;
        b.spawnAt(sp[0] + jitter, sp[1] || 0, sp[2] - jitter);
        this.scene.add(b.mesh);
        this.bots.push(b);
      }
      return;
    }

    if (modeId === 'ffa') {
      const ffaLen = Math.max(1, this.mapData.ffaSpawns.length);
      for (let i = 0; i < totalBots; i++) {
        const sp = this.mapData.ffaSpawns[(i + 1) % ffaLen];
        const jitter = i + 1 >= ffaLen ? (Math.random() - 0.5) * 3.5 : 0;
        const b = new BotEntity(i, {
          team: `ffa_${i}`,
          weaponId: gunPool[i % gunPool.length],
          difficulty: s.botDifficulty,
          ...commonOpts,
        });
        b.ffaEnemy = true;
        b.spawnAt(sp[0] + jitter, sp[1] || 0, sp[2] - jitter);
        this.scene.add(b.mesh);
        this.bots.push(b);
      }
      return;
    }

    // Team modes: TDM, Domination, CTF, Kill Confirmed
    const half = Math.max(2, Math.floor(totalBots / 2));
    for (let i = 0; i < half - 1; i++) {
      const sp = this.mapData.teamSpawns.blue[(i + 1) % this.mapData.teamSpawns.blue.length];
      const b = new BotEntity(i, {
        team: 'blue', weaponId: gunPool[i % gunPool.length], difficulty: s.botDifficulty, ...commonOpts,
      });
      b.spawnAt(sp[0], sp[1] || 0, sp[2]);
      this.scene.add(b.mesh);
      this.bots.push(b);
    }
    for (let i = 0; i < half; i++) {
      const sp = this.mapData.teamSpawns.red[i % this.mapData.teamSpawns.red.length];
      const b = new BotEntity(half + i, {
        team: 'red', weaponId: gunPool[(half - 1 + i) % gunPool.length], difficulty: s.botDifficulty, ...commonOpts,
      });
      b.spawnAt(sp[0], sp[1] || 0, sp[2]);
      this.scene.add(b.mesh);
      this.bots.push(b);
    }
  }

  spawnZombie(wave, forceType = null) {
    const s = this.state.settings;
    const shadowMode = s.shadows || 'off';
    const castShadows = shadowMode === 'low' || shadowMode === 'medium' || shadowMode === 'high';
    const zType = forceType || pickZombieTypeForWave(wave);
    const waveMult = 1 + (wave - 1) * 0.22;
    const b = new BotEntity(Math.floor(Math.random() * 100000), {
      name: zType === 'boss' ? 'JEFE ZOMBIE' : zType === 'brute' ? 'Bruto' : zType === 'explosive' ? 'Explosivo' : zType === 'runner' ? 'Corredor' : 'Zombie',
      team: 'zombie',
      isZombie: true,
      zombieType: zType,
      waveMult,
      perf: s.performanceMode,
      shadowMode,
      castShadows,
      graphicsPreset: s.graphicsPreset,
      settings: s,
      hw: this.hw,
    });
    const list = this.mapData.teamSpawns.red;
    const sp = list[Math.floor(Math.random() * list.length)];
    b.spawnAt(sp[0] + (Math.random() - 0.5) * 4, sp[1] || 0, sp[2] + (Math.random() - 0.5) * 4);
    if (this.thermalActive) b.setThermalHighlight(true, this.thermalBotMat);
    this.scene.add(b.mesh);
    this.bots.push(b);
    return b;
  }

  ensureFpArms() {
    if (this.vmArms) return this.vmArms;
    if (!assetManager.has('fp_arms')) return null;
    const armsModel = assetManager.cloneModel('fp_arms');
    if (!armsModel) return null;

    const s = this.state.settings;
    const hasEmbedded = assetManager.hasEmbeddedMap('fp_arms');
    const armsMat = hasEmbedded ? null : assetManager.getFpArmsMaterial(s, this.hw);
    armsModel.traverse((o) => {
      if (o.isSkinnedMesh || o.isMesh) {
        if (armsMat) o.material = armsMat;
        o.castShadow = false;
        o.receiveShadow = false;
        o.frustumCulled = false;
      }
    });

    const upperL = armsModel.getObjectByName('upperarm_L');
    const foreL = armsModel.getObjectByName('forearm_L');
    const handL = armsModel.getObjectByName('hand_L');
    const upperR = armsModel.getObjectByName('upperarm_R');
    const foreR = armsModel.getObjectByName('forearm_R');
    const handR = armsModel.getObjectByName('hand_R');
    if (!upperL || !foreL || !handL || !upperR || !foreR || !handR) {
      disposeObject3D(armsModel);
      return null;
    }

    this.vmScene.add(armsModel);
    this.vmArms = {
      group: armsModel,
      upperL,
      foreL,
      handL,
      upperR,
      foreR,
      handR,
      l1L: foreL.position.length() || 0.27,
      l2L: handL.position.length() || 0.25,
      l1R: foreR.position.length() || 0.26,
      l2R: handR.position.length() || 0.24,
    };
    return this.vmArms;
  }

  ensureVmCarriedFlag(team = 'red') {
    if (this.vmCarriedFlag && this.vmCarriedFlag.userData.team === team) return this.vmCarriedFlag;
    if (this.vmCarriedFlag) {
      this.vmScene.remove(this.vmCarriedFlag);
      disposeObject3D(this.vmCarriedFlag);
      this.vmCarriedFlag = null;
    }
    const g = new THREE.Group();
    g.userData = { team };
    g.scale.setScalar(0.72);
    g.position.set(-0.56, -0.52, -0.72);
    g.rotation.set(0.08, 0.16, 0.18);

    const poleMat = new THREE.MeshStandardMaterial({ color: '#cbd5e1', roughness: 0.28, metalness: 0.85 });
    const gripMat = new THREE.MeshStandardMaterial({ color: '#1e293b', roughness: 0.82, metalness: 0.18 });
    const brassMat = new THREE.MeshStandardMaterial({ color: '#d4af37', roughness: 0.26, metalness: 0.88 });

    const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.011, 0.013, 0.84, 8), poleMat);
    pole.position.y = 0.28;
    const grip = new THREE.Mesh(new THREE.CylinderGeometry(0.017, 0.017, 0.18, 8), gripMat);
    grip.position.y = 0.0;
    const collarA = new THREE.Mesh(new THREE.CylinderGeometry(0.016, 0.016, 0.022, 8), brassMat);
    collarA.position.y = 0.44;
    const collarB = new THREE.Mesh(new THREE.CylinderGeometry(0.016, 0.016, 0.022, 8), brassMat);
    collarB.position.y = 0.66;
    const finial = new THREE.Mesh(new THREE.SphereGeometry(0.024, 10, 8), brassMat);
    finial.position.y = 0.71;

    const clothGeo = new THREE.PlaneGeometry(0.38, 0.24, 12, 4);
    clothGeo.translate(0.19, 0, 0);
    const mainCol = team === 'blue' ? '#2563eb' : '#dc2626';
    const accCol = team === 'blue' ? '#38bdf8' : '#fde047';
    const clothMat = createCarriedFlagClothMat(mainCol, accCol);
    const cloth = new THREE.Mesh(clothGeo, clothMat);
    cloth.position.set(0.012, 0.55, 0);
    g.userData.clothMat = clothMat;

    g.add(pole, grip, collarA, collarB, finial, cloth);
    g.visible = false;
    this.vmScene.add(g);
    this.vmCarriedFlag = g;
    return g;
  }

  syncFlashlightIntensity() {
    const w = this.getActiveWeapon();
    const on = Boolean(this.flashlightOn && this.player?.alive);
    if (this.flashlight) {
      this.flashlight.intensity = on ? (w?.stats?.hasFlashlight ? 4.0 : 3.2) : 0;
    }
    if (this.vmWeaponMesh) {
      this.vmWeaponMesh.traverse((o) => {
        if (!o.isMesh || !o.material) return;
        const m = o.material;
        if (m.name === 'mat_fl_lens' && m.emissive) {
          m.emissive.set(on ? '#fef9c3' : '#1e293b');
          m.emissiveIntensity = on ? 1.8 : 0.1;
        }
      });
    }
  }

  toggleFlashlight() {
    if (!this.player?.alive || this.paused) return;
    this.flashlightOn = !this.flashlightOn;
    this.syncFlashlightIntensity();
    audio.playUiClick();
    this.notify(this.flashlightOn ? 'LINTERNA TÁCTICA: ENCENDIDA' : 'LINTERNA TÁCTICA: APAGADA');
  }

  quickSwitchLastWeapon() {
    if (!this.player?.alive || this.paused || this.slots.length < 2) return;
    const target = (this.lastSlotIdx !== this.activeSlotIdx && this.slots[this.lastSlotIdx])
      ? this.lastSlotIdx
      : (this.activeSlotIdx === 0 ? 1 : 0);
    this.equipSlot(target);
    if (this.wheelOpen) this.closeWeaponWheel(false);
  }

  cycleFireMode() {
    if (!this.player?.alive || this.paused) return false;
    const w = this.getActiveWeapon();
    if (!w || w.slot === 'melee') return false;
    if (!w.stats?.hasSelectFire || !Array.isArray(w.stats.availableFireModes) || w.stats.availableFireModes.length < 2) {
      this.notify('Esta arma no tiene Selector de Fuego equipado');
      audio.playEmpty();
      return false;
    }
    const modes = w.stats.availableFireModes;
    const idx = Math.max(0, modes.indexOf(w.fireMode));
    w.fireMode = modes[(idx + 1) % modes.length];
    this.burstRemaining = 0;
    this.burstCooldown = 0;
    const labelMap = { auto: 'AUTOMÁTICO', burst: 'RÁFAGA ×3', semi: 'SEMIAUTOMÁTICO' };
    if (typeof audio.playFireSelector === 'function') audio.playFireSelector();
    else audio.playUiClick();
    this.notify(`MODO DE FUEGO: ${labelMap[w.fireMode] || w.fireMode.toUpperCase()}`);
    return true;
  }

  equipSlot(idx, silent = false) {
    if (idx < 0 || idx >= this.slots.length) return;
    if (idx !== this.activeSlotIdx && this.slots[this.activeSlotIdx]) {
      this.lastSlotIdx = this.activeSlotIdx;
    }
    const nextEntry = this.slots[idx];
    const nextProf = getWeaponMotionProfile(nextEntry.def);
    this.activeSlotIdx = idx;
    this.reloading = false;
    this.inspectTimer = 0;
    this.drawDuration = nextProf.drawDuration * (nextEntry.stats?.drawMult || 1.0);
    this.drawTimer = this.drawDuration;
    this.pumpCycleTimer = 0;
    this.boltCycleTimer = 0;
    this.cylinderAngle = 0;
    this.sprintPoseBlend = 0;
    this.sprintFireSuppressTimer = 0;
    this.isAds = false;
    this.adsBlend = 0;
    this.burstRemaining = 0;
    this.burstCooldown = 0;
    this.akimboNextHand = 'right';
    this.akimboKickL = 0;
    this.akimboKickR = 0;
    this.muzzleFlashLeftTimer = 0;
    this.charmPendulum.reset();

    if (this.vmGroup) {
      this.vmScene.remove(this.vmGroup);
      disposeObject3D(this.vmGroup);
      this.vmGroup = null;
      this.vmWeaponMesh = null;
      this.muzzleFlashMesh = null;
    }
    if (this.vmLeftGroup) {
      this.vmScene.remove(this.vmLeftGroup);
      disposeObject3D(this.vmLeftGroup);
      this.vmLeftGroup = null;
      this.vmWeaponLeftMesh = null;
      this.muzzleFlashLeftMesh = null;
    }
    const entry = this.slots[idx];
    const cfg = entry.pap
      ? { ...entry.config, camo: 'dark_matter', finish: 'neon' }
      : entry.config;
    const s = this.state.settings;
    const buildOpts = {
      performanceMode: s.performanceMode,
      showLaserBeam: true,
      textureQuality: s.textureQuality || 512,
      anisotropy: Math.min(s.anisotropy || 1, this.hw.maxAnisotropy || 1),
    };

    this.vmGroup = new THREE.Group();
    this.vmWeaponMesh = buildWeaponModel(entry.def, cfg, buildOpts);
    this.vmGroup.add(this.vmWeaponMesh);

    const mp = this.vmWeaponMesh.userData.muzzlePoint || new THREE.Vector3(0, 0, -0.5);
    this.muzzleFlashMesh = new THREE.Mesh(
      createMuzzleFlashGeometry(),
      new THREE.MeshBasicMaterial({
        color: '#fde68a',
        transparent: true,
        opacity: 0.56,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
        side: THREE.DoubleSide,
      })
    );
    this.muzzleFlashMesh.position.copy(mp);
    this.muzzleFlashMesh.visible = false;
    this.vmWeaponMesh.add(this.muzzleFlashMesh);

    if (entry.stats?.isAkimbo && entry.slot !== 'melee') {
      this.vmLeftGroup = new THREE.Group();
      this.vmWeaponLeftMesh = buildWeaponModel(entry.def, cfg, buildOpts);
      this.vmLeftGroup.add(this.vmWeaponLeftMesh);
      const mpL = this.vmWeaponLeftMesh.userData.muzzlePoint || mp;
      this.muzzleFlashLeftMesh = new THREE.Mesh(
        createMuzzleFlashGeometry(),
        new THREE.MeshBasicMaterial({
          color: '#fde68a',
          transparent: true,
          opacity: 0.56,
          blending: THREE.AdditiveBlending,
          depthWrite: false,
          side: THREE.DoubleSide,
        })
      );
      this.muzzleFlashLeftMesh.position.copy(mpL);
      this.muzzleFlashLeftMesh.visible = false;
      this.vmWeaponLeftMesh.add(this.muzzleFlashLeftMesh);
      this.vmScene.add(this.vmLeftGroup);
    }

    this.syncFlashlightIntensity();

    this.vmScene.add(this.vmGroup);
    this.ensureFpArms();
    if (!silent) audio.playUiClick();
  }

  getActiveWeapon() {
    return this.slots[this.activeSlotIdx];
  }

  disposeComposer() {
    if (this.composer) {
      this.composer.renderTarget1?.dispose?.();
      this.composer.renderTarget2?.dispose?.();
      if (Array.isArray(this.composer.passes)) {
        for (const p of this.composer.passes) {
          p.dispose?.();
        }
      }
      this.composer = null;
    }
    this.fxaaPass = null;
    this.bloomPass = null;
    this.composerSig = '';
  }

  configureComposer() {
    const s = this.state.settings;
    // Strict anti-contradiction rule: NEVER use EffectComposer on ultra_low, performance, or balanced
    const disallowComposer = s.graphicsPreset === 'ultra_low'
      || s.graphicsPreset === 'performance'
      || s.graphicsPreset === 'balanced';
    const wantPost = !disallowComposer && (s.postProcessing === 'light' || s.postProcessing === 'ultra');
    const wantFxaa = !disallowComposer && s.antialiasMode === 'fxaa';

    if (!wantPost && !wantFxaa) {
      this.disposeComposer();
      return;
    }

    const sig = `${s.postProcessing}|${wantFxaa ? 'fxaa' : 'no'}|${wantPost ? 'post' : 'no'}`;
    if (this.composer && this.composerSig === sig) {
      this.updateComposerSize();
      return;
    }

    this.disposeComposer();
    const bufSize = new THREE.Vector2();
    this.renderer.getDrawingBufferSize(bufSize);
    const bw = Math.max(1, bufSize.x);
    const bh = Math.max(1, bufSize.y);

    this.composer = new EffectComposer(this.renderer);
    this.composer.addPass(new RenderPass(this.scene, this.camera));
    this.composer.addPass(new ViewmodelRenderPass(this.vmScene, this.vmCamera));

    if (s.postProcessing === 'ultra') {
      this.bloomPass = new UnrealBloomPass(new THREE.Vector2(bw, bh), 0.16, 0.32, 0.92);
      this.composer.addPass(this.bloomPass);
    }

    this.composer.addPass(new OutputPass());

    if (wantFxaa) {
      this.fxaaPass = new ShaderPass(FXAAShader);
      this.fxaaPass.uniforms.resolution.value.set(1 / bw, 1 / bh);
      this.composer.addPass(this.fxaaPass);
    }

    this.composerSig = sig;
  }

  updateComposerSize() {
    if (!this.composer) return;
    const bufSize = new THREE.Vector2();
    this.renderer.getDrawingBufferSize(bufSize);
    const bw = Math.max(1, bufSize.x);
    const bh = Math.max(1, bufSize.y);
    const w = this.container.clientWidth || window.innerWidth;
    const h = this.container.clientHeight || window.innerHeight;
    this.composer.setPixelRatio(this.renderer.getPixelRatio());
    this.composer.setSize(w, h);
    if (this.bloomPass) this.bloomPass.setSize(bw, bh);
    if (this.fxaaPass?.uniforms?.resolution) {
      this.fxaaPass.uniforms.resolution.value.set(1 / bw, 1 / bh);
    }
  }

  clearWorld() {
    this.running = false;
    if (this.rafId) {
      cancelAnimationFrame(this.rafId);
      this.rafId = null;
    }
    this.perfMonitor.cancelBenchmark();
    this.setThermalOverlay(false);
    if (this.combat) this.combat.clearAll();
    if (this.fxPool) {
      this.fxPool.dispose();
      this.fxPool = null;
    }
    if (this.mode) this.mode.dispose();
    for (const d of this.droppedWeapons) {
      this.scene.remove(d.group);
      disposeObject3D(d.group);
    }
    this.droppedWeapons = [];
    this.activeInteractPrompt = null;
    this.vmScene.environment = null;
    if (this.lightingRig) {
      this.lightingRig.dispose();
      this.lightingRig = null;
    }
    this.disposeComposer();
    while (this.scene.children.length > 0) {
      const child = this.scene.children[0];
      this.scene.remove(child);
      if (child !== this.camera) disposeObject3D(child);
    }
    if (this.vmGroup) {
      this.vmScene.remove(this.vmGroup);
      disposeObject3D(this.vmGroup);
      this.vmGroup = null;
      this.vmWeaponMesh = null;
      this.muzzleFlashMesh = null;
    }
    if (this.vmLeftGroup) {
      this.vmScene.remove(this.vmLeftGroup);
      disposeObject3D(this.vmLeftGroup);
      this.vmLeftGroup = null;
      this.vmWeaponLeftMesh = null;
      this.muzzleFlashLeftMesh = null;
    }
    if (this.vmArms) {
      this.vmScene.remove(this.vmArms.group);
      disposeObject3D(this.vmArms.group);
      this.vmArms = null;
    }
    if (this.vmCarriedFlag) {
      this.vmScene.remove(this.vmCarriedFlag);
      disposeObject3D(this.vmCarriedFlag);
      this.vmCarriedFlag = null;
    }
    if (this.flashlight) this.flashlight.intensity = 0;
    this.bots = [];
    clearBotWeaponCache();
  }

  setThermalOverlay(enabled) {
    if (this.thermalActive === enabled) return;
    this.thermalActive = enabled;
    for (const b of this.bots) {
      b.setThermalHighlight(enabled, this.thermalBotMat);
    }
  }

  notify(msg) {
    this.bannerMsg = msg;
    this.bannerTimer = 2.6;
  }

  pushFeed(killer, victim, weapon, headshot = false, team = 'blue') {
    this.killfeed.unshift({ killer, victim, weapon, headshot, team, t: 5.5 });
    if (this.killfeed.length > 6) this.killfeed.length = 6;
  }

  triggerExplosiveZombie(zBot) {
    if (!this.combat || !zBot) return;
    this.combat.spawnExplosionFx(zBot.pos, 5.2, '#a3e635');
    for (const other of this.bots) {
      if (!other.alive || other === zBot || !other.isZombie) continue;
      const d = other.pos.distanceTo(zBot.pos);
      if (d < 4.8) {
        other.takeDamage(Math.round(70 * (1 - d / 5.5)), 0.8);
      }
    }
    if (this.player?.alive) {
      const pd = this.player.pos.distanceTo(zBot.pos);
      if (pd < 3.5) {
        const splash = Math.round(24 * (1 - pd / 3.8));
        if (splash > 0 && this.player.takeDamage(splash, zBot.pos, 0.6)) {
          this.mode.onKill({ victimIsPlayer: true, victimPos: this.player.pos });
        }
      }
    }
  }

  handleHitBot(bot, dmg, headshot, weaponName, attackerIsPlayer = true) {
    if (!bot.alive) return false;
    const w = this.getActiveWeapon();
    let finalDmg = dmg;
    if (this.mode.modeId === 'zombies' && this.mode.instaKillTimer > 0 && bot.isZombie) {
      finalDmg = 9999;
    }
    if (w?.pap && attackerIsPlayer) finalDmg = Math.round(finalDmg * 2.0);
    if (this.mode.playerPerks.has('double_tap') && attackerIsPlayer) finalDmg = Math.round(finalDmg * 1.35);

    const killed = bot.takeDamage(finalDmg, w?.stats?.armorPen || 0.45);
    if (attackerIsPlayer) {
      this.hitmarkerKill = Boolean(killed);
      this.hitmarkerTimer = killed ? 0.24 : 0.16;
      this.hitmarkerHead = headshot;
      if (this.state.settings.showDamageNumbers) {
        this.damageNumbers.push({
          dmg: finalDmg,
          head: headshot,
          life: 0.52,
          maxLife: 0.52,
          ox: (Math.random() - 0.5) * 34,
          id: Math.random(),
        });
        if (this.damageNumbers.length > 8) this.damageNumbers.shift();
      }
      if (killed) {
        this.pushFeed(this.state.profile.name, bot.name, weaponName, headshot, 'blue');
        this.mode.onKill({ killerIsPlayer: true, victimBot: bot });
        if (this.mode.modeId === 'zombies' && bot.zombieType === 'explosive') {
          this.triggerExplosiveZombie(bot);
        }
      }
    } else if (killed) {
      this.pushFeed('Bot Aliado', bot.name, weaponName, headshot, 'blue');
      this.mode.onKill({ killerIsPlayer: false, victimBot: bot });
      if (this.mode.modeId === 'zombies' && bot.zombieType === 'explosive') {
        this.triggerExplosiveZombie(bot);
      }
    }
    return killed;
  }

  spawnDroppedWeapon(weaponId, pos, mag = null, reserve = null) {
    const wDef = WEAPON_BY_ID[weaponId];
    if (!wDef || !pos) return null;
    // Cap at 10 active drops FIFO
    while (this.droppedWeapons.length >= 10) {
      const old = this.droppedWeapons.shift();
      this.scene.remove(old.group);
      disposeObject3D(old.group);
    }
    const wAsset = getSharedBotWeaponAsset(wDef.id, this.state.settings.performanceMode);
    const group = new THREE.Group();
    const gun = new THREE.Mesh(wAsset.geo, wAsset.mat);
    gun.position.y = 0.42;
    gun.rotation.z = Math.PI * 0.14;
    gun.scale.setScalar(1.08);
    const ring = new THREE.Mesh(
      new THREE.RingGeometry(0.42, 0.56, 18),
      new THREE.MeshBasicMaterial({ color: '#facc15', transparent: true, opacity: 0.78, side: THREE.DoubleSide, depthWrite: false })
    );
    ring.rotation.x = -Math.PI / 2;
    ring.position.y = 0.06;
    group.add(gun, ring);
    group.position.set(pos.x, pos.y || 0, pos.z);
    this.scene.add(group);

    const defMag = wDef.stats.magSize || 20;
    const defRes = wDef.stats.reserve || defMag * 3;
    const entry = {
      id: Math.random(),
      weaponId: wDef.id,
      name: wDef.name,
      slot: wDef.slot === 'secondary' ? 'secondary' : 'primary',
      mag: mag !== null ? Math.max(1, Math.min(defMag, Math.round(mag))) : Math.max(1, Math.round(defMag * 0.75)),
      reserve: reserve !== null ? Math.max(defMag, Math.min(defRes, Math.round(reserve))) : Math.max(defMag, Math.round(defRes * 0.6)),
      group,
      gun,
      ring,
      pos: new THREE.Vector3(pos.x, pos.y || 0, pos.z),
      life: 28,
    };
    this.droppedWeapons.push(entry);
    return entry;
  }

  updateDroppedWeapons(dt) {
    for (let i = this.droppedWeapons.length - 1; i >= 0; i--) {
      const d = this.droppedWeapons[i];
      d.life -= dt;
      d.gun.rotation.y += dt * 1.4;
      d.gun.position.y = 0.40 + Math.sin(d.life * 3.0 + i) * 0.06;
      if (d.life <= 0) {
        this.scene.remove(d.group);
        disposeObject3D(d.group);
        this.droppedWeapons.splice(i, 1);
      }
    }
  }

  updateInteractPrompt() {
    this.activeInteractPrompt = null;
    if (!this.player?.alive) return;

    // 1) Nearest dropped weapon (< 2.5m)
    let bestDrop = null;
    let bestDropD = 2.5;
    for (const d of this.droppedWeapons) {
      const dist = Math.hypot(this.player.pos.x - d.pos.x, this.player.pos.z - d.pos.z);
      if (dist < bestDropD) {
        bestDropD = dist;
        bestDrop = d;
      }
    }
    if (bestDrop) {
      this.activeInteractPrompt = {
        kind: 'weapon_drop',
        drop: bestDrop,
        label: bestDrop.name,
        text: `Pulsa [E] — Recoger ${bestDrop.name} (${bestDrop.mag}/${bestDrop.reserve})`,
      };
      return;
    }

    // 2) Supply station in ALL modes (< 3.2m)
    const sups = this.mode?.supplyStations || [];
    for (const st of sups) {
      const dist = Math.hypot(this.player.pos.x - st.x, this.player.pos.z - st.z);
      if (dist < 3.2) {
        const totalAmmo = this.slots.reduce((acc, sl) => acc + (sl.slot !== 'melee' ? (sl.mag + sl.reserve) : 0), 0);
        const emergency = totalAmmo <= 6 && (this.mode?.playerPoints || 0) < 150 && this.emergencySupplyCooldown <= 0;
        this.activeInteractPrompt = {
          kind: 'supply',
          station: st,
          emergency,
          cost: emergency ? 0 : 150,
          label: st.label || 'Suministros',
          text: emergency
            ? `Pulsa [E] — ${st.label || 'Suministros'} (Recarga de emergencia GRATIS)`
            : `Pulsa [E] — ${st.label || 'Suministros'} (150 pts: Munición + Equipo)`,
        };
        return;
      }
    }

    // 3) Zombie stations (< 3.4m)
    if (this.mode?.modeId === 'zombies' && this.mode.interactPrompt) {
      const st = this.mode.interactPrompt;
      this.activeInteractPrompt = {
        kind: 'zombie_station',
        station: st,
        label: st.label,
        cost: st.cost,
        text: `Pulsa [E] — ${st.label} (${st.cost} pts)`,
      };
    }
  }

  tryInteract() {
    this.updateInteractPrompt();
    const p = this.activeInteractPrompt;
    if (!p) return false;
    if (p.kind === 'weapon_drop') {
      const drop = p.drop;
      const idx = this.droppedWeapons.indexOf(drop);
      if (idx < 0) return false;
      const targetSlotIdx = this.getActiveWeapon()?.slot === 'melee'
        ? (drop.slot === 'secondary' ? 1 : 0)
        : this.activeSlotIdx;
      const prev = this.slots[targetSlotIdx];
      const nextEntry = this.buildSlotEntry(targetSlotIdx === 1 ? 'secondary' : 'primary', drop.weaponId);
      nextEntry.mag = Math.min(nextEntry.stats.magSize, Math.max(1, drop.mag));
      nextEntry.reserve = Math.min(nextEntry.stats.reserve, Math.max(nextEntry.stats.magSize, drop.reserve));
      const dropPos = drop.pos.clone();
      this.scene.remove(drop.group);
      disposeObject3D(drop.group);
      this.droppedWeapons.splice(idx, 1);

      if (prev && prev.slot !== 'melee') {
        this.spawnDroppedWeapon(prev.id, dropPos, prev.mag, prev.reserve);
      }
      this.slots[targetSlotIdx] = nextEntry;
      this.equipSlot(targetSlotIdx, false);
      audio.playPickup();
      this.notify(`RECOGIÓ ${nextEntry.def.name} (${nextEntry.mag}/${nextEntry.reserve})`);
      this.updateInteractPrompt();
      return true;
    }
    if (p.kind === 'supply') {
      if (p.emergency) {
        this.emergencySupplyCooldown = 12;
        for (const sl of this.slots) {
          if (sl.slot !== 'melee') {
            sl.mag = sl.stats.magSize;
            sl.reserve = Math.max(sl.reserve, Math.round(sl.stats.reserve * 0.5));
          }
        }
        audio.playPickup();
        this.notify('¡RECARGA DE EMERGENCIA COMPLETADA!');
        this.updateInteractPrompt();
        return true;
      }
      if ((this.mode?.playerPoints || 0) < 150) {
        this.notify('Necesitas 150 pts para reabastecerte');
        audio.playEmpty();
        return false;
      }
      this.mode.playerPoints -= 150;
      for (const sl of this.slots) {
        if (sl.slot !== 'melee') {
          sl.mag = sl.stats.magSize;
          sl.reserve = sl.stats.reserve;
        }
      }
      this.lethalState.count = Math.min(3, this.lethalState.count + 1);
      this.tacticalState.count = Math.min(3, this.tacticalState.count + 1);
      audio.playPickup();
      this.notify('¡SUMINISTROS: Munición máxima + equipo!');
      this.updateInteractPrompt();
      return true;
    }
    if (p.kind === 'zombie_station') {
      this.tryInteractStation();
      return true;
    }
    return false;
  }

  getBotSupplyOrWeaponGoal(bot) {
    let best = null;
    let bestD = 32;
    for (const d of this.droppedWeapons) {
      const dist = Math.hypot(d.pos.x - bot.pos.x, d.pos.z - bot.pos.z);
      if (dist < bestD) {
        bestD = dist;
        best = { kind: 'drop', x: d.pos.x, z: d.pos.z, drop: d };
      }
    }
    const sups = this.mode?.supplyStations || [];
    for (const st of sups) {
      const dist = Math.hypot(st.x - bot.pos.x, st.z - bot.pos.z);
      if (dist < bestD) {
        bestD = dist;
        best = { kind: 'station', x: st.x, z: st.z, station: st };
      }
    }
    return best;
  }

  tryBotPickupWeapon(bot) {
    for (let i = 0; i < this.droppedWeapons.length; i++) {
      const d = this.droppedWeapons[i];
      if (Math.hypot(d.pos.x - bot.pos.x, d.pos.z - bot.pos.z) < 2.8) {
        bot.setWeapon(d.weaponId, this.state.settings.performanceMode);
        this.scene.remove(d.group);
        disposeObject3D(d.group);
        this.droppedWeapons.splice(i, 1);
        this.botPickupTotal += 1;
        return true;
      }
    }
    return false;
  }

  tryBotResupply(bot) {
    const sups = this.mode?.supplyStations || [];
    for (const st of sups) {
      if (Math.hypot(st.x - bot.pos.x, st.z - bot.pos.z) < 3.4) {
        bot.refillAmmo();
        this.botResupplyTotal += 1;
        return true;
      }
    }
    return false;
  }

  computeMuzzleWorldPosition(_dir, hand = 'right') {
    const camFov = Math.max(20, this.camera.fov || 86);
    const vmFov = Math.max(20, this.vmCamera.fov || 62);
    const fovRatio = Math.tan(THREE.MathUtils.degToRad(camFov * 0.5)) / Math.tan(THREE.MathUtils.degToRad(vmFov * 0.5));
    const useLeft = hand === 'left' && this.vmLeftGroup && this.vmWeaponLeftMesh;
    const grp = useLeft ? this.vmLeftGroup : this.vmGroup;
    const mesh = useLeft ? this.vmWeaponLeftMesh : this.vmWeaponMesh;
    const mp = (mesh?.userData?.muzzlePoint || new THREE.Vector3(0, 0.02, -0.5)).clone();
    if (grp && mesh) {
      grp.updateMatrixWorld(true);
      mesh.localToWorld(mp);
    }
    const cz = Math.min(-0.28, mp.z);
    const camOffset = new THREE.Vector3(mp.x * fovRatio, mp.y * fovRatio, cz);
    const muzzleWorld = camOffset.clone().applyQuaternion(this.camera.quaternion).add(this.camera.position);
    return { muzzleWorld, camOffset };
  }

  tryInteractStation() {
    if (this.mode.modeId !== 'zombies' || !this.mode.interactPrompt) return;
    const st = this.mode.interactPrompt;
    const w = this.getActiveWeapon();

    if (st.type === 'pap') {
      if (!w || w.slot === 'melee') {
        this.notify('Equipa un arma de fuego para Pack-a-Punch');
        audio.playEmpty();
        return;
      }
      if (w.pap) {
        this.notify('¡Esta arma ya está mejorada con Pack-a-Punch!');
        audio.playEmpty();
        return;
      }
    } else if (st.type === 'perk' && this.mode.playerPerks.has(st.id)) {
      this.notify(`Ya posees ${st.label}`);
      audio.playEmpty();
      return;
    }

    if (this.mode.playerPoints < st.cost) {
      this.notify(`Necesitas ${st.cost} pts`);
      audio.playEmpty();
      return;
    }
    this.mode.playerPoints -= st.cost;
    audio.playPickup();

    if (st.type === 'mystery') {
      const primaries = WEAPON_CATALOG.filter((wp) => wp.slot === 'primary');
      const rnd = primaries[Math.floor(Math.random() * primaries.length)];
      this.slots[0] = this.buildSlotEntry('primary', rnd.id);
      this.equipSlot(0);
      this.notify(`¡Caja Misteriosa: ${rnd.name}!`);
    } else if (st.type === 'pap') {
      const papMag = Math.round(w.stats.magSize * 1.5);
      const papRes = Math.round(w.stats.reserve * 1.8);
      w.pap = true;
      w.stats = { ...w.stats, magSize: papMag, reserve: papRes };
      w.mag = papMag;
      w.reserve = papRes;
      this.equipSlot(this.activeSlotIdx);
      const papName = getWeaponDisplayInfo(w.def, w.config).inline;
      this.notify(`¡${papName} mejorada con PACK-A-PUNCH!`);
    } else if (st.type === 'ammo') {
      for (const sl of this.slots) {
        if (sl.slot !== 'melee') {
          sl.mag = sl.stats.magSize;
          sl.reserve = sl.stats.reserve;
        }
      }
      this.notify('¡Munición recargada al máximo!');
    } else if (st.type === 'perk') {
      this.mode.playerPerks.add(st.id);
      if (st.id === 'juggernog') {
        this.player.maxHealth = 200;
        this.player.health = 200;
      } else if (st.id === 'stamin_up') {
        this.player.speedPerkMult = 1.24;
      }
      this.notify(`¡Perk activado: ${st.label}!`);
    }
  }

  tryReload() {
    const w = this.getActiveWeapon();
    if (!w || w.slot === 'melee' || this.reloading) return;
    if (w.mag >= w.stats.magSize || w.reserve <= 0) return;
    this.reloading = true;
    this.inspectTimer = 0;
    const speedCola = this.mode?.playerPerks?.has('speed_cola') ? 0.62 : 1.0;
    this.reloadDuration = Math.max(0.45, w.stats.reloadTime * speedCola);
    this.reloadTimer = this.reloadDuration;
    this.isAds = false;
    audio.playReload();
  }

  tryFire(isBurstFollowup = false) {
    if (!this.player.alive || this.paused || this.wheelOpen || this.reloading || this.fireCooldown > 0) return;
    if (!isBurstFollowup && this.burstCooldown > 0) return;
    const w = this.getActiveWeapon();
    if (!w) return;
    this.inspectTimer = 0;

    const dir = new THREE.Vector3(0, 0, -1).applyQuaternion(this.camera.quaternion).normalize();
    if (w.slot === 'melee') {
      this.sprintFireSuppressTimer = 0.24;
      this.sprintPoseBlend = Math.min(this.sprintPoseBlend, 0.08);
      this.fireCooldown = w.stats.swingRate || 0.4;
      this.meleeSwingTimer = 0.25;
      this.charmPendulum.impulse((Math.random() - 0.5) * 6.5, 4.0);
      this.combat.meleeAttack({
        origin: this.camera.position,
        direction: dir,
        meleeDef: w.def,
        bots: this.bots,
        onHitBot: (bot, dmg, head) => this.handleHitBot(bot, dmg, head, getWeaponDisplayInfo(w.def, w.config).inline, true),
      });
      return;
    }

    if (w.mag <= 0) {
      audio.playEmpty();
      this.tryReload();
      return;
    }

    const effMode = w.fireMode || (w.stats.semi ? 'semi' : w.stats.burst > 0 ? 'burst' : 'auto');
    const isAkimbo = Boolean(w.stats?.isAkimbo && this.vmLeftGroup && this.vmWeaponLeftMesh);
    const firingHand = isAkimbo ? this.akimboNextHand : 'right';
    if (isAkimbo) {
      this.akimboNextHand = firingHand === 'right' ? 'left' : 'right';
    }

    const stfMult = w.stats?.sprintToFireMult || 1.0;
    this.sprintFireSuppressTimer = 0.24 * stfMult;
    this.sprintPoseBlend = Math.min(this.sprintPoseBlend, 0.08);
    w.mag -= 1;

    let effRpm = w.stats.fireRate;
    let modeRecoilMult = 1.0;
    let modeSpreadMult = 1.0;
    if (effMode === 'semi') {
      modeRecoilMult = 0.78;
      modeSpreadMult = 0.82;
    } else if (effMode === 'burst') {
      effRpm = Math.max(w.stats.fireRate * 1.12, 520);
      modeRecoilMult = 0.90;
      modeSpreadMult = 0.92;
      if (!isBurstFollowup) {
        this.burstRemaining = Math.max(1, (w.stats.burst || 3) - 1);
      } else if (this.burstRemaining === 0) {
        this.burstCooldown = 0.16;
      }
    } else if (effMode === 'auto' && w.stats.semi) {
      effRpm = Math.max(w.stats.fireRate, 430);
      modeRecoilMult = 1.18;
      modeSpreadMult = 1.12;
    }
    this.fireCooldown = 60 / effRpm;
    const prof = getWeaponMotionProfile(w.def);
    const shape = w.def.blueprint?.shape || '';
    const isPistol = prof.id === 'pistol' || prof.id === 'revolver';
    if (w.def.id === 'r870' || w.def.id === 'spas12') {
      this.pumpCycleTimer = 0.38;
    } else if (w.def.id === 'r700' || w.def.id === 'awp' || w.def.id === 'intervention') {
      this.boltCycleTimer = 0.55;
    } else if (shape === 'revolver') {
      this.cylinderAngle += Math.PI / 3;
    }

    const bipodMult = w.stats.hasBipod && this.player.crouching ? 0.55 : 1.0;
    const adsRecoilMult = this.isAds ? 0.65 : 1.0;
    this.recoilPitch = Math.min(0.38, this.recoilPitch + (w.stats.recoil * 0.00048) * adsRecoilMult * bipodMult * modeRecoilMult);
    this.recoilKickZ = Math.min(0.125, this.recoilKickZ + prof.recoilKickZ * bipodMult * modeRecoilMult);
    if (isAkimbo) {
      if (firingHand === 'left') this.akimboKickL = Math.min(0.14, this.akimboKickL + 0.085);
      else this.akimboKickR = Math.min(0.14, this.akimboKickR + 0.085);
    }

    // 3-axis spring recoil impulse differentiated by weapon category motion profile
    const recScale = Math.max(0.55, Math.min(1.6, (w.stats.recoil || 35) / 40)) * bipodMult * modeRecoilMult * (this.isAds ? 0.6 : 1.0);
    const [impX, impY, impZ] = prof.recoilImpulse;
    this.recoilSpring.impulse(
      (Math.random() - 0.5) * impX * recScale,
      impY * recScale,
      impZ * recScale
    );
    this.recoilRotSpring.impulse(prof.recoilRot * recScale);
    this.charmPendulum.impulse((Math.random() - 0.5) * 4.5, 4.2);

    if (!w.stats.isSuppressed) {
      if (firingHand === 'left') this.muzzleFlashLeftTimer = 0.045;
      else this.muzzleFlashTimer = 0.045;
    }
    audio.playShot(w.def.category, w.stats.isSuppressed, false);

    // Compute accurate world muzzle & camera-relative offset from active weapon hand muzzle_point
    const { muzzleWorld, camOffset } = this.computeMuzzleWorldPosition(dir, firingHand);
    this.lastShotDebug = {
      hand: firingHand,
      fireMode: effMode,
      camOffset: { x: +camOffset.x.toFixed(4), y: +camOffset.y.toFixed(4), z: +camOffset.z.toFixed(4) },
      muzzleWorld: { x: +muzzleWorld.x.toFixed(3), y: +muzzleWorld.y.toFixed(3), z: +muzzleWorld.z.toFixed(3) },
      cameraPos: { x: +this.camera.position.x.toFixed(3), y: +this.camera.position.y.toFixed(3), z: +this.camera.position.z.toFixed(3) },
      sprinting: Boolean(this.player.sprinting),
      adsBlend: +this.adsBlend.toFixed(3),
    };

    const activeGrp = firingHand === 'left' && this.vmLeftGroup ? this.vmLeftGroup : this.vmGroup;
    const activeWMesh = firingHand === 'left' && this.vmWeaponLeftMesh ? this.vmWeaponLeftMesh : this.vmWeaponMesh;
    if (this.fxPool && activeWMesh && activeGrp) {
      const sc = this.vmScratch;
      sc.wRight.set(1, 0, 0).applyQuaternion(this.camera.quaternion).normalize();
      sc.wUp.set(0, 1, 0).applyQuaternion(this.camera.quaternion).normalize();
      sc.wFwd.copy(dir);
      const ep = activeWMesh.userData.ejectionPort;
      if (ep && shape !== 'revolver' && shape !== 'double_barrel') {
        const epX = firingHand === 'left' ? -Math.abs(ep.x) : ep.x;
        sc.wPos.set(activeGrp.position.x + epX, activeGrp.position.y + ep.y, activeGrp.position.z + ep.z);
        sc.tmpV.copy(this.camera.position)
          .addScaledVector(sc.wRight, sc.wPos.x)
          .addScaledVector(sc.wUp, sc.wPos.y)
          .addScaledVector(sc.wFwd, -sc.wPos.z);
        const ejectRight = firingHand === 'left' ? sc.wRight.clone().negate() : sc.wRight;
        this.fxPool.spawnShellCasing(sc.tmpV, ejectRight, sc.wUp, sc.wFwd, isPistol, this.adsBlend);
      }
    }

    const displayWeaponName = getWeaponDisplayInfo(w.def, w.config).inline;
    const shotStats = modeSpreadMult === 1.0
      ? w.stats
      : { ...w.stats, accuracy: Math.max(10, Math.min(100, 100 - (100 - w.stats.accuracy) * modeSpreadMult)) };
    this.combat.fireWeapon({
      origin: this.camera.position,
      direction: dir,
      stats: shotStats,
      weaponDef: w.def,
      muzzleWorld,
      muzzleCamOffset: camOffset,
      bots: this.bots,
      player: this.player,
      isAds: isAkimbo ? false : this.isAds,
      moving: this.player.speed > 2.5,
      crouching: this.player.crouching,
      onHitBot: (bot, dmg, head, wName) => this.handleHitBot(bot, dmg, head, wName || displayWeaponName, true),
      onPlayerDamage: (dmg, fromPos) => {
        if (this.player.takeDamage(dmg, fromPos)) {
          this.mode.onKill({ victimIsPlayer: true, victimPos: this.player.pos });
        }
      },
    });

    if (w.mag <= 0 && w.reserve > 0) this.tryReload();
  }

  throwGadget(kind) {
    if (!this.player.alive || this.paused) return;
    const st = kind === 'lethal' ? this.lethalState : this.tacticalState;
    if (!st || st.count <= 0) return;
    st.count -= 1;
    const dir = new THREE.Vector3(0, 0, -1).applyQuaternion(this.camera.quaternion).normalize();
    const res = this.combat.throwEquipment(st.def, this.camera.position, dir, 'blue');
    if (res?.instantHeal) {
      this.player.heal(res.instantHeal);
      this.player.stimBoost = res.boostDuration;
      this.notify('STIM APLICADO (+65 HP + Velocidad)');
    }
  }

  openWeaponWheel() {
    if (this.wheelOpen) return;
    this.wheelOpen = true;
    this.wheelHoverIdx = this.activeSlotIdx;
    this.wheelVecX = 0;
    this.wheelVecY = 0;
    this.firing = false;
    this.cb.onWeaponWheel?.(true, this.wheelHoverIdx);
  }

  closeWeaponWheel(applySelection = true) {
    if (!this.wheelOpen) return;
    this.wheelOpen = false;
    if (applySelection && this.wheelHoverIdx !== this.activeSlotIdx) {
      this.equipSlot(this.wheelHoverIdx);
    }
    this.cb.onWeaponWheel?.(false, this.wheelHoverIdx);
  }

  bindInputs() {
    this.onKeyDown = (e) => {
      if (!this.running) return;
      if (e.code === 'Escape' || e.code === 'KeyP') {
        if (this.mode?.matchEnded) return;
        e.preventDefault();
        if (this.wheelOpen) this.closeWeaponWheel(false);
        this.togglePause();
        return;
      }
      if (e.code === 'Tab') {
        e.preventDefault();
        this.cb.onScoreboard?.(true);
        return;
      }
      if (this.paused) return;
      this.player.keys.add(e.code);

      if (e.code === 'Digit1') { this.equipSlot(0); if (this.wheelOpen) this.closeWeaponWheel(false); }
      else if (e.code === 'Digit2') { this.equipSlot(1); if (this.wheelOpen) this.closeWeaponWheel(false); }
      else if (e.code === 'Digit3') { this.equipSlot(2); if (this.wheelOpen) this.closeWeaponWheel(false); }
      else if (e.code === 'KeyR') this.tryReload();
      else if (e.code === 'KeyI') {
        if (!this.reloading && !this.firing && !this.isAds && !this.wheelOpen) {
          this.inspectTimer = this.inspectDuration;
        }
      }
      else if (e.code === 'KeyG') this.throwGadget('lethal');
      else if (e.code === 'KeyL') this.throwGadget('tactical');
      else if (e.code === 'KeyF') this.toggleFlashlight();
      else if (e.code === 'KeyQ') this.quickSwitchLastWeapon();
      else if (e.code === 'KeyX') this.cycleFireMode();
      else if (e.code === 'KeyE') this.tryInteract();
      else if (e.code === 'Digit5') this.activateStreak('uav');
      else if (e.code === 'Digit6') this.activateStreak('mortar_drone');
      else if (e.code === 'Digit7') this.activateStreak('ac130');
      else if (e.code === 'KeyB' || ((e.code === 'AltLeft' || e.code === 'AltRight') && this.state.settings.hudTheme === 'gta5')) {
        e.preventDefault();
        this.openWeaponWheel();
      }
    };
    this.onKeyUp = (e) => {
      if (this.player) this.player.keys.delete(e.code);
      if (e.code === 'Tab') this.cb.onScoreboard?.(false);
      if (e.code === 'AltLeft' || e.code === 'AltRight' || e.code === 'KeyB') {
        this.closeWeaponWheel(true);
      }
    };
    this.onMouseDown = (e) => {
      if (!this.running || this.paused) return;
      if (this.wheelOpen) {
        if (e.button === 0) this.closeWeaponWheel(true);
        return;
      }
      if (e.target !== this.renderer.domElement) return;
      audio.unlock();
      this.lastPointerX = e.clientX;
      this.lastPointerY = e.clientY;
      if (!this.pointerLocked && this.renderer.domElement.requestPointerLock) {
        try { this.renderer.domElement.requestPointerLock(); } catch (_err) { /* ignore */ }
      }
      if (e.button === 0) {
        this.firing = true;
        this.tryFire();
      } else if (e.button === 2) {
        const activeW = this.getActiveWeapon();
        if (activeW?.stats?.isAkimbo || activeW?.stats?.canAds === false) {
          this.isAds = false;
          return;
        }
        this.inspectTimer = 0;
        if (this.state.settings.toggleAds) this.isAds = !this.isAds;
        else this.isAds = true;
      } else if (e.button === 1) {
        this.dragLook = true;
      }
    };
    this.onMouseUp = (e) => {
      if (e.button === 0) this.firing = false;
      if (e.button === 2 && !this.state.settings.toggleAds) this.isAds = false;
      if (e.button === 1) this.dragLook = false;
    };
    this.onMouseMove = (e) => {
      if (!this.running || this.paused || !this.player) return;
      if (this.wheelOpen) {
        const dx = this.pointerLocked ? e.movementX : (e.clientX - this.lastPointerX);
        const dy = this.pointerLocked ? e.movementY : (e.clientY - this.lastPointerY);
        this.wheelVecX = Math.max(-120, Math.min(120, this.wheelVecX + dx));
        this.wheelVecY = Math.max(-120, Math.min(120, this.wheelVecY + dy));
        if (Math.hypot(this.wheelVecX, this.wheelVecY) > 22) {
          // Top = 0 (Primary), Bottom-Right = 1 (Secondary), Bottom-Left = 2 (Melee)
          const nextIdx = this.wheelVecY < -14 ? 0 : this.wheelVecX >= 0 ? 1 : 2;
          if (nextIdx !== this.wheelHoverIdx) {
            this.wheelHoverIdx = nextIdx;
            this.cb.onWeaponWheel?.(true, this.wheelHoverIdx);
          }
        }
        this.lastPointerX = e.clientX;
        this.lastPointerY = e.clientY;
        return;
      }
      if (this.pointerLocked) {
        if (Math.abs(e.movementX) < 160 && Math.abs(e.movementY) < 160) {
          this.player.applyLookDelta(e.movementX, e.movementY, this.isAds);
        }
      } else if (this.dragLook) {
        const dx = e.clientX - this.lastPointerX;
        const dy = e.clientY - this.lastPointerY;
        if (Math.abs(dx) < 160 && Math.abs(dy) < 160) {
          this.player.applyLookDelta(dx * 1.4, dy * 1.4, this.isAds);
        }
      }
      this.lastPointerX = e.clientX;
      this.lastPointerY = e.clientY;
    };
    this.onWheel = (e) => {
      if (!this.running || this.paused) return;
      const dir = e.deltaY > 0 ? 1 : -1;
      const next = (this.activeSlotIdx + dir + this.slots.length) % this.slots.length;
      this.equipSlot(next);
    };
    this.onContext = (e) => { if (this.running) e.preventDefault(); };
    this.onPtrLock = () => {
      this.pointerLocked = document.pointerLockElement === this.renderer.domElement;
    };
    this.onResize = () => this.resize();
    this.onContextLost = (e) => {
      e.preventDefault();
      this.contextLost = true;
      this.contextLossCount += 1;
    };
    this.onContextRestored = () => {
      this.contextLost = false;
    };

    window.addEventListener('keydown', this.onKeyDown);
    window.addEventListener('keyup', this.onKeyUp);
    window.addEventListener('mousedown', this.onMouseDown);
    window.addEventListener('mouseup', this.onMouseUp);
    window.addEventListener('mousemove', this.onMouseMove);
    window.addEventListener('wheel', this.onWheel, { passive: true });
    window.addEventListener('contextmenu', this.onContext);
    document.addEventListener('pointerlockchange', this.onPtrLock);
    window.addEventListener('resize', this.onResize);
    this.renderer.domElement.addEventListener('webglcontextlost', this.onContextLost, false);
    this.renderer.domElement.addEventListener('webglcontextrestored', this.onContextRestored, false);
  }

  activateStreak(id) {
    this.mode.activateStreak(id, {
      bots: this.bots,
      combat: this.combat,
      onKillBot: (b, d, h, w) => this.handleHitBot(b, d, h, w, true),
      onNotify: (m) => this.notify(m),
    });
  }

  togglePause(force) {
    if (this.mode?.matchEnded) return;
    this.paused = typeof force === 'boolean' ? force : !this.paused;
    if (this.paused && document.pointerLockElement) {
      try { document.exitPointerLock(); } catch (_e) { /* ignore */ }
    }
    this.firing = false;
    this.cb.onPauseChange?.(this.paused);
  }

  pickBestSpawn(list) {
    if (!list || !list.length) return [0, 0, 0];
    let best = list[0];
    let bestMinDist = -1;
    for (const sp of list) {
      let minEnemyD = Infinity;
      for (const b of this.bots) {
        if (!b.alive || (b.team === 'blue' && !b.ffaEnemy && !b.isZombie)) continue;
        const d = Math.hypot(b.pos.x - sp[0], b.pos.z - sp[2]);
        if (d < minEnemyD) minEnemyD = d;
      }
      const score = (minEnemyD === Infinity ? 30 : minEnemyD) + Math.random() * 6;
      if (score > bestMinDist) {
        bestMinDist = score;
        best = sp;
      }
    }
    return best;
  }

  resize() {
    const s = this.state.settings;
    const scale = Math.max(0.45, Math.min(1.0, this.activeRenderScale || s.renderScale || 0.85));
    const w = this.container.clientWidth || window.innerWidth;
    const h = this.container.clientHeight || window.innerHeight;
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.5) * scale);
    this.renderer.setSize(w, h, false);
    this.renderer.domElement.style.width = '100%';
    this.renderer.domElement.style.height = '100%';
    this.camera.aspect = w / Math.max(1, h);
    this.camera.updateProjectionMatrix();
    this.vmCamera.aspect = w / Math.max(1, h);
    this.vmCamera.updateProjectionMatrix();
    this.updateComposerSize();
  }

  updateDynamicScaling(wallDt) {
    const s = this.state.settings;
    if (!s.dynamicScaling || this.paused || this.perfMonitor.getBenchmarkPhase()) return;
    const curFps = this.perfMonitor.fps;
    if (!curFps || curFps <= 0) return;

    const targetFps = s.dynamicTargetFps || 60;
    const minScale = Math.min(0.55, s.renderScale || 0.85);
    const maxScale = s.renderScale || 0.85;

    if (curFps < targetFps * 0.90) {
      this.dynBelowTimer += wallDt;
      this.dynAboveTimer = 0;
      if (this.dynBelowTimer >= 2.4) {
        this.dynBelowTimer = 0;
        let changed = false;
        const nextScale = Math.max(minScale, +(this.activeRenderScale - 0.05).toFixed(2));
        if (nextScale < this.activeRenderScale) {
          this.activeRenderScale = nextScale;
          changed = true;
        }
        this.dynParticleMult = Math.max(0.4, +(this.dynParticleMult - 0.15).toFixed(2));
        this.dynFogMult = Math.max(0.75, +(this.dynFogMult - 0.05).toFixed(2));
        this.shadowCadence = Math.min(3, this.shadowCadence + 1);
        if (this.combat) this.combat.setParticleBudget(s.particles !== false, s.particleBudget ?? 64, this.dynParticleMult);
        if (changed) this.resize();
      }
    } else if (curFps >= targetFps * 0.98) {
      this.dynAboveTimer += wallDt;
      this.dynBelowTimer = 0;
      if (this.dynAboveTimer >= 5.0) {
        this.dynAboveTimer = 0;
        let changed = false;
        const nextScale = Math.min(maxScale, +(this.activeRenderScale + 0.05).toFixed(2));
        if (nextScale > this.activeRenderScale) {
          this.activeRenderScale = nextScale;
          changed = true;
        }
        this.dynParticleMult = Math.min(1.0, +(this.dynParticleMult + 0.15).toFixed(2));
        this.dynFogMult = Math.min(1.0, +(this.dynFogMult + 0.05).toFixed(2));
        const baseCadence = s.shadows === 'low' ? 2 : 1;
        this.shadowCadence = Math.max(baseCadence, this.shadowCadence - 1);
        if (this.combat) this.combat.setParticleBudget(s.particles !== false, s.particleBudget ?? 64, this.dynParticleMult);
        if (changed) this.resize();
      }
    } else {
      this.dynBelowTimer = Math.max(0, this.dynBelowTimer - wallDt * 0.5);
      this.dynAboveTimer = Math.max(0, this.dynAboveTimer - wallDt * 0.5);
    }
  }

  requestLoop() {
    const step = (now) => {
      if (!this.running) return;
      this.rafId = requestAnimationFrame(step);

      const maxFps = this.state.settings.maxFps || 0;
      if (maxFps > 0 && now - this.lastFrameTime < 1000 / maxFps - 1.5) return;

      // Uncapped real wall-clock dt (fixes v1.0 20 FPS clamp bug!)
      const wallDt = Math.max(0.0001, (now - this.lastFrameTime) / 1000);
      this.lastFrameTime = now;
      this.prevWallTime = now;

      // Capped simulation dt keeps physics & movement stable during hitches
      const simDt = Math.min(0.05, Math.max(0.001, wallDt));

      // Record previous frame's real multipass draw calls & triangles alongside real wallDt
      if (this.frameCounter > 0 && wallDt < 5.0) {
        this.perfMonitor.recordFrame(wallDt, this.lastCalls, this.lastTris);
        this.fps = this.perfMonitor.fps || Math.round((1 / wallDt) * 10) / 10;
      }

      // Deterministic benchmark camera sweep, ADS, and bursts
      const benchPhase = this.perfMonitor.getBenchmarkPhase();
      if (benchPhase && this.player && !this.paused) {
        const p = benchPhase.phase === 'warmup'
          ? 0
          : Math.min(1, benchPhase.phaseElapsedSec / Math.max(0.1, benchPhase.sampleSec));
        this.player.yaw = this.benchBaseYaw + Math.sin(p * Math.PI * 2) * 0.48;
        this.player.pitch = Math.sin(p * Math.PI * 4) * 0.08;
        this.isAds = benchPhase.phase === 'sampling' && p > 0.35 && p < 0.58;
        this.firing = benchPhase.phase === 'sampling' && ((p > 0.14 && p < 0.22) || (p > 0.66 && p < 0.75));
      }

      if (!this.paused) {
        this.tick(simDt);
      }

      this.updateDynamicScaling(Math.min(0.25, wallDt));
      this.render();
      this.frameCounter += 1;

      if (this.perfMonitor.isBenchmarkSamplingDone()) {
        this.isAds = false;
        this.firing = false;
        const report = this.perfMonitor.finishBenchmark({
          vramCtx: this.getVramCtx(),
          settings: this.state.settings,
          hardware: this.hw,
          extra: {
            mapId: this.mapData?.id || 'unknown',
            modeId: this.mode?.modeId || 'unknown',
            botsCount: this.bots.length,
            activeRenderScale: this.activeRenderScale,
            shadowMapSize: this.lightingRig?.shadowMapSize || 0,
            composerActive: Boolean(this.composer),
            msaaCreated: Boolean(this.msaaCreated),
          },
        });
        this.cb.onBenchmarkComplete?.(report);
        this.pushHud(true);
      } else if (now - this.lastHudPush > 55) {
        this.lastHudPush = now;
        this.pushHud(false);
      }
    };
    this.rafId = requestAnimationFrame(step);
  }

  tick(dt) {
    if (this.mode.matchEnded) {
      this.finalizeMatchOnce();
      return;
    }

    const w = this.getActiveWeapon();
    const s = this.state.settings;

    // Reload timer
    if (this.reloading) {
      this.reloadTimer -= dt;
      if (this.reloadTimer <= 0) {
        this.reloading = false;
        const need = w.stats.magSize - w.mag;
        const take = Math.min(need, w.reserve);
        w.mag += take;
        w.reserve -= take;
      }
    }

    this.fireCooldown = Math.max(0, this.fireCooldown - dt);
    this.muzzleFlashTimer = Math.max(0, this.muzzleFlashTimer - dt);
    this.meleeSwingTimer = Math.max(0, this.meleeSwingTimer - dt);
    this.pumpCycleTimer = Math.max(0, this.pumpCycleTimer - dt);
    this.boltCycleTimer = Math.max(0, this.boltCycleTimer - dt);
    this.hitmarkerTimer = Math.max(0, this.hitmarkerTimer - dt);
    if (this.hitmarkerTimer <= 0) this.hitmarkerKill = false;
    this.bannerTimer = Math.max(0, this.bannerTimer - dt);
    this.drawTimer = Math.max(0, this.drawTimer - dt);
    this.sprintFireSuppressTimer = Math.max(0, this.sprintFireSuppressTimer - dt);
    this.emergencySupplyCooldown = Math.max(0, this.emergencySupplyCooldown - dt);
    this.muzzleFlashLeftTimer = Math.max(0, this.muzzleFlashLeftTimer - dt);
    this.burstCooldown = Math.max(0, this.burstCooldown - dt);
    this.akimboKickL *= Math.pow(0.012, dt);
    this.akimboKickR *= Math.pow(0.012, dt);
    if (this.firing || this.isAds || this.reloading) {
      this.inspectTimer = 0;
    } else if (this.inspectTimer > 0) {
      this.inspectTimer = Math.max(0, this.inspectTimer - dt);
    }

    // Burst or auto fire using dynamic weapon fireMode
    const activeFireMode = w?.fireMode || (w?.stats?.semi ? 'semi' : w?.stats?.burst > 0 ? 'burst' : 'auto');
    if (this.burstRemaining > 0 && this.fireCooldown <= 0 && !this.reloading) {
      this.burstRemaining -= 1;
      this.tryFire(true);
    } else if (this.firing && w && w.slot !== 'melee' && this.burstCooldown <= 0 && activeFireMode === 'auto') {
      this.tryFire();
    }

    // Player physics
    this.player.update(dt, w?.stats?.mobility || 80, this.isAds, true);

    // Respawn player if dead in respawn modes (exclude BR and Zombies)
    if (
      !this.player.alive
      && !this.mode.matchEnded
      && this.mode.modeId !== 'battle_royale'
      && this.mode.modeId !== 'zombies'
      && this.player.respawnTimer <= 0
    ) {
      const pool = this.mode.modeId === 'ffa' ? this.mapData.ffaSpawns : this.mapData.teamSpawns.blue;
      const sp = this.pickBestSpawn(pool);
      this.player.spawnAt(sp[0], sp[1] || 0, sp[2], 0, 0);
      this.syncFlashlightIntensity();
      for (const sl of this.slots) {
        if (sl.slot !== 'melee') {
          sl.mag = sl.stats.magSize;
          if (sl.stats.hasFullAmmo) sl.reserve = sl.stats.reserve;
        }
      }
      this.lethalState.count = this.lethalState.def.count || 2;
      this.tacticalState.count = this.tacticalState.def.count || 2;
    }

    // Recoil recovery & FOV ADS lerp + live viewDistance/LOD sync
    this.recoilPitch *= Math.pow(0.06, dt);
    this.recoilKickZ *= Math.pow(0.02, dt);
    const canAdsActive = Boolean(w && w.slot !== 'melee' && !w.stats?.isAkimbo && w.stats?.canAds !== false);
    if (!canAdsActive && this.isAds) this.isAds = false;
    const adsTarget = this.isAds && !this.reloading && canAdsActive ? 1 : 0;
    const adsSpeed = 1 / Math.max(0.08, w?.stats?.adsTime || 0.2);
    this.adsBlend = canAdsActive ? this.adsBlend + (adsTarget - this.adsBlend) * Math.min(1, dt * adsSpeed * 2.2) : 0;

    const baseFov = (s.fov || 86) + (this.player.sliding ? 8 : this.player.speed > 10 ? 4 : 0);
    const targetFov = baseFov + ((w?.stats?.zoomFov || 56) - baseFov) * this.adsBlend;
    this.camera.fov += (targetFov - this.camera.fov) * Math.min(1, dt * 14);
    const desiredFar = s.viewDistance || 220;
    if (this.camera.far !== desiredFar) {
      this.camera.far = desiredFar;
    }
    if (this.scene.fog && this.mapData) {
      this.scene.fog.far = Math.min(this.mapData.def.fogFar, desiredFar) * this.dynFogMult;
    }
    if (this.mapData?.dustParticles?.material?.uniforms?.uTime) {
      this.mapData.dustParticles.material.uniforms.uTime.value += dt;
    }
    if (this.mapData?.animatedObjects?.length) {
      for (const ao of this.mapData.animatedObjects) {
        if (ao.obj && ao.spinY) ao.obj.rotation.y += ao.spinY * dt;
      }
    }
    if (this.mapData?.detailProps?.length && (this.frameCounter % 6 === 0)) {
      const lodDist = (85 / Math.max(0.5, s.lodBias || 1.0)) * this.dynFogMult;
      const lodDistSq = lodDist * lodDist;
      for (const prop of this.mapData.detailProps) {
        if (!prop.userData?.isDetailProp) continue;
        if (prop.position.y > 3.5 && this.mapData.def.envType === 'interior') continue;
        prop.visible = prop.position.distanceToSquared(this.player.pos) <= lodDistSq;
      }
    }
    this.camera.rotation.x = Math.max(-1.46, Math.min(1.46, this.camera.rotation.x + this.recoilPitch));
    this.camera.updateProjectionMatrix();

    // Thermal FLIR toggle when ADS with thermal optic
    this.setThermalOverlay(Boolean(w?.stats?.isThermal && this.adsBlend > 0.65));

    // Update Viewmodel placement, animations, charm pendulum & FP Arms IK
    this.updateViewmodel(dt, w);

    // Update Combat projectiles, fire, smoke, FxPool
    this.combat.update(dt, {
      bots: this.bots,
      player: this.player,
      camera: this.camera,
      cameraPos: this.camera.position,
      onHitBot: (b, d, h, wn) => this.handleHitBot(b, d, h, wn, true),
      onPlayerDamage: (dmg, fromPos) => {
        if (this.player.takeDamage(dmg, fromPos)) {
          this.mode.onKill({ victimIsPlayer: true, victimPos: this.player.pos });
        }
      },
    });

    // Update Bot & Zombie AI + SkinnedMesh animations & LODs
    const botCtx = {
      mapData: this.mapData,
      player: this.player,
      brMode: this.mode.modeId === 'battle_royale',
      hasLineOfSight: (a, b, checkSmoke) => this.combat.hasLineOfSight(a, b, checkSmoke),
      getModeGoal: (bot) => this.mode.getModeGoalForBot(bot),
      getBotSupplyOrWeaponGoal: (bot) => this.getBotSupplyOrWeaponGoal(bot),
      tryBotPickupWeapon: (bot) => this.tryBotPickupWeapon(bot),
      tryBotResupply: (bot) => this.tryBotResupply(bot),
      onBotEliminated: (bot) => {
        if (bot.weaponId) this.spawnDroppedWeapon(bot.weaponId, bot.pos);
      },
      findTarget: (bot) => this.findBotTarget(bot),
      botShoot: (bot, target) => this.botShoot(bot, target),
      applyZombieHit: (z, target) => {
        if (target === this.player) {
          if (this.player.takeDamage(z.damage, z.pos, 0.7)) {
            this.mode.onKill({ victimIsPlayer: true, victimPos: this.player.pos });
          }
        } else {
          target.takeDamage(z.damage * 0.45, 0.5);
        }
      },
      onBotKilled: (bot, _by, _h, wName) => {
        this.hitmarkerKill = true;
        this.hitmarkerTimer = 0.24;
        this.hitmarkerHead = false;
        this.pushFeed(this.state.profile.name, bot.name, wName, false, 'blue');
        this.mode.onKill({ killerIsPlayer: true, victimBot: bot });
        if (this.mode.modeId === 'zombies' && bot.zombieType === 'explosive') {
          this.triggerExplosiveZombie(bot);
        }
      },
    };
    const lodBias = s.lodBias || 1.0;
    for (let i = this.bots.length - 1; i >= 0; i--) {
      const b = this.bots[i];
      b.updateAI(dt, botCtx);
      b.updateVisuals(dt, this.player.pos, lodBias, this.frameCounter);
      if (!b.alive && b.isZombie && b.ragdollTimer <= 0) {
        this.scene.remove(b.mesh);
        disposeObject3D(b.mesh);
        this.bots.splice(i, 1);
        continue;
      }
      if (!b.alive && !b.isZombie && !botCtx.brMode && b.respawnTimer <= 0) {
        const list = b.ffaEnemy
          ? this.mapData.ffaSpawns
          : (b.team === 'blue' ? this.mapData.teamSpawns.blue : this.mapData.teamSpawns.red);
        const sp = list[Math.floor(Math.random() * list.length)];
        b.spawnAt(sp[0] + (Math.random() - 0.5) * 3, sp[1] || 0, sp[2] + (Math.random() - 0.5) * 3);
        if (this.thermalActive) b.setThermalHighlight(true, this.thermalBotMat);
      }
    }

    // Update Mode Manager
    this.mode.update(dt, {
      player: this.player,
      bots: this.bots,
      combat: this.combat,
      onNotify: (m) => this.notify(m),
      onEquipLoot: (lb) => {
        if (this.player.armor < this.player.maxArmor) this.player.armor = Math.min(this.player.maxArmor, this.player.armor + 35);
        this.player.heal(25);
        this.slots[0] = this.buildSlotEntry('primary', lb.weaponId);
        this.equipSlot(0, true);
        this.notify(`BOTÍN ${lb.rarity.toUpperCase()}: ${WEAPON_BY_ID[lb.weaponId]?.name} + Blindaje`);
      },
      onPowerup: (pw) => {
        this.notify(`¡${pw.label}!`);
        if (pw.id === 'max_ammo') {
          for (const sl of this.slots) {
            if (sl.slot !== 'melee') {
              sl.mag = sl.stats.magSize;
              sl.reserve = sl.stats.reserve;
            }
          }
        } else if (pw.id === 'insta_kill') this.mode.instaKillTimer = 18;
        else if (pw.id === 'double_points') this.mode.doublePointsTimer = 18;
        else if (pw.id === 'nuke') {
          this.combat.spawnExplosionFx(this.player.pos, 18, '#a855f7');
          for (const b of this.bots) if (b.isZombie && b.alive) this.handleHitBot(b, 9999, false, 'Nuclear', true);
        }
      },
      onSpawnZombie: (wave) => this.spawnZombie(wave),
    });

    // Update dropped weapon pickups & unified [E] prompt
    this.updateDroppedWeapons(dt);
    this.updateInteractPrompt();

    // Killfeed decay
    for (let i = this.killfeed.length - 1; i >= 0; i--) {
      this.killfeed[i].t -= dt;
      if (this.killfeed[i].t <= 0) this.killfeed.splice(i, 1);
    }
    for (let i = this.damageNumbers.length - 1; i >= 0; i--) {
      this.damageNumbers[i].life -= dt;
      if (this.damageNumbers[i].life <= 0) this.damageNumbers.splice(i, 1);
    }

    // Match end callback (strictly once)
    if (this.mode.matchEnded) {
      this.finalizeMatchOnce();
    }
  }

  finalizeMatchOnce() {
    if (this.matchRewarded) return;
    this.matchRewarded = true;
    if (this.wheelOpen) this.closeWeaponWheel(false);
    const won = this.mode.winner === 'blue' || this.mode.winner === 'player';
    const rewardCredits = this.mode.playerKills * 120 + (won ? 1000 : 250) + (this.mode.modeId === 'zombies' ? this.mode.zombieWave * 300 : 0);
    addReward({
      credits: rewardCredits,
      xp: rewardCredits,
      kills: this.mode.playerKills,
      deaths: this.mode.playerDeaths,
      win: won,
      zombieWave: this.mode.modeId === 'zombies' ? this.mode.zombieWave : 0,
    });
    this.paused = true;
    this.firing = false;
    if (document.pointerLockElement) {
      try { document.exitPointerLock(); } catch (_e) { /* ignore */ }
    }
    this.cb.onMatchEnd?.({
      modeId: this.mode.modeId,
      winner: this.mode.winner,
      won,
      kills: this.mode.playerKills,
      deaths: this.mode.playerDeaths,
      score: this.mode.playerScore,
      scores: { ...this.mode.scores },
      rewardCredits,
      zombieWave: this.mode.zombieWave,
      brPlacement: won ? 1 : Math.max(2, this.mode.brAliveCount),
    });
  }

  updateViewmodel(dt, w) {
    if (!this.vmGroup || !this.vmWeaponMesh) return;
    const sc = this.vmScratch;
    const isScoped = w?.stats?.opticType === 'scope' || w?.stats?.opticType === 'thermal';
    const isHiddenForScope = Boolean(isScoped && this.adsBlend > 0.78);
    this.vmWeaponMesh.visible = !isHiddenForScope;
    if (this.vmWeaponLeftMesh) this.vmWeaponLeftMesh.visible = !isHiddenForScope;
    if (this.vmArms) this.vmArms.group.visible = !isHiddenForScope;

    // First-person carried CTF flag on left side (compact scale, shifted left/down)
    const carryingRed = Boolean(
      this.mode?.modeId === 'ctf'
      && this.mode.flags?.red?.carrier === 'player'
      && this.player?.alive
    );
    if (carryingRed) {
      const flObj = this.ensureVmCarriedFlag('red');
      flObj.visible = !isHiddenForScope;
      flObj.position.set(
        -0.56 + Math.cos(this.bobTime * 0.5) * 0.010,
        -0.52 + Math.abs(Math.sin(this.bobTime)) * 0.014,
        -0.72
      );
      if (flObj.userData?.clothMat?.uniforms?.uTime) {
        flObj.userData.clothMat.uniforms.uTime.value = this.mode.animTime || 0;
      }
    } else if (this.vmCarriedFlag) {
      this.vmCarriedFlag.visible = false;
    }

    const prof = getWeaponMotionProfile(w?.def);
    const family = this.vmWeaponMesh.userData.weaponFamily || prof.id;
    const shape = w?.def?.blueprint?.shape || '';
    const isPistol = prof.id === 'pistol' || prof.id === 'revolver';
    const isRevolver = prof.id === 'revolver';
    const isDoubleBarrel = shape === 'double_barrel';
    const isP90 = family === 'p90';
    const isLmg = prof.id === 'lmg';
    const isMelee = w?.slot === 'melee';
    const isTwoHandedMelee = Boolean(this.vmWeaponMesh.userData.isTwoHandedMelee);
    const damp = 1 - this.adsBlend * 0.94;

    // 1) Mouse-look sway & pendulum feed (weighted by weapon category)
    let dYaw = this.player.yaw - this.prevYaw;
    while (dYaw > Math.PI) dYaw -= Math.PI * 2;
    while (dYaw < -Math.PI) dYaw += Math.PI * 2;
    const dPitch = this.player.pitch - this.prevPitch;
    this.prevYaw = this.player.yaw;
    this.prevPitch = this.player.pitch;

    const sw = prof.swayScale;
    this.swayPos.setTarget(
      Math.max(-0.045, Math.min(0.045, dYaw * 0.85 * sw)) * damp,
      Math.max(-0.035, Math.min(0.035, -dPitch * 0.75 * sw)) * damp,
      0
    );
    this.swayRot.setTarget(
      Math.max(-0.14, Math.min(0.14, -dPitch * 1.6 * sw)) * damp,
      Math.max(-0.18, Math.min(0.18, dYaw * 2.1 * sw)) * damp,
      Math.max(-0.16, Math.min(0.16, dYaw * 1.4 * sw - this.player.strafeAmount * 0.04)) * damp
    );
    this.swayPos.update(dt);
    this.swayRot.update(dt);
    this.recoilSpring.update(dt);
    this.recoilRotSpring.update(dt);

    // 2) Differentiated idle breathing & figure-8 walk bob (interrupt sprint pose on fire/ADS)
    const sprintTarget = (
      this.player.sprinting
      && !this.isAds
      && !this.reloading
      && !this.firing
      && this.fireCooldown <= 0
      && this.sprintFireSuppressTimer <= 0
      && this.inspectTimer <= 0
      && this.meleeSwingTimer <= 0
    ) ? 1 : 0;
    const sprintRate = sprintTarget < this.sprintPoseBlend ? 26 : 12;
    this.sprintPoseBlend += (sprintTarget - this.sprintPoseBlend) * Math.min(1, dt * sprintRate);
    const sprintT = this.sprintPoseBlend;

    this.bobTime += dt * (this.player.grounded && this.player.speed > 1.2 ? (this.player.sprinting && sprintTarget > 0.5 ? 12.5 : 8.5) : 1.8);
    const movingAmt = this.player.grounded ? Math.min(1, this.player.speed / 8.5) : 0;
    const idleBreathY = Math.sin(this.bobTime * 0.9) * prof.breathAmp * damp;
    const bobAmp = prof.bobAmp;
    const bobX = Math.cos(this.bobTime * 0.5) * bobAmp * movingAmt * damp;
    const bobY = Math.abs(Math.sin(this.bobTime)) * bobAmp * 0.85 * movingAmt * damp;

    // 3) Hip, ADS, Sprint, Draw, Reload, and Inspect offsets
    const [hipX, hipY, hipZ] = prof.hipPos;
    const eye = this.vmWeaponMesh.userData.opticEyePoint || sc.tmpV.set(0, 0.08, 0);
    const adsX = -eye.x;
    const adsY = -eye.y + 0.002;
    const adsZ = prof.adsZ;

    const spX = sprintT * prof.sprintOffset[0];
    const spY = sprintT * prof.sprintOffset[1];
    const spZ = sprintT * prof.sprintOffset[2];
    const spRx = sprintT * prof.sprintRot[0];
    const spRy = sprintT * prof.sprintRot[1];
    const spRz = sprintT * prof.sprintRot[2];

    const drawP = this.drawTimer / Math.max(0.01, this.drawDuration);
    const drawDamp = 1 - this.adsBlend;
    const drawDropY = -drawP * drawP * 0.24 * drawDamp;
    const drawRotX = -drawP * drawP * 0.58 * drawDamp;

    // Multi-phase reload pose & animated subparts by weapon family
    const animParts = this.vmWeaponMesh.userData.animParts || {};
    let relX = 0, relY = 0, relZ = 0, relRx = 0, relRy = 0, relRz = 0;
    let reloadPhase = 0;
    let pumpOffsetZ = 0;

    if (this.reloading) {
      reloadPhase = Math.max(0, Math.min(1, 1 - this.reloadTimer / Math.max(0.05, this.reloadDuration)));
      const tilt = Math.sin(Math.min(1, reloadPhase / 0.18) * Math.PI * 0.5)
        * Math.sin(Math.min(1, (1 - reloadPhase) / 0.18) * Math.PI * 0.5);
      const rt = prof.reloadTilt;
      relX = rt[0] * tilt;
      relY = rt[1] * tilt;
      relZ = rt[2] * tilt;
      relRx = rt[3] * tilt;
      relRy = rt[4] * tilt;
      relRz = rt[5] * tilt;

      if (isRevolver && animParts.cylinder?.userData?.restPos) {
        const rp = animParts.cylinder.userData.restPos;
        let swing = 0;
        if (reloadPhase < 0.22) swing = reloadPhase / 0.22;
        else if (reloadPhase < 0.78) swing = 1.0;
        else swing = 1.0 - (reloadPhase - 0.78) / 0.22;
        animParts.cylinder.position.set(rp.x - swing * 0.036, rp.y - swing * 0.012, rp.z);
        animParts.cylinder.rotation.z = this.cylinderAngle + reloadPhase * Math.PI * 3.5;
      } else if (isDoubleBarrel && animParts.barrelBreak?.userData?.restQuat) {
        let open = 0;
        if (reloadPhase < 0.22) open = reloadPhase / 0.22;
        else if (reloadPhase < 0.74) open = 1.0;
        else open = 1.0 - (reloadPhase - 0.74) / 0.26;
        animParts.barrelBreak.rotation.x = -0.58 * open;
        relRx += 0.20 * open;
      } else if (isP90 && animParts.mag?.userData?.restPos) {
        const rp = animParts.mag.userData.restPos;
        let lift = 0;
        if (reloadPhase < 0.28) lift = reloadPhase / 0.28;
        else if (reloadPhase < 0.62) lift = 1.0;
        else if (reloadPhase < 0.84) lift = 1.0 - (reloadPhase - 0.62) / 0.22;
        animParts.mag.position.set(rp.x - lift * 0.02, rp.y + lift * 0.14, rp.z + lift * 0.08);
        animParts.mag.rotation.x = lift * 0.35;
      } else if (isLmg) {
        let lidOpen = 0;
        if (reloadPhase < 0.18) lidOpen = reloadPhase / 0.18;
        else if (reloadPhase < 0.78) lidOpen = 1.0;
        else if (reloadPhase < 0.90) lidOpen = 1.0 - (reloadPhase - 0.78) / 0.12;
        if (animParts.topCover?.userData?.restQuat) {
          animParts.topCover.rotation.x = 1.15 * lidOpen;
        }
        if (animParts.mag?.userData?.restPos) {
          const rp = animParts.mag.userData.restPos;
          let drop = 0;
          if (reloadPhase >= 0.20 && reloadPhase < 0.38) drop = (reloadPhase - 0.20) / 0.18;
          else if (reloadPhase >= 0.38 && reloadPhase < 0.58) drop = 1.0;
          else if (reloadPhase >= 0.58 && reloadPhase < 0.74) drop = 1.0 - (reloadPhase - 0.58) / 0.16;
          animParts.mag.position.set(rp.x, rp.y - drop * 0.28, rp.z + drop * 0.02);
        }
        if (reloadPhase >= 0.86 && animParts.bolt?.userData?.restPos) {
          const rack = Math.sin(((reloadPhase - 0.86) / 0.14) * Math.PI);
          const bp = animParts.bolt.userData.restPos;
          animParts.bolt.position.set(bp.x, bp.y, bp.z + rack * 0.08);
        }
      } else if (animParts.pump && !animParts.mag) {
        // Tube-fed pump shotgun reload: side-tilt shell feed + final pump rack
        relRz = 0.36 * tilt;
        if (reloadPhase >= 0.78 && animParts.pump.userData?.restPos) {
          const rack = Math.sin(((reloadPhase - 0.78) / 0.22) * Math.PI);
          const pp = animParts.pump.userData.restPos;
          pumpOffsetZ = rack * 0.095;
          animParts.pump.position.set(pp.x, pp.y, pp.z + pumpOffsetZ);
        }
      } else {
        if (animParts.mag?.userData?.restPos) {
          const rp = animParts.mag.userData.restPos;
          let drop = 0;
          if (reloadPhase < 0.28) drop = reloadPhase / 0.28;
          else if (reloadPhase < 0.60) drop = 1.0;
          else if (reloadPhase < 0.80) drop = 1.0 - (reloadPhase - 0.60) / 0.20;
          animParts.mag.position.set(rp.x, rp.y - drop * (isPistol ? 0.22 : 0.26), rp.z + drop * (isPistol ? 0.06 : 0.02));
        }
        if (reloadPhase >= 0.80) {
          const rack = Math.sin(((reloadPhase - 0.80) / 0.20) * Math.PI);
          if (animParts.bolt?.userData?.restPos) {
            const bp = animParts.bolt.userData.restPos;
            animParts.bolt.position.set(bp.x, bp.y, bp.z + rack * 0.075);
          }
          if (animParts.slide?.userData?.restPos) {
            const sp = animParts.slide.userData.restPos;
            animParts.slide.position.set(sp.x, sp.y, sp.z + rack * 0.042);
          }
        }
      }
    } else {
      // Reset reloadable subparts & apply live firing cycle animations
      if (animParts.mag?.userData?.restPos) {
        animParts.mag.position.copy(animParts.mag.userData.restPos);
        if (animParts.mag.userData.restQuat) animParts.mag.quaternion.copy(animParts.mag.userData.restQuat);
      }
      if (animParts.topCover?.userData?.restQuat) {
        animParts.topCover.quaternion.copy(animParts.topCover.userData.restQuat);
      }
      if (animParts.barrelBreak?.userData?.restQuat) {
        animParts.barrelBreak.quaternion.copy(animParts.barrelBreak.userData.restQuat);
      }
      if (animParts.cylinder?.userData?.restPos) {
        animParts.cylinder.position.copy(animParts.cylinder.userData.restPos);
        const inspectSpin = (this.inspectTimer > 0 && isRevolver)
          ? Math.sin((1 - this.inspectTimer / Math.max(0.1, this.inspectDuration)) * Math.PI * 2) * 1.4
          : 0;
        animParts.cylinder.rotation.z = this.cylinderAngle + inspectSpin;
      }
      if (animParts.pump?.userData?.restPos) {
        const pp = animParts.pump.userData.restPos;
        if (this.pumpCycleTimer > 0) {
          const p = 1 - this.pumpCycleTimer / 0.38;
          pumpOffsetZ = Math.sin(p * Math.PI) * 0.085;
        }
        animParts.pump.position.set(pp.x, pp.y, pp.z + pumpOffsetZ);
      }
      if (animParts.bolt?.userData?.restPos) {
        const bp = animParts.bolt.userData.restPos;
        if (this.boltCycleTimer > 0) {
          const b = 1 - this.boltCycleTimer / 0.55;
          const lift = Math.sin(Math.min(1, b / 0.25) * Math.PI * 0.5) * Math.sin(Math.min(1, (1 - b) / 0.25) * Math.PI * 0.5);
          const rack = Math.sin(Math.max(0, Math.min(1, (b - 0.15) / 0.7)) * Math.PI);
          animParts.bolt.position.set(bp.x, bp.y, bp.z + rack * 0.072);
          animParts.bolt.rotation.z = lift * 0.35;
        } else {
          animParts.bolt.position.set(bp.x, bp.y, bp.z + this.recoilKickZ * 0.45);
          if (animParts.bolt.userData.restQuat) animParts.bolt.quaternion.copy(animParts.bolt.userData.restQuat);
        }
      }
      if (animParts.slide?.userData?.restPos) {
        const sp = animParts.slide.userData.restPos;
        animParts.slide.position.set(sp.x, sp.y, sp.z + this.recoilKickZ * 0.78);
      }
    }

    // Differentiated Weapon Inspection choreography (KeyI)
    let insX = 0, insY = 0, insZ = 0, insRx = 0, insRy = 0, insRz = 0;
    if (this.inspectTimer > 0) {
      const p = 1 - this.inspectTimer / Math.max(0.1, this.inspectDuration);
      const env = Math.sin(Math.min(1, p * 5) * Math.PI * 0.5) * Math.sin(Math.min(1, (1 - p) * 5) * Math.PI * 0.5);
      const style = prof.inspectStyle;
      if (style === 'melee') {
        if (isTwoHandedMelee) {
          // Katana horizontal blade showcase across chest
          insX = -0.14 * env;
          insY = 0.10 * env;
          insZ = 0.06 * env;
          insRx = 0.18 * env;
          insRy = 1.25 * env;
          insRz = -0.82 * env + Math.sin(p * Math.PI * 2) * 0.14 * env;
        } else {
          // 1H knife / karambit flourish spin
          insX = -0.10 * env;
          insY = 0.09 * env;
          insZ = 0.07 * env;
          insRx = -0.20 * env;
          insRy = Math.sin(p * Math.PI * 2) * 1.15 * env;
          insRz = 0.78 * Math.sin(p * Math.PI) * env;
        }
      } else if (style === 'pistol' || style === 'revolver') {
        insX = -0.075 * env;
        insY = 0.055 * env;
        insZ = 0.09 * env;
        if (p < 0.5) {
          const sub = Math.sin((p / 0.5) * Math.PI);
          insRx = 0.22 * sub * env;
          insRy = 0.88 * sub * env;
          insRz = -0.58 * env;
        } else {
          const sub = Math.sin(((p - 0.5) / 0.5) * Math.PI);
          insRx = -0.14 * sub * env;
          insRy = -0.92 * sub * env;
          insRz = 0.62 * env;
        }
      } else if (style === 'heavy') {
        // Broad slower LMG tilt so heavy chassis stays cleanly in frame
        insX = -0.09 * env;
        insY = 0.05 * env;
        insZ = 0.04 * env;
        insRx = 0.10 * Math.sin(p * Math.PI) * env;
        insRy = 0.68 * Math.sin(p * Math.PI * 2) * env;
        insRz = (p < 0.5 ? -0.34 : 0.38) * env;
      } else if (p < 0.52) {
        const sub = Math.sin((p / 0.52) * Math.PI);
        insX = -0.11 * env;
        insY = 0.075 * env;
        insZ = 0.08 * env;
        insRx = 0.14 * env;
        insRy = 1.05 * sub * env;
        insRz = -0.45 * env;
      } else {
        const sub = Math.sin(((p - 0.52) / 0.48) * Math.PI);
        insX = -0.09 * env;
        insY = 0.065 * env;
        insZ = 0.09 * env;
        insRx = -0.16 * sub * env;
        insRy = -0.78 * sub * env;
        insRz = 0.52 * env;
      }
    }

    const swingRot = this.meleeSwingTimer > 0 ? Math.sin(this.meleeSwingTimer * 18) * 1.15 : 0;
    const landDip = -this.player.landingImpact * prof.landDip * damp;

    const isAkimbo = Boolean(w?.stats?.isAkimbo && this.vmLeftGroup && this.vmWeaponLeftMesh);
    const px = isAkimbo
      ? (0.21 + bobX + this.swayPos.x + this.recoilSpring.x * 0.5 + spX + relX + insX)
      : (hipX + (adsX - hipX) * this.adsBlend + bobX + this.swayPos.x + this.recoilSpring.x + spX + relX + insX);
    const py = hipY + (adsY - hipY) * this.adsBlend + bobY + idleBreathY + this.swayPos.y + this.recoilSpring.y + spY + relY + insY + drawDropY + landDip;
    const pz = hipZ + (adsZ - hipZ) * this.adsBlend + (isAkimbo ? this.akimboKickR : this.recoilKickZ) + this.recoilSpring.z * 0.08 + spZ + relZ + insZ;

    this.vmGroup.position.set(px, py, pz);
    this.vmGroup.rotation.set(
      (isAkimbo ? this.akimboKickR * 2.1 : this.recoilPitch * 0.45) + this.recoilRotSpring.value * 0.12 + this.swayRot.x + spRx + relRx + insRx + drawRotX - swingRot * 0.6,
      this.swayRot.y + spRy + relRy + insRy + swingRot * 0.85 + (isAkimbo ? 0.04 : 0),
      this.swayRot.z + spRz + relRz + insRz + (this.player.sliding ? 0.18 : 0) - this.player.strafeAmount * 0.03 * damp
    );

    if (isAkimbo) {
      const lx = -0.21 - bobX * 0.85 + this.swayPos.x - this.recoilSpring.x * 0.35 - spX - relX * 0.7 - insX * 0.7;
      const ly = hipY - bobY * 0.75 + idleBreathY * 0.8 + this.swayPos.y + this.recoilSpring.y * 0.5 + spY + relY + insY * 0.8 + drawDropY + landDip;
      const lz = hipZ + this.akimboKickL + this.recoilSpring.z * 0.06 + spZ + relZ + insZ;
      this.vmLeftGroup.position.set(lx, ly, lz);
      this.vmLeftGroup.rotation.set(
        this.akimboKickL * 2.1 + this.swayRot.x + spRx + relRx + insRx + drawRotX,
        this.swayRot.y - spRy - relRy - insRy - 0.04,
        this.swayRot.z - spRz - relRz - insRz + (this.player.sliding ? -0.18 : 0) - this.player.strafeAmount * 0.03 * damp
      );
      if (this.muzzleFlashLeftMesh) {
        this.muzzleFlashLeftMesh.visible = this.muzzleFlashLeftTimer > 0 && !isHiddenForScope;
        if (this.muzzleFlashLeftMesh.visible) {
          this.muzzleFlashLeftMesh.scale.setScalar(0.85 + Math.random() * 0.3);
        }
        this.muzzleFlashLeftMesh.rotation.z -= dt * 40;
      }
    }

    if (this.muzzleFlashMesh) {
      this.muzzleFlashMesh.visible = this.muzzleFlashTimer > 0 && !isHiddenForScope;
      if (this.muzzleFlashMesh.visible) {
        const mfScale = (1 - this.adsBlend * 0.45) * (0.85 + Math.random() * 0.3);
        this.muzzleFlashMesh.scale.setScalar(mfScale);
        if (this.muzzleFlashMesh.material) {
          this.muzzleFlashMesh.material.opacity = 0.56 - this.adsBlend * 0.24;
        }
      }
      this.muzzleFlashMesh.rotation.z += dt * 40;
    }

    // Charm Pendulum physics
    if (animParts.charm) {
      this.charmPendulum.impulse(dYaw * 24 - this.player.strafeAmount * 0.25, -dPitch * 20);
      this.charmPendulum.update(dt);
      animParts.charm.rotation.set(this.charmPendulum.ax, 0, this.charmPendulum.az);
    }

    // 4) First-person arms 2-bone analytical IK following weapon grip sockets / reload parts
    if (this.vmArms && !isHiddenForScope) {
      this.vmGroup.updateMatrixWorld(true);
      if (isAkimbo) this.vmLeftGroup.updateMatrixWorld(true);
      this.vmArms.group.updateMatrixWorld(true);

      const gripR = this.vmWeaponMesh.userData.gripRight || sc.tmpV.set(0, -0.06, 0.09);
      const gripL = this.vmWeaponMesh.userData.gripLeft || sc.tmpV.set(-0.02, -0.03, -0.24);
      const isOneHandedMelee = isMelee && !isTwoHandedMelee;

      sc.targetR.copy(gripR);
      this.vmWeaponMesh.localToWorld(sc.targetR);

      if (isAkimbo) {
        const gripLeftGun = this.vmWeaponLeftMesh.userData.gripRight || gripR;
        sc.targetL.copy(gripLeftGun);
        sc.targetL.x = -Math.abs(sc.targetL.x);
        this.vmWeaponLeftMesh.localToWorld(sc.targetL);
      } else if (isOneHandedMelee) {
        // Keep off-hand anchored off-axis in vmScene space so it never floats across camera during knife swings
        const cb = this.meleeSwingTimer > 0 ? Math.sin(this.meleeSwingTimer * 18) * 0.06 : 0;
        sc.targetL.set(-0.36 - cb * 0.4, -0.46 - Math.abs(cb) * 0.3, -0.20 - cb);
      } else if (isRevolver && this.reloading && animParts.cylinder) {
        animParts.cylinder.getWorldPosition(sc.targetL);
        sc.targetL.x -= 0.025;
      } else if (isDoubleBarrel && this.reloading && animParts.barrelBreak) {
        animParts.barrelBreak.getWorldPosition(sc.targetL);
        sc.targetL.y += 0.035;
        sc.targetL.z += 0.025;
      } else if (isLmg && this.reloading && reloadPhase < 0.25 && animParts.topCover) {
        animParts.topCover.getWorldPosition(sc.targetL);
        sc.targetL.y += 0.02;
      } else if (isLmg && this.reloading && reloadPhase >= 0.72 && reloadPhase < 0.86 && animParts.topCover) {
        animParts.topCover.getWorldPosition(sc.targetL);
        sc.targetL.y += 0.035;
      } else if (isLmg && this.reloading && reloadPhase >= 0.86 && animParts.bolt) {
        animParts.bolt.getWorldPosition(sc.targetL);
      } else if (this.reloading && reloadPhase >= 0.78 && animParts.pump && !animParts.mag) {
        sc.targetL.copy(gripL);
        sc.targetL.z += pumpOffsetZ;
        this.vmWeaponMesh.localToWorld(sc.targetL);
      } else if (this.reloading && reloadPhase < 0.80 && animParts.mag) {
        animParts.mag.getWorldPosition(sc.targetL);
        sc.targetL.y += isP90 ? 0.03 : -0.04;
      } else if (this.reloading && reloadPhase >= 0.80 && (animParts.bolt || animParts.slide)) {
        (animParts.bolt || animParts.slide).getWorldPosition(sc.targetL);
      } else if (this.inspectTimer > 0 && !isTwoHandedMelee) {
        sc.targetL.copy(gripL).add(sc.tmpV.set(-0.015, isPistol ? -0.02 : -0.035, 0.05));
        this.vmWeaponMesh.localToWorld(sc.targetL);
      } else {
        sc.targetL.copy(gripL);
        if (pumpOffsetZ > 0) sc.targetL.z += pumpOffsetZ;
        if (isPistol && this.adsBlend > 0.01) {
          sc.targetL.y -= 0.018 * this.adsBlend;
          sc.targetL.x -= 0.006 * this.adsBlend;
        }
        this.vmWeaponMesh.localToWorld(sc.targetL);
      }

      this.vmArms.upperR.getWorldPosition(sc.shoulderR);
      this.vmArms.upperL.getWorldPosition(sc.shoulderL);

      sc.poleR.set(0.38, -0.64, -0.14);
      sc.poleL.set(-0.38, -0.64, -0.18);

      this.vmGroup.getWorldQuaternion(sc.handBaseQ);
      // Right hand: knuckles outer +X, thumb top +Y, clean knife grip for melee
      if (isMelee) {
        sc.tmpE.set(0.06, 0, -1.52, 'XYZ');
      } else {
        sc.tmpE.set(0.22, 0, -1.48, 'XYZ');
      }
      sc.handOffsetQ.setFromEuler(sc.tmpE);
      sc.handQuatR.copy(sc.handBaseQ).multiply(sc.handOffsetQ);

      // Left hand: mirrored pistol/SMG grip in Akimbo, tucked low wrap for pistols, side-wrap for vertical grip, steady off-axis for 1H melee
      if (isAkimbo) {
        this.vmLeftGroup.getWorldQuaternion(sc.handBaseQ);
        sc.tmpE.set(0.22, 0, 1.48, 'XYZ');
        sc.handOffsetQ.setFromEuler(sc.tmpE);
        sc.handQuatL.copy(sc.handBaseQ).multiply(sc.handOffsetQ);
      } else if (isOneHandedMelee) {
        sc.tmpE.set(0.25, 0.35, 1.2, 'XYZ');
        sc.handQuatL.setFromEuler(sc.tmpE);
      } else {
        const underId = w?.config?.attachments?.underbarrel || 'none';
        if (isPistol) {
          sc.tmpE.set(0.28, 0.12, 1.24, 'XYZ');
        } else if (underId === 'vertical_grip' || underId === 'merc_grip' || isTwoHandedMelee) {
          sc.tmpE.set(0.15, 0.08, 1.48, 'XYZ');
        } else {
          sc.tmpE.set(0.10, 0.14, 1.95, 'XYZ');
        }
        sc.handOffsetQ.setFromEuler(sc.tmpE);
        sc.handQuatL.copy(sc.handBaseQ).multiply(sc.handOffsetQ);
      }

      solveTwoBoneIK(
        this.vmArms.upperR, this.vmArms.foreR, this.vmArms.handR,
        sc.shoulderR, sc.targetR, sc.poleR, sc.handQuatR,
        this.vmArms.l1R, this.vmArms.l2R
      );
      solveTwoBoneIK(
        this.vmArms.upperL, this.vmArms.foreL, this.vmArms.handL,
        sc.shoulderL, sc.targetL, sc.poleL, sc.handQuatL,
        this.vmArms.l1L, this.vmArms.l2L
      );
    }
  }

  findBotTarget(bot) {
    let best = null;
    let bestD = Infinity;
    if (bot.isZombie) {
      if (this.player.alive) {
        best = this.player;
        bestD = bot.pos.distanceTo(this.player.pos);
      }
      for (const other of this.bots) {
        if (!other.alive || other.isZombie) continue;
        const d = bot.pos.distanceTo(other.pos);
        if (d < bestD) { best = other; bestD = d; }
      }
      return best;
    }
    if (bot.isSupportBot) {
      for (const other of this.bots) {
        if (!other.alive || !other.isZombie) continue;
        const d = bot.pos.distanceTo(other.pos);
        if (d < bestD) { best = other; bestD = d; }
      }
      return best;
    }
    // Enemy bot targets player if not same team
    if (this.player.alive && bot.team !== 'blue') {
      best = this.player;
      bestD = bot.pos.distanceTo(this.player.pos);
    }
    for (const other of this.bots) {
      if (!other.alive || other === bot || other.team === bot.team) continue;
      const d = bot.pos.distanceTo(other.pos);
      if (d < bestD) { best = other; bestD = d; }
    }
    return best;
  }

  botShoot(bot, target) {
    bot.triggerShootFx();
    const start = bot.pos.clone().add(new THREE.Vector3(0, 1.38, 0));
    const end = target.pos.clone().add(new THREE.Vector3((Math.random() - 0.5) * 0.9, 1.25 + (Math.random() - 0.5) * 0.5, (Math.random() - 0.5) * 0.9));
    this.combat.spawnTracer(start, end, bot.team === 'blue' ? '#38bdf8' : '#fca5a5', 0.08);
    const botWeaponDef = WEAPON_BY_ID[bot.weaponId];
    audio.playShot(botWeaponDef?.category || 'ar', false, true);

    const dist = bot.pos.distanceTo(target.pos);
    const distMult = Math.max(0.45, Math.min(1.15, 1.16 - dist / 68));
    const baseHit = bot.isSupportBot ? 0.58 : bot.difficulty === 'hard' ? 0.48 : bot.difficulty === 'easy' ? 0.2 : 0.34;
    if (Math.random() > baseHit * distMult) return;

    const wLabel = botWeaponDef?.name || 'Rifle';
    if (target === this.player) {
      if (this.player.takeDamage(bot.damage, bot.pos)) {
        bot.kills += 1;
        this.pushFeed(bot.name, this.state.profile.name, wLabel, false, 'red');
        this.mode.onKill({ victimIsPlayer: true, killerBot: bot, victimBot: bot, victimPos: this.player.pos });
      }
    } else {
      const died = target.takeDamage(bot.damage * (bot.isSupportBot ? 1.8 : 1.0), 0.45);
      if (died) {
        bot.kills += 1;
        this.pushFeed(bot.name, target.name, wLabel, false, bot.team === 'blue' ? 'blue' : 'red');
        this.mode.onKill({ killerIsPlayer: false, killerBot: bot, victimBot: target });
        if (this.mode.modeId === 'zombies' && target.zombieType === 'explosive') {
          this.triggerExplosiveZombie(target);
        }
      }
    }
  }

  getVramCtx() {
    return {
      renderer: this.renderer,
      scene: this.scene,
      vmScene: this.vmScene,
      composer: this.composer,
      msaaActive: Boolean(this.msaaCreated && !this.composer),
      shadowMapSize: this.lightingRig?.shadowMapSize || 0,
    };
  }

  getPerfStats(forceVram = false) {
    const s = this.state.settings;
    return {
      ...this.perfMonitor.getStats(this.getVramCtx(), forceVram),
      activeRenderScale: this.activeRenderScale,
      configuredRenderScale: s.renderScale,
      shadowCadence: this.shadowCadence,
      shadowMapSize: this.lightingRig?.shadowMapSize || 0,
      composerActive: Boolean(this.composer),
      msaaCreated: Boolean(this.msaaCreated),
    };
  }

  runBenchmark({ warmupSec = 1.5, sampleSec = 3.5, label = 'manual' } = {}) {
    if (!this.running || !this.player) return Promise.resolve(null);
    if (this.paused) this.togglePause(false);
    this.isAds = false;
    this.firing = false;
    this.activeRenderScale = this.state.settings.renderScale || 0.85;
    this.dynParticleMult = 1.0;
    this.dynFogMult = 1.0;
    this.shadowCadence = this.state.settings.shadows === 'low' ? 2 : 1;
    this.resize();
    this.benchBaseYaw = this.player.yaw || 0;
    return this.perfMonitor.startBenchmark({
      warmupSec,
      sampleSec,
      scenario: {
        label,
        mapId: this.mapData?.id || 'unknown',
        modeId: this.mode?.modeId || 'unknown',
        botsCount: this.bots.length,
        preset: this.state.settings.graphicsPreset,
      },
    });
  }

  applyLiveSettings() {
    const s = this.state.settings;
    this.activeRenderScale = s.renderScale || 0.85;
    this.dynParticleMult = 1.0;
    this.dynFogMult = 1.0;
    this.shadowCadence = s.shadows === 'low' ? 2 : 1;
    if (this.combat) {
      this.combat.setParticleBudget(s.particles !== false, s.particleBudget ?? 64, 1.0);
    }
    for (const b of this.bots) {
      b.setShadowMode(s.shadows || 'off');
    }
    if (this.scene.fog && this.mapData) {
      this.scene.fog.far = Math.min(this.mapData.def.fogFar, s.viewDistance || 220);
    }
    this.camera.far = s.viewDistance || 220;
    this.camera.updateProjectionMatrix();
    this.resize();
    this.configureComposer();
  }

  render() {
    if (this.contextLost) return;
    // Single reset per frame so renderer.info reports TRUE multipass totals (shadows + world + viewmodel + post)
    this.renderer.info.reset();

    if (this.lightingRig?.skydome) {
      this.lightingRig.skydome.position.copy(this.camera.position);
    }
    if (this.lightingRig?.useShadowMap && this.player && (this.frameCounter % this.shadowCadence === 0)) {
      this.lightingRig.updateSunShadowFrustum(this.player.pos);
      this.renderer.shadowMap.needsUpdate = true;
    }

    if (this.composer) {
      this.composer.render();
    } else {
      this.renderer.setRenderTarget(null);
      this.renderer.clear();
      this.renderer.render(this.scene, this.camera);
      this.renderer.clearDepth();
      this.renderer.render(this.vmScene, this.vmCamera);
    }

    this.lastCalls = this.renderer.info.render.calls;
    this.lastTris = this.renderer.info.render.triangles;
  }

  pushHud(force = false) {
    if (!this.cb.onHudUpdate) return;
    const w = this.getActiveWeapon();
    const isScoped = w?.stats?.opticType === 'scope' || w?.stats?.opticType === 'thermal';
    const fmtCarrier = (c) => (c === 'player' ? 'TÚ' : c?.name || null);
    const bp = this.perfMonitor.getBenchmarkPhase();
    const benchStatus = bp
      ? {
        active: true,
        phase: bp.phase,
        progress: bp.phase === 'warmup'
          ? bp.elapsedSec / Math.max(0.1, bp.warmupSec)
          : bp.phaseElapsedSec / Math.max(0.1, bp.sampleSec),
      }
      : { active: false, phase: 'idle', progress: 0 };

    const activeDisplay = getWeaponDisplayInfo(w?.def, w?.config);
    this.cb.onHudUpdate({
      force,
      fps: this.fps,
      activeRenderScalePct: Math.round((this.activeRenderScale || this.state.settings.renderScale || 0.85) * 100),
      benchStatus,
      modeId: this.mode.modeId,
      mapDef: this.mapData.def,
      health: Math.round(this.player.health),
      maxHealth: this.player.maxHealth,
      armor: Math.round(this.player.armor),
      maxArmor: this.player.maxArmor,
      alive: this.player.alive,
      respawnTimer: this.player.respawnTimer,
      speed: Math.round(this.player.speed * 10) / 10,
      crouching: this.player.crouching,
      firing: this.firing || this.fireCooldown > 0,
      yaw: this.player.yaw,
      pos: { x: this.player.pos.x, y: this.player.pos.y, z: this.player.pos.z },
      weaponName: activeDisplay.primary,
      weaponOfficialName: activeDisplay.hasCustom ? activeDisplay.official : '',
      weaponSlot: w?.slot || 'primary',
      weaponIdx: this.activeSlotIdx,
      mag: w?.mag ?? 0,
      magSize: w?.stats?.magSize ?? 0,
      reserve: w?.reserve ?? 0,
      reloading: this.reloading,
      pap: Boolean(w?.pap),
      flashlightOn: Boolean(this.flashlightOn),
      fireMode: w?.slot === 'melee' ? '' : ({ auto: 'AUTO', burst: 'RÁFAGA', semi: 'SEMI' }[w?.fireMode] || 'AUTO'),
      hasSelectFire: Boolean(w?.stats?.hasSelectFire),
      perkId: w?.stats?.perkId || 'none',
      perkName: w?.stats?.perkName || '',
      isAkimbo: Boolean(w?.stats?.isAkimbo),
      lethal: { name: this.lethalState.def.name, count: this.lethalState.count },
      tactical: { name: this.tacticalState.def.name, count: this.tacticalState.count },
      streak: this.mode.streak,
      streakReady: { ...this.mode.streakReady },
      uavActive: this.mode.uavActiveTimer > 0,
      scores: { ...this.mode.scores },
      kills: this.mode.playerKills,
      deaths: this.mode.playerDeaths,
      score: this.mode.playerScore,
      points: this.mode.playerPoints,
      timeLeft: this.mode.matchTimeLeft,
      brAlive: this.mode.brAliveCount,
      stormRadius: this.mode.storm?.radius || 0,
      stormPhase: this.mode.storm ? (this.mode.storm.phase + 1) : 1,
      stormState: this.mode.storm?.state || 'idle',
      stormPhaseTimer: this.mode.storm?.phaseTimer || 0,
      stormCenter: this.mode.storm ? { x: this.mode.storm.center.x, z: this.mode.storm.center.z } : null,
      zombieWave: this.mode.zombieWave,
      perks: Array.from(this.mode.playerPerks),
      instaKill: this.mode.instaKillTimer > 0,
      doublePoints: this.mode.doublePointsTimer > 0,
      interactPrompt: this.activeInteractPrompt ? {
        kind: this.activeInteractPrompt.kind,
        label: this.activeInteractPrompt.label,
        cost: this.activeInteractPrompt.cost ?? 0,
        emergency: Boolean(this.activeInteractPrompt.emergency),
        text: this.activeInteractPrompt.text,
      } : null,
      supplyStations: (this.mode.supplyStations || []).map((st) => ({ x: st.x, z: st.z })),
      zones: this.mode.zones.map((z) => ({ id: z.id, x: z.x, z: z.z, owner: z.owner, progress: z.progress })),
      flags: this.mode.flags.blue ? {
        blue: {
          x: this.mode.flags.blue.pos.x,
          z: this.mode.flags.blue.pos.z,
          atHome: this.mode.flags.blue.atHome,
          carrier: fmtCarrier(this.mode.flags.blue.carrier),
        },
        red: {
          x: this.mode.flags.red.pos.x,
          z: this.mode.flags.red.pos.z,
          atHome: this.mode.flags.red.atHome,
          carrier: fmtCarrier(this.mode.flags.red.carrier),
        },
      } : null,
      hitmarker: this.hitmarkerTimer > 0,
      hitmarkerHead: this.hitmarkerHead,
      hitmarkerKill: this.hitmarkerKill,
      inspecting: this.inspectTimer > 0,
      flashIntensity: this.player.flashIntensity,
      damageFlash: this.player.damageFlash,
      damageDir: this.player.damageDir,
      scoped: Boolean(isScoped && this.adsBlend > 0.72),
      opticType: w?.stats?.opticType || 'iron',
      thermal: Boolean(this.thermalActive),
      reticle: w?.stats?.reticle || 'dot',
      reticleColor: w?.stats?.reticleColor || '#ef4444',
      killfeed: this.killfeed,
      banner: this.bannerTimer > 0 ? this.bannerMsg : '',
      damageNumbers: this.damageNumbers,
      bots: this.bots.filter((b) => b.alive).map((b) => ({
        name: b.name,
        x: b.pos.x,
        z: b.pos.z,
        team: b.team,
        isZombie: b.isZombie,
        isSupportBot: b.isSupportBot,
        kills: b.kills,
        deaths: b.deaths,
      })),
      allBotsScore: this.bots
        .filter((b) => !b.isZombie)
        .map((b) => ({ name: b.name, team: b.team, kills: b.kills, deaths: b.deaths, isZombie: false, isSupportBot: b.isSupportBot })),
      pointerLocked: this.pointerLocked,
      adsBlend: this.adsBlend,
      slots: this.slots.map((sl) => {
        const sdn = getWeaponDisplayInfo(sl.def, sl.config);
        return {
          name: sdn.primary,
          officialName: sdn.hasCustom ? sdn.official : '',
          slot: sl.slot,
          mag: sl.mag,
          reserve: sl.reserve,
        };
      }),
    });
  }

  getDebugSnapshot() {
    const w = this.getActiveWeapon();
    const eye = this.vmWeaponMesh?.userData?.opticEyePoint || null;
    const adsAlignErr = { x: 0, y: 0 };
    if (eye && this.vmGroup) {
      this.vmGroup.updateMatrixWorld(true);
      const wp = new THREE.Vector3().copy(eye);
      this.vmWeaponMesh.localToWorld(wp);
      adsAlignErr.x = +wp.x.toFixed(4);
      adsAlignErr.y = +(wp.y - 0.002).toFixed(4);
    }

    let alive = 0;
    let skinnedGlbCount = 0;
    let activeMixers = 0;
    let zombieSkinnedGlbCount = 0;
    let zombieActiveMixers = 0;
    let thermalHighlightedMeshes = 0;
    let sampleAnimTime = null;
    let sampleZombieAnimTime = null;
    const zombieTypesPresent = new Set();
    const botWeaponSet = new Set();
    const lodCounts = { 0: 0, 1: 0, 2: 0 };

    for (const b of this.bots) {
      if (b.alive) alive += 1;
      if (!b.isZombie && b.weaponId) botWeaponSet.add(b.weaponId);
      if (b.isZombie && b.alive) zombieTypesPresent.add(b.zombieType);
      if (b.rig?.isSkinnedGlb) {
        skinnedGlbCount += 1;
        if (b.isZombie) zombieSkinnedGlbCount += 1;
        lodCounts[b.rig.currentLod] = (lodCounts[b.rig.currentLod] || 0) + 1;
      }
      if (b.rig?.mixer) {
        activeMixers += 1;
        if (b.isZombie) {
          zombieActiveMixers += 1;
          if (b.alive && sampleZombieAnimTime === null) {
            const zAct = b.rig.actions?.[b.rig.activeLoco] || b.rig.actions?.idle;
            if (zAct) sampleZombieAnimTime = +zAct.time.toFixed(4);
          }
        } else if (b.alive && sampleAnimTime === null) {
          const act = b.rig.actions?.[b.rig.activeLoco] || b.rig.actions?.idle;
          if (act) sampleAnimTime = +act.time.toFixed(4);
        }
      }
      if (b.rig?.thermalMats) {
        for (const e of b.rig.thermalMats) {
          if (e.mesh.material === this.thermalBotMat) thermalHighlightedMeshes += 1;
        }
      }
    }

    const activeDisplay = getWeaponDisplayInfo(w?.def, w?.config);
    const prof = getWeaponMotionProfile(w?.def);
    const barrels = this.mapData?.explosiveBarrels || [];
    const barrelsAlive = barrels.filter((bar) => bar.alive).length;
    return {
      activeWeaponId: w?.id || null,
      weaponFamily: this.vmWeaponMesh?.userData?.weaponFamily || null,
      chassisAssetId: this.vmWeaponMesh?.userData?.chassisAssetId || null,
      attachmentAssetIds: this.vmWeaponMesh?.userData?.attachmentAssetIds || [],
      weaponDisplayName: activeDisplay.inline,
      activePerk: w?.stats?.perkId || 'none',
      isAkimbo: Boolean(w?.stats?.isAkimbo),
      hasLeftVmWeapon: Boolean(this.vmLeftGroup && this.vmWeaponLeftMesh),
      fireMode: w?.fireMode || 'auto',
      availableFireModes: Array.isArray(w?.stats?.availableFireModes) ? [...w.stats.availableFireModes] : [],
      fireZonesCount: this.combat?.fireZones?.length || 0,
      fireZonesLayered: Boolean(this.combat?.fireZones?.length > 0 && this.combat.fireZones.every((f) => f.mesh?.userData?.isLayeredMolotov)),
      motionProfile: prof.id,
      isModularGlb: Boolean(this.vmWeaponMesh?.userData?.isModularGlb),
      hasFpArms: Boolean(this.vmArms),
      vmVisible: Boolean(this.vmWeaponMesh?.visible),
      armsVisible: Boolean(this.vmArms?.group?.visible),
      adsBlend: +this.adsBlend.toFixed(4),
      adsAlignErr,
      reloading: this.reloading,
      reloadTimer: +this.reloadTimer.toFixed(4),
      reloadDuration: +this.reloadDuration.toFixed(4),
      drawTimer: +this.drawTimer.toFixed(4),
      pumpCycleTimer: +this.pumpCycleTimer.toFixed(4),
      boltCycleTimer: +this.boltCycleTimer.toFixed(4),
      cylinderAngle: +this.cylinderAngle.toFixed(4),
      sprintPoseBlend: +this.sprintPoseBlend.toFixed(4),
      inspectTimer: +this.inspectTimer.toFixed(4),
      thermalActive: this.thermalActive,
      flashlightOn: Boolean(this.flashlightOn),
      flashlightIntensity: this.flashlight ? +this.flashlight.intensity.toFixed(2) : 0,
      lastSlotIdx: this.lastSlotIdx,
      lastShotDebug: this.lastShotDebug,
      ctfCarry: this.mode?.flags?.red ? {
        playerCarrying: this.mode.flags.red.carrier === 'player',
        worldRedFlagVisible: Boolean(this.mode.flags.red.mesh?.visible),
        vmFlagVisible: Boolean(this.vmCarriedFlag?.visible),
        vmFlagScale: this.vmCarriedFlag ? +this.vmCarriedFlag.scale.x.toFixed(3) : null,
        vmFlagPos: this.vmCarriedFlag ? {
          x: +this.vmCarriedFlag.position.x.toFixed(3),
          y: +this.vmCarriedFlag.position.y.toFixed(3),
          z: +this.vmCarriedFlag.position.z.toFixed(3),
        } : null,
      } : null,
      droppedWeaponsCount: this.droppedWeapons.length,
      supplyStationsCount: this.mode?.supplyStations?.length || 0,
      barrelsAlive,
      barrelsTotal: barrels.length,
      storm: this.mode?.storm ? {
        phase: this.mode.storm.phase + 1,
        state: this.mode.storm.state,
        radius: +this.mode.storm.radius.toFixed(2),
        startRadius: +(this.mode.storm.startRadius || 0).toFixed(2),
        phaseTimer: +this.mode.storm.phaseTimer.toFixed(2),
        damagePerSec: this.mode.storm.damagePerSec,
      } : null,
      fxActive: this.fxPool?.getActiveCounts() || null,
      mapId: this.mapData?.id || null,
      hasDustParticles: Boolean(this.mapData?.dustParticles),
      animatedMapCount: this.mapData?.animatedObjects?.length || 0,
      radarAngle: this.mapData?.animatedObjects?.[0]?.obj
        ? +this.mapData.animatedObjects[0].obj.rotation.y.toFixed(4)
        : null,
      bots: {
        total: this.bots.length,
        alive,
        skinnedGlbCount,
        activeMixers,
        zombieSkinnedGlbCount,
        zombieActiveMixers,
        zombieTypesPresent: Array.from(zombieTypesPresent),
        sampleZombieAnimTime,
        botWeaponsDistinct: botWeaponSet.size,
        botWeaponIds: Array.from(botWeaponSet),
        botResupplyTotal: this.botResupplyTotal,
        botPickupTotal: this.botPickupTotal,
        lodCounts,
        thermalHighlightedMeshes,
        sampleAnimTime,
      },
    };
  }

  setDebugPose({ x, y, z, yaw, pitch, faceEnemy = false, placeEnemyAhead = null, spawnExplosionAhead = false, spawnAllZombieTypes = false } = {}) {
    if (!this.player) return null;
    if (typeof x === 'number') this.player.pos.x = x;
    if (typeof y === 'number') this.player.pos.y = y;
    if (typeof z === 'number') this.player.pos.z = z;
    if (typeof yaw === 'number') this.player.yaw = yaw;
    if (typeof pitch === 'number') this.player.pitch = pitch;

    if (spawnAllZombieTypes && this.mode?.modeId === 'zombies') {
      for (let i = this.bots.length - 1; i >= 0; i--) {
        if (this.bots[i].isZombie) {
          this.scene.remove(this.bots[i].mesh);
          disposeObject3D(this.bots[i].mesh);
          this.bots.splice(i, 1);
        }
      }
      const fwdX = -Math.sin(this.player.yaw);
      const fwdZ = -Math.cos(this.player.yaw);
      const rightX = Math.cos(this.player.yaw);
      const rightZ = -Math.sin(this.player.yaw);
      const types = ['walker', 'runner', 'brute', 'explosive', 'boss'];
      types.forEach((zt, idx) => {
        const zb = this.spawnZombie(5, zt);
        const lat = (idx - 2) * 2.15;
        const dist = 7.5 + (idx === 2 || idx === 4 ? 0.6 : 0);
        const zx = this.player.pos.x + fwdX * dist + rightX * lat;
        const zz = this.player.pos.z + fwdZ * dist + rightZ * lat;
        zb.yaw = this.player.yaw + Math.PI;
        zb.spawnAt(zx, this.player.pos.y, zz);
        zb.currentSpeed = zt === 'runner' ? 5.2 : 2.1;
        if (this.thermalActive) zb.setThermalHighlight(true, this.thermalBotMat);
      });
    }

    if (placeEnemyAhead && Number.isFinite(placeEnemyAhead.dist)) {
      const enemy = this.bots.find((b) => b.alive && !b.isZombie && b.team !== 'blue');
      if (enemy) {
        const fwdX = -Math.sin(this.player.yaw);
        const fwdZ = -Math.cos(this.player.yaw);
        const ex = this.player.pos.x + fwdX * placeEnemyAhead.dist;
        const ez = this.player.pos.z + fwdZ * placeEnemyAhead.dist;
        enemy.yaw = this.player.yaw + Math.PI;
        enemy.spawnAt(ex, placeEnemyAhead.y ?? this.player.pos.y, ez);
        enemy.currentSpeed = 3.2;
      }
    }

    if (faceEnemy) {
      const enemy = this.bots
        .filter((b) => b.alive && !b.isZombie && b.team !== 'blue')
        .sort((a, b) => a.pos.distanceToSquared(this.player.pos) - b.pos.distanceToSquared(this.player.pos))[0];
      if (enemy) {
        const dx = enemy.pos.x - this.player.pos.x;
        const dz = enemy.pos.z - this.player.pos.z;
        this.player.yaw = Math.atan2(-dx, -dz);
        const dist = Math.hypot(dx, dz) || 1;
        this.player.pitch = Math.atan2((enemy.pos.y + 1.2) - (this.player.pos.y + this.player.eyeHeight), dist);
      }
    }

    if (spawnExplosionAhead && this.combat) {
      const fwdX = -Math.sin(this.player.yaw);
      const fwdZ = -Math.cos(this.player.yaw);
      const exPos = new THREE.Vector3(this.player.pos.x + fwdX * 10, this.player.pos.y + 0.3, this.player.pos.z + fwdZ * 10);
      this.combat.spawnExplosionFx(exPos, 5.5, '#f97316');
    }

    this.prevYaw = this.player.yaw;
    this.prevPitch = this.player.pitch;
    this.player.update(0.016, this.getActiveWeapon()?.stats?.mobility || 80, this.isAds, true);
    return this.getDebugSnapshot();
  }

  dispose() {
    this.clearWorld();
    if (this.thermalBotMat) this.thermalBotMat.dispose();
    window.removeEventListener('keydown', this.onKeyDown);
    window.removeEventListener('keyup', this.onKeyUp);
    window.removeEventListener('mousedown', this.onMouseDown);
    window.removeEventListener('mouseup', this.onMouseUp);
    window.removeEventListener('mousemove', this.onMouseMove);
    window.removeEventListener('wheel', this.onWheel);
    window.removeEventListener('contextmenu', this.onContext);
    document.removeEventListener('pointerlockchange', this.onPtrLock);
    window.removeEventListener('resize', this.onResize);
    if (this.onContextLost) this.renderer.domElement.removeEventListener('webglcontextlost', this.onContextLost, false);
    if (this.onContextRestored) this.renderer.domElement.removeEventListener('webglcontextrestored', this.onContextRestored, false);
    this.renderer.dispose();
    try { this.renderer.forceContextLoss?.(); } catch (_e) { /* ignore */ }
    if (this.renderer.domElement.parentNode) {
      this.renderer.domElement.parentNode.removeChild(this.renderer.domElement);
    }
  }
}
