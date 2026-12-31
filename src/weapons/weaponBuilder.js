// Constructor 3D modular de armas en Three.js (orientado hacia -Z, arriba +Y)
// Vertical Slice: chasis y aditamentos GLB por sockets para M4A1 y P320, con fallback procedural completo
// para las 42 armas restantes, 6 cuerpo a cuerpo y verificación headless en Node.
import * as THREE from 'three';
import { createDefaultCustomConfig } from './attachmentCatalog.js';
import { createWeaponMaterial } from './camoTextures.js';
import { assetManager } from '../assets/assetManager.js';

function addBox(parent, w, h, d, mat, x = 0, y = 0, z = 0, rx = 0, ry = 0, rz = 0) {
  const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat);
  m.position.set(x, y, z);
  if (rx || ry || rz) m.rotation.set(rx, ry, rz);
  parent.add(m);
  return m;
}

function addCyl(parent, rt, rb, len, segs, mat, x = 0, y = 0, z = 0, rx = Math.PI / 2, ry = 0, rz = 0) {
  const m = new THREE.Mesh(new THREE.CylinderGeometry(rt, rb, len, segs), mat);
  m.position.set(x, y, z);
  m.rotation.set(rx, ry, rz);
  parent.add(m);
  return m;
}

function stampRestPose(obj) {
  if (!obj) return null;
  obj.userData = obj.userData || {};
  obj.userData.restPos = obj.position.clone();
  obj.userData.restQuat = obj.quaternion.clone();
  return obj;
}

function toRootPoint(root, node, fallback) {
  if (!node) return fallback.clone();
  const wp = new THREE.Vector3();
  node.getWorldPosition(wp);
  return root.worldToLocal(wp);
}

function applyGunsmithSlots(root, mats, reticleColor = '#ef4444') {
  root.traverse((o) => {
    if (!o.isMesh) return;
    const matName = o.material?.name || '';
    const meshName = o.name || '';
    if (matName === 'reticle_mesh' || meshName === 'reticle_mesh') {
      o.material = new THREE.MeshBasicMaterial({ color: reticleColor || '#ef4444' });
      return;
    }
    if (matName === 'mat_lens' || matName === 'mat_flir_lens' || matName === 'mat_fl_lens') {
      o.material = o.material.clone();
      o.material.userData = { sharedAsset: false };
      return;
    }
    if (matName === 'mat_brass') {
      // Keep brass ammo belts / cartridge stacks in natural brass
      return;
    }
    if (matName === 'mat_receiver') {
      o.material = mats.receiver;
      o.userData.gunsmithSlot = 'receiver';
    } else if (matName === 'mat_barrel') {
      o.material = mats.barrel;
      o.userData.gunsmithSlot = 'barrel';
    } else if (matName === 'mat_stock') {
      o.material = mats.stock;
      o.userData.gunsmithSlot = 'stock';
    } else if (matName === 'mat_mag') {
      o.material = mats.mag;
      o.userData.gunsmithSlot = 'mag';
    } else if (matName === 'mat_darkmetal') {
      o.material = mats.darkMetal;
      o.userData.gunsmithSlot = 'darkMetal';
    } else if (meshName.includes('dark')) {
      o.material = mats.darkMetal;
      o.userData.gunsmithSlot = 'darkMetal';
    } else if (meshName.includes('receiver') || meshName.includes('frame') || meshName.includes('blade')) {
      o.material = mats.receiver;
      o.userData.gunsmithSlot = 'receiver';
    } else if (meshName.includes('barrel') || meshName === 'part_slide' || meshName.includes('edge')) {
      o.material = mats.barrel;
      o.userData.gunsmithSlot = 'barrel';
    } else if (meshName.includes('stock') || meshName.includes('grip') || meshName.includes('forend') || meshName.includes('pump')) {
      o.material = mats.stock;
      o.userData.gunsmithSlot = 'stock';
    } else if (meshName.includes('mag') || meshName === 'part_bolt' || meshName.includes('cylinder') || meshName.includes('guard')) {
      o.material = mats.mag;
      o.userData.gunsmithSlot = 'mag';
    }
  });
}

const WEAPON_FAMILY_BY_ID = {
  // AR / M4
  m4a1: { assetId: 'weapon_m4a1', family: 'ar', barrelAnchorZ: -0.14, defaultBarrelLen: 0.42 },
  ar15: { assetId: 'weapon_m4a1', family: 'ar', barrelAnchorZ: -0.14, defaultBarrelLen: 0.42 },
  m16a4: { assetId: 'weapon_m4a1', family: 'ar', barrelAnchorZ: -0.14, defaultBarrelLen: 0.42 },
  ss2: { assetId: 'weapon_m4a1', family: 'ar', barrelAnchorZ: -0.14, defaultBarrelLen: 0.42 },
  honey_badger: { assetId: 'weapon_m4a1', family: 'ar', barrelAnchorZ: -0.14, defaultBarrelLen: 0.42 },
  g36c: { assetId: 'weapon_m4a1', family: 'ar', barrelAnchorZ: -0.14, defaultBarrelLen: 0.42 },
  m7: { assetId: 'weapon_m4a1', family: 'ar', barrelAnchorZ: -0.14, defaultBarrelLen: 0.42 },
  // SCAR / Battle Rifle / DMR
  scar_h: { assetId: 'weapon_scar_dmr', family: 'scar', barrelAnchorZ: -0.27, defaultBarrelLen: 0.45 },
  scar_ssr: { assetId: 'weapon_scar_dmr', family: 'scar', barrelAnchorZ: -0.27, defaultBarrelLen: 0.45 },
  m110_sass: { assetId: 'weapon_scar_dmr', family: 'scar', barrelAnchorZ: -0.27, defaultBarrelLen: 0.45 },
  mk14_ebr: { assetId: 'weapon_scar_dmr', family: 'scar', barrelAnchorZ: -0.27, defaultBarrelLen: 0.45 },
  // AK / Eastern Assault
  akm: { assetId: 'weapon_ak', family: 'ak', barrelAnchorZ: -0.305, defaultBarrelLen: 0.44 },
  ak15: { assetId: 'weapon_ak', family: 'ak', barrelAnchorZ: -0.305, defaultBarrelLen: 0.44 },
  as_val: { assetId: 'weapon_ak', family: 'ak', barrelAnchorZ: -0.305, defaultBarrelLen: 0.44 },
  sks: { assetId: 'weapon_ak', family: 'ak', barrelAnchorZ: -0.305, defaultBarrelLen: 0.44 },
  // Bullpup / P90
  famas: { assetId: 'weapon_bullpup', family: 'bullpup', barrelAnchorZ: -0.18, defaultBarrelLen: 0.44 },
  aug: { assetId: 'weapon_bullpup', family: 'bullpup', barrelAnchorZ: -0.18, defaultBarrelLen: 0.44 },
  p90: { assetId: 'weapon_p90', family: 'p90', barrelAnchorZ: -0.17, defaultBarrelLen: 0.28 },
  // SMG
  mp5: { assetId: 'weapon_smg', family: 'smg', barrelAnchorZ: -0.23, defaultBarrelLen: 0.28 },
  mp7: { assetId: 'weapon_smg', family: 'smg', barrelAnchorZ: -0.23, defaultBarrelLen: 0.28 },
  mpx: { assetId: 'weapon_smg', family: 'smg', barrelAnchorZ: -0.23, defaultBarrelLen: 0.28 },
  ump45: { assetId: 'weapon_smg', family: 'smg', barrelAnchorZ: -0.23, defaultBarrelLen: 0.28 },
  vector: { assetId: 'weapon_smg_vector', family: 'vector', barrelAnchorZ: -0.195, defaultBarrelLen: 0.24 },
  mac10: { assetId: 'weapon_smg_mac10', family: 'mac10', barrelAnchorZ: -0.118, defaultBarrelLen: 0.20 },
  // Sniper
  r700: { assetId: 'weapon_sniper', family: 'sniper', barrelAnchorZ: -0.22, defaultBarrelLen: 0.70 },
  awp: { assetId: 'weapon_sniper', family: 'sniper', barrelAnchorZ: -0.22, defaultBarrelLen: 0.70 },
  intervention: { assetId: 'weapon_sniper', family: 'sniper', barrelAnchorZ: -0.22, defaultBarrelLen: 0.70 },
  barrett50: { assetId: 'weapon_sniper', family: 'sniper', barrelAnchorZ: -0.22, defaultBarrelLen: 0.70 },
  // Shotgun
  r870: { assetId: 'weapon_shotgun_pump', family: 'shotgun_pump', barrelAnchorZ: -0.14, defaultBarrelLen: 0.50 },
  bm4: { assetId: 'weapon_shotgun_pump', family: 'shotgun_pump', barrelAnchorZ: -0.14, defaultBarrelLen: 0.50 },
  spas12: { assetId: 'weapon_shotgun_pump', family: 'shotgun_pump', barrelAnchorZ: -0.14, defaultBarrelLen: 0.50 },
  aa12: { assetId: 'weapon_shotgun_pump', family: 'shotgun_pump', barrelAnchorZ: -0.14, defaultBarrelLen: 0.50 },
  dbs12: { assetId: 'weapon_shotgun_double', family: 'shotgun_double', barrelAnchorZ: 0.0, defaultBarrelLen: 0.54, localBreakBarrel: true },
  shorty12: { assetId: 'weapon_shotgun_double', family: 'shotgun_double', barrelAnchorZ: 0.0, defaultBarrelLen: 0.54, localBreakBarrel: true },
  // LMG
  m249: { assetId: 'weapon_lmg', family: 'lmg', barrelAnchorZ: -0.32, defaultBarrelLen: 0.50 },
  hamr: { assetId: 'weapon_lmg', family: 'lmg', barrelAnchorZ: -0.32, defaultBarrelLen: 0.50 },
  mg36: { assetId: 'weapon_lmg', family: 'lmg', barrelAnchorZ: -0.32, defaultBarrelLen: 0.50 },
  rpk16: { assetId: 'weapon_lmg', family: 'lmg', barrelAnchorZ: -0.32, defaultBarrelLen: 0.50 },
  // Pistols & Revolver
  p320: { assetId: 'weapon_p320', family: 'pistol', barrelAnchorZ: -0.048, defaultBarrelLen: 0.17, isPistol: true },
  g18: { assetId: 'weapon_p320', family: 'pistol', barrelAnchorZ: -0.048, defaultBarrelLen: 0.17, isPistol: true },
  usp_s: { assetId: 'weapon_p320', family: 'pistol', barrelAnchorZ: -0.048, defaultBarrelLen: 0.17, isPistol: true },
  fiveseven: { assetId: 'weapon_p320', family: 'pistol', barrelAnchorZ: -0.048, defaultBarrelLen: 0.17, isPistol: true },
  m1911: { assetId: 'weapon_pistol_heavy', family: 'pistol_heavy', barrelAnchorZ: -0.062, defaultBarrelLen: 0.19, isPistol: true },
  deagle: { assetId: 'weapon_pistol_heavy', family: 'pistol_heavy', barrelAnchorZ: -0.062, defaultBarrelLen: 0.19, isPistol: true },
  python357: { assetId: 'weapon_revolver', family: 'revolver', barrelAnchorZ: -0.073, defaultBarrelLen: 0.22, isPistol: true },
};

