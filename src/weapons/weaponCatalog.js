// Catálogo completo de armas, cuerpo a cuerpo, equipamiento y rachas para Arch Strike 2.0
// Incluye las 33 armas de referencia de Combat Arena + 12 armas adicionales (45 armas de fuego),
// 6 armas cuerpo a cuerpo, 8 equipamientos (4 letales + 4 tácticos) y 3 rachas de bajas.

export const WEAPON_CATEGORIES = [
  { id: 'all', label: 'Todas' },
  { id: 'ar', label: 'Asalto (AR)' },
  { id: 'smg', label: 'Subfusil (SMG)' },
  { id: 'sniper', label: 'Francotirador' },
  { id: 'dmr', label: 'Tirador (DMR)' },
  { id: 'shotgun', label: 'Escopeta' },
  { id: 'lmg', label: 'Ligera (LMG)' },
  { id: 'pistol', label: 'Pistolas' },
];

export const RARITY_COLORS = {
  common: { label: 'Estándar', color: '#7b8794', bg: 'rgba(123,135,148,0.14)' },
  rare: { label: 'Táctica', color: '#22c55e', bg: 'rgba(34,197,94,0.14)' },
  epic: { label: 'Épica', color: '#a855f7', bg: 'rgba(168,85,247,0.16)' },
  legendary: { label: 'Legendaria', color: '#eab308', bg: 'rgba(234,179,8,0.16)' },
};

const mkZones = (receiver, barrel, stock, mag) => ({ receiver, barrel, stock, mag });

