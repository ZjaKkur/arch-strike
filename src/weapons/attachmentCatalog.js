// Sistema de personalización Gunsmith al 100% (estilo Call of Duty)
// 7 ranuras de aditamentos funcionales + 14 camuflajes + 7 acabados + 6 retículas + 6 colgantes + 6 trazadores

export const ATTACHMENT_SLOTS = [
  { id: 'optic', label: 'Mira / Óptica', short: 'Mira' },
  { id: 'muzzle', label: 'Boca de Cañón', short: 'Boca' },
  { id: 'barrel', label: 'Cañón', short: 'Cañón' },
  { id: 'underbarrel', label: 'Acople Inferior', short: 'Acople' },
  { id: 'laser', label: 'Láser Táctico', short: 'Láser' },
  { id: 'magazine', label: 'Cargador / Munición', short: 'Cargador' },
  { id: 'stock', label: 'Culata / Agarre', short: 'Culata' },
];

export const ATTACHMENTS = {
  optic: [
    { id: 'iron', name: 'Miras de Hierro', zoomFov: 60, opticType: 'iron', mods: { adsTime: -0.02, mobility: 2 }, pros: ['ADS ultrarrápido'], cons: ['Sin aumento'], categories: ['ar', 'smg', 'sniper', 'dmr', 'shotgun', 'lmg', 'pistol'] },
    { id: 'reflex', name: 'Reflex Punto Rojo', zoomFov: 54, opticType: 'reflex', mods: { accuracy: 5, adsTime: 0.01 }, pros: ['Visión clara', '+5 Precisión'], cons: ['Ligero peso'], categories: ['ar', 'smg', 'sniper', 'dmr', 'shotgun', 'lmg', 'pistol'] },
    { id: 'holo', name: 'Holográfica EOTech', zoomFov: 50, opticType: 'holo', mods: { accuracy: 7, recoil: -3, adsTime: 0.02 }, pros: ['+7 Precisión', '-3 Retroceso'], cons: ['Marco más ancho'], categories: ['ar', 'smg', 'dmr', 'shotgun', 'lmg', 'pistol'] },
    { id: 'acog', name: 'ACOG 3x', zoomFov: 34, opticType: 'acog', mods: { accuracy: 12, range: 10, adsTime: 0.04, mobility: -2 }, pros: ['Zoom 3x', '+10 Alcance', '+12 Precisión'], cons: ['ADS más lento'], categories: ['ar', 'smg', 'sniper', 'dmr', 'lmg'] },
    { id: 'scope_6x', name: 'Mira Táctica 6x', zoomFov: 22, opticType: 'scope', mods: { accuracy: 16, range: 18, adsTime: 0.07, mobility: -4 }, pros: ['Zoom 6x', '+18 Alcance'], cons: ['Menor movilidad'], categories: ['ar', 'sniper', 'dmr', 'lmg'] },
    { id: 'sniper_10x', name: 'Francotirador 10x', zoomFov: 14, opticType: 'scope', mods: { accuracy: 20, range: 26, adsTime: 0.09, mobility: -6 }, pros: ['Zoom 10x', '+26 Alcance'], cons: ['ADS lento'], categories: ['sniper', 'dmr'] },
    { id: 'thermal', name: 'Térmica FLIR', zoomFov: 26, opticType: 'thermal', thermal: true, mods: { accuracy: 14, range: 14, adsTime: 0.08, mobility: -5 }, pros: ['Ve a través de humo', 'Resalta enemigos'], cons: ['ADS lento', '-5 Movilidad'], categories: ['ar', 'sniper', 'dmr', 'lmg'] },
  ],
  muzzle: [
    { id: 'standard', name: 'Estándar', mods: {}, pros: ['Equilibrado'], cons: [], categories: ['ar', 'smg', 'sniper', 'dmr', 'shotgun', 'lmg', 'pistol'] },
    { id: 'tactical_silencer', name: 'Silenciador Táctico', suppressed: true, mods: { range: -4, recoil: -3, adsTime: 0.015 }, pros: ['Oculta disparo en radar', 'Sonido sigiloso'], cons: ['-4 Alcance'], categories: ['ar', 'smg', 'sniper', 'dmr', 'shotgun', 'lmg', 'pistol'] },
    { id: 'monolithic_silencer', name: 'Silenciador Monolítico', suppressed: true, mods: { range: 12, recoil: -4, adsTime: 0.045, mobility: -3 }, pros: ['Sigiloso', '+12 Alcance', '-4 Retroceso'], cons: ['ADS más lento'], categories: ['ar', 'smg', 'sniper', 'dmr', 'lmg', 'pistol'] },
    { id: 'compensator', name: 'Compensador', mods: { recoil: -9, accuracy: 5, adsTime: 0.01 }, pros: ['-9 Retroceso vertical', '+5 Precisión'], cons: ['Más fogonazo'], categories: ['ar', 'smg', 'dmr', 'shotgun', 'lmg', 'pistol'] },
    { id: 'muzzle_brake', name: 'Freno de Boca', mods: { recoil: -12, range: 4, adsTime: 0.02, mobility: -1 }, pros: ['-12 Retroceso total', '+4 Alcance'], cons: ['Más ruido'], categories: ['ar', 'sniper', 'dmr', 'shotgun', 'lmg', 'pistol'] },
    { id: 'flash_hider', name: 'Ocultador de Destello', mods: { accuracy: 4, recoil: -4 }, pros: ['Sin fogonazo', '+4 Precisión'], cons: ['Ninguna'], categories: ['ar', 'smg', 'sniper', 'dmr', 'shotgun', 'lmg', 'pistol'] },
  ],
  barrel: [
    { id: 'standard', name: 'Cañón Estándar', mods: {}, pros: ['Equilibrado'], cons: [], categories: ['ar', 'smg', 'sniper', 'dmr', 'shotgun', 'lmg', 'pistol'] },
    { id: 'short_cqb', name: 'Corto CQB', mods: { mobility: 9, adsTime: -0.04, range: -10, recoil: 4 }, pros: ['+9 Movilidad', 'ADS veloz'], cons: ['-10 Alcance', '+4 Retroceso'], categories: ['ar', 'smg', 'sniper', 'dmr', 'shotgun', 'lmg', 'pistol'] },
    { id: 'long_heavy', name: 'Largo Pesado', mods: { range: 16, damage: 4, recoil: -5, mobility: -7, adsTime: 0.04 }, pros: ['+16 Alcance', '+4 Daño'], cons: ['-7 Movilidad'], categories: ['ar', 'smg', 'sniper', 'dmr', 'shotgun', 'lmg', 'pistol'] },
    { id: 'fluted', name: 'Estriado Táctico', mods: { range: 9, accuracy: 6, mobility: 2, adsTime: -0.01 }, pros: ['+9 Alcance', '+6 Precisión'], cons: ['Ninguna grave'], categories: ['ar', 'smg', 'sniper', 'dmr', 'lmg'] },
    { id: 'integrated_silencer', name: 'Integrado Silenciado', suppressed: true, mods: { range: 6, recoil: -6, adsTime: 0.02 }, pros: ['Silenciador integrado', '-6 Retroceso'], cons: ['Bloquea boca extra'], categories: ['ar', 'smg', 'sniper', 'dmr'] },
  ],
  underbarrel: [
    { id: 'none', name: 'Sin Acople', mods: {}, pros: ['Ligero'], cons: [], categories: ['ar', 'smg', 'sniper', 'dmr', 'shotgun', 'lmg', 'pistol'] },
    { id: 'vertical_grip', name: 'Empuñadura Vertical', mods: { recoil: -9, accuracy: 5, adsTime: 0.015 }, pros: ['-9 Retroceso', '+5 Precisión'], cons: ['ADS +15ms'], categories: ['ar', 'smg', 'dmr', 'shotgun', 'lmg'] },
    { id: 'angled_grip', name: 'Empuñadura Angular', mods: { adsTime: -0.045, mobility: 4, recoil: -3 }, pros: ['ADS muy rápido', '+4 Movilidad'], cons: ['Menor control continuo'], categories: ['ar', 'smg', 'dmr', 'shotgun', 'lmg'] },
    { id: 'merc_grip', name: 'Corta Merc', mods: { accuracy: 9, recoil: -6, mobility: -2 }, pros: ['Precisión cadera++', '-6 Retroceso'], cons: ['-2 Movilidad'], categories: ['ar', 'smg', 'shotgun', 'lmg'] },
    { id: 'bipod', name: 'Bípode Táctico', bipod: true, mods: { recoil: -14, accuracy: 10, mobility: -5, adsTime: 0.03 }, pros: ['Estabilidad máxima', '-14 Retroceso'], cons: ['-5 Movilidad'], categories: ['ar', 'sniper', 'dmr', 'lmg'] },
    { id: 'flashlight', name: 'Linterna Táctica', flashlight: true, mods: { accuracy: 4, mobility: -1 }, pros: ['Ilumina zonas oscuras', '+4 Precisión'], cons: ['Delata posición'], categories: ['ar', 'smg', 'shotgun', 'lmg', 'pistol'] },
  ],
  laser: [
    { id: 'none', name: 'Sin Láser', mods: {}, pros: ['Sigilo total'], cons: [], categories: ['ar', 'smg', 'sniper', 'dmr', 'shotgun', 'lmg', 'pistol'] },
    { id: 'red_1mw', name: 'Láser Rojo 1mW', laserColor: '#ef4444', mods: { accuracy: 8 }, pros: ['Haz discreto', '+8 Precisión cadera'], cons: ['Ninguna'], categories: ['ar', 'smg', 'sniper', 'dmr', 'shotgun', 'lmg', 'pistol'] },
    { id: 'green_5mw', name: 'Láser Verde 5mW', laserColor: '#22c55e', mods: { accuracy: 14, adsTime: -0.02 }, pros: ['+14 Precisión cadera', 'ADS rápido'], cons: ['Visible para enemigos'], categories: ['ar', 'smg', 'sniper', 'dmr', 'shotgun', 'lmg', 'pistol'] },
    { id: 'blue_tac', name: 'Láser Azul Táctico', laserColor: '#38bdf8', mods: { accuracy: 10, adsTime: -0.035, recoil: -3 }, pros: ['ADS ultrarrápido', '-3 Retroceso'], cons: ['Visible al apuntar'], categories: ['ar', 'smg', 'sniper', 'dmr', 'shotgun', 'lmg', 'pistol'] },
  ],
  magazine: [
    { id: 'standard', name: 'Cargador Estándar', mods: {}, pros: ['Equilibrado'], cons: [], categories: ['ar', 'smg', 'sniper', 'dmr', 'shotgun', 'lmg', 'pistol'] },
    { id: 'fast', name: 'Cargador Rápido', mods: { reloadMult: 0.72, mobility: 3 }, pros: ['Recarga 28% más rápida'], cons: ['Misma capacidad'], categories: ['ar', 'smg', 'sniper', 'dmr', 'shotgun', 'lmg', 'pistol'] },
    { id: 'extended', name: 'Cargador Extendido', mods: { magMult: 1.4, reloadMult: 1.12, mobility: -3 }, pros: ['+40% Capacidad'], cons: ['Recarga lenta'], categories: ['ar', 'smg', 'sniper', 'dmr', 'shotgun', 'lmg', 'pistol'] },
    { id: 'drum', name: 'Cargador de Tambor', mods: { magMult: 2.0, reloadMult: 1.32, mobility: -8, adsTime: 0.04 }, pros: ['DOBLE Capacidad'], cons: ['Pesado', 'Recarga lenta'], categories: ['ar', 'smg', 'shotgun', 'lmg', 'pistol'] },
    { id: 'fmj', name: 'Munición FMJ Perforante', fmj: true, mods: { armorPenBonus: 0.3, damage: 3, range: 6 }, pros: ['Atraviesa madera', '+30% Pen. blindaje'], cons: ['Ninguna grave'], categories: ['ar', 'smg', 'sniper', 'dmr', 'lmg', 'pistol'] },
    { id: 'hollow_point', name: 'Punta Hueca', mods: { damage: 7, range: -8, armorPenBonus: -0.1 }, pros: ['+7 Daño cercano'], cons: ['-8 Alcance'], categories: ['ar', 'smg', 'dmr', 'pistol'] },
    { id: 'incendiary', name: 'Munición Incendiaria', incendiary: true, mods: { damage: 2, range: -6, reloadMult: 1.1 }, pros: ['Quema enemigos (DoT)'], cons: ['-6 Alcance'], categories: ['ar', 'shotgun', 'lmg', 'sniper', 'dmr'] },
  ],
  stock: [
    { id: 'standard', name: 'Culata Estándar', mods: {}, pros: ['Equilibrado'], cons: [], categories: ['ar', 'smg', 'sniper', 'dmr', 'shotgun', 'lmg', 'pistol'] },
    { id: 'no_stock', name: 'Sin Culata', mods: { mobility: 13, adsTime: -0.055, recoil: 10, accuracy: -6 }, pros: ['Máxima velocidad', 'ADS veloz'], cons: ['+10 Retroceso'], categories: ['ar', 'smg', 'shotgun', 'lmg'] },
    { id: 'skeleton', name: 'Culata Esquelética', mods: { mobility: 7, adsTime: -0.03, recoil: 2 }, pros: ['+7 Movilidad', 'ADS rápido'], cons: ['Ligero retroceso'], categories: ['ar', 'smg', 'sniper', 'dmr', 'shotgun', 'lmg'] },
    { id: 'heavy_precision', name: 'Culata de Precisión', mods: { recoil: -10, accuracy: 8, mobility: -5, adsTime: 0.025 }, pros: ['-10 Retroceso', '+8 Precisión'], cons: ['-5 Movilidad'], categories: ['ar', 'sniper', 'dmr', 'shotgun', 'lmg'] },
    { id: 'stippled_grip', name: 'Cinta Punteada', mods: { adsTime: -0.035, accuracy: 4, recoil: -3 }, pros: ['Manejo táctico', 'ADS rápido'], cons: ['Ninguna'], categories: ['ar', 'smg', 'sniper', 'dmr', 'shotgun', 'lmg', 'pistol'] },
  ],
};