export function resolveWeaponChassis(weaponDef) {
  if (!weaponDef) return WEAPON_FAMILY_BY_ID.m4a1;
  if (weaponDef.slot === 'melee') {
    return { assetId: `melee_${weaponDef.id}`, family: 'melee', isMelee: true };
  }
  if (WEAPON_FAMILY_BY_ID[weaponDef.id]) return WEAPON_FAMILY_BY_ID[weaponDef.id];
  const shape = weaponDef.blueprint?.shape || 'ar';
  if (shape === 'ak') return WEAPON_FAMILY_BY_ID.akm;
  if (shape === 'bullpup') return WEAPON_FAMILY_BY_ID.famas;
  if (shape === 'p90') return WEAPON_FAMILY_BY_ID.p90;
  if (shape === 'smg') return WEAPON_FAMILY_BY_ID.mp5;
  if (shape === 'mac') return WEAPON_FAMILY_BY_ID.mac10;
  if (shape === 'sniper') return WEAPON_FAMILY_BY_ID.awp;
  if (shape === 'dmr') return WEAPON_FAMILY_BY_ID.scar_ssr;
  if (shape === 'double_barrel') return WEAPON_FAMILY_BY_ID.dbs12;
  if (shape === 'shotgun') return WEAPON_FAMILY_BY_ID.r870;
  if (shape === 'lmg') return WEAPON_FAMILY_BY_ID.m249;
  if (shape === 'revolver') return WEAPON_FAMILY_BY_ID.python357;
  if (shape === 'pistol') return WEAPON_FAMILY_BY_ID.p320;
  return WEAPON_FAMILY_BY_ID.m4a1;
}

function resolveStockAssetId(family, bp, stockId) {
  if (stockId === 'no_stock') return null;
  if (family === 'pistol' || family === 'pistol_heavy' || family === 'revolver' || family === 'bullpup' || family === 'p90') {
    return null;
  }
  if (bp?.stockType === 'none' && stockId === 'standard') {
    return null;
  }
  if (family === 'scar') {
    if (stockId === 'skeleton') return 'att_stock_scar_skeleton';
    if (stockId === 'heavy_precision') return 'att_stock_scar_heavy';
    return bp?.stockType === 'heavy' ? 'att_stock_scar_heavy' : 'att_stock_scar_std';
  }
  if (family === 'ak') {
    if (stockId === 'skeleton') return 'att_stock_ak_triangle';
    if (stockId === 'heavy_precision') return 'att_stock_heavy';
    if (bp?.stockType === 'wood') return 'att_stock_ak_wood';
    if (bp?.stockType === 'skeleton') return 'att_stock_ak_triangle';
    return 'att_stock_tactical';
  }
  if (family === 'smg' || family === 'vector' || family === 'mac10') {
    if (stockId === 'skeleton') return 'att_stock_skeleton';
    if (stockId === 'heavy_precision') return 'att_stock_tactical';
    return 'att_stock_smg_retract';
  }
  if (family === 'sniper') {
    if (stockId === 'skeleton') return 'att_stock_skeleton';
    if (stockId === 'heavy_precision') return 'att_stock_sniper_heavy';
    return bp?.stockType === 'skeleton' ? 'att_stock_skeleton' : 'att_stock_sniper_heavy';
  }
  if (family === 'shotgun_pump' || family === 'shotgun_double') {
    if (stockId === 'skeleton') return 'att_stock_shotgun_fold';
    if (stockId === 'heavy_precision') return 'att_stock_shotgun_full';
    if (bp?.stockType === 'skeleton') return 'att_stock_shotgun_fold';
    if (bp?.stockType === 'adjustable') return 'att_stock_tactical';
    return 'att_stock_shotgun_full';
  }
  if (family === 'lmg') {
    if (stockId === 'skeleton') return 'att_stock_skeleton';
    if (stockId === 'heavy_precision') return 'att_stock_lmg_heavy';
    if (bp?.stockType === 'skeleton') return 'att_stock_skeleton';
    if (bp?.stockType === 'adjustable') return 'att_stock_tactical';
    return 'att_stock_lmg_heavy';
  }
  // AR / M4 family
  if (stockId === 'skeleton') return 'att_stock_skeleton';
  if (stockId === 'heavy_precision') return 'att_stock_heavy';
  if (bp?.stockType === 'skeleton') return 'att_stock_skeleton';
  if (bp?.stockType === 'full') return 'att_stock_heavy';
  return 'att_stock_tactical';
}

function resolveMagAssetId(weaponDef, family, bp, magId) {
  if (family === 'revolver' || family === 'shotgun_double') return null;
  if (family === 'shotgun_pump') {
    if (magId === 'drum' || bp?.magType === 'drum') return 'att_mag_ar_drum';
    return null; // tube-fed shotguns keep tubular magazine integrated in chassis
  }
  if (family === 'p90') return 'att_mag_p90_top';
  if (magId === 'drum') {
    if (family === 'lmg' && weaponDef?.id === 'm249') return 'att_mag_lmg_box';
    return 'att_mag_ar_drum';
  }
  if (family === 'scar') return 'att_mag_scar_762';
  if (family === 'ak') return 'att_mag_ak_curved';
  if (family === 'smg' || family === 'vector' || family === 'mac10') {
    return bp?.magType === 'curved' ? 'att_mag_smg_curved' : 'att_mag_smg_stick';
  }
  if (family === 'sniper') return 'att_mag_sniper_box';
  if (family === 'lmg') {
    return weaponDef?.id === 'm249' ? 'att_mag_lmg_box' : 'att_mag_ar_drum';
  }
  if (family === 'pistol' || family === 'pistol_heavy') {
    return magId === 'extended' ? 'att_mag_pistol_ext' : 'att_mag_pistol_std';
  }
  return 'att_mag_ar_std';
}

