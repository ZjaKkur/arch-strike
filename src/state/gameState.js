// Estado persistente de Arch Strike 2.0 (localStorage + disco XDG en Arch Linux)
import { WEAPON_BY_ID, MELEE_BY_ID, WEAPON_CATALOG, MELEE_CATALOG, getWeaponDef, resolveWeaponId } from '../weapons/weaponCatalog.js';
import { createDefaultCustomConfig, getPerk } from '../weapons/attachmentCatalog.js';
import { probeHardware } from '../engine/hardwareProbe.js';

const STORAGE_KEY = 'arch_strike_save_v1';

export const GRAPHICS_PRESETS = {
  ultra_low: {
    label: 'Ultra Bajo (T420 Máx. FPS)',
    renderScale: 0.5,
    maxFps: 30,
    antialiasMode: 'off',
    antialias: false,
    textureQuality: 256,
    anisotropy: 1,
    shadows: 'blob',
    shadowDistance: 0,
    iblQuality: 'off',
    propDensity: 'low',
    lodBias: 1.5,
    particles: false,
    particleBudget: 0,
    postProcessing: 'off',
    dynamicScaling: false,
    dynamicTargetFps: 30,
    blurUI: false,
    performanceMode: true,
    viewDistance: 120,
    showFps: true,
  },
  performance: {
    label: 'Rendimiento (Intel HD 3000)',
    renderScale: 0.68,
    maxFps: 45,
    antialiasMode: 'off',
    antialias: false,
    textureQuality: 256,
    anisotropy: 2,
    shadows: 'blob',
    shadowDistance: 0,
    iblQuality: 'off',
    propDensity: 'medium',
    lodBias: 1.2,
    particles: true,
    particleBudget: 32,
    postProcessing: 'off',
    dynamicScaling: true,
    dynamicTargetFps: 45,
    blurUI: false,
    performanceMode: true,
    viewDistance: 165,
    showFps: true,
  },
  balanced: {
    label: 'Equilibrado',
    renderScale: 0.85,
    maxFps: 60,
    antialiasMode: 'msaa',
    antialias: true,
    textureQuality: 512,
    anisotropy: 4,
    shadows: 'low',
    shadowDistance: 58,
    iblQuality: 'low',
    propDensity: 'medium',
    lodBias: 1.0,
    particles: true,
    particleBudget: 64,
    postProcessing: 'off',
    dynamicScaling: false,
    dynamicTargetFps: 60,
    blurUI: true,
    performanceMode: false,
    viewDistance: 220,
    showFps: true,
  },
  high: {
    label: 'Calidad Alta (P50 Ref.)',
    renderScale: 1.0,
    maxFps: 0,
    antialiasMode: 'msaa',
    antialias: true,
    textureQuality: 1024,
    anisotropy: 8,
    shadows: 'medium',
    shadowDistance: 92,
    iblQuality: 'high',
    propDensity: 'high',
    lodBias: 0.85,
    particles: true,
    particleBudget: 110,
    postProcessing: 'off',
    dynamicScaling: false,
    dynamicTargetFps: 60,
    blurUI: true,
    performanceMode: false,
    viewDistance: 280,
    showFps: true,
  },
  ultra: {
    label: 'Ultra (GPU Dedicada)',
    renderScale: 1.0,
    maxFps: 0,
    antialiasMode: 'fxaa',
    antialias: false,
    textureQuality: 1024,
    anisotropy: 16,
    shadows: 'high',
    shadowDistance: 135,
    iblQuality: 'high',
    propDensity: 'high',
    lodBias: 0.7,
    particles: true,
    particleBudget: 160,
    postProcessing: 'ultra',
    dynamicScaling: false,
    dynamicTargetFps: 60,
    blurUI: true,
    performanceMode: false,
    viewDistance: 320,
    showFps: true,
  },
};