export const CAMO_CATALOG = [
  { id: 'solid', name: 'Color Sólido', type: 'solid', swatch: 'linear-gradient(135deg,#334155,#64748b)' },
  { id: 'woodland_digi', name: 'Digital Bosque', type: 'digi', colors: ['#2d4026', '#4a5f37', '#1f281b', '#6b5c42'], swatch: 'linear-gradient(135deg,#2d4026,#4a5f37,#6b5c42)' },
  { id: 'desert_tan', name: 'Arena Desierto', type: 'digi', colors: ['#c2a878', '#a08458', '#d6c199', '#7d6847'], swatch: 'linear-gradient(135deg,#c2a878,#a08458,#d6c199)' },
  { id: 'arctic_urban', name: 'Urbano Ártico', type: 'digi', colors: ['#cbd5e1', '#94a3b8', '#475569', '#f1f5f9'], swatch: 'linear-gradient(135deg,#f1f5f9,#94a3b8,#475569)' },
  { id: 'red_tiger', name: 'Tigre Rojo', type: 'tiger', colors: ['#18181b', '#b91c1c', '#ef4444'], swatch: 'linear-gradient(135deg,#18181b 30%,#ef4444 65%,#7f1d1d)' },
  { id: 'blue_tiger', name: 'Tigre Azul', type: 'tiger', colors: ['#0f172a', '#1d4ed8', '#38bdf8'], swatch: 'linear-gradient(135deg,#0f172a 30%,#38bdf8 65%,#1e3a8a)' },
  { id: 'cyber_hex', name: 'Cyber Hex', type: 'hex', colors: ['#0b1220', '#06b6d4', '#164e63'], swatch: 'linear-gradient(135deg,#0b1220,#06b6d4,#164e63)' },
  { id: 'carbon_fiber', name: 'Fibra de Carbono', type: 'carbon', colors: ['#14161a', '#242930', '#343b45'], swatch: 'repeating-linear-gradient(45deg,#14161a 0 6px,#2e343d 6px 12px)' },
  { id: 'gold', name: 'Oro Real', type: 'metal', colors: ['#f59e0b', '#fde047', '#b45309'], swatch: 'linear-gradient(135deg,#b45309,#fde047,#d97706)' },
  { id: 'platinum', name: 'Platino', type: 'metal', colors: ['#cbd5e1', '#f8fafc', '#64748b'], swatch: 'linear-gradient(135deg,#64748b,#f8fafc,#94a3b8)' },
  { id: 'diamond', name: 'Diamante', type: 'diamond', colors: ['#e0f2fe', '#ffffff', '#7dd3fc', '#cbd5e1'], swatch: 'linear-gradient(135deg,#7dd3fc,#ffffff,#bae6fd,#e2e8f0)' },
  { id: 'dark_matter', name: 'Materia Oscura', type: 'nebula', colors: ['#1e1b4b', '#7e22ce', '#ec4899', '#38bdf8'], swatch: 'linear-gradient(135deg,#1e1b4b,#7e22ce,#ec4899)' },
  { id: 'black_ice', name: 'Hielo Negro', type: 'ice', colors: ['#0c192c', '#0284c7', '#7dd3fc', '#f0f9ff'], swatch: 'linear-gradient(135deg,#0c192c,#0284c7,#e0f2fe)' },
  { id: 'neon_gradient', name: 'Neón Cyber', type: 'neon', colors: ['#06b6d4', '#8b5cf6', '#f43f5e'], swatch: 'linear-gradient(135deg,#06b6d4,#8b5cf6,#f43f5e)' },
];

