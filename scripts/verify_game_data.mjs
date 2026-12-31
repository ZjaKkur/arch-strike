// Verificación matemática, de hardwareProbe y de assets GLB/manifiesto de Arch Strike 2.0 (Node ESM)
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { WEAPON_CATALOG, MELEE_CATALOG, EQUIPMENT_CATALOG, KILLSTREAK_CATALOG, getWeaponDef } from '../src/weapons/weaponCatalog.js';
import {
  ATTACHMENT_SLOTS, ATTACHMENTS, CAMO_CATALOG, FINISH_CATALOG,
  PERK_CATALOG, getPerksForWeapon, computeWeaponStats, createDefaultCustomConfig,
} from '../src/weapons/attachmentCatalog.js';
import { MAP_CATALOG } from '../src/maps/mapCatalog.js';
import { buildMap } from '../src/maps/mapBuilder.js';
import { classifyHardwareCapabilities } from '../src/engine/hardwareProbe.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(__dirname, '..');

// 1) All 33 reference Combat Arena weapons + 12 extras (incl. SKS)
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
assert.ok(weaponIds.has('sks'), 'Falta rifle DMR SKS añadido en Etapa 5');
assert.equal(getWeaponDef('five_seven')?.id, 'fiveseven', 'Alias five_seven debe resolver a fiveseven');
assert.equal(getWeaponDef('m14_ebr')?.id, 'mk14_ebr', 'Alias m14_ebr debe resolver a mk14_ebr');
assert.equal(getWeaponDef('vector45')?.id, 'vector', 'Alias vector45 debe resolver a vector');
assert.equal(WEAPON_CATALOG.length, 45, `Esperaba 45 armas de fuego, encontré ${WEAPON_CATALOG.length}`);
assert.equal(WEAPON_CATALOG.filter((w) => w.slot === 'primary').length, 37, 'Se esperan 37 primarias');
assert.equal(WEAPON_CATALOG.filter((w) => w.slot === 'secondary').length, 8, 'Se esperan 8 secundarias');
assert.equal(MELEE_CATALOG.length, 6, 'Deben existir 6 armas cuerpo a cuerpo');
assert.equal(EQUIPMENT_CATALOG.length, 8, 'Deben existir 8 equipamientos');
assert.equal(KILLSTREAK_CATALOG.length, 3, 'Deben existir 3 rachas');
assert.ok(CAMO_CATALOG.length >= 14, 'Deben existir >= 14 camuflajes');
assert.ok(FINISH_CATALOG.length >= 7, 'Deben existir >= 7 acabados');
assert.ok(PERK_CATALOG.length >= 8, 'Deben existir >= 8 entradas en PERK_CATALOG');

// 2) computeWeaponStats across every weapon and every valid attachment + perks + integrated_silencer rule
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
  // Stage 5 perks checks
  const g18 = WEAPON_CATALOG.find((w) => w.id === 'g18');
  const g18Base = computeWeaponStats(g18, createDefaultCustomConfig(g18));
  const g18AkCfg = createDefaultCustomConfig(g18);
  g18AkCfg.perk = 'akimbo';
  const g18Ak = computeWeaponStats(g18, g18AkCfg);
  assert.equal(g18Ak.isAkimbo, true, 'G18 debe soportar Akimbo');
  assert.equal(g18Ak.canAds, false, 'Akimbo debe deshabilitar ADS');
  assert.equal(g18Ak.magSize, g18Base.magSize * 2, 'Akimbo debe duplicar capacidad de cargador');
  const sks = WEAPON_CATALOG.find((w) => w.id === 'sks');
  const sksSfCfg = createDefaultCustomConfig(sks);
  sksSfCfg.perk = 'select_fire';
  const sksSf = computeWeaponStats(sks, sksSfCfg);
  assert.equal(sksSf.hasSelectFire, true, 'SKS debe soportar select_fire');
  assert.equal(sksSf.availableFireModes.length, 3, 'select_fire debe ofrecer 3 modos');
  const sohCfg = createDefaultCustomConfig(m4);
  sohCfg.perk = 'sleight_of_hand';
  const m4Base = computeWeaponStats(m4, createDefaultCustomConfig(m4));
  const m4Soh = computeWeaponStats(m4, sohCfg);
  assert.ok(m4Soh.reloadTime < m4Base.reloadTime * 0.80, 'Prestidigitación debe reducir recarga ~25%');
  const faCfg = createDefaultCustomConfig(m4);
  faCfg.perk = 'full_ammo';
  assert.ok(computeWeaponStats(m4, faCfg).reserve > m4Base.reserve * 1.5, 'Munición completa debe subir reserva');
  const kabar = MELEE_CATALOG.find((w) => w.id === 'kabar');
  assert.ok(getPerksForWeapon(kabar).some((p) => p.id === 'light_blade'), 'Melee debe incluir light_blade');
  assert.ok(!getPerksForWeapon(m4).some((p) => p.id === 'akimbo'), 'M4A1 no debe permitir Akimbo');
  assert.ok(getPerksForWeapon(WEAPON_CATALOG.find((w) => w.id === 'mac10')).some((p) => p.id === 'akimbo'), 'MAC-10 debe permitir Akimbo');
  console.log('PERKS OK: akimbo, select_fire, sleight_of_hand, full_ammo, light_blade verified');
}