const VALID_SHADOWS = ['off', 'blob', 'low', 'medium', 'high'];
const VALID_AA = ['off', 'msaa', 'fxaa'];
const VALID_IBL = ['off', 'low', 'high'];
const VALID_TEX_Q = [256, 512, 1024];
const VALID_ANISO = [1, 2, 4, 8, 16];
const VALID_POST = ['off', 'light', 'ultra'];
const VALID_PROP_DENSITY = ['low', 'medium', 'high'];

export function sanitizeGraphicsSettings(s) {
  if (!s) return s;
  // Migrate v1.0 boolean shadows
  if (typeof s.shadows === 'boolean') {
    s.shadows = s.shadows ? 'medium' : (s.performanceMode ? 'blob' : 'off');
  } else if (!VALID_SHADOWS.includes(s.shadows)) {
    s.shadows = 'low';
  }
  if (!VALID_AA.includes(s.antialiasMode)) {
    s.antialiasMode = s.antialias ? 'msaa' : 'off';
  }
  if (!VALID_TEX_Q.includes(Number(s.textureQuality))) s.textureQuality = 512;
  else s.textureQuality = Number(s.textureQuality);
  if (!VALID_ANISO.includes(Number(s.anisotropy))) s.anisotropy = 4;
  else s.anisotropy = Number(s.anisotropy);
  if (!VALID_IBL.includes(s.iblQuality)) s.iblQuality = s.performanceMode ? 'off' : 'low';
  if (!VALID_PROP_DENSITY.includes(s.propDensity)) s.propDensity = 'medium';
  if (!VALID_POST.includes(s.postProcessing)) s.postProcessing = 'off';

  s.renderScale = Math.max(0.5, Math.min(1.0, Number(s.renderScale) || 0.85));
  s.viewDistance = Math.max(90, Math.min(340, Number(s.viewDistance) || 220));
  s.shadowDistance = Math.max(0, Math.min(180, Number(s.shadowDistance) ?? 58));
  s.lodBias = Math.max(0.5, Math.min(2.0, Number(s.lodBias) || 1.0));
  s.particleBudget = Math.max(0, Math.min(200, Math.round(Number(s.particleBudget) ?? 64)));
  s.maxFps = [0, 30, 45, 60, 120, 144].includes(Number(s.maxFps)) ? Number(s.maxFps) : 60;
  s.dynamicTargetFps = [30, 45, 60].includes(Number(s.dynamicTargetFps)) ? Number(s.dynamicTargetFps) : 60;
  s.dynamicScaling = Boolean(s.dynamicScaling);

  // Strict anti-contradiction rules:
  // 1) Never allow EffectComposer post-processing in ultra_low, performance or balanced presets
  if (s.graphicsPreset === 'ultra_low' || s.graphicsPreset === 'performance' || s.graphicsPreset === 'balanced') {
    s.postProcessing = 'off';
    if (s.graphicsPreset === 'ultra_low' || s.graphicsPreset === 'performance') {
      s.antialiasMode = 'off';
    }
  }
  // 2) If post-processing is active, switch MSAA -> FXAA to avoid backbuffer MSAA conflict
  if (s.postProcessing !== 'off' && s.antialiasMode === 'msaa') {
    s.antialiasMode = 'fxaa';
  }
  s.antialias = s.antialiasMode === 'msaa' && s.postProcessing === 'off';
  return s;
}

export const HUD_THEMES = [
  { id: 'cod', name: 'Call of Duty', desc: 'Minimapa superior, brújula táctica, feed y rachas inferiores.' },
  { id: 'gta4', name: 'GTA IV', desc: 'Radar circular con anillos verde (Salud) y azul (Armadura) + info superior derecha.' },
  { id: 'gta5', name: 'GTA V', desc: 'Radar rectangular con 3 barras inferiores y rueda rápida de armas (Alt/B).' },
  { id: 'krunker', name: 'Krunker Pro', desc: 'Minimalista competitivo con velocímetro u/s y mira limpia.' },
];