export const FINISH_CATALOG = [
  { id: 'matte', name: 'Mate', roughness: 0.62, metalness: 0.26 },
  { id: 'metallic', name: 'Metálico', roughness: 0.34, metalness: 0.82 },
  { id: 'anodized', name: 'Anodizado', roughness: 0.25, metalness: 0.72 },
  { id: 'carbon', name: 'Carbono', roughness: 0.45, metalness: 0.35 },
  { id: 'gold', name: 'Oro Pulido', roughness: 0.16, metalness: 0.96 },
  { id: 'neon', name: 'Neón Emisivo', roughness: 0.3, metalness: 0.4, emissive: 0.42 },
  { id: 'damascus', name: 'Damasco', roughness: 0.24, metalness: 0.88 },
];

export const RETICLE_CATALOG = [
  { id: 'dot', name: 'Punto' },
  { id: 'cross', name: 'Cruz' },
  { id: 't_shape', name: 'T-Clásica' },
  { id: 'chevron', name: 'Chevrón' },
  { id: 'circle_dot', name: 'Anillo + Punto' },
  { id: 'x_mark', name: 'Equis Táctica' },
];

export const CHARM_CATALOG = [
  { id: 'none', name: 'Ninguno', color: '#475569' },
  { id: 'skull', name: 'Calavera', color: '#e2e8f0' },
  { id: 'dogtag', name: 'Placa Militar', color: '#94a3b8' },
  { id: 'star', name: 'Estrella Dorada', color: '#eab308' },
  { id: 'cube', name: 'Cubo Neón', color: '#22d3ee' },
  { id: 'gem', name: 'Cristal Rojo', color: '#ef4444' },
];