function resolveMuzzleAssetId(family, effMuzzleId) {
  if (effMuzzleId === 'tactical_silencer' || effMuzzleId === 'monolithic_silencer') return 'att_muzzle_silencer';
  if (family === 'sniper' && (effMuzzleId === 'muzzle_brake' || effMuzzleId === 'compensator')) {
    return 'att_muzzle_sniper_brake';
  }
  if ((family === 'shotgun_pump' || family === 'shotgun_double') && (effMuzzleId === 'muzzle_brake' || effMuzzleId === 'compensator' || effMuzzleId === 'flash_hider')) {
    return 'att_muzzle_shotgun_choke';
  }
  if (effMuzzleId === 'compensator' || effMuzzleId === 'muzzle_brake') return 'att_muzzle_brake';
  if (effMuzzleId === 'flash_hider') return 'att_muzzle_flash_hider';
  return null;
}

function buildCharm(charmId) {
  const g = new THREE.Group();
  const chain = new THREE.Mesh(
    new THREE.CylinderGeometry(0.002, 0.002, 0.045, 6),
    new THREE.MeshBasicMaterial({ color: '#cbd5e1' })
  );
  chain.position.y = -0.022;
  g.add(chain);

  const colorMap = {
    skull: '#f1f5f9',
    dogtag: '#94a3b8',
    star: '#eab308',
    cube: '#22d3ee',
    gem: '#ef4444',
  };
  const mat = new THREE.MeshStandardMaterial({
    color: colorMap[charmId] || '#eab308',
    metalness: charmId === 'cube' ? 0.2 : 0.75,
    roughness: 0.28,
    emissive: charmId === 'cube' ? '#06b6d4' : charmId === 'gem' ? '#b91c1c' : '#000000',
    emissiveIntensity: charmId === 'cube' ? 0.6 : charmId === 'gem' ? 0.35 : 0,
  });

  if (charmId === 'dogtag') {
    addBox(g, 0.024, 0.036, 0.004, mat, 0, -0.06, 0);
  } else if (charmId === 'gem' || charmId === 'star') {
    const m = new THREE.Mesh(new THREE.OctahedronGeometry(0.018, 0), mat);
    m.position.y = -0.058;
    g.add(m);
  } else if (charmId === 'skull') {
    const s = new THREE.Mesh(new THREE.SphereGeometry(0.015, 8, 8), mat);
    s.position.y = -0.055;
    g.add(s);
    addBox(g, 0.018, 0.01, 0.012, mat, 0, -0.068, 0);
  } else {
    addBox(g, 0.022, 0.022, 0.022, mat, 0, -0.056, 0, 0.4, 0.4, 0);
  }
  return g;
}

function shiftBakedZAroundAnchor(mesh, anchorZ, scaleZ) {
  if (!mesh?.geometry) return;
  if (!mesh.geometry.boundingBox) mesh.geometry.computeBoundingBox();
  const bb = mesh.geometry.boundingBox;
  if (!bb) return;
  const centerZ = (bb.min.z + bb.max.z) * 0.5;
  mesh.position.z = (centerZ - anchorZ) * (scaleZ - 1);
}