export const GAME_MODES = [
  { id: 'tdm', name: 'Enfrentamiento por Equipos', short: 'TDM', desc: 'Azul vs Rojo. Primero en llegar a 50 bajas gana.', teamBased: true, scoreLimit: 50 },
  { id: 'battle_royale', name: 'Battle Royale', short: 'BR', desc: 'Último en pie. Cajas de botín, blindaje y tormenta que se cierra.', teamBased: false, scoreLimit: 1 },
  { id: 'domination', name: 'Capturar Zonas', short: 'DOM', desc: 'Controla las zonas A, B y C para sumar puntos. Meta: 200.', teamBased: true, scoreLimit: 200 },
  { id: 'ctf', name: 'Capturar Bandera', short: 'CTF', desc: 'Roba la bandera enemiga y tráela a tu base. Meta: 3 capturas.', teamBased: true, scoreLimit: 3 },
  { id: 'kill_confirmed', name: 'Baja Confirmada', short: 'KC', desc: 'Recoge placas enemigas para confirmar bajas y niega las aliadas.', teamBased: true, scoreLimit: 40 },
  { id: 'zombies', name: 'Zombies', short: 'ZMB', desc: 'Oleadas infinitas, Caja Misteriosa, Pack-a-Punch y Perks. Solo o con Bots.', teamBased: false, coop: true, scoreLimit: 99 },
  { id: 'ffa', name: 'Todos contra Todos', short: 'FFA', desc: 'Cada operador por su cuenta. Primero en 25 bajas gana.', teamBased: false, scoreLimit: 25 },
];

function defaultLoadouts() {
  return [
    { name: 'Asalto', primary: 'm4a1', secondary: 'p320', melee: 'kabar', lethal: 'f1_frag', tactical: 'flashbang' },
    { name: 'Asesino SMG', primary: 'mp5', secondary: 'g18', melee: 'karambit', lethal: 'semtex', tactical: 'smoke' },
    { name: 'Francotirador', primary: 'awp', secondary: 'deagle', melee: 'balisong', lethal: 'throwing_knife', tactical: 'flashbang' },
    { name: 'Soporte LMG', primary: 'm249', secondary: 'm1911', melee: 'tomahawk', lethal: 'molotov', tactical: 'stim' },
    { name: 'Escopeta CQB', primary: 'aa12', secondary: 'usp_s', melee: 'katana', lethal: 'molotov', tactical: 'stun' },
  ];
}

function defaultState() {
  return {
    version: 2,
    profile: {
      name: 'Operador',
      credits: 50000,
      xp: 0,
      level: 1,
      prestige: 0,
      kills: 0,
      deaths: 0,
      wins: 0,
      zombiesBestWave: 0,
    },
    sandboxUnlockAll: true,
    unlockedWeapons: [
      'm4a1', 'akm', 'ar15', 'm16a4', 'mp5', 'mp7', 'r700', 'scar_ssr',
      'dbs12', 'r870', 'm249', 'm1911', 'p320', 'usp_s', 'fiveseven', 'g36c',
      'kabar', 'karambit', 'balisong', 'katana', 'tomahawk', 'baton',
    ],
    activeLoadout: 0,
    loadouts: defaultLoadouts(),
    weaponConfigs: {},
    blueprints: {},
    selectedMode: 'tdm',
    selectedMap: 'dust_arena',
    zombieBots: 2, // 0 = Solitario, 1-3 = Bots de apoyo
    settings: {
      hudTheme: 'cod',
      hudOpacity: 0.95,
      hudScale: 1.0,
      showKillfeed: true,
      showMinimap: true,
      showDamageNumbers: true,
      crosshair: {
        style: 'cross', // cross, dot, t_shape, circle, dynamic
        color: '#22c55e',
        size: 8,
        thickness: 2,
        gap: 5,
        dot: true,
        outline: true,
      },
      graphicsPreset: 'balanced',
      renderScale: 0.85,
      maxFps: 60,
      antialiasMode: 'msaa',
      antialias: true,
      textureQuality: 512,
      anisotropy: 4,
      shadows: 'low',
      shadowDistance: 58,
      iblQuality: 'low',
      propDensity: 'medium',
      lodBias: 1.0,
      particles: true,
      particleBudget: 64,
      postProcessing: 'off',
      dynamicScaling: false,
      dynamicTargetFps: 60,
      blurUI: true,
      performanceMode: false,
      viewDistance: 220,
      fov: 86,
      showFps: true,
      sensitivity: 1.0,
      adsSensMult: 0.65,
      invertY: false,
      toggleAds: false,
      audioMaster: 0.75,
      audioSfx: 0.9,
      audioMuted: false,
      botCount: 10, // total bots in TDM/DOM/CTF/KC/FFA
      botDifficulty: 'normal', // easy, normal, hard
      matchTimeLimit: 480,
      brBotCount: 15,
    },
  };
}