export const TRACER_CATALOG = [
  { id: 'default', name: 'Clásico', color: '#fde68a' },
  { id: 'cyan', name: 'Cian Plasma', color: '#22d3ee' },
  { id: 'red', name: 'Carmesí', color: '#ef4444' },
  { id: 'green', name: 'Tóxico', color: '#4ade80' },
  { id: 'purple', name: 'Amatista', color: '#c084fc' },
  { id: 'pink', name: 'Magenta', color: '#f472b6' },
];

export const TACTICAL_PALETTE = [
  '#1f2329', '#383e47', '#6b7280', '#d1d5db', '#f8fafc',
  '#b89b72', '#7c6244', '#8f552b', '#4d5d44', '#2e3d2b',
  '#dc2626', '#ea580c', '#eab308', '#16a34a', '#06b6d4',
  '#2563eb', '#7c3aed', '#db2777', '#0f172a', '#fde047',
];

export function getAttachmentsForSlot(slot, category) {
  const list = ATTACHMENTS[slot] || [];
  return list.filter((a) => !category || a.categories.includes(category));
}

export function getAttachment(slot, id) {
  const list = ATTACHMENTS[slot] || [];
  return list.find((a) => a.id === id) || list[0];
}

export const AKIMBO_WEAPON_IDS = new Set([
  'g18', 'p320', 'fiveseven', 'm1911', 'deagle', 'usp_s', 'python357',
  'mac10', 'mp7', 'vector',
]);