function buildModularGlbWeapon(weaponDef, cfg, mats, options, spec) {
  const chassisId = spec.assetId;
  const chassis = assetManager.cloneModel(chassisId);
  if (!chassis) return null;

  const isPistol = Boolean(spec.isPistol);
  const family = spec.family;
  const bp = weaponDef.blueprint || {};
  const attachmentAssetIds = [];

  const root = new THREE.Group();
  root.name = `Modular_${weaponDef.id}`;
  root.add(chassis);

  const atts = cfg.attachments || {};
  const opticId = atts.optic || 'iron';
  const muzzleId = atts.muzzle || 'standard';
  const barrelId = atts.barrel || 'standard';
  const underId = atts.underbarrel || 'none';
  const laserId = atts.laser || 'none';
  const magId = atts.magazine || 'standard';
  const stockId = atts.stock || 'standard';

  applyGunsmithSlots(chassis, mats, cfg.reticleColor);

  // Barrel length modifier (combines weapon blueprint ratio + barrel attachment)
  const breakGroup = chassis.getObjectByName('part_barrel_break');
  const barrelScope = spec.localBreakBarrel && breakGroup ? breakGroup : chassis;
  const barrelPart = barrelScope.getObjectByName('part_barrel_assembly');
  const sockMuzzle = barrelScope.getObjectByName('socket_muzzle');
  const baseMuzzlePointNode = barrelScope.getObjectByName('muzzle_point');
  const ironFront = barrelScope.getObjectByName('part_iron_front');
  const ironRear = chassis.getObjectByName('part_iron_rear');

  let barrelAttScale = 1.0;
  if (barrelId === 'short_cqb') barrelAttScale = 0.76;
  else if (barrelId === 'long_heavy') barrelAttScale = 1.22;
  else if (barrelId === 'fluted') barrelAttScale = 1.1;
  else if (barrelId === 'integrated_silencer') barrelAttScale = 0.94;

  const bpRatio = bp.barrelLen && spec.defaultBarrelLen ? (bp.barrelLen / spec.defaultBarrelLen) : 1.0;
  const minScale = spec.localBreakBarrel ? 0.44 : 0.76;
  const barrelScale = Math.max(minScale, Math.min(1.30, bpRatio * barrelAttScale));

  if (barrelPart && Math.abs(barrelScale - 1.0) > 0.015) {
    const anchorZ = spec.barrelAnchorZ ?? -0.14;
    if (spec.localBreakBarrel) {
      barrelPart.scale.z = barrelScale;
      const forendMesh = barrelScope.getObjectByName('mesh_forend');
      if (forendMesh) forendMesh.scale.z = Math.max(0.55, Math.min(1.0, barrelScale * 1.18));
      if (sockMuzzle) sockMuzzle.position.z *= barrelScale;
      if (baseMuzzlePointNode) baseMuzzlePointNode.position.z *= barrelScale;
      if (ironFront) shiftBakedZAroundAnchor(ironFront, 0, barrelScale);
    } else {
      const origZ = barrelPart.position.z;
      barrelPart.scale.z = barrelScale;
      barrelPart.position.z = anchorZ + (origZ - anchorZ) * barrelScale;
      if (sockMuzzle) {
        sockMuzzle.position.z = anchorZ + (sockMuzzle.position.z - anchorZ) * barrelScale;
      }
      if (baseMuzzlePointNode) {
        baseMuzzlePointNode.position.z = anchorZ + (baseMuzzlePointNode.position.z - anchorZ) * barrelScale;
      }
      if (ironFront && !ironFront.geometry?.boundingBox) ironFront.geometry?.computeBoundingBox();
      if (ironFront?.geometry?.boundingBox) {
        const bb = ironFront.geometry.boundingBox;
        if ((bb.min.z + bb.max.z) * 0.5 < anchorZ - 0.05) {
          shiftBakedZAroundAnchor(ironFront, anchorZ, barrelScale);
        }
      }
    }
  }

  // Iron sights visibility + optional raised carry handle (M16A4, SS2, FAMAS, G36C, MG36)
  let eyeNode = chassis.getObjectByName('eye_point');
  const sockOptic = chassis.getObjectByName('socket_optic');
  const opticAssetMap = {
    reflex: 'att_optic_reflex',
    holo: 'att_optic_holo',
    acog: 'att_optic_acog',
    scope_6x: 'att_optic_scope',
    sniper_10x: 'att_optic_scope',
    thermal: 'att_optic_thermal',
  };
  if (opticId !== 'iron') {
    if (ironRear) ironRear.visible = false;
    if (ironFront) ironFront.visible = false;
    if (sockOptic && opticAssetMap[opticId] && assetManager.has(opticAssetMap[opticId])) {
      const optId = opticAssetMap[opticId];
      const opt = assetManager.cloneModel(optId);
      applyGunsmithSlots(opt, mats, cfg.reticleColor);
      sockOptic.add(opt);
      attachmentAssetIds.push(optId);
      const optEye = opt.getObjectByName('eye_point');
      if (optEye) eyeNode = optEye;
    }
  } else if (bp.carryHandle && sockOptic && assetManager.has('att_carry_handle')) {
    if (ironRear) ironRear.visible = false;
    const ch = assetManager.cloneModel('att_carry_handle');
    applyGunsmithSlots(ch, mats, cfg.reticleColor);
    sockOptic.add(ch);
    attachmentAssetIds.push('att_carry_handle');
    const chEye = ch.getObjectByName('eye_point');
    if (chEye) eyeNode = chEye;
  }

  // Muzzle attachment (family-adapted brake/choke/silencer)
  let muzzleNode = baseMuzzlePointNode;
  const effMuzzleId = barrelId === 'integrated_silencer' ? 'tactical_silencer' : muzzleId;
  const muzAssetId = resolveMuzzleAssetId(family, effMuzzleId);
  if (sockMuzzle && muzAssetId && assetManager.has(muzAssetId)) {
    const muz = assetManager.cloneModel(muzAssetId);
    let mScale = isPistol ? 0.78 : (family === 'sniper' || family === 'lmg') ? 1.08 : 1.0;
    if (family === 'shotgun_double') {
      muz.scale.set(1.32, 0.88, 0.90);
    } else if (effMuzzleId === 'monolithic_silencer') {
      muz.scale.set(mScale * 1.08, mScale * 1.08, mScale * 1.22);
    } else if (mScale !== 1.0) {
      muz.scale.setScalar(mScale);
    }
    applyGunsmithSlots(muz, mats, cfg.reticleColor);
    sockMuzzle.add(muz);
    attachmentAssetIds.push(muzAssetId);
    const mm = muz.getObjectByName('muzzle_point');
    if (mm) muzzleNode = mm;
  }

  // Underbarrel attachment & dynamic grip_left override for 2-bone IK
  let gripLeftNode = chassis.getObjectByName('grip_left');
  let flashlightNode = null;
  const sockUnder = chassis.getObjectByName('socket_underbarrel');
  const effUnderId = (underId === 'none' && bp.bipod) ? 'bipod' : underId;
  const underAssetMap = {
    vertical_grip: 'att_under_vertical',
    merc_grip: 'att_under_vertical',
    angled_grip: 'att_under_angled',
    bipod: 'att_under_bipod',
    flashlight: 'att_under_flashlight',
  };
  if (sockUnder && underAssetMap[effUnderId] && assetManager.has(underAssetMap[effUnderId])) {
    const ubId = underAssetMap[effUnderId];
    const ub = assetManager.cloneModel(ubId);
    if (effUnderId === 'merc_grip') ub.scale.set(1, 0.8, 1);
    if (family === 'shotgun_double' && effUnderId === 'bipod') ub.scale.setScalar(0.85);
    applyGunsmithSlots(ub, mats, cfg.reticleColor);
    sockUnder.add(ub);
    attachmentAssetIds.push(ubId);
    const ug = ub.getObjectByName('grip_left');
    if (ug && !isPistol && effUnderId !== 'bipod') gripLeftNode = ug;
    const fl = ub.getObjectByName('flashlight_point');
    if (fl) flashlightNode = fl;
  }

  // Laser module & optional beam
  let laserNode = null;
  let laserBeam = null;
  const sockLaser = chassis.getObjectByName('socket_laser');
  if (sockLaser && laserId !== 'none' && assetManager.has('att_laser_peq')) {
    const lColor = laserId === 'green_5mw' ? '#22c55e' : laserId === 'blue_tac' ? '#38bdf8' : '#ef4444';
    const peq = assetManager.cloneModel('att_laser_peq');
    applyGunsmithSlots(peq, mats, cfg.reticleColor);
    if (isPistol) {
      peq.scale.setScalar(0.72);
      peq.rotation.z = -Math.PI / 2;
    }
    sockLaser.add(peq);
    attachmentAssetIds.push('att_laser_peq');
    laserNode = peq.getObjectByName('laser_origin') || peq;
    const dot = new THREE.Mesh(
      new THREE.SphereGeometry(0.0045, 6, 6),
      new THREE.MeshBasicMaterial({ color: lColor })
    );
    dot.position.copy(laserNode.position);
    peq.add(dot);
    if (options.showLaserBeam) {
      const beamLen = 28;
      const beamGeo = new THREE.CylinderGeometry(0.0018, 0.0018, beamLen, 4);
      beamGeo.rotateX(Math.PI / 2);
      const beamMat = new THREE.MeshBasicMaterial({ color: lColor, transparent: true, opacity: 0.42, depthWrite: false });
      laserBeam = new THREE.Mesh(beamGeo, beamMat);
      laserBeam.position.set(laserNode.position.x, laserNode.position.y, laserNode.position.z - beamLen / 2);
      peq.add(laserBeam);
    }
  }

  // Magazine (family-adapted & animated during multi-phase reload!)
  let animMag = null;
  const sockMag = chassis.getObjectByName('socket_mag');
  const magAssetId = resolveMagAssetId(weaponDef, family, bp, magId);
  if (sockMag && magAssetId && assetManager.has(magAssetId)) {
    const mag = assetManager.cloneModel(magAssetId);
    if (isPistol && magId === 'drum') {
      mag.position.set(0, -0.096, 0.074);
      mag.rotation.x = -0.26;
      mag.scale.setScalar(0.66);
    } else if (family === 'p90' && magId === 'drum') {
      mag.scale.set(1.18, 1.15, 1.0);
    } else if (family === 'lmg' && magAssetId === 'att_mag_ar_drum') {
      mag.scale.setScalar(1.08);
    } else if (magId === 'extended' && magAssetId !== 'att_mag_pistol_ext' && family !== 'p90') {
      mag.scale.y = 1.24;
    }
    if ((family === 'vector' || family === 'mac10') && magAssetId === 'att_mag_smg_stick') {
      // Neutralize baked -0.06 rad tilt so stick mags align coaxially with angled socket_mag
      mag.rotation.x = 0.06;
    }
    if (family === 'vector' && magId === 'drum') {
      mag.position.set(0, -0.022, 0);
      mag.scale.setScalar(0.86);
    }
    applyGunsmithSlots(mag, mats, cfg.reticleColor);
    if (magId === 'fast' || magId === 'incendiary' || magId === 'fmj') {
      const bandCol = magId === 'fast' ? '#eab308' : magId === 'incendiary' ? '#f97316' : '#38bdf8';
      const bandY = family === 'p90' ? 0.032 : (isPistol ? -0.105 : -0.10);
      const bandZ = family === 'p90' ? 0.0 : (isPistol ? 0.025 : (family === 'vector' || family === 'mac10') ? 0.005 : -0.011);
      const bandRx = (family === 'vector' || family === 'mac10') ? -0.06 : isPistol ? -0.26 : family === 'p90' ? 0 : 0.10;
      addBox(
        mag,
        isPistol ? 0.028 : family === 'lmg' ? 0.095 : 0.032,
        0.016,
        isPistol ? 0.042 : family === 'p90' ? 0.048 : 0.046,
        new THREE.MeshBasicMaterial({ color: bandCol }),
        0,
        bandY,
        bandZ,
        bandRx
      );
    }
    sockMag.add(mag);
    attachmentAssetIds.push(magAssetId);
    animMag = stampRestPose(mag);
  }

  // Family-adapted Stock attachment
  const sockStock = chassis.getObjectByName('socket_stock');
  const stId = resolveStockAssetId(family, bp, stockId);
  if (sockStock && stId && assetManager.has(stId)) {
    const stk = assetManager.cloneModel(stId);
    applyGunsmithSlots(stk, mats, cfg.reticleColor);
    sockStock.add(stk);
    attachmentAssetIds.push(stId);
  }

  // Charm attachment (animated with Pendulum2D)
  let animCharm = null;
  const sockCharm = chassis.getObjectByName('socket_charm');
  if (sockCharm && cfg.charm && cfg.charm !== 'none') {
    animCharm = buildCharm(cfg.charm);
    sockCharm.add(animCharm);
    stampRestPose(animCharm);
  }

  const animSlide = stampRestPose(chassis.getObjectByName('part_slide'));
  const animBolt = stampRestPose(chassis.getObjectByName('part_bolt'));
  const animPump = stampRestPose(chassis.getObjectByName('part_pump'));
  const animCylinder = stampRestPose(chassis.getObjectByName('part_cylinder'));
  const animTopCover = stampRestPose(chassis.getObjectByName('part_topcover'));
  const animBarrelBreak = stampRestPose(breakGroup);

  const resolvedGripLeft = toRootPoint(root, gripLeftNode, new THREE.Vector3(isPistol ? -0.016 : -0.014, isPistol ? -0.094 : -0.028, isPistol ? 0.056 : -0.27));
  if (spec.localBreakBarrel && barrelScale < 0.7) {
    resolvedGripLeft.z = Math.max(resolvedGripLeft.z, -0.165);
  }

  const resolvedOpticEye = toRootPoint(root, eyeNode, new THREE.Vector3(0, isPistol ? 0.060 : 0.075, isPistol ? 0.12 : 0.16));
  if (opticId === 'iron' && isPistol && (weaponDef.id === 'g18' || effMuzzleId === 'tactical_silencer' || effMuzzleId === 'monolithic_silencer')) {
    resolvedOpticEye.y = Math.max(resolvedOpticEye.y, 0.060);
  }

  root.updateMatrixWorld(true);
  root.userData = {
    isModularGlb: true,
    weaponId: weaponDef.id,
    weaponFamily: family,
    chassisAssetId: chassisId,
    attachmentAssetIds,
    isTwoHandedMelee: false,
    muzzlePoint: toRootPoint(root, muzzleNode, new THREE.Vector3(0, isPistol ? 0.024 : 0.015, isPistol ? -0.2 : -0.58)),
    opticEyePoint: resolvedOpticEye,
    ejectionPort: toRootPoint(root, chassis.getObjectByName('eject_point'), new THREE.Vector3(0.036, 0.018, -0.01)),
    gripLeft: resolvedGripLeft,
    gripRight: toRootPoint(root, chassis.getObjectByName('grip_right'), new THREE.Vector3(isPistol ? 0.008 : 0, isPistol ? -0.082 : -0.064, isPistol ? 0.068 : 0.105)),
    laserOrigin: laserNode ? toRootPoint(root, laserNode, new THREE.Vector3()) : null,
    laserBeam,
    flashlightSpot: flashlightNode ? toRootPoint(root, flashlightNode, new THREE.Vector3()) : null,
    animParts: {
      slide: animSlide,
      mag: animMag,
      bolt: animBolt,
      pump: animPump,
      cylinder: animCylinder,
      topCover: animTopCover,
      barrelBreak: animBarrelBreak,
      charm: animCharm,
    },
  };
  return root;
}

