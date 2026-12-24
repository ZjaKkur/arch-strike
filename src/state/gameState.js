// Estado persistente de Arch Strike Version 1 (localStorage XDG en Arch Linux)
import { WEAPON_BY_ID, MELEE_BY_ID, WEAPON_CATALOG, MELEE_CATALOG } from '../weapons/weaponCatalog.js';
import { createDefaultCustomConfig } from '../weapons/attachmentCatalog.js';

const STORAGE_KEY = 'arch_strike_save_v1';

export const GRAPHICS_PRESETS = {
  ultra_low: {
    label: 'Ultra Bajo (T420 Máx. FPS)',
    renderScale: 0.5,
    maxFps: 30,
    antialias: false,
    shadows: false,
    particles: false,
    blurUI: false,
    performanceMode: true,
    viewDistance: 120,
    showFps: true,
  },
  performance: {
    label: 'Rendimiento (Intel HD 3000)',
    renderScale: 0.68,
    maxFps: 45,
    antialias: false,
    shadows: false,
    particles: true,
    blurUI: false,
    performanceMode: true,
    viewDistance: 165,
    showFps: true,
  },
  balanced: {
    label: 'Equilibrado',
    renderScale: 0.85,
    maxFps: 60,
    antialias: true,
    shadows: false,
    particles: true,
    blurUI: true,
    performanceMode: false,
    viewDistance: 220,
    showFps: true,
  },
  high: {
    label: 'Calidad Alta',
    renderScale: 1.0,
    maxFps: 0,
    antialias: true,
    shadows: true,
    particles: true,
    blurUI: true,
    performanceMode: false,
    viewDistance: 280,
    showFps: false,
  },
};

export const HUD_THEMES = [
  { id: 'cod', name: 'Call of Duty', desc: 'Minimapa superior, brújula táctica, feed y rachas inferiores.' },
  { id: 'gta4', name: 'GTA IV', desc: 'Radar circular con anillos verde (Salud) y azul (Armadura) + info superior derecha.' },
  { id: 'gta5', name: 'GTA V', desc: 'Radar rectangular con 3 barras inferiores y rueda rápida de armas (Alt/Q).' },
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
    version: 1,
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
      antialias: true,
      shadows: false,
      particles: true,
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
  state.settings.graphicsPreset = presetId;
  state.settings.renderScale = p.renderScale;
  state.settings.maxFps = p.maxFps;
  state.settings.antialias = p.antialias;
  state.settings.shadows = p.shadows;
  state.settings.particles = p.particles;
  state.settings.blurUI = p.blurUI;
  state.settings.performanceMode = p.performanceMode;
  state.settings.viewDistance = p.viewDistance;
  state.settings.showFps = p.showFps;
  document.body.classList.toggle('perf-no-blur', !p.blurUI);
  saveState();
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
