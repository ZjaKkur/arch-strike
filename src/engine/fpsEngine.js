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
import { buildMap } from '../maps/mapBuilder.js';
import { buildWeaponModel } from '../weapons/weaponBuilder.js';
import { WEAPON_BY_ID, MELEE_BY_ID, EQUIPMENT_BY_ID, WEAPON_CATALOG } from '../weapons/weaponCatalog.js';
import { computeWeaponStats } from '../weapons/attachmentCatalog.js';
import { getWeaponConfig, getActiveLoadout, getState, addReward } from '../state/gameState.js';
import { PlayerController } from './playerController.js';
import { CombatSystem } from './combatSystem.js';
import { BotEntity, pickZombieTypeForWave } from './botAI.js';
import { ModeManager } from './modeManager.js';
import { audio } from '../audio/audioEngine.js';
import { disposeObject3D } from '../utils/dispose3d.js';
import { probeHardware } from './hardwareProbe.js';
import { PerfMonitor } from './perfMonitor.js';
import { setupWorldLighting } from './lightingRig.js';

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
    this.mode = null;
    this.bots = [];
    this.vmGroup = null;
    this.vmWeaponMesh = null;
    this.muzzleFlashMesh = null;

    // Equipped weapons state
    this.slots = []; // [{slot, id, def, config, stats, mag, reserve, pap}]
    this.activeSlotIdx = 0;
    this.lethalState = { id: 'f1_frag', def: EQUIPMENT_BY_ID.f1_frag, count: 2 };
    this.tacticalState = { id: 'flashbang', def: EQUIPMENT_BY_ID.flashbang, count: 2 };

    // Weapon feel timers
    this.firing = false;
    this.fireCooldown = 0;
    this.burstRemaining = 0;
    this.reloading = false;
    this.reloadTimer = 0;
    this.isAds = false;
    this.adsBlend = 0;
    this.recoilPitch = 0;
    this.recoilKickZ = 0;
    this.muzzleFlashTimer = 0;
    this.meleeSwingTimer = 0;
    this.hitmarkerTimer = 0;
    this.hitmarkerHead = false;
    this.killfeed = [];
    this.bannerMsg = '';
    this.bannerTimer = 0;
    this.damageNumbers = [];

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
    this.combat = new CombatSystem(this.scene, this.mapData);
    this.combat.setParticleBudget(s.particles !== false, s.particleBudget ?? 64, 1.0);
    this.mode = new ModeManager(modeId, this.mapData, this.scene, {
      zombieBots,
      timeLimit: s.matchTimeLimit || 480,
    });

    // Load active loadout
    const lo = getActiveLoadout();
    this.slots = [
      this.buildSlotEntry('primary', lo.primary),
      this.buildSlotEntry('secondary', lo.secondary),
      this.buildSlotEntry('melee', lo.melee),
    ];
    this.activeSlotIdx = 0;
    this.lethalState = { id: lo.lethal, def: EQUIPMENT_BY_ID[lo.lethal] || EQUIPMENT_BY_ID.f1_frag, count: 2 };
    this.tacticalState = { id: lo.tactical, def: EQUIPMENT_BY_ID[lo.tactical] || EQUIPMENT_BY_ID.flashbang, count: 2 };

    // Spawn player (use ffaSpawns[0] for FFA/BR so bots use indices 1..N without overlapping!)
    const playerSpawnPool = (modeId === 'battle_royale' || modeId === 'ffa')
      ? this.mapData.ffaSpawns
      : this.mapData.teamSpawns.blue;
    const sp = playerSpawnPool[0] || [0, 0, 20];
    this.player.spawnAt(sp[0], sp[1] || 0, sp[2], 0, 0);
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
    return {
      slot,
      id: def.id,
      def,
      config,
      stats,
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
    const totalBots = Math.max(4, Math.min(20, s.botCount || 10));
    const gunPool = ['m4a1', 'akm', 'mp5', 'scar_h', 'r700', 'p90', 'm16a4', 'r870', 'm249'];

    if (modeId === 'zombies') {
      // Optional support AI bots (0 = Solo, 1-3 = Allies)
      for (let i = 0; i < zombieBots; i++) {
        const b = new BotEntity(i, {
          name: `Apoyo-${i + 1}`,
          team: 'blue',
          isSupportBot: true,
          weaponId: gunPool[i % gunPool.length],
          difficulty: 'normal',
          perf,
          shadowMode,
          castShadows,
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
          perf,
          shadowMode,
          castShadows,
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
          perf,
          shadowMode,
          castShadows,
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
    // Blue allies (half - 1 because player is Blue)
    for (let i = 0; i < half - 1; i++) {
      const sp = this.mapData.teamSpawns.blue[(i + 1) % this.mapData.teamSpawns.blue.length];
      const b = new BotEntity(i, {
        team: 'blue', weaponId: gunPool[i % gunPool.length], difficulty: s.botDifficulty, perf, shadowMode, castShadows,
      });
      b.spawnAt(sp[0], sp[1] || 0, sp[2]);
      this.scene.add(b.mesh);
      this.bots.push(b);
    }
    // Red enemies
    for (let i = 0; i < half; i++) {
      const sp = this.mapData.teamSpawns.red[i % this.mapData.teamSpawns.red.length];
      const b = new BotEntity(half + i, {
        team: 'red', weaponId: gunPool[(i + 2) % gunPool.length], difficulty: s.botDifficulty, perf, shadowMode, castShadows,
      });
      b.spawnAt(sp[0], sp[1] || 0, sp[2]);
      this.scene.add(b.mesh);
      this.bots.push(b);
    }
  }

  spawnZombie(wave) {
    const s = this.state.settings;
    const shadowMode = s.shadows || 'off';
    const castShadows = shadowMode === 'low' || shadowMode === 'medium' || shadowMode === 'high';
    const zType = pickZombieTypeForWave(wave);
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
    });
    const list = this.mapData.teamSpawns.red;
    const sp = list[Math.floor(Math.random() * list.length)];
    b.spawnAt(sp[0] + (Math.random() - 0.5) * 4, sp[1] || 0, sp[2] + (Math.random() - 0.5) * 4);
    this.scene.add(b.mesh);
    this.bots.push(b);
  }

  equipSlot(idx, silent = false) {
    if (idx < 0 || idx >= this.slots.length) return;
    this.activeSlotIdx = idx;
    this.reloading = false;
    this.isAds = false;
    this.burstRemaining = 0;

    if (this.vmGroup) {
      this.vmScene.remove(this.vmGroup);
      disposeObject3D(this.vmGroup);
      this.vmGroup = null;
    }
    const entry = this.slots[idx];
    const cfg = entry.pap
      ? { ...entry.config, camo: 'dark_matter', finish: 'neon' }
      : entry.config;
    const s = this.state.settings;

    this.vmGroup = new THREE.Group();
    this.vmWeaponMesh = buildWeaponModel(entry.def, cfg, {
      performanceMode: s.performanceMode,
      showLaserBeam: true,
      textureQuality: s.textureQuality || 512,
      anisotropy: Math.min(s.anisotropy || 1, this.hw.maxAnisotropy || 1),
    });
    this.vmGroup.add(this.vmWeaponMesh);

    // Muzzle flash sprite
    const mp = this.vmWeaponMesh.userData.muzzlePoint || new THREE.Vector3(0, 0, -0.5);
    this.muzzleFlashMesh = new THREE.Mesh(
      new THREE.OctahedronGeometry(0.065, 0),
      new THREE.MeshBasicMaterial({ color: '#fde047', transparent: true, opacity: 0.92 })
    );
    this.muzzleFlashMesh.position.copy(mp);
    this.muzzleFlashMesh.visible = false;
    this.vmWeaponMesh.add(this.muzzleFlashMesh);

    // Toggle 3D tactical flashlight SpotLight
    if (this.flashlight) {
      this.flashlight.intensity = entry.stats?.hasFlashlight ? 3.2 : 0;
    }

    this.vmScene.add(this.vmGroup);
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
    if (this.mode) this.mode.dispose();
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
    if (this.flashlight) this.flashlight.intensity = 0;
    this.bots = [];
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
      this.hitmarkerTimer = 0.16;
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
      this.notify(`¡${w.def.name} mejorada con PACK-A-PUNCH!`);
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
    const speedCola = this.mode?.playerPerks?.has('speed_cola') ? 0.62 : 1.0;
    this.reloadTimer = w.stats.reloadTime * speedCola;
    this.isAds = false;
    audio.playReload();
  }

  tryFire() {
    if (!this.player.alive || this.paused || this.wheelOpen || this.reloading || this.fireCooldown > 0) return;
    const w = this.getActiveWeapon();
    if (!w) return;

    const dir = new THREE.Vector3(0, 0, -1).applyQuaternion(this.camera.quaternion).normalize();
    if (w.slot === 'melee') {
      this.fireCooldown = w.stats.swingRate || 0.4;
      this.meleeSwingTimer = 0.25;
      this.combat.meleeAttack({
        origin: this.camera.position,
        direction: dir,
        meleeDef: w.def,
        bots: this.bots,
        onHitBot: (bot, dmg, head, wName) => this.handleHitBot(bot, dmg, head, wName, true),
      });
      return;
    }

    if (w.mag <= 0) {
      audio.playEmpty();
      this.tryReload();
      return;
    }

    w.mag -= 1;
    this.fireCooldown = 60 / w.stats.fireRate;
    if (w.stats.burst && this.burstRemaining <= 0) {
      this.burstRemaining = w.stats.burst - 1;
    }
    const bipodMult = w.stats.hasBipod && this.player.crouching ? 0.55 : 1.0;
    this.recoilPitch = Math.min(0.38, this.recoilPitch + (w.stats.recoil * 0.00048) * (this.isAds ? 0.65 : 1.0) * bipodMult);
    this.recoilKickZ = Math.min(0.11, this.recoilKickZ + 0.048 * bipodMult);
    if (!w.stats.isSuppressed) this.muzzleFlashTimer = 0.045;
    audio.playShot(w.def.category, w.stats.isSuppressed, false);

    // Compute rough world muzzle position for tracers
    const muzzleWorld = this.camera.position.clone()
      .addScaledVector(dir, 0.9)
      .add(new THREE.Vector3(0, -0.14, 0));

    this.combat.fireWeapon({
      origin: this.camera.position,
      direction: dir,
      stats: w.stats,
      weaponDef: w.def,
      muzzleWorld,
      bots: this.bots,
      isAds: this.isAds,
      moving: this.player.speed > 2.5,
      crouching: this.player.crouching,
      onHitBot: (bot, dmg, head, wName) => this.handleHitBot(bot, dmg, head, wName, true),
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
      else if (e.code === 'KeyG' || e.code === 'KeyQ') this.throwGadget('lethal');
      else if (e.code === 'KeyF' || e.code === 'KeyV') this.throwGadget('tactical');
      else if (e.code === 'KeyE') this.tryInteractStation();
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
      // Request pointer lock cleanly (never breaks gameplay if rejected)
      if (!this.pointerLocked && this.renderer.domElement.requestPointerLock) {
        try { this.renderer.domElement.requestPointerLock(); } catch (_err) { /* ignore */ }
      }
      if (e.button === 0) {
        this.firing = true;
        this.tryFire();
      } else if (e.button === 2) {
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

    window.addEventListener('keydown', this.onKeyDown);
    window.addEventListener('keyup', this.onKeyUp);
    window.addEventListener('mousedown', this.onMouseDown);
    window.addEventListener('mouseup', this.onMouseUp);
    window.addEventListener('mousemove', this.onMouseMove);
    window.addEventListener('wheel', this.onWheel, { passive: true });
    window.addEventListener('contextmenu', this.onContext);
    document.addEventListener('pointerlockchange', this.onPtrLock);
    window.addEventListener('resize', this.onResize);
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
    this.hitmarkerTimer = Math.max(0, this.hitmarkerTimer - dt);
    this.bannerTimer = Math.max(0, this.bannerTimer - dt);

    // Burst or auto fire
    if (this.burstRemaining > 0 && this.fireCooldown <= 0 && !this.reloading) {
      this.burstRemaining -= 1;
      this.tryFire();
    } else if (this.firing && w && !w.stats.semi && w.slot !== 'melee') {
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
      for (const sl of this.slots) {
        if (sl.slot !== 'melee') sl.mag = sl.stats.magSize;
      }
      this.lethalState.count = this.lethalState.def.count || 2;
      this.tacticalState.count = this.tacticalState.def.count || 2;
    }

    // Recoil recovery & FOV ADS lerp + live viewDistance/LOD sync
    this.recoilPitch *= Math.pow(0.06, dt);
    this.recoilKickZ *= Math.pow(0.02, dt);
    const adsTarget = this.isAds && !this.reloading && w?.slot !== 'melee' ? 1 : 0;
    const adsSpeed = 1 / Math.max(0.08, w?.stats?.adsTime || 0.2);
    this.adsBlend += (adsTarget - this.adsBlend) * Math.min(1, dt * adsSpeed * 2.2);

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
    if (this.mapData?.detailProps?.length && (this.frameCounter % 6 === 0)) {
      const lodDist = (85 / Math.max(0.5, s.lodBias || 1.0)) * this.dynFogMult;
      const lodDistSq = lodDist * lodDist;
      for (const prop of this.mapData.detailProps) {
        if (!prop.userData?.isDetailProp) continue;
        // Keep interior soffits visible at all times (never pop out a house ceiling)
        if (prop.position.y > 3.5 && this.mapData.def.envType === 'interior') continue;
        prop.visible = prop.position.distanceToSquared(this.player.pos) <= lodDistSq;
      }
    }
    this.camera.rotation.x = Math.max(-1.46, Math.min(1.46, this.camera.rotation.x + this.recoilPitch));
    this.camera.updateProjectionMatrix();

    // Thermal FLIR toggle when ADS with thermal optic
    this.setThermalOverlay(Boolean(w?.stats?.isThermal && this.adsBlend > 0.65));

    // Update Viewmodel placement (hip -> ADS opticEyePoint)
    this.updateViewmodel(dt, w);

    // Update Combat projectiles, fire, smoke
    this.combat.update(dt, {
      bots: this.bots,
      player: this.player,
      onHitBot: (b, d, h, wn) => this.handleHitBot(b, d, h, wn, true),
      onPlayerDamage: (dmg, fromPos) => {
        if (this.player.takeDamage(dmg, fromPos)) {
          this.mode.onKill({ victimIsPlayer: true, victimPos: this.player.pos });
        }
      },
    });

    // Update Bot & Zombie AI
    const botCtx = {
      mapData: this.mapData,
      player: this.player,
      brMode: this.mode.modeId === 'battle_royale',
      hasLineOfSight: (a, b, checkSmoke) => this.combat.hasLineOfSight(a, b, checkSmoke),
      getModeGoal: (bot) => this.mode.getModeGoalForBot(bot),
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
        this.hitmarkerTimer = 0.16;
        this.hitmarkerHead = false;
        this.pushFeed(this.state.profile.name, bot.name, wName, false, 'blue');
        this.mode.onKill({ killerIsPlayer: true, victimBot: bot });
        if (this.mode.modeId === 'zombies' && bot.zombieType === 'explosive') {
          this.triggerExplosiveZombie(bot);
        }
      },
    };
    for (let i = this.bots.length - 1; i >= 0; i--) {
      const b = this.bots[i];
      b.updateAI(dt, botCtx);
      // Prune dead zombies once ragdoll finishes to avoid memory & raycast buildup across waves
      if (!b.alive && b.isZombie && b.ragdollTimer <= 0) {
        this.scene.remove(b.mesh);
        disposeObject3D(b.mesh);
        this.bots.splice(i, 1);
        continue;
      }
      // Respawn bots in respawn modes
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
    const isScoped = w?.stats?.opticType === 'scope' || w?.stats?.opticType === 'thermal';
    this.vmWeaponMesh.visible = !(isScoped && this.adsBlend > 0.78);

    const hipX = w?.slot === 'melee' ? 0.24 : 0.23;
    const hipY = w?.slot === 'melee' ? -0.22 : -0.21;
    const hipZ = w?.slot === 'secondary' ? -0.44 : -0.52;
    const eye = this.vmWeaponMesh.userData.opticEyePoint || new THREE.Vector3(0, 0.08, 0);
    const adsX = -eye.x;
    const adsY = -eye.y + 0.002;
    const adsZ = -0.34;

    const bob = this.player.speed > 1.5 && this.player.grounded && !this.isAds
      ? Math.sin(this.player.bobPhase) * 0.012 : 0;
    const reloadDrop = this.reloading ? -0.22 : 0;
    const swingRot = this.meleeSwingTimer > 0 ? Math.sin(this.meleeSwingTimer * 18) * 1.15 : 0;

    const px = hipX + (adsX - hipX) * this.adsBlend;
    const py = hipY + (adsY - hipY) * this.adsBlend + bob + reloadDrop;
    const pz = hipZ + (adsZ - hipZ) * this.adsBlend + this.recoilKickZ;
    this.vmGroup.position.set(px, py, pz);
    this.vmGroup.rotation.set(
      this.recoilPitch * 0.7 + (this.reloading ? -0.45 : 0) - swingRot * 0.6,
      swingRot * 0.85,
      this.player.sliding ? 0.22 : 0
    );

    if (this.muzzleFlashMesh) {
      this.muzzleFlashMesh.visible = this.muzzleFlashTimer > 0;
      this.muzzleFlashMesh.rotation.z += dt * 40;
    }
    const slide = this.vmWeaponMesh.userData.animParts?.slide;
    if (slide) slide.position.z = -0.005 + this.recoilKickZ * 0.7;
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
      weaponName: w?.def?.name || '',
      weaponSlot: w?.slot || 'primary',
      weaponIdx: this.activeSlotIdx,
      mag: w?.mag ?? 0,
      magSize: w?.stats?.magSize ?? 0,
      reserve: w?.reserve ?? 0,
      reloading: this.reloading,
      pap: Boolean(w?.pap),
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
      stormCenter: this.mode.storm ? { x: this.mode.storm.center.x, z: this.mode.storm.center.z } : null,
      zombieWave: this.mode.zombieWave,
      perks: Array.from(this.mode.playerPerks),
      instaKill: this.mode.instaKillTimer > 0,
      doublePoints: this.mode.doublePointsTimer > 0,
      interactPrompt: this.mode.interactPrompt,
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
      slots: this.slots.map((sl) => ({ name: sl.def.name, slot: sl.slot, mag: sl.mag, reserve: sl.reserve })),
    });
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
    this.renderer.dispose();
    if (this.renderer.domElement.parentNode) {
      this.renderer.domElement.parentNode.removeChild(this.renderer.domElement);
    }
  }
}