function buildModularGlbMelee(weaponDef, cfg, mats) {
  const assetId = `melee_${weaponDef.id}`;
  const chassis = assetManager.cloneModel(assetId);
  if (!chassis) return null;
  const root = new THREE.Group();
  root.name = `ModularMelee_${weaponDef.id}`;
  root.add(chassis);
  applyGunsmithSlots(chassis, mats, cfg.reticleColor);

  let animCharm = null;
  const sockCharm = chassis.getObjectByName('socket_charm');
  if (sockCharm && cfg.charm && cfg.charm !== 'none') {
    animCharm = buildCharm(cfg.charm);
    sockCharm.add(animCharm);
    stampRestPose(animCharm);
  }

  const shape = weaponDef.blueprint?.shape || 'knife';
  const isTwoHandedMelee = shape === 'katana';
  root.updateMatrixWorld(true);
  root.userData = {
    isModularGlb: true,
    weaponId: weaponDef.id,
    weaponFamily: 'melee',
    chassisAssetId: assetId,
    attachmentAssetIds: [],
    isTwoHandedMelee,
    muzzlePoint: toRootPoint(root, chassis.getObjectByName('muzzle_point'), new THREE.Vector3(0, 0.02, -0.32)),
    opticEyePoint: toRootPoint(root, chassis.getObjectByName('eye_point'), new THREE.Vector3(0, 0.08, 0.1)),
    ejectionPort: toRootPoint(root, chassis.getObjectByName('eject_point'), new THREE.Vector3(0.02, 0.02, 0)),
    gripLeft: toRootPoint(root, chassis.getObjectByName('grip_left'), isTwoHandedMelee ? new THREE.Vector3(0, -0.028, 0.28) : new THREE.Vector3(-0.32, -0.36, -0.06)),
    gripRight: toRootPoint(root, chassis.getObjectByName('grip_right'), new THREE.Vector3(0, -0.015, 0.12)),
    laserOrigin: null,
    laserBeam: null,
    flashlightSpot: null,
    animParts: {
      slide: null, mag: null, bolt: null, pump: null, cylinder: null, topCover: null, barrelBreak: null, charm: animCharm,
    },
  };
  return root;
}

function buildMeleeModel(weaponDef, cfg, mats, options = {}) {
  if (!options.forceProcedural && assetManager.has(`melee_${weaponDef.id}`)) {
    const mod = buildModularGlbMelee(weaponDef, cfg, mats);
    if (mod) return mod;
  }

  const root = new THREE.Group();
  const shape = weaponDef.blueprint?.shape || 'knife';
  const matBlade = mats.receiver;
  const matEdge = mats.barrel;
  const matGrip = mats.stock;
  const matGuard = mats.mag;

  if (shape === 'katana') {
    addCyl(root, 0.017, 0.019, 0.24, 10, matGrip, 0, -0.02, 0.22, Math.PI / 2 - 0.1);
    addBox(root, 0.09, 0.014, 0.09, matGuard, 0, 0, 0.09);
    const blade = addBox(root, 0.012, 0.036, 0.72, matBlade, 0, 0.02, -0.27, -0.06, 0, 0);
    addBox(root, 0.008, 0.012, 0.72, matEdge, 0, 0.002, -0.27, -0.06, 0, 0);
    blade.position.y = 0.016;
  } else if (shape === 'karambit') {
    const ring = new THREE.Mesh(new THREE.TorusGeometry(0.036, 0.009, 8, 18), matGuard);
    ring.position.set(0, -0.01, 0.16);
    ring.rotation.y = Math.PI / 2;
    root.add(ring);
    addBox(root, 0.024, 0.042, 0.16, matGrip, 0, 0.01, 0.06, -0.15, 0, 0);
    addBox(root, 0.012, 0.032, 0.12, matBlade, 0, 0.03, -0.06, 0.35, 0, 0);
    addBox(root, 0.010, 0.022, 0.12, matEdge, 0, -0.01, -0.14, 0.95, 0, 0);
  } else if (shape === 'axe') {
    addBox(root, 0.028, 0.04, 0.42, matGrip, 0, -0.08, 0.02, -0.25, 0, 0);
    addBox(root, 0.024, 0.14, 0.18, matBlade, 0, 0.08, -0.1, 0, 0, 0);
    addBox(root, 0.012, 0.17, 0.04, matEdge, 0, 0.08, -0.2, 0, 0, 0);
    addBox(root, 0.014, 0.05, 0.1, matGuard, 0, 0.11, 0.02, 0.25, 0, 0);
  } else if (shape === 'baton') {
    addCyl(root, 0.018, 0.02, 0.18, 10, matGrip, 0, 0, 0.14);
    addBox(root, 0.038, 0.038, 0.02, matGuard, 0, 0, 0.04);
    addCyl(root, 0.011, 0.015, 0.38, 10, matBlade, 0, 0, -0.15);
    addCyl(root, 0.014, 0.014, 0.04, 10, matEdge, 0, 0, -0.35);
  } else {
    addBox(root, 0.026, 0.042, 0.18, matGrip, 0, 0, 0.11);
    addBox(root, 0.018, 0.085, 0.018, matGuard, 0, 0.004, 0.01);
    addBox(root, 0.011, 0.042, 0.25, matBlade, 0, 0.006, -0.12);
    const tip = new THREE.Mesh(new THREE.ConeGeometry(0.024, 0.08, 4), matEdge);
    tip.rotation.set(-Math.PI / 2, Math.PI / 4, 0);
    tip.scale.set(0.32, 1, 1);
    tip.position.set(0, 0.006, -0.28);
    root.add(tip);
  }

  let animCharm = null;
  if (cfg.charm && cfg.charm !== 'none') {
    animCharm = buildCharm(cfg.charm);
    animCharm.position.set(0.026, -0.02, 0.16);
    root.add(animCharm);
    stampRestPose(animCharm);
  }

  const gripRight = shape === 'axe'
    ? new THREE.Vector3(0.0, -0.08, 0.12)
    : shape === 'katana'
      ? new THREE.Vector3(0.0, -0.018, 0.16)
      : new THREE.Vector3(0.0, -0.015, 0.12);
  const gripLeft = shape === 'katana'
    ? new THREE.Vector3(0.0, -0.024, 0.27)
    : new THREE.Vector3(-0.32, -0.36, -0.06);

  root.userData = {
    isModularGlb: false,
    weaponId: weaponDef.id,
    weaponFamily: 'melee',
    chassisAssetId: null,
    attachmentAssetIds: [],
    muzzlePoint: new THREE.Vector3(0, 0.02, -0.32),
    opticEyePoint: new THREE.Vector3(0, 0.08, 0.1),
    ejectionPort: new THREE.Vector3(0.02, 0.02, 0),
    gripLeft,
    gripRight,
    isTwoHandedMelee: shape === 'katana',
    laserOrigin: null,
    laserBeam: null,
    flashlightSpot: null,
    animParts: {
      slide: null, mag: null, bolt: null, pump: null, cylinder: null, topCover: null, barrelBreak: null, charm: animCharm,
    },
  };
  return root;
}