// 45 armas de fuego (37 primarias + 8 secundarias)
export const WEAPON_CATALOG = [
  // ======================== RIFLES DE ASALTO (AR) ========================
  {
    id: 'm4a1', name: 'M4A1', category: 'ar', slot: 'primary', rarity: 'common', price: 0,
    desc: 'Carabina equilibrada y fiable en cualquier distancia.',
    stats: { damage: 28, fireRate: 780, range: 62, accuracy: 76, recoil: 26, mobility: 78, reloadTime: 1.85, magSize: 30, reserve: 150, pellets: 1, adsTime: 0.19, headshotMult: 1.65, armorPen: 0.45 },
    blueprint: { shape: 'ar', barrelLen: 0.42, magType: 'curved', stockType: 'adjustable', carryHandle: false, bipod: false, colors: mkZones('#2f343c', '#252930', '#2b2f36', '#22262b') },
    defaultAttachments: { optic: 'iron', muzzle: 'standard', barrel: 'standard', underbarrel: 'none', laser: 'none', magazine: 'standard', stock: 'standard' },
  },
  {
    id: 'akm', name: 'AKM', category: 'ar', slot: 'primary', rarity: 'common', price: 0,
    desc: 'Clásico rifle 7.62mm de gran daño y culata de madera.',
    stats: { damage: 36, fireRate: 600, range: 60, accuracy: 66, recoil: 42, mobility: 74, reloadTime: 2.15, magSize: 30, reserve: 150, pellets: 1, adsTime: 0.21, headshotMult: 1.7, armorPen: 0.62 },
    blueprint: { shape: 'ak', barrelLen: 0.44, magType: 'curved', stockType: 'wood', carryHandle: false, bipod: false, colors: mkZones('#383d44', '#23262b', '#8d5a34', '#40342a') },
    defaultAttachments: { optic: 'iron', muzzle: 'standard', barrel: 'standard', underbarrel: 'none', laser: 'none', magazine: 'standard', stock: 'standard' },
  },
  {
    id: 'ar15', name: 'AR-15', category: 'ar', slot: 'primary', rarity: 'common', price: 0,
    desc: 'Plataforma modular táctica con guardamanos largo.',
    stats: { damage: 29, fireRate: 740, range: 66, accuracy: 80, recoil: 24, mobility: 77, reloadTime: 1.8, magSize: 30, reserve: 150, pellets: 1, adsTime: 0.19, headshotMult: 1.68, armorPen: 0.48 },
    blueprint: { shape: 'ar', barrelLen: 0.48, magType: 'box', stockType: 'adjustable', carryHandle: false, bipod: false, colors: mkZones('#5b5a4d', '#3e3d35', '#4c4b41', '#2f3134') },
    defaultAttachments: { optic: 'iron', muzzle: 'standard', barrel: 'standard', underbarrel: 'none', laser: 'none', magazine: 'standard', stock: 'standard' },
  },
  {
    id: 'ss2', name: 'SS2', category: 'ar', slot: 'primary', rarity: 'rare', price: 7000,
    desc: 'Rifle de asalto táctico con asa de transporte elevada.',
    stats: { damage: 30, fireRate: 720, range: 64, accuracy: 78, recoil: 27, mobility: 76, reloadTime: 1.9, magSize: 30, reserve: 150, pellets: 1, adsTime: 0.2, headshotMult: 1.65, armorPen: 0.5 },
    blueprint: { shape: 'ar', barrelLen: 0.46, magType: 'box', stockType: 'adjustable', carryHandle: true, bipod: false, colors: mkZones('#2d3138', '#20242a', '#262a31', '#1e2126') },
    defaultAttachments: { optic: 'iron', muzzle: 'standard', barrel: 'standard', underbarrel: 'none', laser: 'none', magazine: 'standard', stock: 'standard' },
  },
  {
    id: 'm16a4', name: 'M16A4', category: 'ar', slot: 'primary', rarity: 'rare', price: 0,
    desc: 'Rifle clásico de ráfagas precisas y gran alcance efectivo.',
    stats: { damage: 32, fireRate: 820, burst: 3, range: 74, accuracy: 86, recoil: 20, mobility: 74, reloadTime: 1.95, magSize: 30, reserve: 150, pellets: 1, adsTime: 0.21, headshotMult: 1.75, armorPen: 0.54 },
    blueprint: { shape: 'ar', barrelLen: 0.54, magType: 'box', stockType: 'full', carryHandle: true, bipod: false, colors: mkZones('#2b3036', '#21252b', '#262b31', '#22272d') },
    defaultAttachments: { optic: 'iron', muzzle: 'standard', barrel: 'standard', underbarrel: 'none', laser: 'none', magazine: 'standard', stock: 'standard' },
  },
  {
    id: 'scar_h', name: 'SCAR-H', category: 'ar', slot: 'primary', rarity: 'epic', price: 18000,
    desc: 'Rifle de batalla 7.62mm con gran poder de detención.',
    stats: { damage: 39, fireRate: 560, range: 74, accuracy: 82, recoil: 34, mobility: 70, reloadTime: 2.2, magSize: 20, reserve: 120, pellets: 1, adsTime: 0.22, headshotMult: 1.72, armorPen: 0.68 },
    blueprint: { shape: 'ar', barrelLen: 0.45, magType: 'box', stockType: 'heavy', carryHandle: false, bipod: false, colors: mkZones('#303338', '#222529', '#2b2e33', '#232528') },
    defaultAttachments: { optic: 'iron', muzzle: 'standard', barrel: 'standard', underbarrel: 'vertical_grip', laser: 'none', magazine: 'standard', stock: 'standard' },
  },
  {
    id: 'ak15', name: 'AK-15', category: 'ar', slot: 'primary', rarity: 'epic', price: 24000,
    desc: 'Modernización táctica de la familia AK con rieles Picatinny.',
    stats: { damage: 37, fireRate: 640, range: 65, accuracy: 75, recoil: 35, mobility: 74, reloadTime: 2.0, magSize: 30, reserve: 150, pellets: 1, adsTime: 0.2, headshotMult: 1.72, armorPen: 0.64 },
    blueprint: { shape: 'ak', barrelLen: 0.45, magType: 'curved', stockType: 'adjustable', carryHandle: false, bipod: false, colors: mkZones('#2f3237', '#202226', '#292c31', '#26282c') },
    defaultAttachments: { optic: 'reflex', muzzle: 'standard', barrel: 'standard', underbarrel: 'vertical_grip', laser: 'none', magazine: 'standard', stock: 'standard' },
  },
  {
    id: 'm7', name: 'M7', category: 'ar', slot: 'primary', rarity: 'legendary', price: 38000,
    desc: 'Rifle NGSW acabado coyote arena con supresión y gran penetración.',
    stats: { damage: 41, fireRate: 670, range: 76, accuracy: 84, recoil: 31, mobility: 72, reloadTime: 2.05, magSize: 25, reserve: 125, pellets: 1, adsTime: 0.21, headshotMult: 1.75, armorPen: 0.78 },
    blueprint: { shape: 'ar', barrelLen: 0.46, magType: 'box', stockType: 'adjustable', carryHandle: false, bipod: false, colors: mkZones('#c2a57a', '#9c835d', '#b4976d', '#9e8560') },
    defaultAttachments: { optic: 'reflex', muzzle: 'tactical_silencer', barrel: 'standard', underbarrel: 'none', laser: 'none', magazine: 'standard', stock: 'standard' },
  },
  {
    id: 'famas', name: 'FAMAS', category: 'ar', slot: 'primary', rarity: 'legendary', price: 45000,
    desc: 'Bullpup francés de cadencia extrema con asa característica.',
    stats: { damage: 27, fireRate: 980, range: 58, accuracy: 75, recoil: 30, mobility: 80, reloadTime: 2.05, magSize: 25, reserve: 150, pellets: 1, adsTime: 0.18, headshotMult: 1.65, armorPen: 0.46 },
    blueprint: { shape: 'bullpup', barrelLen: 0.44, magType: 'box', stockType: 'full', carryHandle: true, bipod: false, colors: mkZones('#2c3035', '#212428', '#25282c', '#1e2024') },
    defaultAttachments: { optic: 'iron', muzzle: 'standard', barrel: 'standard', underbarrel: 'none', laser: 'none', magazine: 'standard', stock: 'standard' },
  },
  {
    id: 'aug', name: 'AUG', category: 'ar', slot: 'primary', rarity: 'legendary', price: 50000,
    desc: 'Bullpup austriaco verde oliva con mira integrada y gran estabilidad.',
    stats: { damage: 31, fireRate: 760, range: 70, accuracy: 85, recoil: 22, mobility: 78, reloadTime: 2.1, magSize: 30, reserve: 150, pellets: 1, adsTime: 0.2, headshotMult: 1.7, armorPen: 0.54 },
    blueprint: { shape: 'bullpup', barrelLen: 0.48, magType: 'curved', stockType: 'full', carryHandle: true, bipod: false, colors: mkZones('#465242', '#26292e', '#3e4a3b', '#4d5549') },
    defaultAttachments: { optic: 'acog', muzzle: 'standard', barrel: 'standard', underbarrel: 'vertical_grip', laser: 'none', magazine: 'standard', stock: 'standard' },
  },
  // AR adicionales
  {
    id: 'honey_badger', name: 'Honey Badger', category: 'ar', slot: 'primary', rarity: 'epic', price: 28000,
    desc: 'Carabina .300 Blackout integrada y silenciada para flanqueo.',
    stats: { damage: 30, fireRate: 810, range: 52, accuracy: 78, recoil: 21, mobility: 84, reloadTime: 1.75, magSize: 30, reserve: 150, pellets: 1, adsTime: 0.17, headshotMult: 1.65, armorPen: 0.5 },
    blueprint: { shape: 'ar', barrelLen: 0.34, magType: 'box', stockType: 'skeleton', carryHandle: false, bipod: false, colors: mkZones('#7c6e58', '#2a2d32', '#645948', '#2d3035') },
    defaultAttachments: { optic: 'iron', muzzle: 'standard', barrel: 'integrated_silencer', underbarrel: 'none', laser: 'none', magazine: 'standard', stock: 'standard' },
  },
  {
    id: 'as_val', name: 'AS VAL', category: 'ar', slot: 'primary', rarity: 'epic', price: 32000,
    desc: 'Rifle subsónico ruso de alta cadencia y supresión integrada.',
    stats: { damage: 31, fireRate: 900, range: 54, accuracy: 76, recoil: 27, mobility: 82, reloadTime: 1.85, magSize: 20, reserve: 120, pellets: 1, adsTime: 0.18, headshotMult: 1.7, armorPen: 0.66 },
    blueprint: { shape: 'ak', barrelLen: 0.42, magType: 'curved', stockType: 'skeleton', carryHandle: false, bipod: false, colors: mkZones('#2f353b', '#20242a', '#3c322c', '#3c2e28') },
    defaultAttachments: { optic: 'iron', muzzle: 'standard', barrel: 'integrated_silencer', underbarrel: 'none', laser: 'none', magazine: 'standard', stock: 'standard' },
  },
  {
    id: 'g36c', name: 'G36C', category: 'ar', slot: 'primary', rarity: 'rare', price: 14000,
    desc: 'Carabina alemana compacta de control sumamente suave.',
    stats: { damage: 28, fireRate: 760, range: 60, accuracy: 79, recoil: 22, mobility: 81, reloadTime: 1.8, magSize: 30, reserve: 150, pellets: 1, adsTime: 0.18, headshotMult: 1.65, armorPen: 0.47 },
    blueprint: { shape: 'ar', barrelLen: 0.36, magType: 'box', stockType: 'skeleton', carryHandle: true, bipod: false, colors: mkZones('#32363c', '#23262b', '#282b30', '#383d44') },
    defaultAttachments: { optic: 'iron', muzzle: 'standard', barrel: 'standard', underbarrel: 'none', laser: 'none', magazine: 'standard', stock: 'standard' },
  },

  // ======================== SUBFUSILES (SMG) ========================
  {
    id: 'mp5', name: 'MP5', category: 'smg', slot: 'primary', rarity: 'common', price: 0,
    desc: 'Icónico subfusil 9mm ágil con detalles tácticos rojo/negro.',
    stats: { damage: 23, fireRate: 830, range: 38, accuracy: 74, recoil: 20, mobility: 89, reloadTime: 1.6, magSize: 30, reserve: 180, pellets: 1, adsTime: 0.15, headshotMult: 1.55, armorPen: 0.32 },
    blueprint: { shape: 'smg', barrelLen: 0.28, magType: 'curved', stockType: 'adjustable', carryHandle: false, bipod: false, colors: mkZones('#353940', '#23262b', '#b91c1c', '#26292e') },
    defaultAttachments: { optic: 'iron', muzzle: 'standard', barrel: 'standard', underbarrel: 'vertical_grip', laser: 'none', magazine: 'standard', stock: 'standard' },
  },
  {
    id: 'mp7', name: 'MP7', category: 'smg', slot: 'primary', rarity: 'common', price: 7000,
    desc: 'PDW ultrarrápido de alta penetración en corto alcance.',
    stats: { damage: 21, fireRate: 950, range: 40, accuracy: 76, recoil: 19, mobility: 92, reloadTime: 1.55, magSize: 40, reserve: 200, pellets: 1, adsTime: 0.14, headshotMult: 1.58, armorPen: 0.44 },
    blueprint: { shape: 'smg', barrelLen: 0.26, magType: 'stick', stockType: 'skeleton', carryHandle: false, bipod: false, colors: mkZones('#2f3237', '#202226', '#282b30', '#24272b') },
    defaultAttachments: { optic: 'iron', muzzle: 'standard', barrel: 'standard', underbarrel: 'none', laser: 'none', magazine: 'standard', stock: 'standard' },
  },
  {
    id: 'mpx', name: 'MPX', category: 'smg', slot: 'primary', rarity: 'rare', price: 22500,
    desc: 'Subfusil modular de última generación con mínimo retroceso.',
    stats: { damage: 24, fireRate: 860, range: 42, accuracy: 80, recoil: 18, mobility: 90, reloadTime: 1.6, magSize: 30, reserve: 180, pellets: 1, adsTime: 0.15, headshotMult: 1.6, armorPen: 0.36 },
    blueprint: { shape: 'smg', barrelLen: 0.30, magType: 'curved', stockType: 'skeleton', carryHandle: false, bipod: false, colors: mkZones('#383c42', '#26292e', '#2d3035', '#2a2d32') },
    defaultAttachments: { optic: 'iron', muzzle: 'standard', barrel: 'standard', underbarrel: 'angled_grip', laser: 'none', magazine: 'standard', stock: 'standard' },
  },
  {
    id: 'p90', name: 'P90', category: 'smg', slot: 'primary', rarity: 'epic', price: 45000,
    desc: 'Cargador superior de 50 balas y diseño bullpup futurista.',
    stats: { damage: 22, fireRate: 920, range: 44, accuracy: 78, recoil: 21, mobility: 88, reloadTime: 2.05, magSize: 50, reserve: 200, pellets: 1, adsTime: 0.16, headshotMult: 1.6, armorPen: 0.5 },
    blueprint: { shape: 'p90', barrelLen: 0.28, magType: 'top', stockType: 'full', carryHandle: false, bipod: false, colors: mkZones('#2b2e33', '#202226', '#2b2e33', '#8c5d33') },
    defaultAttachments: { optic: 'reflex', muzzle: 'standard', barrel: 'standard', underbarrel: 'none', laser: 'none', magazine: 'standard', stock: 'standard' },
  },
  {
    id: 'mac10', name: 'MAC-10', category: 'smg', slot: 'primary', rarity: 'legendary', price: 35000,
    desc: 'Pistola ametralladora compacta con cadencia devastadora.',
    stats: { damage: 21, fireRate: 1120, range: 28, accuracy: 58, recoil: 36, mobility: 96, reloadTime: 1.45, magSize: 32, reserve: 192, pellets: 1, adsTime: 0.12, headshotMult: 1.5, armorPen: 0.28 },
    blueprint: { shape: 'mac', barrelLen: 0.20, magType: 'stick', stockType: 'none', carryHandle: false, bipod: false, colors: mkZones('#7c828a', '#353940', '#7e4e2d', '#24272c') },
    defaultAttachments: { optic: 'iron', muzzle: 'standard', barrel: 'standard', underbarrel: 'none', laser: 'none', magazine: 'standard', stock: 'standard' },
  },
  // SMG adicionales
  {
    id: 'vector', name: 'Vector .45', category: 'smg', slot: 'primary', rarity: 'epic', price: 29000,
    desc: 'Sistema Super V que anula el retroceso vertical a 1080 RPM.',
    stats: { damage: 24, fireRate: 1080, range: 34, accuracy: 74, recoil: 17, mobility: 91, reloadTime: 1.65, magSize: 25, reserve: 175, pellets: 1, adsTime: 0.14, headshotMult: 1.55, armorPen: 0.34 },
    blueprint: { shape: 'smg', barrelLen: 0.24, magType: 'stick', stockType: 'skeleton', carryHandle: false, bipod: false, colors: mkZones('#d1d5db', '#23262b', '#272b30', '#1f2226') },
    defaultAttachments: { optic: 'iron', muzzle: 'standard', barrel: 'standard', underbarrel: 'none', laser: 'none', magazine: 'standard', stock: 'standard' },
  },
  {
    id: 'ump45', name: 'UMP-45', category: 'smg', slot: 'primary', rarity: 'rare', price: 11000,
    desc: 'Subfusil calibre .45 ACP contundente y muy controlable.',
    stats: { damage: 30, fireRate: 640, range: 44, accuracy: 78, recoil: 23, mobility: 87, reloadTime: 1.75, magSize: 25, reserve: 150, pellets: 1, adsTime: 0.16, headshotMult: 1.62, armorPen: 0.4 },
    blueprint: { shape: 'smg', barrelLen: 0.29, magType: 'stick', stockType: 'skeleton', carryHandle: false, bipod: false, colors: mkZones('#2f3339', '#212428', '#26292e', '#222529') },
    defaultAttachments: { optic: 'iron', muzzle: 'standard', barrel: 'standard', underbarrel: 'none', laser: 'none', magazine: 'standard', stock: 'standard' },
  },

  // ======================== FRANCOTIRADORES (SNIPER) ========================
  {
    id: 'r700', name: 'R700', category: 'sniper', slot: 'primary', rarity: 'rare', price: 12000,
    desc: 'Rifle de cerrojo ágil ideal para quickscoping estilo Krunker.',
    stats: { damage: 96, fireRate: 54, range: 130, accuracy: 96, recoil: 62, mobility: 70, reloadTime: 2.4, magSize: 5, reserve: 35, pellets: 1, adsTime: 0.29, headshotMult: 2.4, armorPen: 0.9 },
    blueprint: { shape: 'sniper', barrelLen: 0.66, magType: 'box', stockType: 'full', carryHandle: false, bipod: false, colors: mkZones('#7c8287', '#3f444a', '#595f66', '#2a2d32') },
    defaultAttachments: { optic: 'sniper_10x', muzzle: 'standard', barrel: 'standard', underbarrel: 'none', laser: 'none', magazine: 'standard', stock: 'standard' },
  },
  {
    id: 'awp', name: 'AWP', category: 'sniper', slot: 'primary', rarity: 'legendary', price: 50000,
    desc: 'Legendario francotirador verde oliva: baja de un impacto.',
    stats: { damage: 118, fireRate: 44, range: 150, accuracy: 99, recoil: 74, mobility: 62, reloadTime: 2.9, magSize: 10, reserve: 40, pellets: 1, adsTime: 0.34, headshotMult: 2.5, armorPen: 0.98 },
    blueprint: { shape: 'sniper', barrelLen: 0.72, magType: 'box', stockType: 'heavy', carryHandle: false, bipod: true, colors: mkZones('#526345', '#222529', '#48593c', '#202226') },
    defaultAttachments: { optic: 'sniper_10x', muzzle: 'standard', barrel: 'standard', underbarrel: 'none', laser: 'none', magazine: 'standard', stock: 'standard' },
  },
  {
    id: 'intervention', name: 'Intervención', category: 'sniper', slot: 'primary', rarity: 'legendary', price: 60000,
    desc: 'CheyTac M200 de largo alcance con bípode táctico y cerrojo rápido.',
    stats: { damage: 112, fireRate: 50, range: 160, accuracy: 99, recoil: 70, mobility: 65, reloadTime: 2.7, magSize: 7, reserve: 42, pellets: 1, adsTime: 0.31, headshotMult: 2.5, armorPen: 0.96 },
    blueprint: { shape: 'sniper', barrelLen: 0.76, magType: 'box', stockType: 'skeleton', carryHandle: false, bipod: true, colors: mkZones('#2c2f34', '#1f2226', '#25282c', '#23262b') },
    defaultAttachments: { optic: 'sniper_10x', muzzle: 'standard', barrel: 'standard', underbarrel: 'bipod', laser: 'none', magazine: 'standard', stock: 'standard' },
  },
  {
    id: 'barrett50', name: 'Barrett .50', category: 'sniper', slot: 'primary', rarity: 'legendary', price: 65000,
    desc: 'Rifle antimaterial semiautomático calibre .50 BMG.',
    stats: { damage: 125, fireRate: 95, range: 165, accuracy: 93, recoil: 86, mobility: 54, reloadTime: 3.3, magSize: 10, reserve: 30, pellets: 1, adsTime: 0.38, headshotMult: 2.4, armorPen: 1.0 },
    blueprint: { shape: 'sniper', barrelLen: 0.78, magType: 'box', stockType: 'heavy', carryHandle: true, bipod: true, colors: mkZones('#34383e', '#24272c', '#2c3035', '#2a2d32') },
    defaultAttachments: { optic: 'sniper_10x', muzzle: 'muzzle_brake', barrel: 'standard', underbarrel: 'bipod', laser: 'none', magazine: 'standard', stock: 'standard' },
  },

  // ======================== TIRADOR DESIGNADO (DMR) ========================
  {
    id: 'scar_ssr', name: 'SCAR SSR', category: 'dmr', slot: 'primary', rarity: 'rare', price: 16000,
    desc: 'Rifle de tirador designado arena con precisión sobresaliente.',
    stats: { damage: 56, fireRate: 260, semi: true, range: 105, accuracy: 91, recoil: 38, mobility: 69, reloadTime: 2.25, magSize: 20, reserve: 100, pellets: 1, adsTime: 0.25, headshotMult: 1.95, armorPen: 0.78 },
    blueprint: { shape: 'dmr', barrelLen: 0.56, magType: 'box', stockType: 'heavy', carryHandle: false, bipod: false, colors: mkZones('#ccb083', '#a68d65', '#be9f72', '#b0976e') },
    defaultAttachments: { optic: 'scope_6x', muzzle: 'standard', barrel: 'standard', underbarrel: 'none', laser: 'none', magazine: 'standard', stock: 'standard' },
  },
  {
    id: 'm110_sass', name: 'M110 SASS', category: 'dmr', slot: 'primary', rarity: 'legendary', price: 52000,
    desc: 'Sistema semiautomático silenciado de francotirador en coyote tan.',
    stats: { damage: 60, fireRate: 245, semi: true, range: 112, accuracy: 93, recoil: 34, mobility: 67, reloadTime: 2.3, magSize: 20, reserve: 100, pellets: 1, adsTime: 0.26, headshotMult: 2.0, armorPen: 0.82 },
    blueprint: { shape: 'dmr', barrelLen: 0.58, magType: 'box', stockType: 'full', carryHandle: false, bipod: false, colors: mkZones('#c9ad82', '#9d845f', '#b99d73', '#2d3035') },
    defaultAttachments: { optic: 'scope_6x', muzzle: 'monolithic_silencer', barrel: 'standard', underbarrel: 'none', laser: 'none', magazine: 'standard', stock: 'standard' },
  },
  {
    id: 'mk14_ebr', name: 'Mk 14 EBR', category: 'dmr', slot: 'primary', rarity: 'legendary', price: 55000,
    desc: 'Chasis táctico modernizado de batalla con letalidad consistente.',
    stats: { damage: 62, fireRate: 280, semi: true, range: 108, accuracy: 89, recoil: 42, mobility: 68, reloadTime: 2.35, magSize: 20, reserve: 100, pellets: 1, adsTime: 0.24, headshotMult: 2.05, armorPen: 0.84 },
    blueprint: { shape: 'dmr', barrelLen: 0.54, magType: 'box', stockType: 'adjustable', carryHandle: false, bipod: false, colors: mkZones('#303338', '#22252a', '#26292e', '#6f747b') },
    defaultAttachments: { optic: 'acog', muzzle: 'standard', barrel: 'standard', underbarrel: 'none', laser: 'none', magazine: 'standard', stock: 'standard' },
  },
  {
    id: 'sks', name: 'SKS', category: 'dmr', slot: 'primary', rarity: 'common', price: 0,
    desc: 'Carabina semiautomática clásica 7.62mm con culata de madera y gran control.',
    stats: { damage: 52, fireRate: 310, semi: true, range: 98, accuracy: 88, recoil: 32, mobility: 73, reloadTime: 2.1, magSize: 20, reserve: 100, pellets: 1, adsTime: 0.22, headshotMult: 1.95, armorPen: 0.74 },
    blueprint: { shape: 'ak', barrelLen: 0.54, magType: 'curved', stockType: 'wood', carryHandle: false, bipod: false, colors: mkZones('#363b42', '#23272d', '#8b5732', '#2c3036') },
    defaultAttachments: { optic: 'iron', muzzle: 'standard', barrel: 'standard', underbarrel: 'none', laser: 'none', magazine: 'standard', stock: 'standard' },
  },

  // ======================== ESCOPETAS (SHOTGUN) ========================
  {
    id: 'dbs12', name: 'DBS-12', category: 'shotgun', slot: 'primary', rarity: 'common', price: 2500,
    desc: 'Escopeta clásica de doble cañón con culata de nogal.',
    stats: { damage: 20, fireRate: 210, semi: true, range: 16, accuracy: 38, recoil: 70, mobility: 82, reloadTime: 2.0, magSize: 2, reserve: 36, pellets: 9, adsTime: 0.2, headshotMult: 1.35, armorPen: 0.25 },
    blueprint: { shape: 'double_barrel', barrelLen: 0.54, magType: 'none', stockType: 'wood', carryHandle: false, bipod: false, colors: mkZones('#2f3339', '#212428', '#8f552b', '#8f552b') },
    defaultAttachments: { optic: 'iron', muzzle: 'standard', barrel: 'standard', underbarrel: 'none', laser: 'none', magazine: 'standard', stock: 'standard' },
  },
  {
    id: 'r870', name: 'R870', category: 'shotgun', slot: 'primary', rarity: 'rare', price: 9000,
    desc: 'Escopeta táctica de corredera con dispersión cerrada.',
    stats: { damage: 19, fireRate: 88, semi: true, range: 19, accuracy: 46, recoil: 62, mobility: 79, reloadTime: 2.35, magSize: 8, reserve: 48, pellets: 8, adsTime: 0.22, headshotMult: 1.4, armorPen: 0.28 },
    blueprint: { shape: 'shotgun', barrelLen: 0.52, magType: 'tube', stockType: 'full', carryHandle: false, bipod: false, colors: mkZones('#2c3036', '#1f2226', '#282c31', '#212429') },
    defaultAttachments: { optic: 'iron', muzzle: 'standard', barrel: 'standard', underbarrel: 'none', laser: 'none', magazine: 'standard', stock: 'standard' },
  },
  {
    id: 'aa12', name: 'AA-12', category: 'shotgun', slot: 'primary', rarity: 'epic', price: 20000,
    desc: 'Escopeta automática con cargador de tambor para limpiar salas.',
    stats: { damage: 13, fireRate: 300, range: 14, accuracy: 36, recoil: 44, mobility: 70, reloadTime: 2.8, magSize: 20, reserve: 80, pellets: 7, adsTime: 0.25, headshotMult: 1.3, armorPen: 0.22 },
    blueprint: { shape: 'shotgun', barrelLen: 0.44, magType: 'drum', stockType: 'full', carryHandle: false, bipod: false, colors: mkZones('#30343a', '#212429', '#2b2e33', '#1f2125') },
    defaultAttachments: { optic: 'iron', muzzle: 'standard', barrel: 'standard', underbarrel: 'none', laser: 'none', magazine: 'drum', stock: 'standard' },
  },
  {
    id: 'bm4', name: 'BM 4', category: 'shotgun', slot: 'primary', rarity: 'legendary', price: 48000,
    desc: 'Escopeta semiautomática de combate favorita de fuerzas especiales.',
    stats: { damage: 18, fireRate: 240, semi: true, range: 20, accuracy: 48, recoil: 50, mobility: 77, reloadTime: 2.25, magSize: 7, reserve: 49, pellets: 8, adsTime: 0.21, headshotMult: 1.4, armorPen: 0.34 },
    blueprint: { shape: 'shotgun', barrelLen: 0.50, magType: 'tube', stockType: 'adjustable', carryHandle: false, bipod: false, colors: mkZones('#2f3237', '#202226', '#282b30', '#1f2226') },
    defaultAttachments: { optic: 'iron', muzzle: 'standard', barrel: 'standard', underbarrel: 'none', laser: 'none', magazine: 'standard', stock: 'standard' },
  },
  {
    id: 'spas12', name: 'SPAS-12', category: 'shotgun', slot: 'primary', rarity: 'epic', price: 26000,
    desc: 'Escopeta de asalto italiana de gran impacto visual y físico.',
    stats: { damage: 20, fireRate: 165, semi: true, range: 18, accuracy: 44, recoil: 58, mobility: 75, reloadTime: 2.5, magSize: 8, reserve: 48, pellets: 8, adsTime: 0.23, headshotMult: 1.38, armorPen: 0.32 },
    blueprint: { shape: 'shotgun', barrelLen: 0.50, magType: 'tube', stockType: 'skeleton', carryHandle: false, bipod: false, colors: mkZones('#343940', '#24282d', '#2b2f35', '#212429') },
    defaultAttachments: { optic: 'iron', muzzle: 'standard', barrel: 'standard', underbarrel: 'none', laser: 'none', magazine: 'standard', stock: 'standard' },
  },

  // ======================== AMETRALLADORAS LIGERAS (LMG) ========================
  {
    id: 'm249', name: 'M249', category: 'lmg', slot: 'primary', rarity: 'common', price: 8000,
    desc: 'Ametralladora de pelotón con caja de 100 cartuchos.',
    stats: { damage: 29, fireRate: 780, range: 64, accuracy: 66, recoil: 36, mobility: 60, reloadTime: 3.6, magSize: 100, reserve: 200, pellets: 1, adsTime: 0.34, headshotMult: 1.6, armorPen: 0.56 },
    blueprint: { shape: 'lmg', barrelLen: 0.50, magType: 'drum', stockType: 'full', carryHandle: false, bipod: true, colors: mkZones('#2f3339', '#202328', '#26292e', '#365532') },
    defaultAttachments: { optic: 'iron', muzzle: 'standard', barrel: 'standard', underbarrel: 'bipod', laser: 'none', magazine: 'standard', stock: 'standard' },
  },
  {
    id: 'hamr', name: 'HAMR', category: 'lmg', slot: 'primary', rarity: 'rare', price: 15000,
    desc: 'Ametralladora ligera de rápido arranque con tambor compacto.',
    stats: { damage: 30, fireRate: 720, range: 66, accuracy: 74, recoil: 29, mobility: 66, reloadTime: 2.9, magSize: 75, reserve: 150, pellets: 1, adsTime: 0.29, headshotMult: 1.62, armorPen: 0.58 },
    blueprint: { shape: 'lmg', barrelLen: 0.48, magType: 'drum', stockType: 'heavy', carryHandle: false, bipod: false, colors: mkZones('#b8dce8', '#6a8b96', '#91b4c0', '#80a6b3') },
    defaultAttachments: { optic: 'reflex', muzzle: 'standard', barrel: 'standard', underbarrel: 'none', laser: 'none', magazine: 'standard', stock: 'standard' },
  },
  {
    id: 'mg36', name: 'MG 36', category: 'lmg', slot: 'primary', rarity: 'rare', price: 10000,
    desc: 'Versión de apoyo del G36 con doble tambor y asa integrada.',
    stats: { damage: 28, fireRate: 750, range: 64, accuracy: 75, recoil: 28, mobility: 68, reloadTime: 2.75, magSize: 80, reserve: 160, pellets: 1, adsTime: 0.27, headshotMult: 1.6, armorPen: 0.52 },
    blueprint: { shape: 'lmg', barrelLen: 0.50, magType: 'drum', stockType: 'skeleton', carryHandle: true, bipod: false, colors: mkZones('#2c3036', '#1f2226', '#25282d', '#1c1f23') },
    defaultAttachments: { optic: 'iron', muzzle: 'standard', barrel: 'standard', underbarrel: 'none', laser: 'none', magazine: 'standard', stock: 'standard' },
  },
  {
    id: 'rpk16', name: 'RPK-16', category: 'lmg', slot: 'primary', rarity: 'epic', price: 27000,
    desc: 'LMG rusa basada en AK con gran movilidad y tambor de 95 balas.',
    stats: { damage: 34, fireRate: 680, range: 68, accuracy: 73, recoil: 32, mobility: 67, reloadTime: 2.85, magSize: 95, reserve: 190, pellets: 1, adsTime: 0.28, headshotMult: 1.68, armorPen: 0.62 },
    blueprint: { shape: 'lmg', barrelLen: 0.52, magType: 'drum', stockType: 'adjustable', carryHandle: false, bipod: false, colors: mkZones('#d7dce2', '#b9c0c8', '#c8ced6', '#eef2f6') },
    defaultAttachments: { optic: 'iron', muzzle: 'standard', barrel: 'standard', underbarrel: 'none', laser: 'none', magazine: 'standard', stock: 'standard' },
  },

  // ======================== PISTOLAS / SECUNDARIAS ========================
  {
    id: 'm1911', name: 'M1911', category: 'pistol', slot: 'secondary', rarity: 'common', price: 0,
    desc: 'Clásica pistola semiautomática .45 ACP con cachas de madera.',
    stats: { damage: 34, fireRate: 360, semi: true, range: 32, accuracy: 76, recoil: 26, mobility: 98, reloadTime: 1.35, magSize: 8, reserve: 48, pellets: 1, adsTime: 0.12, headshotMult: 1.8, armorPen: 0.35 },
    blueprint: { shape: 'pistol', barrelLen: 0.18, magType: 'stick', stockType: 'none', carryHandle: false, bipod: false, colors: mkZones('#383c42', '#26292e', '#6f482b', '#232528') },
    defaultAttachments: { optic: 'iron', muzzle: 'standard', barrel: 'standard', underbarrel: 'none', laser: 'none', magazine: 'standard', stock: 'standard' },
  },
  {
    id: 'p320', name: 'P320', category: 'pistol', slot: 'secondary', rarity: 'epic', price: 15000,
    desc: 'Pistola modular coyote tan de alta capacidad y respuesta rápida.',
    stats: { damage: 28, fireRate: 440, semi: true, range: 34, accuracy: 82, recoil: 20, mobility: 99, reloadTime: 1.3, magSize: 17, reserve: 85, pellets: 1, adsTime: 0.11, headshotMult: 1.78, armorPen: 0.36 },
    blueprint: { shape: 'pistol', barrelLen: 0.17, magType: 'stick', stockType: 'none', carryHandle: false, bipod: false, colors: mkZones('#bfa27a', '#9c835e', '#a98d64', '#26292e') },
    defaultAttachments: { optic: 'iron', muzzle: 'standard', barrel: 'standard', underbarrel: 'none', laser: 'none', magazine: 'standard', stock: 'standard' },
  },
  {
    id: 'deagle', name: 'Deagle', category: 'pistol', slot: 'secondary', rarity: 'epic', price: 25000,
    desc: 'Cañón de mano cromado calibre .50 AE: letal a la cabeza.',
    stats: { damage: 62, fireRate: 220, semi: true, range: 48, accuracy: 80, recoil: 54, mobility: 92, reloadTime: 1.6, magSize: 7, reserve: 42, pellets: 1, adsTime: 0.15, headshotMult: 2.0, armorPen: 0.72 },
    blueprint: { shape: 'pistol', barrelLen: 0.22, magType: 'stick', stockType: 'none', carryHandle: false, bipod: false, colors: mkZones('#c9cfd6', '#aeb5bd', '#2b2e33', '#23262b') },
    defaultAttachments: { optic: 'iron', muzzle: 'standard', barrel: 'standard', underbarrel: 'none', laser: 'none', magazine: 'standard', stock: 'standard' },
  },
  {
    id: 'g18', name: 'G18', category: 'pistol', slot: 'secondary', rarity: 'legendary', price: 30000,
    desc: 'Pistola totalmente automática con cargador extendido.',
    stats: { damage: 19, fireRate: 1050, range: 26, accuracy: 60, recoil: 32, mobility: 98, reloadTime: 1.4, magSize: 33, reserve: 132, pellets: 1, adsTime: 0.12, headshotMult: 1.5, armorPen: 0.26 },
    blueprint: { shape: 'pistol', barrelLen: 0.17, magType: 'stick', stockType: 'none', carryHandle: false, bipod: false, colors: mkZones('#2c3035', '#202328', '#25282c', '#1e2125') },
    defaultAttachments: { optic: 'iron', muzzle: 'standard', barrel: 'standard', underbarrel: 'none', laser: 'none', magazine: 'extended', stock: 'standard' },
  },
  // Pistolas adicionales
  {
    id: 'usp_s', name: 'USP-S', category: 'pistol', slot: 'secondary', rarity: 'rare', price: 8000,
    desc: 'Clásica pistola táctica silenciada de precisión quirúrgica.',
    stats: { damage: 32, fireRate: 380, semi: true, range: 40, accuracy: 88, recoil: 18, mobility: 99, reloadTime: 1.3, magSize: 12, reserve: 60, pellets: 1, adsTime: 0.11, headshotMult: 2.1, armorPen: 0.38 },
    blueprint: { shape: 'pistol', barrelLen: 0.18, magType: 'stick', stockType: 'none', carryHandle: false, bipod: false, colors: mkZones('#3a3f46', '#212428', '#292d33', '#22252a') },
    defaultAttachments: { optic: 'iron', muzzle: 'tactical_silencer', barrel: 'standard', underbarrel: 'none', laser: 'none', magazine: 'standard', stock: 'standard' },
  },
  {
    id: 'fiveseven', name: 'Five-seveN', category: 'pistol', slot: 'secondary', rarity: 'rare', price: 11000,
    desc: 'Cargador de 20 rondas y munición perforante de blindaje.',
    stats: { damage: 27, fireRate: 460, semi: true, range: 42, accuracy: 85, recoil: 18, mobility: 99, reloadTime: 1.35, magSize: 20, reserve: 100, pellets: 1, adsTime: 0.11, headshotMult: 1.9, armorPen: 0.64 },
    blueprint: { shape: 'pistol', barrelLen: 0.19, magType: 'stick', stockType: 'none', carryHandle: false, bipod: false, colors: mkZones('#2f343b', '#22262b', '#4d5258', '#212428') },
    defaultAttachments: { optic: 'iron', muzzle: 'standard', barrel: 'standard', underbarrel: 'none', laser: 'none', magazine: 'standard', stock: 'standard' },
  },
  {
    id: 'python357', name: 'Python .357', category: 'pistol', slot: 'secondary', rarity: 'epic', price: 19000,
    desc: 'Revólver de tambor pesado de 6 disparos con alto poder.',
    stats: { damage: 58, fireRate: 200, semi: true, range: 46, accuracy: 84, recoil: 48, mobility: 94, reloadTime: 2.0, magSize: 6, reserve: 36, pellets: 1, adsTime: 0.14, headshotMult: 2.05, armorPen: 0.68 },
    blueprint: { shape: 'revolver', barrelLen: 0.22, magType: 'cylinder', stockType: 'none', carryHandle: false, bipod: false, colors: mkZones('#bfc7d1', '#9ba4af', '#6b4226', '#8d96a2') },
    defaultAttachments: { optic: 'iron', muzzle: 'standard', barrel: 'standard', underbarrel: 'none', laser: 'none', magazine: 'standard', stock: 'standard' },
  },
  {
    id: 'shorty12', name: 'Shorty-12', category: 'pistol', slot: 'secondary', rarity: 'epic', price: 17500,
    desc: 'Escopeta recortada de bolsillo ideal como respaldo letal.',
    stats: { damage: 17, fireRate: 180, semi: true, range: 11, accuracy: 30, recoil: 62, mobility: 97, reloadTime: 1.85, magSize: 2, reserve: 20, pellets: 8, adsTime: 0.13, headshotMult: 1.3, armorPen: 0.2 },
    blueprint: { shape: 'double_barrel', barrelLen: 0.24, magType: 'none', stockType: 'none', carryHandle: false, bipod: false, colors: mkZones('#30343a', '#212428', '#7d4c2a', '#222529') },
    defaultAttachments: { optic: 'iron', muzzle: 'standard', barrel: 'standard', underbarrel: 'none', laser: 'none', magazine: 'standard', stock: 'standard' },
  },
];