export const SELECT_FIRE_CATEGORIES = new Set(['ar', 'dmr']);

export const PERK_CATALOG = [
  {
    id: 'none',
    name: 'Sin Ventaja',
    badge: 'BASE',
    desc: 'Configuración estándar sin habilidad adicional.',
    pros: [],
    cons: [],
    compatible: () => true,
  },
  {
    id: 'akimbo',
    name: 'Akimbo (Doble Empuñadura)',
    badge: '2× ARMAS',
    desc: 'Equipa un arma en cada mano con disparo alternado y doble capacidad. Deshabilita apuntar con mira (ADS).',
    pros: ['Doble arma FP', '×2 Capacidad total', '+32% Cadencia efectiva'],
    cons: ['Sin ADS (solo cadera)', '+18% Tiempo recarga', '-14 Precisión'],
    compatible: (w) => Boolean(w && w.slot !== 'melee' && AKIMBO_WEAPON_IDS.has(w.id)),
  },
  {
    id: 'select_fire',
    name: 'Selector de Fuego',
    badge: '[X] MODO',
    desc: 'Permite alternar en partida con [X] entre AUTO, RÁFAGA y SEMI adaptando cadencia y retroceso.',
    pros: ['Alterna AUTO / RÁFAGA / SEMI con [X]', '+4 Control'],
    cons: [],
    compatible: (w) => Boolean(w && w.slot !== 'melee' && SELECT_FIRE_CATEGORIES.has(w.category)),
  },
  {
    id: 'sleight_of_hand',
    name: 'Prestidigitación',
    badge: 'RECARGA',
    desc: 'Técnica táctica que acelera la recarga un 25%.',
    pros: ['-25% Tiempo de recarga'],
    cons: [],
    compatible: (w) => Boolean(w && w.slot !== 'melee'),
  },
  {
    id: 'full_ammo',
    name: 'Munición Completa',
    badge: 'RESERVA',
    desc: 'Despliega y reaparece con munición de reserva al máximo.',
    pros: ['+85% Munición de reserva inicial'],
    cons: [],
    compatible: (w) => Boolean(w && w.slot !== 'melee'),
  },
  {
    id: 'kill_reload',
    name: 'Recarga al Matar',
    badge: 'BAJA+',
    desc: 'Recupera automáticamente 40% del cargador tras cada baja.',
    pros: ['+40% Cargador por baja'],
    cons: [],
    compatible: (w) => Boolean(w && w.slot !== 'melee'),
  },
  {
    id: 'fast_draw',
    name: 'Disparo Rápido',
    badge: 'ÁGIL',
    desc: 'Desenfunde y transición de sprint a disparo mucho más veloces.',
    pros: ['-35% Desenfunde y Sprint-a-fuego', '+3 Movilidad'],
    cons: [],
    compatible: (w) => Boolean(w && w.slot !== 'melee'),
  },
  {
    id: 'light_blade',
    name: 'Hoja Ligera',
    badge: 'MELEE+',
    desc: 'Empuñadura aligerada para golpes más rápidos y mayor velocidad de carrera.',
    pros: ['+20% Velocidad de ataque', '+10 Movilidad'],
    cons: [],
    compatible: (w) => Boolean(w && w.slot === 'melee'),
  },
];