let state = defaultState();
let diskApiActive = false;
let diskSaveTimer = null;
let diskLifecycleBound = false;
const DISK_API_SESSION_KEY = 'arch_strike_disk_api';

export function sanitizeCustomWeaponName(raw) {
  return String(raw ?? '')
    .replace(/[\u0000-\u001f\u007f]/g, '')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 24);
}

export function getWeaponDisplayInfo(weaponDef, cfg = null) {
  const official = weaponDef?.name || '';
  const sourceCfg = cfg || (weaponDef?.id ? state.weaponConfigs?.[weaponDef.id] : null);
  const custom = sanitizeCustomWeaponName(sourceCfg?.customName || '');
  const hasCustom = Boolean(custom && custom.toLowerCase() !== official.toLowerCase());
  return {
    primary: hasCustom ? custom : official,
    official,
    hasCustom,
    inline: hasCustom ? `${custom} · ${official}` : official,
  };
}

function shouldUseDiskApi() {
  if (typeof window === 'undefined' || typeof fetch === 'undefined') return false;
  try {
    const params = new URLSearchParams(window.location.search);
    if (params.get('arch') === '1' || params.get('disksave') === '1') {
      sessionStorage.setItem(DISK_API_SESSION_KEY, '1');
      return true;
    }
    return sessionStorage.getItem(DISK_API_SESSION_KEY) === '1';
  } catch (_e) {
    return false;
  }
}

function bindDiskLifecycle() {
  if (diskLifecycleBound || typeof window === 'undefined') return;
  diskLifecycleBound = true;
  const flushBeacon = () => {
    if (diskApiActive) flushStateToDisk({ beacon: true });
  };
  window.addEventListener('pagehide', flushBeacon);
  window.addEventListener('beforeunload', flushBeacon);
  if (typeof document !== 'undefined') {
    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState === 'hidden') flushBeacon();
    });
  }
}

function applyHardwarePresetDefault() {
  const hw = probeHardware();
  if (hw?.available && GRAPHICS_PRESETS[hw.recommendedPreset]) {
    const p = GRAPHICS_PRESETS[hw.recommendedPreset];
    Object.assign(state.settings, {
      graphicsPreset: hw.recommendedPreset,
      renderScale: p.renderScale,
      maxFps: p.maxFps,
      antialiasMode: p.antialiasMode,
      antialias: p.antialias,
      textureQuality: p.textureQuality,
      anisotropy: p.anisotropy,
      shadows: p.shadows,
      shadowDistance: p.shadowDistance,
      iblQuality: p.iblQuality,
      propDensity: p.propDensity,
      lodBias: p.lodBias,
      particles: p.particles,
      particleBudget: p.particleBudget,
      postProcessing: p.postProcessing,
      dynamicScaling: p.dynamicScaling,
      dynamicTargetFps: p.dynamicTargetFps,
      blurUI: p.blurUI,
      performanceMode: p.performanceMode,
      viewDistance: p.viewDistance,
      showFps: p.showFps,
    });
    sanitizeGraphicsSettings(state.settings);
  }
}