// 6 Armas cuerpo a cuerpo / terciarias
export const MELEE_CATALOG = [
  {
    id: 'kabar', name: 'KA-BAR', slot: 'melee', rarity: 'common', price: 0,
    desc: 'Cuchillo de combate clásico de acero inoxidable.',
    stats: { damage: 65, heavyDamage: 120, range: 3.1, swingRate: 0.42, mobility: 108 },
    blueprint: { shape: 'knife', colors: mkZones('#8e969e', '#6f777f', '#282c31', '#383d44') },
  },
  {
    id: 'karambit', name: 'Karambit', slot: 'melee', rarity: 'epic', price: 12000,
    desc: 'Hoja curva táctica de cortes veloces y gran agilidad.',
    stats: { damage: 60, heavyDamage: 115, range: 2.9, swingRate: 0.34, mobility: 114 },
    blueprint: { shape: 'karambit', colors: mkZones('#3b82f6', '#1e3a8a', '#1f2329', '#eab308') },
  },
  {
    id: 'balisong', name: 'Mariposa', slot: 'melee', rarity: 'epic', price: 14000,
    desc: 'Navaja balisong ágil con doble empuñadura ventilada.',
    stats: { damage: 58, heavyDamage: 110, range: 2.9, swingRate: 0.32, mobility: 115 },
    blueprint: { shape: 'knife', colors: mkZones('#c0c7d1', '#8b94a0', '#1f2937', '#ef4444') },
  },
  {
    id: 'katana', name: 'Katana', slot: 'melee', rarity: 'legendary', price: 28000,
    desc: 'Hoja larga japonesa con el mayor alcance cuerpo a cuerpo.',
    stats: { damage: 85, heavyDamage: 145, range: 4.1, swingRate: 0.56, mobility: 106 },
    blueprint: { shape: 'katana', colors: mkZones('#e2e8f0', '#cbd5e1', '#18181b', '#b91c1c') },
  },
  {
    id: 'tomahawk', name: 'Tomahawk', slot: 'melee', rarity: 'rare', price: 9000,
    desc: 'Hacha táctica compacta capaz de partir armadura ligera.',
    stats: { damage: 82, heavyDamage: 150, range: 3.3, swingRate: 0.54, mobility: 107 },
    blueprint: { shape: 'axe', colors: mkZones('#4b5563', '#27272a', '#292524', '#d97706') },
  },
  {
    id: 'baton', name: 'Bastón Táctico', slot: 'melee', rarity: 'rare', price: 6000,
    desc: 'Porra extensible de electrochoque rápido.',
    stats: { damage: 55, heavyDamage: 95, range: 3.5, swingRate: 0.38, mobility: 112 },
    blueprint: { shape: 'baton', colors: mkZones('#272b30', '#181b1f', '#3b82f6', '#0ea5e9') },
  },
];