export function getPerksForWeapon(weaponDef) {
  if (!weaponDef) return [PERK_CATALOG[0]];
  return PERK_CATALOG.filter((p) => p.compatible(weaponDef));
}

export function getPerk(perkId, weaponDef = null) {
  if (!perkId || perkId === 'none') return PERK_CATALOG[0];
  const found = PERK_CATALOG.find((p) => p.id === perkId);
  if (!found) return PERK_CATALOG[0];
  if (weaponDef && !found.compatible(weaponDef)) return PERK_CATALOG[0];
  return found;
}

export function createDefaultCustomConfig(weaponDef) {
  const baseColors = weaponDef?.blueprint?.colors || {
    receiver: '#2f343c', barrel: '#22262c', stock: '#2b2f36', mag: '#24282e',
  };
  return {
    attachments: {
      optic: 'iron',
      muzzle: 'standard',
      barrel: 'standard',
      underbarrel: 'none',
      laser: 'none',
      magazine: 'standard',
      stock: 'standard',
      ...(weaponDef?.defaultAttachments || {}),
    },
    zones: {
      receiver: baseColors.receiver,
      barrel: baseColors.barrel,
      stock: baseColors.stock,
      mag: baseColors.mag,
    },
    camo: 'solid',
    finish: 'matte',
    reticle: 'dot',
    reticleColor: '#ef4444',
    charm: 'none',
    tracer: 'default',
    perk: 'none',
    customName: '',
  };
}