function mergeParsedState(parsed) {
  const base = defaultState();
  state = {
    ...base,
    ...parsed,
    profile: { ...base.profile, ...(parsed.profile || {}) },
    settings: {
      ...base.settings,
      ...(parsed.settings || {}),
      crosshair: { ...base.settings.crosshair, ...(parsed.settings?.crosshair || {}) },
    },
    loadouts: Array.isArray(parsed.loadouts) && parsed.loadouts.length === 5 ? parsed.loadouts : base.loadouts,
    weaponConfigs: parsed.weaponConfigs && typeof parsed.weaponConfigs === 'object' ? parsed.weaponConfigs : {},
    blueprints: parsed.blueprints && typeof parsed.blueprints === 'object' ? parsed.blueprints : {},
  };
  for (const [wid, wc] of Object.entries(state.weaponConfigs)) {
    if (wc && typeof wc === 'object') {
      wc.customName = sanitizeCustomWeaponName(wc.customName || '');
      wc.perk = getPerk(wc.perk, getWeaponDef(wid)).id;
    } else {
      delete state.weaponConfigs[wid];
    }
  }
  sanitizeGraphicsSettings(state.settings);
  return state;
}

let diskSaveInFlight = false;
let diskSaveDirty = false;

export function flushStateToDisk({ beacon = false } = {}) {
  if (!diskApiActive || typeof window === 'undefined') return false;
  if (diskSaveTimer) {
    clearTimeout(diskSaveTimer);
    diskSaveTimer = null;
  }
  let json = '';
  try {
    json = JSON.stringify(state);
  } catch (_e) {
    return false;
  }
  if (beacon) {
    if (typeof navigator !== 'undefined' && typeof navigator.sendBeacon === 'function') {
      try {
        const ok = navigator.sendBeacon('/api/state', new Blob([json], { type: 'application/json' }));
        if (ok) return true;
      } catch (_e) {
        // Fallback to keepalive fetch
      }
    }
    if (typeof fetch === 'function') {
      fetch('/api/state', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: json,
        keepalive: true,
      }).catch(() => {});
      return true;
    }
    return false;
  }
  if (typeof fetch === 'function') {
    if (diskSaveInFlight) {
      diskSaveDirty = true;
      return true;
    }
    diskSaveInFlight = true;
    diskSaveDirty = false;
    fetch('/api/state', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: json,
    })
      .then((r) => r.text().catch(() => {}))
      .catch(() => {})
      .finally(() => {
        diskSaveInFlight = false;
        if (diskSaveDirty && diskApiActive) {
          flushStateToDisk();
        }
      });
    return true;
  }
  return false;
}

export function isDiskApiActive() {
  return diskApiActive;
}

export function loadState() {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (raw) {
      mergeParsedState(JSON.parse(raw));
    } else {
      state = defaultState();
      applyHardwarePresetDefault();
    }
  } catch (_e) {
    state = defaultState();
  }
  return state;
}

export async function loadStateAsync({ skipDisk = false } = {}) {
  const useDisk = shouldUseDiskApi();
  if (useDisk) bindDiskLifecycle();
  if (skipDisk || !useDisk) {
    if (useDisk) diskApiActive = true;
    return loadState();
  }

  let hadLocal = false;
  try {
    hadLocal = Boolean(localStorage.getItem(STORAGE_KEY));
  } catch (_e) {
    hadLocal = false;
  }

  try {
    const resp = await fetch('/api/state', { method: 'GET', cache: 'no-store' });
    if (resp.status === 200) {
      const parsed = await resp.json();
      if (parsed && typeof parsed === 'object') {
        mergeParsedState(parsed);
        diskApiActive = true;
        try {
          localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
        } catch (_e) {
          // Ignore quota errors
        }
        return state;
      }
    } else if (resp.status === 204) {
      diskApiActive = true;
      loadState();
      if (hadLocal) flushStateToDisk();
      return state;
    } else if (resp.status === 404 || resp.status === 405) {
      diskApiActive = false;
    }
  } catch (_e) {
    diskApiActive = false;
  }
  return loadState();
}