// 3) Unit tests for classifyHardwareCapabilities (WebKit2GTK Linux Apple GPU masking fix)
{
  const t420Webkit = classifyHardwareCapabilities({
    webglVersion: 2,
    maxTextureSize: 8192,
    maxVertexUniformVectors: 1024,
    unmaskedRenderer: 'Apple GPU',
    navStr: 'Linux x86_64 Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/605.1.15',
  });
  assert.equal(t420Webkit.isLinux, true);
  assert.equal(t420Webkit.isWebKitMaskedGpu, true);
  assert.equal(t420Webkit.recommendedPreset, 'performance', 'WebKit2GTK Linux con "Apple GPU" debe recomendar performance');

  const realMac = classifyHardwareCapabilities({
    webglVersion: 2,
    maxTextureSize: 16384,
    unmaskedRenderer: 'Apple GPU',
    navStr: 'MacIntel Mozilla/5.0 (Macintosh; Intel Mac OS X 14_0) AppleWebKit/605.1.15',
  });
  assert.equal(realMac.isWebKitMaskedGpu, false, 'macOS real no debe marcarse como GPU enmascarada Linux');
  assert.equal(realMac.recommendedPreset, 'balanced');

  const p50 = classifyHardwareCapabilities({
    webglVersion: 2,
    maxTextureSize: 16384,
    unmaskedRenderer: 'ANGLE (NVIDIA, NVIDIA Quadro M2000M Direct3D11 vs_5_0 ps_5_0)',
    navStr: 'Win32 Windows NT 10.0',
  });
  assert.equal(p50.isDiscreteGpu, true);
  assert.equal(p50.recommendedPreset, 'high');

  const t420Native = classifyHardwareCapabilities({
    webglVersion: 2,
    maxTextureSize: 8192,
    unmaskedRenderer: 'Mesa Intel(R) HD Graphics 3000 (SNB GT2)',
    navStr: 'Linux x86_64',
  });
  assert.equal(t420Native.isLegacyGpu, true);
  assert.equal(t420Native.recommendedPreset, 'performance');

  console.log('HW PROBE OK: WebKit2GTK Linux masked Apple GPU -> performance, macOS -> balanced, P50 Quadro -> high, T420 HD3000 -> performance');
}