export function computeWeaponStats(weaponDef, customConfig) {
  const cfg = customConfig || createDefaultCustomConfig(weaponDef);
  const b = weaponDef.stats;
  const perk = getPerk(cfg.perk, weaponDef);
  const perkId = perk.id;

  // Melee path
  if (weaponDef.slot === 'melee') {
    const isLightBlade = perkId === 'light_blade';
    const swingRate = isLightBlade ? +(b.swingRate * 0.80).toFixed(3) : b.swingRate;
    const mobility = isLightBlade ? b.mobility + 10 : b.mobility;
    const bars = {
      damage: clamp(b.damage, 10, 100),
      fireRate: clamp(Math.round(100 - swingRate * 80), 10, 100),
      range: clamp(b.range * 18, 10, 100),
      accuracy: 100,
      control: 100,
      mobility: clamp(mobility - 15, 20, 100),
    };
    const baseBars = {
      damage: clamp(b.damage, 10, 100),
      fireRate: clamp(Math.round(100 - b.swingRate * 80), 10, 100),
      range: clamp(b.range * 18, 10, 100),
      accuracy: 100,
      control: 100,
      mobility: clamp(b.mobility - 15, 20, 100),
    };
    return {
      damage: b.damage,
      heavyDamage: b.heavyDamage,
      fireRate: Math.round(60 / swingRate),
      swingRate,
      range: b.range,
      accuracy: 100,
      recoil: 0,
      mobility,
      reloadTime: 0,
      magSize: 0,
      reserve: 0,
      adsTime: 0.1,
      pellets: 1,
      headshotMult: 1.5,
      armorPen: 0.85,
      isSuppressed: true,
      isThermal: false,
      isIncendiary: false,
      hasFMJ: false,
      hasFlashlight: false,
      hasLaser: false,
      laserColor: null,
      hasBipod: false,
      zoomFov: 60,
      opticType: 'iron',
      tracerColor: '#ffffff',
      perkId,
      perkName: perk.name,
      isAkimbo: false,
      canAds: false,
      hasSelectFire: false,
      availableFireModes: ['semi'],
      defaultFireMode: 'semi',
      hasKillReload: false,
      hasFullAmmo: false,
      drawMult: 1.0,
      sprintToFireMult: 1.0,
      bars,
      deltas: {
        damage: bars.damage - baseBars.damage,
        fireRate: bars.fireRate - baseBars.fireRate,
        range: bars.range - baseBars.range,
        accuracy: 0,
        control: 0,
        mobility: bars.mobility - baseBars.mobility,
      },
    };
  }

  let damage = b.damage;
  let range = b.range;
  let accuracy = b.accuracy;
  let recoil = b.recoil;
  let mobility = b.mobility;
  let adsTime = b.adsTime;
  let effFireRate = b.fireRate;
  let reloadMult = 1.0;
  let magMult = 1.0;
  let reserveMult = 1.0;
  let armorPen = b.armorPen || 0.45;
  let drawMult = 1.0;
  let sprintToFireMult = 1.0;

  let isSuppressed = false;
  let isThermal = false;
  let isIncendiary = false;
  let hasFMJ = false;
  let hasFlashlight = false;
  let hasLaser = false;
  let laserColor = null;
  let hasBipod = Boolean(weaponDef.blueprint?.bipod);
  let zoomFov = 58;
  let opticType = 'iron';

  const barrelAttId = cfg.attachments?.barrel;
  const hasIntegratedSilencer = barrelAttId === 'integrated_silencer';

  for (const slot of ATTACHMENT_SLOTS) {
    if (slot.id === 'muzzle' && hasIntegratedSilencer) continue;
    const attId = cfg.attachments?.[slot.id];
    const att = getAttachment(slot.id, attId);
    if (!att) continue;
    const m = att.mods || {};
    if (m.damage) damage += m.damage;
    if (m.range) range += m.range;
    if (m.accuracy) accuracy += m.accuracy;
    if (m.recoil) recoil += m.recoil;
    if (m.mobility) mobility += m.mobility;
    if (m.adsTime) adsTime += m.adsTime;
    if (m.reloadMult) reloadMult *= m.reloadMult;
    if (m.magMult) magMult *= m.magMult;
    if (m.armorPenBonus) armorPen += m.armorPenBonus;
    if (att.suppressed) isSuppressed = true;
    if (att.thermal) isThermal = true;
    if (att.incendiary) isIncendiary = true;
    if (att.fmj) hasFMJ = true;
    if (att.flashlight) hasFlashlight = true;
    if (att.laserColor) { hasLaser = true; laserColor = att.laserColor; }
    if (att.bipod) hasBipod = true;
    if (slot.id === 'optic') {
      zoomFov = att.zoomFov || 58;
      opticType = att.opticType || 'iron';
    }
  }

  // Barrel with integrated silencer overrides muzzle sound suppression
  if (hasIntegratedSilencer) isSuppressed = true;

  // Apply weapon perk modifiers
  const isAkimbo = perkId === 'akimbo';
  const hasSelectFire = perkId === 'select_fire';
  const hasKillReload = perkId === 'kill_reload';
  const hasFullAmmo = perkId === 'full_ammo';
  let canAds = true;

  if (isAkimbo) {
    magMult *= 2.0;
    reloadMult *= 1.18;
    accuracy -= 14;
    recoil += 8;
    mobility += 2;
    effFireRate = Math.round(b.fireRate * (b.semi ? 1.55 : 1.32));
    canAds = false;
    isThermal = false;
  } else if (hasSelectFire) {
    recoil -= 4;
  } else if (perkId === 'sleight_of_hand') {
    reloadMult *= 0.75;
  } else if (hasFullAmmo) {
    reserveMult = 1.85;
  } else if (perkId === 'fast_draw') {
    adsTime -= 0.025;
    mobility += 3;
    drawMult = 0.65;
    sprintToFireMult = 0.60;
  }

  const availableFireModes = hasSelectFire
    ? (b.semi ? ['semi', 'burst', 'auto'] : b.burst > 0 ? ['burst', 'semi', 'auto'] : ['auto', 'burst', 'semi'])
    : [b.semi ? 'semi' : b.burst > 0 ? 'burst' : 'auto'];

  damage = clamp(Math.round(damage), 6, 180);
  range = clamp(Math.round(range), 8, 220);
  accuracy = clamp(Math.round(accuracy), 15, 100);
  recoil = clamp(Math.round(recoil), 5, 98);
  mobility = clamp(Math.round(mobility), 35, 105);
  adsTime = clamp(adsTime, 0.08, 0.55);
  const reloadTime = clamp(b.reloadTime * reloadMult, 0.7, 5.2);
  const magSize = Math.max(1, Math.round(b.magSize * magMult));
  const reserve = Math.max(magSize * 2, Math.round(b.reserve * Math.max(1, magMult * 0.85) * reserveMult));
  armorPen = clamp(armorPen, 0.15, 1.0);

  const tracerObj = TRACER_CATALOG.find((t) => t.id === cfg.tracer) || TRACER_CATALOG[0];

  const barOf = (d, fr, rng, acc, rec, mob) => ({
    damage: clamp(Math.round((d * (b.pellets > 1 ? b.pellets * 0.55 : 1) / 120) * 100), 8, 100),
    fireRate: clamp(Math.round((fr / 1150) * 100), 6, 100),
    range: clamp(Math.round((rng / 160) * 100), 8, 100),
    accuracy: clamp(Math.round(acc), 10, 100),
    control: clamp(Math.round(100 - rec), 5, 100),
    mobility: clamp(Math.round(mob), 15, 100),
  });

  const bars = barOf(damage, effFireRate, range, accuracy, recoil, mobility);
  const baseBars = barOf(b.damage, b.fireRate, b.range, b.accuracy, b.recoil, b.mobility);

  return {
    damage,
    fireRate: effFireRate,
    burst: b.burst || 0,
    semi: Boolean(b.semi),
    range,
    accuracy,
    recoil,
    mobility,
    reloadTime,
    magSize,
    reserve,
    pellets: b.pellets || 1,
    adsTime,
    headshotMult: b.headshotMult || 1.65,
    armorPen,
    isSuppressed,
    isThermal,
    isIncendiary,
    hasFMJ,
    hasFlashlight,
    hasLaser,
    laserColor,
    hasBipod,
    zoomFov,
    opticType,
    tracerColor: tracerObj.color,
    reticle: cfg.reticle || 'dot',
    reticleColor: cfg.reticleColor || '#ef4444',
    perkId,
    perkName: perk.name,
    isAkimbo,
    canAds,
    hasSelectFire,
    availableFireModes,
    defaultFireMode: availableFireModes[0],
    hasKillReload,
    hasFullAmmo,
    drawMult,
    sprintToFireMult,
    bars,
    deltas: {
      damage: bars.damage - baseBars.damage,
      fireRate: bars.fireRate - baseBars.fireRate,
      range: bars.range - baseBars.range,
      accuracy: bars.accuracy - baseBars.accuracy,
      control: bars.control - baseBars.control,
      mobility: bars.mobility - baseBars.mobility,
    },
  };
}

function clamp(v, lo, hi) {
  return Math.max(lo, Math.min(hi, v));
}