export function saveState({ immediate = false } = {}) {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
  } catch (_e) {
    // Ignore storage quota errors
  }
  if (diskApiActive) {
    if (immediate) {
      flushStateToDisk();
    } else {
      if (diskSaveTimer) clearTimeout(diskSaveTimer);
      diskSaveTimer = setTimeout(() => {
        diskSaveTimer = null;
        flushStateToDisk();
      }, 250);
    }
  }
}

export function resetState() {
  state = defaultState();
  applyHardwarePresetDefault();
  saveState({ immediate: true });
  return state;
}

export function getState() {
  return state;
}

export function getActiveLoadout() {
  return state.loadouts[state.activeLoadout] || state.loadouts[0];
}

export function getWeaponConfig(weaponId) {
  const def = getWeaponDef(weaponId);
  if (!def) return null;
  const canonId = def.id;
  const existing = state.weaponConfigs[canonId];
  if (!existing) {
    return createDefaultCustomConfig(def);
  }
  if (typeof existing.customName !== 'string') {
    existing.customName = '';
  }
  existing.perk = getPerk(existing.perk, def).id;
  return existing;
}

export function setWeaponConfig(weaponId, cfg) {
  const def = getWeaponDef(weaponId);
  const canonId = def ? def.id : resolveWeaponId(weaponId);
  const copy = JSON.parse(JSON.stringify(cfg));
  copy.customName = sanitizeCustomWeaponName(copy.customName || '');
  copy.perk = getPerk(copy.perk, def).id;
  state.weaponConfigs[canonId] = copy;
  saveState();
}

export function setWeaponCustomName(weaponId, rawName) {
  const def = getWeaponDef(weaponId);
  if (!def) return '';
  const canonId = def.id;
  const cfg = state.weaponConfigs[canonId] || createDefaultCustomConfig(def);
  const clean = sanitizeCustomWeaponName(rawName);
  cfg.customName = clean;
  cfg.perk = getPerk(cfg.perk, def).id;
  state.weaponConfigs[canonId] = cfg;
  saveState({ immediate: true });
  return clean;
}

export function resetWeaponConfig(weaponId) {
  const def = getWeaponDef(weaponId);
  if (!def) return null;
  state.weaponConfigs[def.id] = createDefaultCustomConfig(def);
  saveState();
  return state.weaponConfigs[def.id];
}

export function saveBlueprint(weaponId, name, cfg) {
  const def = getWeaponDef(weaponId);
  const canonId = def ? def.id : resolveWeaponId(weaponId);
  const cleanName = (name || 'Mi Blueprint').trim().slice(0, 24);
  if (!state.blueprints[canonId]) state.blueprints[canonId] = [];
  const existing = state.blueprints[canonId].find((b) => b.name === cleanName);
  const copy = JSON.parse(JSON.stringify(cfg));
  copy.perk = getPerk(copy.perk, def).id;
  if (existing) {
    existing.config = copy;
  } else {
    state.blueprints[canonId].push({ name: cleanName, config: copy });
  }
  saveState();
}

export function deleteBlueprint(weaponId, name) {
  const canonId = resolveWeaponId(weaponId);
  if (!state.blueprints[canonId]) return;
  state.blueprints[canonId] = state.blueprints[canonId].filter((b) => b.name !== name);
  saveState();
}