function buildOptic(opticId, reticleColor, mats) {
  const g = new THREE.Group();
  const darkMat = mats.darkMetal;
  let eyeY = 0.038;

  const lensMat = new THREE.MeshBasicMaterial({
    color: opticId === 'thermal' ? '#38bdf8' : '#7dd3fc',
    transparent: true,
    opacity: opticId === 'thermal' ? 0.55 : 0.22,
    depthWrite: false,
  });
  const dotMat = new THREE.MeshBasicMaterial({ color: reticleColor || '#ef4444' });

  if (opticId === 'iron') {
    addBox(g, 0.012, 0.022, 0.025, darkMat, -0.018, 0.012, 0.03);
    addBox(g, 0.012, 0.022, 0.025, darkMat, 0.018, 0.012, 0.03);
    eyeY = 0.024;
  } else if (opticId === 'reflex') {
    addBox(g, 0.044, 0.014, 0.065, darkMat, 0, 0.007, 0);
    addBox(g, 0.005, 0.038, 0.014, darkMat, -0.02, 0.03, -0.018);
    addBox(g, 0.005, 0.038, 0.014, darkMat, 0.02, 0.03, -0.018);
    addBox(g, 0.044, 0.005, 0.014, darkMat, 0, 0.048, -0.018);
    addBox(g, 0.035, 0.034, 0.003, lensMat, 0, 0.03, -0.018);
    const dot = new THREE.Mesh(new THREE.SphereGeometry(0.0032, 6, 6), dotMat);
    dot.position.set(0, 0.03, -0.016);
    g.add(dot);
    eyeY = 0.03;
  } else if (opticId === 'holo') {
    addBox(g, 0.056, 0.018, 0.085, darkMat, 0, 0.009, 0);
    addBox(g, 0.008, 0.044, 0.05, darkMat, -0.025, 0.036, 0);
    addBox(g, 0.008, 0.044, 0.05, darkMat, 0.025, 0.036, 0);
    addBox(g, 0.058, 0.007, 0.05, darkMat, 0, 0.056, 0);
    addBox(g, 0.042, 0.036, 0.003, lensMat, 0, 0.036, -0.01);
    const ring = new THREE.Mesh(new THREE.RingGeometry(0.008, 0.0105, 16), dotMat);
    ring.position.set(0, 0.036, -0.008);
    g.add(ring);
    eyeY = 0.036;
  } else if (opticId === 'acog') {
    addBox(g, 0.034, 0.022, 0.06, darkMat, 0, 0.012, 0);
    addCyl(g, 0.021, 0.024, 0.135, 12, darkMat, 0, 0.042, -0.005);
    addCyl(g, 0.026, 0.021, 0.032, 12, darkMat, 0, 0.042, -0.072);
    addCyl(g, 0.019, 0.019, 0.004, 12, lensMat, 0, 0.042, -0.088);
    addBox(g, 0.006, 0.006, 0.055, dotMat, 0, 0.066, -0.01);
    eyeY = 0.042;
  } else if (opticId === 'scope_6x' || opticId === 'sniper_10x') {
    const len = opticId === 'sniper_10x' ? 0.29 : 0.22;
    const rad = opticId === 'sniper_10x' ? 0.026 : 0.022;
    addBox(g, 0.032, 0.026, 0.024, darkMat, 0, 0.018, -0.035);
    addBox(g, 0.032, 0.026, 0.024, darkMat, 0, 0.018, 0.035);
    addCyl(g, rad * 0.78, rad * 0.78, len, 12, darkMat, 0, 0.046, -0.01);
    addCyl(g, rad * 1.15, rad * 0.85, 0.055, 12, darkMat, 0, 0.046, -len / 2 - 0.018);
    addCyl(g, rad * 1.05, rad * 0.85, 0.042, 12, darkMat, 0, 0.046, len / 2 + 0.002);
    addCyl(g, rad * 1.02, rad * 1.02, 0.004, 12, lensMat, 0, 0.046, -len / 2 - 0.046);
    addCyl(g, 0.012, 0.012, 0.024, 8, darkMat, 0, 0.072, 0, 0, 0, 0);
    addCyl(g, 0.011, 0.011, 0.02, 8, darkMat, 0.026, 0.046, 0, 0, 0, Math.PI / 2);
    eyeY = 0.046;
  } else if (opticId === 'thermal') {
    addBox(g, 0.054, 0.048, 0.145, darkMat, 0, 0.034, -0.01);
    addCyl(g, 0.026, 0.028, 0.042, 12, darkMat, 0, 0.036, -0.092);
    addCyl(g, 0.022, 0.022, 0.004, 12, new THREE.MeshBasicMaterial({ color: '#0ea5e9' }), 0, 0.036, -0.114);
    addBox(g, 0.02, 0.012, 0.025, new THREE.MeshBasicMaterial({ color: '#22d3ee' }), -0.02, 0.058, 0.01);
    eyeY = 0.036;
  }

  g.userData.eyeY = eyeY;
  return g;
}

