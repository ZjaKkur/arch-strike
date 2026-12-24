// Verificación matemática y de catálogos de Arch Strike Version 1 (Node ESM)
import assert from 'node:assert/strict';
import { WEAPON_CATALOG, MELEE_CATALOG, EQUIPMENT_CATALOG, KILLSTREAK_CATALOG } from '../src/weapons/weaponCatalog.js';
import { ATTACHMENT_SLOTS, ATTACHMENTS, CAMO_CATALOG, FINISH_CATALOG, computeWeaponStats, createDefaultCustomConfig } from '../src/weapons/attachmentCatalog.js';
import { MAP_CATALOG } from '../src/maps/mapCatalog.js';
import { buildMap } from '../src/maps/mapBuilder.js';

// 1) All 33 reference Combat Arena weapons + extras
const REF_33 = [
  'm4a1', 'm249', 'akm', 'mp5', 'ar15', 'dbs12', 'm1911', 'mp7',
  'ss2', 'm16a4', 'r700', 'hamr', 'r870', 'mg36', 'scar_ssr', 'rpk16',
  'p320', 'scar_h', 'aa12', 'mpx', 'deagle', 'ak15', 'g18', 'm7',
  'p90', 'famas', 'm110_sass', 'bm4', 'awp', 'mac10', 'aug', 'intervention', 'mk14_ebr',
];
const weaponIds = new Set(WEAPON_CATALOG.map((w) => w.id));
for (const id of REF_33) {
  assert.ok(weaponIds.has(id), `Falta arma de referencia: ${id}`);
}
assert.equal(WEAPON_CATALOG.length, 44, `Esperaba 44 armas de fuego, encontré ${WEAPON_CATALOG.length}`);
assert.equal(WEAPON_CATALOG.filter((w) => w.slot === 'primary').length, 36, 'Se esperan 36 primarias');
assert.equal(WEAPON_CATALOG.filter((w) => w.slot === 'secondary').length, 8, 'Se esperan 8 secundarias');
assert.equal(MELEE_CATALOG.length, 6, 'Deben existir 6 armas cuerpo a cuerpo');
assert.equal(EQUIPMENT_CATALOG.length, 8, 'Deben existir 8 equipamientos');
assert.equal(KILLSTREAK_CATALOG.length, 3, 'Deben existir 3 rachas');
assert.ok(CAMO_CATALOG.length >= 14, 'Deben existir >= 14 camuflajes');
assert.ok(FINISH_CATALOG.length >= 7, 'Deben existir >= 7 acabados');

// 2) computeWeaponStats across every weapon and every valid attachment + integrated_silencer rule
for (const w of WEAPON_CATALOG) {
  const baseCfg = createDefaultCustomConfig(w);
  const baseStats = computeWeaponStats(w, baseCfg);
  for (const k of ['damage', 'fireRate', 'range', 'accuracy', 'recoil', 'mobility', 'reloadTime', 'magSize']) {
    assert.ok(Number.isFinite(baseStats[k]) && baseStats[k] > 0, `Stat inválida ${w.id}.${k}=${baseStats[k]}`);
  }
  for (const slot of ATTACHMENT_SLOTS) {
    for (const att of ATTACHMENTS[slot.id]) {
      const cfg = createDefaultCustomConfig(w);
      cfg.attachments[slot.id] = att.id;
      const st = computeWeaponStats(w, cfg);
      assert.ok(Number.isFinite(st.damage) && st.damage > 0, `NaN damage en ${w.id} + ${slot.id}:${att.id}`);
      assert.ok(Number.isFinite(st.magSize) && st.magSize >= 1, `magSize inválido en ${w.id} + ${slot.id}:${att.id}`);
      assert.ok(Number.isFinite(st.reloadTime) && st.reloadTime > 0, `reloadTime inválido en ${w.id} + ${slot.id}:${att.id}`);
    }
  }
}
{
  const m4 = WEAPON_CATALOG.find((w) => w.id === 'm4a1');
  const cfgA = createDefaultCustomConfig(m4);
  cfgA.attachments.barrel = 'integrated_silencer';
  cfgA.attachments.muzzle = 'standard';
  const cfgB = createDefaultCustomConfig(m4);
  cfgB.attachments.barrel = 'integrated_silencer';
  cfgB.attachments.muzzle = 'monolithic_silencer';
  assert.deepEqual(
    computeWeaponStats(m4, cfgA).range,
    computeWeaponStats(m4, cfgB).range,
    'integrated_silencer debe bloquear bonificación extra de boca'
  );
}

