// Estado persistente de Arch Strike Version 1 (localStorage XDG en Arch Linux)
import { WEAPON_BY_ID, MELEE_BY_ID, WEAPON_CATALOG, MELEE_CATALOG } from '../weapons/weaponCatalog.js';
import { createDefaultCustomConfig } from '../weapons/attachmentCatalog.js';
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

export function loadState() {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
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
        weaponConfigs: parsed.weaponConfigs || {},
        blueprints: parsed.blueprints || {},
      };
      sanitizeGraphicsSettings(state.settings);
    } else {
      // First run with no saved settings: non-intrusively suggest preset from hardware probe
      state = defaultState();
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
  } catch (_e) {
    state = defaultState();
  }
  return state;
}

export function saveState() {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
  } catch (_e) {
    // Ignore storage quota errors
  }
}

export function resetState() {
  state = defaultState();
  saveState();
  return state;
}

export function getState() {
  return state;
}

export function getActiveLoadout() {
  return state.loadouts[state.activeLoadout] || state.loadouts[0];
}

export function getWeaponConfig(weaponId) {
  const def = WEAPON_BY_ID[weaponId] || MELEE_BY_ID[weaponId];
  if (!def) return null;
  if (!state.weaponConfigs[weaponId]) {
    state.weaponConfigs[weaponId] = createDefaultCustomConfig(def);
  }
  return state.weaponConfigs[weaponId];
}

export function setWeaponConfig(weaponId, cfg) {
  state.weaponConfigs[weaponId] = JSON.parse(JSON.stringify(cfg));
  saveState();
}

export function resetWeaponConfig(weaponId) {
  const def = WEAPON_BY_ID[weaponId] || MELEE_BY_ID[weaponId];
  if (!def) return null;
  state.weaponConfigs[weaponId] = createDefaultCustomConfig(def);
  saveState();
  return state.weaponConfigs[weaponId];
}

export function saveBlueprint(weaponId, name, cfg) {
  const cleanName = (name || 'Mi Blueprint').trim().slice(0, 24);
  if (!state.blueprints[weaponId]) state.blueprints[weaponId] = [];
  const existing = state.blueprints[weaponId].find((b) => b.name === cleanName);
  const copy = JSON.parse(JSON.stringify(cfg));
  if (existing) {
    existing.config = copy;
  } else {
    state.blueprints[weaponId].push({ name: cleanName, config: copy });
  }
  saveState();
}

export function deleteBlueprint(weaponId, name) {
  if (!state.blueprints[weaponId]) return;
  state.blueprints[weaponId] = state.blueprints[weaponId].filter((b) => b.name !== name);
  saveState();
}

export function isWeaponUnlocked(weaponId) {
  if (state.sandboxUnlockAll) return true;
  const def = WEAPON_BY_ID[weaponId] || MELEE_BY_ID[weaponId];
  if (!def || def.price === 0) return true;
  return state.unlockedWeapons.includes(weaponId);
}

export function unlockWeapon(weaponId) {
  const def = WEAPON_BY_ID[weaponId] || MELEE_BY_ID[weaponId];
  if (!def) return false;
  if (isWeaponUnlocked(weaponId)) return true;
  if (state.profile.credits < def.price) return false;
  state.profile.credits -= def.price;
  if (!state.unlockedWeapons.includes(weaponId)) state.unlockedWeapons.push(weaponId);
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
  saveState();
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
  localStorage.setItem(STORAGE_KEY, JSON.stringify(parsed));
  return loadState();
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