export function buildWeaponModel(weaponDef, customConfig = null, options = {}) {
  const cfg = customConfig || createDefaultCustomConfig(weaponDef);
  const perf = Boolean(options.performanceMode);
  const zones = cfg.zones || weaponDef.blueprint?.colors || {};
  const camo = cfg.camo || 'solid';
  const finish = cfg.finish || 'matte';

  const texQ = options.textureQuality || 256;
  const aniso = Math.max(1, options.anisotropy || 1);
  const mats = {
    receiver: createWeaponMaterial({ color: zones.receiver || '#32363d', camo, finish, performanceMode: perf, textureQuality: texQ, anisotropy: aniso }),
    barrel: createWeaponMaterial({ color: zones.barrel || '#22252a', camo: camo === 'solid' ? 'solid' : camo, finish, performanceMode: perf, textureQuality: texQ, anisotropy: aniso }),
    stock: createWeaponMaterial({ color: zones.stock || '#2a2e34', camo, finish, performanceMode: perf, textureQuality: texQ, anisotropy: aniso }),
    mag: createWeaponMaterial({ color: zones.mag || '#24282e', camo: camo === 'solid' ? 'solid' : camo, finish, performanceMode: perf, textureQuality: texQ, anisotropy: aniso }),
    darkMetal: perf
      ? new THREE.MeshLambertMaterial({ color: '#232830' })
      : new THREE.MeshStandardMaterial({ color: '#232830', roughness: 0.42, metalness: 0.72 }),
    wood: perf
      ? new THREE.MeshLambertMaterial({ color: zones.stock || '#8d552b' })
      : new THREE.MeshStandardMaterial({ color: zones.stock || '#8d552b', roughness: 0.78, metalness: 0.05 }),
  };

  if (weaponDef.slot === 'melee') {
    return buildMeleeModel(weaponDef, cfg, mats, options);
  }

  // Stage 3 modular GLB path for all 44 firearms across 15 family chassis
  const spec = resolveWeaponChassis(weaponDef);
  if (!options.forceProcedural && spec?.assetId && assetManager.has(spec.assetId)) {
    const modular = buildModularGlbWeapon(weaponDef, cfg, mats, options, spec);
    if (modular) return modular;
  }

  const root = new THREE.Group();
  const bp = weaponDef.blueprint || {};
  const shape = bp.shape || 'ar';
  const atts = cfg.attachments || {};
  const opticId = atts.optic || 'iron';
  const muzzleId = atts.muzzle || 'standard';
  const barrelId = atts.barrel || 'standard';
  const underId = atts.underbarrel || 'none';
  const laserId = atts.laser || 'none';
  const magId = atts.magazine || 'standard';
  const stockId = atts.stock || 'standard';

  const isPistol = shape === 'pistol' || shape === 'revolver';
  const isBullpup = shape === 'bullpup' || shape === 'p90';
  const isSniper = shape === 'sniper';
  const isShotgun = shape === 'shotgun' || shape === 'double_barrel';

  let barrelLen = bp.barrelLen || 0.42;
  if (barrelId === 'short_cqb') barrelLen *= 0.72;
  if (barrelId === 'long_heavy') barrelLen *= 1.24;
  if (barrelId === 'fluted') barrelLen *= 1.1;
  if (barrelId === 'integrated_silencer') barrelLen *= 1.16;

  let recW = 0.058, recH = 0.072, recL = 0.28, recY = 0.0;
  if (isPistol) { recW = 0.036; recH = 0.044; recL = 0.20; }
  else if (shape === 'smg' || shape === 'mac') { recW = 0.05; recH = 0.064; recL = shape === 'mac' ? 0.19 : 0.24; }
  else if (shape === 'lmg') { recW = 0.074; recH = 0.088; recL = 0.34; }
  else if (isSniper) { recW = 0.056; recH = 0.062; recL = 0.36; }
  else if (shape === 'dmr') { recW = 0.058; recH = 0.068; recL = 0.33; }
  else if (isShotgun) { recW = 0.06; recH = 0.066; recL = 0.28; }
  else if (shape === 'p90') { recW = 0.056; recH = 0.082; recL = 0.38; }

  addBox(root, recW, recH, recL, mats.receiver, 0, recY, 0);

  let animSlide = null;
  let animBolt = null;
  let gripRightZ = isPistol ? 0.06 : isBullpup ? -0.03 : 0.095;
  if (isPistol) {
    if (shape === 'revolver') {
      addCyl(root, 0.025, 0.025, 0.048, 10, mats.mag, 0, 0.002, -0.02);
      addBox(root, 0.028, 0.024, 0.12, mats.receiver, 0, 0.022, -0.02);
    } else {
      animSlide = stampRestPose(addBox(root, recW * 1.02, 0.032, recL * 1.02, mats.barrel, 0, 0.024, -0.005));
    }
    addBox(root, recW * 0.92, 0.125, 0.046, mats.stock, 0, -0.062, 0.058, -0.26, 0, 0);
    addBox(root, 0.012, 0.006, 0.048, mats.darkMetal, 0, -0.032, 0.005);
  } else {
    const railLen = isSniper ? recL * 0.65 : recL * 0.96;
    addBox(root, recW * 0.68, 0.012, railLen, mats.darkMetal, 0, recH / 2 + 0.005, -0.01);
    animBolt = stampRestPose(addBox(root, 0.016, 0.014, 0.05, mats.darkMetal, recW / 2 + 0.006, 0.012, -0.02));
    const gripZ = isBullpup ? -0.03 : 0.09;
    gripRightZ = gripZ;
    addBox(root, 0.034, 0.12, 0.048, mats.stock, 0, -0.072, gripZ, -0.28, 0, 0);
    addBox(root, 0.014, 0.006, 0.05, mats.darkMetal, 0, -0.04, gripZ - 0.048);

    if (bp.carryHandle && opticId === 'iron') {
      const chH = shape === 'bullpup' ? 0.048 : 0.038;
      addBox(root, 0.026, 0.014, recL * 0.72, mats.receiver, 0, recH / 2 + chH, -0.01);
      addBox(root, 0.024, chH, 0.022, mats.receiver, 0, recH / 2 + chH / 2, -recL * 0.3);
      addBox(root, 0.024, chH, 0.022, mats.receiver, 0, recH / 2 + chH / 2, recL * 0.24);
    }

    if (shape !== 'p90' && shape !== 'mac') {
      const hgLen = isSniper ? barrelLen * 0.42 : Math.min(barrelLen * 0.72, 0.36);
      const hgH = shape === 'lmg' ? 0.068 : 0.054;
      const hgW = shape === 'lmg' ? 0.066 : recW * 0.92;
      const hgMat = shape === 'ak' ? mats.wood : mats.receiver;
      addBox(root, hgW, hgH, hgLen, hgMat, 0, 0.002, -recL / 2 - hgLen / 2 + 0.02);
      if (shape !== 'ak' && !isShotgun) {
        addBox(root, hgW * 0.65, 0.01, hgLen * 0.96, mats.darkMetal, 0, hgH / 2 + 0.004, -recL / 2 - hgLen / 2 + 0.02);
      }
    }
  }

  const barrelZStart = -recL / 2;
  const barrelRad = isPistol ? 0.009 : isSniper ? 0.013 : isShotgun ? 0.015 : barrelId === 'long_heavy' ? 0.014 : 0.011;
  const barrelY = isPistol ? 0.022 : 0.014;
  if (shape === 'double_barrel') {
    addCyl(root, 0.013, 0.013, barrelLen, 10, mats.barrel, -0.015, barrelY, barrelZStart - barrelLen / 2);
    addCyl(root, 0.013, 0.013, barrelLen, 10, mats.barrel, 0.015, barrelY, barrelZStart - barrelLen / 2);
  } else {
    const isIntSil = barrelId === 'integrated_silencer';
    addCyl(root, isIntSil ? 0.022 : barrelRad, isIntSil ? 0.022 : barrelRad * 1.15, barrelLen, 12, mats.barrel, 0, barrelY, barrelZStart - barrelLen / 2);
    if (bp.magType === 'tube' || shape === 'shotgun') {
      addCyl(root, 0.012, 0.012, barrelLen * 0.85, 10, mats.darkMetal, 0, -0.016, barrelZStart - barrelLen * 0.42);
    }
    if (shape === 'ak' || shape === 'ar' || shape === 'lmg') {
      addCyl(root, 0.007, 0.007, barrelLen * 0.56, 8, mats.darkMetal, 0, 0.032, barrelZStart - barrelLen * 0.28);
      if (opticId === 'iron') {
        addBox(root, 0.014, 0.036, 0.014, mats.darkMetal, 0, 0.038, barrelZStart - barrelLen * 0.84);
      }
    }
  }

  let muzzleEndZ = barrelZStart - barrelLen;
  if (barrelId !== 'integrated_silencer') {
    if (muzzleId === 'tactical_silencer' || muzzleId === 'monolithic_silencer') {
      const sLen = muzzleId === 'monolithic_silencer' ? 0.22 : 0.16;
      const sRad = isPistol ? 0.017 : 0.022;
      addCyl(root, sRad, sRad, sLen, 12, mats.darkMetal, 0, barrelY, muzzleEndZ - sLen / 2 + 0.02);
      muzzleEndZ -= sLen - 0.02;
    } else if (muzzleId === 'compensator') {
      addBox(root, 0.028, 0.028, 0.056, mats.darkMetal, 0, barrelY, muzzleEndZ - 0.02);
      muzzleEndZ -= 0.048;
    } else if (muzzleId === 'muzzle_brake') {
      addBox(root, 0.042, 0.026, 0.068, mats.darkMetal, 0, barrelY, muzzleEndZ - 0.026);
      muzzleEndZ -= 0.058;
    } else if (muzzleId === 'flash_hider') {
      addCyl(root, 0.017, 0.014, 0.048, 8, mats.darkMetal, 0, barrelY, muzzleEndZ - 0.018);
      muzzleEndZ -= 0.04;
    }
  }

  let animMag = null;
  if (bp.magType !== 'none' && bp.magType !== 'cylinder' && bp.magType !== 'tube') {
    const magGroup = new THREE.Group();
    const magZ = isBullpup ? 0.11 : isPistol ? 0.056 : shape === 'mac' ? 0.06 : -0.065;
    if (magId === 'drum' || bp.magType === 'drum') {
      const dRad = magId === 'drum' ? 0.072 : 0.062;
      addCyl(magGroup, dRad, dRad, 0.064, 14, mats.mag, 0, -0.088, magZ, Math.PI / 2, 0, 0);
      if (shape === 'lmg') {
        addBox(magGroup, 0.09, 0.095, 0.08, mats.mag, 0, -0.095, magZ);
      }
    } else if (bp.magType === 'top') {
      addBox(magGroup, 0.046, 0.024, 0.25, mats.mag, 0, recH / 2 + 0.018, -0.06);
    } else {
      let mh = isPistol ? 0.10 : bp.magType === 'stick' ? 0.17 : 0.16;
      if (magId === 'extended') mh *= 1.38;
      if (magId === 'fast') mh *= 1.05;
      const tilt = bp.magType === 'curved' ? 0.12 : isPistol ? -0.26 : 0.05;
      const mw = isPistol ? 0.024 : 0.032;
      const md = isPistol ? 0.036 : bp.magType === 'box' ? 0.068 : 0.05;
      addBox(magGroup, mw, mh, md, mats.mag, 0, -mh / 2 - (isPistol ? 0.028 : 0.02), magZ, tilt, 0, 0);
      if (magId === 'fast') {
        addBox(magGroup, mw * 1.15, 0.024, md * 1.1, new THREE.MeshBasicMaterial({ color: '#eab308' }), 0, -mh - 0.022, magZ, tilt, 0, 0);
      }
      if (magId === 'incendiary') {
        addBox(magGroup, mw * 1.12, 0.018, md * 1.05, new THREE.MeshBasicMaterial({ color: '#f97316' }), 0, -mh + 0.015, magZ, tilt, 0, 0);
      }
      if (magId === 'fmj') {
        addBox(magGroup, mw * 1.12, 0.018, md * 1.05, new THREE.MeshBasicMaterial({ color: '#38bdf8' }), 0, -mh + 0.015, magZ, tilt, 0, 0);
      }
    }
    root.add(magGroup);
    animMag = stampRestPose(magGroup);
  }

  const effectiveStock = stockId === 'no_stock' ? 'none' : stockId === 'skeleton' ? 'skeleton' : stockId === 'heavy_precision' ? 'heavy' : (bp.stockType || 'adjustable');
  if (!isPistol && effectiveStock !== 'none') {
    const sMat = bp.stockType === 'wood' && stockId === 'standard' ? mats.wood : mats.stock;
    const sz = recL / 2;
    if (effectiveStock === 'full' || effectiveStock === 'wood' || effectiveStock === 'heavy') {
      addBox(root, 0.044, 0.088, 0.24, sMat, 0, -0.016, sz + 0.115, 0.06, 0, 0);
      addBox(root, 0.048, 0.115, 0.022, mats.darkMetal, 0, -0.024, sz + 0.235);
      if (effectiveStock === 'heavy') {
        addBox(root, 0.042, 0.032, 0.11, mats.darkMetal, 0, 0.028, sz + 0.11);
      }
    } else if (effectiveStock === 'skeleton') {
      addBox(root, 0.018, 0.014, 0.21, sMat, 0, 0.012, sz + 0.105);
      addBox(root, 0.018, 0.014, 0.22, sMat, 0, -0.035, sz + 0.108, 0.14, 0, 0);
      addBox(root, 0.038, 0.105, 0.02, mats.darkMetal, 0, -0.02, sz + 0.21);
    } else {
      addCyl(root, 0.016, 0.016, 0.18, 8, mats.darkMetal, 0, 0.008, sz + 0.08);
      addBox(root, 0.042, 0.095, 0.11, sMat, 0, -0.012, sz + 0.17);
      addBox(root, 0.045, 0.108, 0.018, mats.darkMetal, 0, -0.014, sz + 0.225);
    }
  }

  let flashlightSpot = null;
  let gripLeft = isPistol
    ? new THREE.Vector3(-0.016, -0.094, 0.056)
    : new THREE.Vector3(-0.014, -0.028, Math.max(-0.34, -recL / 2 - Math.min(barrelLen * 0.4, 0.14)));
  if (underId !== 'none' || bp.bipod) {
    const ubZ = isPistol ? -0.09 : -recL / 2 - Math.min(barrelLen * 0.45, 0.18);
    if (underId === 'vertical_grip' || underId === 'merc_grip') {
      addBox(root, 0.026, underId === 'merc_grip' ? 0.082 : 0.105, 0.032, mats.darkMetal, 0, -0.068, ubZ);
      if (!isPistol) gripLeft.set(-0.012, -0.075, ubZ + 0.01);
    } else if (underId === 'angled_grip') {
      addBox(root, 0.028, 0.042, 0.095, mats.darkMetal, 0, -0.038, ubZ, -0.45, 0, 0);
      if (!isPistol) gripLeft.set(-0.014, -0.042, ubZ + 0.015);
    } else if (underId === 'bipod' || bp.bipod) {
      const bz = -recL / 2 - Math.min(barrelLen * 0.62, 0.26);
      addBox(root, 0.036, 0.022, 0.038, mats.darkMetal, 0, -0.028, bz);
      addCyl(root, 0.006, 0.006, 0.16, 6, mats.darkMetal, -0.036, -0.075, bz - 0.02, 0.4, 0, -0.3);
      addCyl(root, 0.006, 0.006, 0.16, 6, mats.darkMetal, 0.036, -0.075, bz - 0.02, 0.4, 0, 0.3);
    }
    if (underId === 'flashlight') {
      addCyl(root, 0.015, 0.015, 0.09, 10, mats.darkMetal, 0, -0.036, ubZ);
      addCyl(root, 0.013, 0.013, 0.005, 10, new THREE.MeshBasicMaterial({ color: '#fef9c3' }), 0, -0.036, ubZ - 0.046);
      flashlightSpot = new THREE.Vector3(0, -0.036, ubZ - 0.05);
    }
  }

  const opticMountY = isPistol ? 0.04 : recH / 2 + 0.008;
  const opticMountZ = isPistol ? 0.015 : isSniper ? -0.02 : 0.02;
  const opticGroup = buildOptic(opticId, cfg.reticleColor, mats);
  opticGroup.position.set(0, opticMountY, opticMountZ);
  root.add(opticGroup);
  const opticEyeY = opticMountY + (opticGroup.userData.eyeY || 0.03);

  let laserOrigin = null;
  let laserBeam = null;
  if (laserId !== 'none') {
    const lColor = laserId === 'green_5mw' ? '#22c55e' : laserId === 'blue_tac' ? '#38bdf8' : '#ef4444';
    const lz = isPistol ? -0.09 : -recL / 2 - 0.14;
    const lx = isPistol ? 0 : recW / 2 + 0.014;
    const ly = isPistol ? -0.024 : 0.006;
    addBox(root, 0.022, 0.024, 0.068, mats.darkMetal, lx, ly, lz);
    const emitter = new THREE.Mesh(new THREE.SphereGeometry(0.005, 6, 6), new THREE.MeshBasicMaterial({ color: lColor }));
    emitter.position.set(lx, ly, lz - 0.036);
    root.add(emitter);
    laserOrigin = new THREE.Vector3(lx, ly, lz - 0.038);

    if (options.showLaserBeam) {
      const beamLen = 28;
      const beamGeo = new THREE.CylinderGeometry(0.0018, 0.0018, beamLen, 4);
      beamGeo.rotateX(Math.PI / 2);
      const beamMat = new THREE.MeshBasicMaterial({ color: lColor, transparent: true, opacity: 0.42, depthWrite: false });
      laserBeam = new THREE.Mesh(beamGeo, beamMat);
      laserBeam.position.set(lx, ly, lz - 0.038 - beamLen / 2);
      root.add(laserBeam);
    }
  }

  let animCharm = null;
  if (cfg.charm && cfg.charm !== 'none') {
    animCharm = buildCharm(cfg.charm);
    animCharm.position.set(-recW / 2 - 0.01, -0.005, isPistol ? 0.02 : -0.01);
    root.add(animCharm);
    stampRestPose(animCharm);
  }

  root.userData = {
    isModularGlb: false,
    weaponId: weaponDef.id,
    weaponFamily: spec?.family || shape,
    chassisAssetId: null,
    attachmentAssetIds: [],
    isTwoHandedMelee: false,
    muzzlePoint: new THREE.Vector3(0, barrelY, muzzleEndZ),
    opticEyePoint: new THREE.Vector3(0, opticEyeY, opticMountZ),
    ejectionPort: new THREE.Vector3(recW / 2 + 0.01, 0.016, -0.01),
    gripLeft,
    gripRight: new THREE.Vector3(isPistol ? 0.008 : 0, isPistol ? -0.080 : -0.062, isPistol ? gripRightZ + 0.006 : gripRightZ),
    laserOrigin,
    laserBeam,
    flashlightSpot,
    animParts: {
      slide: animSlide, mag: animMag, bolt: animBolt, pump: null, cylinder: null, topCover: null, barrelBreak: null, charm: animCharm,
    },
  };
  return root;
}