// 4) All 6 maps build, spawns not inside walls, waypoints connected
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

  const EXACT_INVARIANTS = {
    dust_arena: [33, 4, 22],
    nuketown_2099: [46, 2, 15],
    shipment_yard: [25, 0, 16],
    rust_foundry: [25, 2, 13],
    mirage_kasbah: [33, 5, 17],
    blackout_island: [38, 6, 21],
  };
  if (EXACT_INVARIANTS[mp.id]) {
    const [expC, expR, expW] = EXACT_INVARIANTS[mp.id];
    assert.equal(built.colliders.length, expC, `${mp.id} debe conservar exactamente ${expC} colisionadores`);
    assert.equal(built.ramps.length, expR, `${mp.id} debe conservar exactamente ${expR} rampas`);
    assert.equal(built.waypoints.length, expW, `${mp.id} debe conservar exactamente ${expW} waypoints`);
  }
  assert.ok(Array.isArray(built.supplyStations) && built.supplyStations.length >= 2, `${mp.id} debe tener >= 2 estaciones de suministros`);
  for (const sup of built.supplyStations) {
    assert.ok(!pointInsideWall(built, sup.x, sup.y || 0, sup.z), `Estación de suministros dentro de muro en ${mp.id}: ${sup.id}`);
  }
  if (mp.id === 'shipment_yard') {
    assert.equal(built.explosiveBarrels.length, 6, 'shipment_yard debe tener 6 barriles rojos explosivos');
  }
  if (mp.id === 'blackout_island') {
    assert.ok(Array.isArray(built.animatedObjects) && built.animatedObjects.length >= 1, 'blackout_island debe exponer animatedObjects (radar)');
  }
  // Stage 4 map geometry walkability checks
  if (mp.id === 'nuketown_2099') {
    assert.ok(pointInsideWall(built, -5.6, 0.5, 24.2) && pointInsideWall(built, 5.6, 0.5, -24.2), 'Nuketown debe tener muros traseros en planta baja');
    assert.ok(!pointInsideWall(built, 10.6, 4.3, 24.0) && !pointInsideWall(built, 10.6, 4.3, -24.0), 'Nuketown landing superior debe ser transitable');
    const backWallDeck = built.colliders.some((c) => c.minY <= 3.9 && c.maxY >= 4.1 && c.minX <= 10.6 && c.maxX >= 10.6 && c.minZ <= 24.0 && c.maxZ >= 24.0);
    assert.ok(backWallDeck, 'Nuketown debe tener plataforma/landing conectada a la rampa +Z');
  }
  if (mp.id === 'rust_foundry') {
    const r1 = built.ramps[0];
    const r2 = built.ramps[1];
    assert.ok(r1 && r2, 'Rust Foundry debe tener 2 rampas');
    assert.ok(!pointInsideWall(built, 0, 0.5, 14), 'Rust Foundry no debe bloquear rampa 1 con crate en (0,0,14)');
    const swLanding = built.colliders.some((c) => Math.abs(c.maxY - 4.4) < 0.05 && c.minX <= -8.1 && c.maxX >= -8.1 && c.minZ <= 3.8 && c.maxZ >= 3.8);
    const nwWalkway = built.colliders.some((c) => Math.abs(c.maxY - 8.6) < 0.05 && c.minX <= -5.2 && c.maxX >= -5.2 && c.minZ <= -6.5 && c.maxZ >= -6.5);
    assert.ok(swLanding && nwWalkway, 'Rust Foundry debe conectar landing nivel 2 y pasarela nivel 3');
    assert.ok(!pointInsideWall(built, -2.5, 8.7, -4.4), 'Rust Foundry debe tener paso abierto al nivel 3 desde la pasarela NW');
  }
  if (mp.id === 'mirage_kasbah') {
    assert.ok(!pointInsideWall(built, 0, 0.5, 0), 'Mirage Kasbah casa central planta baja debe ser transitable por arco');
    assert.ok(!pointInsideWall(built, -4.5, 3.5, 0) && !pointInsideWall(built, 4.5, 3.5, 0), 'Mirage Kasbah 2do piso debe ser abierto E-O entre rampas');
    assert.ok(!pointInsideWall(built, -28, 2.5, -10.8), 'Mirage Kasbah entrada B Apartments debe estar despejada');
  }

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
  const visited = new Set([0]);
  const q = [0];
  while (q.length) {
    const cur = q.shift();
    for (const ni of built.waypoints[cur].neighbors) {
      if (!visited.has(ni)) { visited.add(ni); q.push(ni); }
    }
  }
  assert.equal(visited.size, built.waypoints.length, `Waypoints desconectados en ${mp.id}`);
  console.log(`MAP OK ${mp.id}: colliders=${built.colliders.length} ramps=${built.ramps.length} waypoints=${built.waypoints.length} supplies=${built.supplyStations.length} connected=${visited.size}/${built.waypoints.length}`);
}

// 5) Validate ASSETS_MANIFEST.json and parse every GLB via GLTFLoader.parseAsync
const manifestPath = path.join(REPO_ROOT, 'assets', 'ASSETS_MANIFEST.json');
assert.ok(fs.existsSync(manifestPath), 'Falta assets/ASSETS_MANIFEST.json');
const manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf-8'));
assert.equal(manifest.version, '2.0-stage5', `Versión de manifiesto esperada 2.0-stage5, encontré ${manifest.version}`);
assert.equal(manifest.assets.length, 103, `Se esperan 103 assets GLB en Stage 4, encontré ${manifest.assets?.length}`);
assert.ok(manifest.totalSizeMB <= 8.0, `Peso total GLB supera 8 MB: ${manifest.totalSizeMB} MB`);