export function isWeaponUnlocked(weaponId) {
  if (state.sandboxUnlockAll) return true;
  const def = getWeaponDef(weaponId);
  if (!def || def.price === 0) return true;
  return state.unlockedWeapons.includes(def.id);
}

export function unlockWeapon(weaponId) {
  const def = getWeaponDef(weaponId);
  if (!def) return false;
  const canonId = def.id;
  if (isWeaponUnlocked(canonId)) return true;
  if (state.profile.credits < def.price) return false;
  state.profile.credits -= def.price;
  if (!state.unlockedWeapons.includes(canonId)) state.unlockedWeapons.push(canonId);
  saveState();
  return true;
}

export function addReward({ credits = 0, xp = 0, kills = 0, deaths = 0, win = false, zombieWave = 0 }) {
  state.profile.credits += Math.round(credits);
  state.profile.xp += Math.round(xp);
  state.profile.kills += kills;
  state.profile.deaths += deaths;
  if (win) state.profile.wins += 1;
  if (zombieWave > state.profile.zombiesBestWave) state.profile.zombiesBestWave = zombieWave;
  const newLevel = Math.min(55, 1 + Math.floor(state.profile.xp / 1200));
  state.profile.level = Math.max(state.profile.level, newLevel);
  saveState({ immediate: true });
}

export function applyGraphicsPreset(presetId) {
  const p = GRAPHICS_PRESETS[presetId];
  if (!p) return;
  Object.assign(state.settings, {
    graphicsPreset: presetId,
    renderScale: p.renderScale,
    maxFps: p.maxFps,
    antialiasMode: p.antialiasMode,
    antialias: p.antialias,
    textureQuality: p.textureQuality,
    anisotropy: p.anisotropy,
    shadows: p.shadows,
    shadowDistance: p.shadowDistance,
    iblQuality: p.iblQuality,
    propDensity: p.propDensity,
    lodBias: p.lodBias,
    particles: p.particles,
    particleBudget: p.particleBudget,
    postProcessing: p.postProcessing,
    dynamicScaling: p.dynamicScaling,
    dynamicTargetFps: p.dynamicTargetFps,
    blurUI: p.blurUI,
    performanceMode: p.performanceMode,
    viewDistance: p.viewDistance,
    showFps: p.showFps,
  });
  sanitizeGraphicsSettings(state.settings);
  if (typeof document !== 'undefined') {
    document.body.classList.toggle('perf-no-blur', !state.settings.blurUI);
  }
  saveState();
}

export function updateCustomGraphicsSetting(key, value) {
  state.settings[key] = value;
  state.settings.graphicsPreset = 'custom';
  if (key === 'iblQuality' || key === 'postProcessing' || key === 'shadows') {
    if (
      (state.settings.iblQuality && state.settings.iblQuality !== 'off')
      || state.settings.postProcessing !== 'off'
      || ['low', 'medium', 'high'].includes(state.settings.shadows)
    ) {
      state.settings.performanceMode = false;
    }
  }
  sanitizeGraphicsSettings(state.settings);
  if (key === 'blurUI' && typeof document !== 'undefined') {
    document.body.classList.toggle('perf-no-blur', !state.settings.blurUI);
  }
  saveState();
  return state.settings;
}

export function exportStateJson() {
  return JSON.stringify(state, null, 2);
}

export function importStateJson(jsonStr) {
  const parsed = JSON.parse(jsonStr);
  if (!parsed || typeof parsed !== 'object') throw new Error('JSON inválido');
  mergeParsedState(parsed);
  saveState({ immediate: true });
  return state;
}

// Sanity ensure all weapons have valid config helper
export function getCatalogCounts() {
  return {
    firearms: WEAPON_CATALOG.length,
    primaries: WEAPON_CATALOG.filter((w) => w.slot === 'primary').length,
    secondaries: WEAPON_CATALOG.filter((w) => w.slot === 'secondary').length,
    melee: MELEE_CATALOG.length,
  };
}