// 8 Equipamientos adicionales (4 letales + 4 tácticos)
export const EQUIPMENT_CATALOG = [
  // Letales
  {
    id: 'f1_frag', name: 'F1 Granada', type: 'lethal', rarity: 'common', price: 0, count: 2,
    desc: 'Granada de fragmentación clásica con gran radio explosivo.',
    damage: 135, radius: 9.5, fuse: 1.9, color: '#4c5b3e',
  },
  {
    id: 'molotov', name: 'Incendiaria', type: 'lethal', rarity: 'rare', price: 0, count: 2,
    desc: 'Molotov / Cóctel incendiario que quema una zona durante 6s.',
    damage: 24, radius: 6.0, duration: 6.0, fuse: 0.1, color: '#ea580c',
  },
  {
    id: 'semtex', name: 'Semtex / C4', type: 'lethal', rarity: 'epic', price: 0, count: 2,
    desc: 'Carga adhesiva de alta potencia que se pega a muros y enemigos.',
    damage: 155, radius: 8.0, fuse: 1.7, color: '#f59e0b',
  },
  {
    id: 'throwing_knife', name: 'Cuchillo Arrojadizo', type: 'lethal', rarity: 'rare', price: 0, count: 2,
    desc: 'Eliminación silenciosa instantánea al impacto directo.',
    damage: 160, radius: 1.1, fuse: 0.0, color: '#94a3b8',
  },
  // Tácticos
  {
    id: 'flashbang', name: 'Flashbang', type: 'tactical', rarity: 'common', price: 0, count: 2,
    desc: 'Ciega y ensordece enemigos en línea de visión durante 3.2s.',
    damage: 5, radius: 15.0, fuse: 1.35, color: '#e2e8f0',
  },
  {
    id: 'smoke', name: 'Granada de Humo', type: 'tactical', rarity: 'common', price: 0, count: 2,
    desc: 'Nube densa 3D que bloquea la visión de bots (la térmica ve a través).',
    damage: 0, radius: 7.5, duration: 9.0, fuse: 1.2, color: '#9ca3af',
  },
  {
    id: 'stun', name: 'Aturdidora', type: 'tactical', rarity: 'rare', price: 0, count: 2,
    desc: 'Ralentiza movimiento y puntería de enemigos cercanos.',
    damage: 12, radius: 10.0, fuse: 1.2, color: '#38bdf8',
  },
  {
    id: 'stim', name: 'Jeringa Stim', type: 'tactical', rarity: 'epic', price: 0, count: 2,
    desc: 'Cura instantáneamente +65 de salud y activa sprint táctico.',
    heal: 65, boostDuration: 4.0, color: '#22c55e',
  },
];