const gltfLoader = new GLTFLoader();
let totalDiskBytes = 0;
let propsDiskBytes = 0;
let zombiesDiskBytes = 0;
const zombieIdsFound = new Set();
const catBytes = {};

for (const entry of manifest.assets) {
  const fullPath = path.join(REPO_ROOT, 'public', entry.path);
  assert.ok(fs.existsSync(fullPath), `Falta GLB en disco: ${fullPath}`);
  const buf = fs.readFileSync(fullPath);
  totalDiskBytes += buf.byteLength;
  catBytes[entry.category] = (catBytes[entry.category] || 0) + buf.byteLength;
  if (entry.category === 'prop_dust_arena') propsDiskBytes += buf.byteLength;
  if (entry.id.startsWith('zombie_')) {
    zombiesDiskBytes += buf.byteLength;
    zombieIdsFound.add(entry.id);
  }

  const sizeKB = buf.byteLength / 1024;
  if (entry.budgetMaxKB) {
    assert.ok(sizeKB <= entry.budgetMaxKB, `${entry.id} excede tamaño: ${sizeKB.toFixed(1)}KB > ${entry.budgetMaxKB}KB`);
  }

  const ab = buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength);
  const gltf = await gltfLoader.parseAsync(ab, '');
  let boneCount = 0;
  let totalTris = 0;
  const skinnedLodTris = {};
  const zombieLodTris = {};
  gltf.scene.traverse((o) => {
    if (o.isBone) boneCount += 1;
    if (o.isMesh && o.geometry) {
      const t = Math.round(o.geometry.index ? o.geometry.index.count / 3 : (o.geometry.attributes.position?.count || 0) / 3);
      totalTris += t;
      if (o.isSkinnedMesh && o.name.startsWith('Soldier_LOD')) {
        skinnedLodTris[o.name] = t;
      }
      if (o.isSkinnedMesh && o.name.startsWith('Zombie_LOD')) {
        zombieLodTris[o.name] = t;
      }
    }
  });

  if (entry.id === 'prop_dust_canopy' || entry.id === 'prop_mirage_canopy') {
    const bb = new THREE.Box3().setFromObject(gltf.scene);
    assert.ok(bb.min.y <= 0.05 && bb.min.y >= -0.05, `${entry.id} debe tener postes anclados en y=0, min.y=${bb.min.y.toFixed(3)}`);
  }

  if (entry.id === 'soldier_base') {
    assert.ok(boneCount >= 22 && boneCount <= 32, `soldier_base huesos fuera de 22..32: ${boneCount}`);
    const clipNames = new Set((gltf.animations || []).map((a) => a.name));
    for (const req of ['idle', 'walk', 'run', 'aim_fire', 'hit', 'death']) {
      assert.ok(clipNames.has(req), `soldier_base carece del clip ${req}`);
    }
    assert.ok((skinnedLodTris.Soldier_LOD0 || 0) <= 4500 && skinnedLodTris.Soldier_LOD0 > 0, `LOD0 inválido: ${skinnedLodTris.Soldier_LOD0}`);
    assert.ok((skinnedLodTris.Soldier_LOD1 || 0) <= 1800 && skinnedLodTris.Soldier_LOD1 > 0, `LOD1 inválido: ${skinnedLodTris.Soldier_LOD1}`);
    assert.ok((skinnedLodTris.Soldier_LOD2 || 0) <= 800 && skinnedLodTris.Soldier_LOD2 > 0, `LOD2 inválido: ${skinnedLodTris.Soldier_LOD2}`);
    assert.ok(gltf.scene.getObjectByName('weapon_socket_R'), 'soldier_base sin weapon_socket_R');
    console.log(`GLB VALID soldier_base: bones=${boneCount} clips=${clipNames.size} LODs=${JSON.stringify(skinnedLodTris)} size=${sizeKB.toFixed(1)}KB`);
  } else if (entry.id.startsWith('zombie_')) {
    assert.ok(boneCount >= 20 && boneCount <= 32, `${entry.id} huesos fuera de 20..32: ${boneCount}`);
    const clipNames = new Set((gltf.animations || []).map((a) => a.name));
    for (const req of ['idle', 'walk', 'run', 'attack', 'hit', 'death']) {
      assert.ok(clipNames.has(req), `${entry.id} carece del clip ${req}`);
    }
    for (const lodName of ['Zombie_LOD0', 'Zombie_LOD1', 'Zombie_LOD2']) {
      assert.ok((zombieLodTris[lodName] || 0) > 0, `${entry.id} carece de SkinnedMesh ${lodName}`);
    }
    console.log(`GLB VALID ${entry.id}: bones=${boneCount} clips=${clipNames.size} LODs=${JSON.stringify(zombieLodTris)} size=${sizeKB.toFixed(1)}KB`);
  } else if (entry.id === 'fp_arms') {
    assert.ok(boneCount >= 20 && boneCount <= 26, `fp_arms huesos fuera de 20..26: ${boneCount}`);
    assert.ok(totalTris <= 2800 && totalTris > 0, `fp_arms tris fuera de presupuesto: ${totalTris}`);
    for (const bn of ['upperarm_L', 'forearm_L', 'hand_L', 'upperarm_R', 'forearm_R', 'hand_R']) {
      assert.ok(gltf.scene.getObjectByName(bn), `fp_arms sin hueso ${bn}`);
    }
  } else if (entry.category === 'weapon') {
    assert.ok(totalTris <= entry.budgetMaxTris, `${entry.id} tris=${totalTris} > ${entry.budgetMaxTris}`);
    for (const sock of ['socket_optic', 'socket_muzzle', 'socket_underbarrel', 'socket_laser', 'socket_mag', 'socket_stock', 'socket_charm', 'grip_left', 'grip_right', 'eye_point', 'muzzle_point', 'eject_point']) {
      assert.ok(gltf.scene.getObjectByName(sock), `${entry.id} sin socket ${sock}`);
    }
  } else if (entry.category === 'melee') {
    assert.ok(totalTris <= entry.budgetMaxTris, `${entry.id} tris=${totalTris} > ${entry.budgetMaxTris}`);
    for (const sock of ['grip_right', 'grip_left', 'socket_charm', 'eye_point']) {
      assert.ok(gltf.scene.getObjectByName(sock), `${entry.id} sin socket ${sock}`);
    }
  } else if (entry.budgetMaxTris) {
    assert.ok(totalTris <= entry.budgetMaxTris, `${entry.id} tris=${totalTris} > ${entry.budgetMaxTris}`);
  }
}