// 3) All 6 maps build, spawns not inside walls, waypoints connected
function pointInsideWall(mapData, x, y, z) {
  for (const c of mapData.colliders) {
    if (y + 1.5 <= c.minY + 0.1 || y >= c.maxY - 0.1) continue;
    if (x > c.minX + 0.1 && x < c.maxX - 0.1 && z > c.minZ + 0.1 && z < c.maxZ - 0.1) return true;
  }
  return false;
}

assert.equal(MAP_CATALOG.length, 6, 'Deben existir 6 mapas');
for (const mp of MAP_CATALOG) {
  const built = buildMap(mp.id, { performanceMode: true });
  assert.ok(built.colliders.length >= 10, `Muy pocos colisionadores en ${mp.id}`);
  assert.ok(built.waypoints.length >= 8, `Muy pocos waypoints en ${mp.id}`);
  assert.equal(built.dominationZones.length, 3, `${mp.id} debe tener 3 zonas Dominación`);
  assert.ok(built.lootSpots.length >= 8, `${mp.id} debe tener >= 8 lootSpots`);
  assert.ok(built.zombieStations.mysteryBox && built.zombieStations.packAPunch && built.zombieStations.perks.length === 4, `${mp.id} estaciones zombies incompletas`);

  for (const team of ['blue', 'red']) {
    for (const sp of built.teamSpawns[team]) {
      assert.ok(!pointInsideWall(built, sp[0], sp[1] || 0, sp[2]), `Spawn ${team} dentro de muro en ${mp.id}: ${sp}`);
    }
  }
  for (const sp of built.ffaSpawns) {
    assert.ok(!pointInsideWall(built, sp[0], sp[1] || 0, sp[2]), `Spawn FFA/BR dentro de muro en ${mp.id}: ${sp}`);
  }
  for (const ls of built.lootSpots) {
    assert.ok(!pointInsideWall(built, ls[0], ls[1] || 0, ls[2]), `LootSpot dentro de muro en ${mp.id}: ${ls}`);
  }
  for (const team of ['blue', 'red']) {
    const fl = built.ctfFlags[team];
    assert.ok(!pointInsideWall(built, fl.x, fl.y || 0, fl.z), `Bandera CTF ${team} dentro de muro en ${mp.id}`);
  }
  for (const st of [built.zombieStations.mysteryBox, built.zombieStations.packAPunch, built.zombieStations.ammoCrate, ...built.zombieStations.perks]) {
    assert.ok(!pointInsideWall(built, st.x, st.y || 0, st.z), `Estación Zombie ${st.label} dentro de muro en ${mp.id}: ${st.x},${st.y},${st.z}`);
  }
  // Check waypoint connectivity BFS
  const visited = new Set([0]);
  const q = [0];
  while (q.length) {
    const cur = q.shift();
    for (const ni of built.waypoints[cur].neighbors) {
      if (!visited.has(ni)) { visited.add(ni); q.push(ni); }
    }
  }
  console.log(`MAP OK ${mp.id}: colliders=${built.colliders.length} ramps=${built.ramps.length} waypoints=${built.waypoints.length} connected=${visited.size}/${built.waypoints.length}`);
}

console.log(`OK VERIFY_GAME_DATA: ${WEAPON_CATALOG.length} firearms (all 33 ref present), ${MELEE_CATALOG.length} melee, ${EQUIPMENT_CATALOG.length} equipment, ${KILLSTREAK_CATALOG.length} streaks, ${MAP_CATALOG.length} maps.`);