// 3 Rachas de bajas inspiradas en pasted.png
export const KILLSTREAK_CATALOG = [
  { id: 'uav', name: 'Radar Personal', kills: 3, key: '5', duration: 18, icon: 'radar', desc: 'Revela la posición de todos los enemigos en el minimapa.' },
  { id: 'mortar_drone', name: 'Dron de Mortero', kills: 5, key: '6', duration: 4, icon: 'drone', desc: 'Bombardea con 5 proyectiles de mortero la zona enemiga más densa.' },
  { id: 'ac130', name: 'AC-130', kills: 8, key: '7', duration: 7, icon: 'plane', desc: 'Ráfaga aérea de artillería pesada sobre todo el campo enemigo.' },
];

export const WEAPON_BY_ID = Object.fromEntries(WEAPON_CATALOG.map((w) => [w.id, w]));
export const MELEE_BY_ID = Object.fromEntries(MELEE_CATALOG.map((m) => [m.id, m]));
export const EQUIPMENT_BY_ID = Object.fromEntries(EQUIPMENT_CATALOG.map((e) => [e.id, e]));
export const KILLSTREAK_BY_ID = Object.fromEntries(KILLSTREAK_CATALOG.map((k) => [k.id, k]));

export const WEAPON_ID_ALIASES = {
  five_seven: 'fiveseven',
  m14_ebr: 'mk14_ebr',
  vector45: 'vector',
};

export function resolveWeaponId(id) {
  if (!id || typeof id !== 'string') return id;
  return WEAPON_ID_ALIASES[id] || id;
}

export function getAllWeaponIds() {
  return WEAPON_CATALOG.map((w) => w.id);
}

export function getWeaponDef(id) {
  const canon = resolveWeaponId(id);
  return WEAPON_BY_ID[canon] || MELEE_BY_ID[canon] || null;
}

export function getPrimaryWeapons() {
  return WEAPON_CATALOG.filter((w) => w.slot === 'primary');
}

export function getSecondaryWeapons() {
  return WEAPON_CATALOG.filter((w) => w.slot === 'secondary');
}