for (const reqZ of ['zombie_walker', 'zombie_runner', 'zombie_brute', 'zombie_explosive', 'zombie_boss']) {
  assert.ok(zombieIdsFound.has(reqZ), `Falta GLB de zombie requerido: ${reqZ}`);
}
assert.ok(zombiesDiskBytes / (1024 * 1024) <= 1.5, `5 zombies GLB exceden 1.5 MB: ${(zombiesDiskBytes / 1048576).toFixed(3)} MB`);

const weaponAttBytes = (catBytes.weapon || 0) + (catBytes.attachment || 0) + (catBytes.melee || 0);
assert.ok(weaponAttBytes / (1024 * 1024) <= 5.0, `Armas+aditamentos+melee exceden 5.0 MB: ${(weaponAttBytes / 1048576).toFixed(2)} MB`);
assert.ok(propsDiskBytes / (1024 * 1024) <= 3.5, `Props Dust Arena exceden 3.5 MB: ${(propsDiskBytes / 1048576).toFixed(2)} MB`);
assert.ok(totalDiskBytes / (1024 * 1024) <= 8.0, `Assets totales exceden 8 MB: ${(totalDiskBytes / 1048576).toFixed(2)} MB`);

const catSummary = Object.entries(catBytes).map(([k, v]) => `${k}=${(v / 1024).toFixed(1)}KB`).join(', ');
console.log(`GLB CATEGORIES: ${catSummary}`);
console.log(`GLB MANIFEST OK: ${manifest.assets.length} files parsed, zombies=${(zombiesDiskBytes / 1024).toFixed(1)}KB (${(zombiesDiskBytes / 1048576).toFixed(3)}MB), total=${(totalDiskBytes / 1024).toFixed(1)}KB (${(totalDiskBytes / 1048576).toFixed(3)}MB), weapons+melee+att=${(weaponAttBytes / 1048576).toFixed(3)}MB, dustProps=${(propsDiskBytes / 1024).toFixed(1)}KB`);
console.log(`OK VERIFY_GAME_DATA: ${WEAPON_CATALOG.length} firearms (all 33 ref present), ${MELEE_CATALOG.length} melee, ${EQUIPMENT_CATALOG.length} equipment, ${KILLSTREAK_CATALOG.length} streaks, ${MAP_CATALOG.length} maps.`);
