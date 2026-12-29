// Modelos 3D (Soldado Táctico GLB y 5 variantes de Zombies GLB con SkinnedMesh + AnimationMixer + 3 LODs,
// fallback rígido/procedural para ultra_low/headless) e IA consciente del modo y suministros.
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { buildWeaponModel } from '../weapons/weaponBuilder.js';
import { WEAPON_BY_ID } from '../weapons/weaponCatalog.js';
import { sampleGroundHeight } from '../maps/mapBuilder.js';
import { assetManager } from '../assets/assetManager.js';

const ZOMBIE_TYPES = {
  walker: { hp: 85, speed: 3.3, dmg: 16, scale: 1.0, body: '#4d6b47', head: '#6a8f63', points: 100 },
  runner: { hp: 58, speed: 6.1, dmg: 13, scale: 0.94, body: '#5a4e3c', head: '#7a684d', points: 120 },
  brute: { hp: 230, speed: 2.7, dmg: 28, scale: 1.24, body: '#3e3038', head: '#5c4452', points: 220 },
  explosive: { hp: 70, speed: 4.1, dmg: 38, scale: 1.04, body: '#6e7b24', head: '#a3e635', points: 180 },
  boss: { hp: 680, speed: 3.2, dmg: 35, scale: 1.52, body: '#7f1d1d', head: '#ef4444', points: 600 },
};

const BOT_NAMES = [
  'Ghost', 'Soap', 'Price', 'Viper', 'Kestrel', 'Shadow', 'Maverick', 'Nomad',
  'Reaper', 'Spectre', 'Valkyrie', 'Hawk', 'Falcon', 'Frost', 'Warden', 'Echo',
  'Zero', 'Blaze', 'Titan', 'Raptor', 'Phoenix', 'Cobra', 'Nova', 'Apex',
];

let sharedBlobGeo = null;
let sharedBlobMat = null;
let sharedMarkerGeo = null;
let sharedFlashGeo = null;
let sharedFlashMat = null;
const sharedMarkerMats = new Map();
const sharedBotWeaponCache = new Map();
const sharedRigidMatCache = new Map();
const sharedRigidGeoCache = new Map();

function normalizeForMerge(rawGeo, worldMat) {
  const g = rawGeo.index ? rawGeo.toNonIndexed() : rawGeo.clone();
  g.applyMatrix4(worldMat);
  if (!g.attributes.normal) g.computeVertexNormals();
  if (!g.attributes.uv) {
    const count = g.attributes.position.count;
    g.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(count * 2), 2));
  }
  for (const key of Object.keys(g.attributes)) {
    if (key !== 'position' && key !== 'normal' && key !== 'uv') {
      g.deleteAttribute(key);
    }
  }
  return g;
}

function getSharedBlobShadow() {
  if (sharedBlobGeo && sharedBlobMat) return { geo: sharedBlobGeo, mat: sharedBlobMat };
  if (typeof document === 'undefined') return null;
  const size = 64;
  const c = document.createElement('canvas');
  c.width = size;
  c.height = size;
  const ctx = c.getContext('2d');
  const grad = ctx.createRadialGradient(size / 2, size / 2, 2, size / 2, size / 2, size / 2);
  grad.addColorStop(0, 'rgba(0, 0, 0, 0.52)');
  grad.addColorStop(0.55, 'rgba(0, 0, 0, 0.24)');
  grad.addColorStop(1, 'rgba(0, 0, 0, 0.0)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, size, size);
  const tex = new THREE.CanvasTexture(c);
  tex.generateMipmaps = false;
  tex.minFilter = THREE.LinearFilter;
  tex.userData = { sharedAsset: true };
  sharedBlobGeo = new THREE.PlaneGeometry(1.18, 1.18);
  sharedBlobGeo.rotateX(-Math.PI / 2);
  sharedBlobGeo.userData.sharedAsset = true;
  sharedBlobMat = new THREE.MeshBasicMaterial({
    map: tex,
    transparent: true,
    depthWrite: false,
    polygonOffset: true,
    polygonOffsetFactor: -1,
  });
  sharedBlobMat.userData.sharedAsset = true;
  return { geo: sharedBlobGeo, mat: sharedBlobMat };
}

function getSharedTeamMarker(team) {
  if (!sharedMarkerGeo) {
    sharedMarkerGeo = new THREE.OctahedronGeometry(0.095, 0);
    sharedMarkerGeo.userData.sharedAsset = true;
  }
  const key = team === 'blue' ? 'blue' : team === 'red' ? 'red' : 'ffa';
  if (!sharedMarkerMats.has(key)) {
    const m = new THREE.MeshBasicMaterial({
      color: key === 'blue' ? '#38bdf8' : key === 'red' ? '#ef4444' : '#facc15',
    });
    m.userData.sharedAsset = true;
    sharedMarkerMats.set(key, m);
  }
  return { geo: sharedMarkerGeo, mat: sharedMarkerMats.get(key) };
}

function getSharedMuzzleFlash() {
  if (!sharedFlashGeo) {
    sharedFlashGeo = new THREE.OctahedronGeometry(0.11, 0);
    sharedFlashGeo.userData.sharedAsset = true;
  }
  if (!sharedFlashMat) {
    sharedFlashMat = new THREE.MeshBasicMaterial({
      color: '#fde047',
      transparent: true,
      opacity: 0.92,
      depthWrite: false,
    });
    sharedFlashMat.userData.sharedAsset = true;
  }
  return { geo: sharedFlashGeo, mat: sharedFlashMat };
}

let sharedBotWeaponMatStd = null;
let sharedBotWeaponMatLam = null;

/**
 * Construye y cachea el arma en 3ra persona fusionada en 1 sola draw call por weaponId.
 */
export function getSharedBotWeaponAsset(weaponId, perf) {
  const key = `${weaponId}|${perf ? 'L' : 'S'}`;
  if (sharedBotWeaponCache.has(key)) return sharedBotWeaponCache.get(key);

  const wDef = WEAPON_BY_ID[weaponId] || WEAPON_BY_ID.m4a1;
  const raw = buildWeaponModel(wDef, null, { performanceMode: true });
  raw.updateMatrixWorld(true);

  const geos = [];
  raw.traverse((o) => {
    if (!o.isMesh || !o.geometry) return;
    if (o.material?.transparent && (o.material.opacity ?? 1) < 0.6) return;
    geos.push(normalizeForMerge(o.geometry, o.matrixWorld));
  });

  // Dispose temporary procedural geometries/materials inside raw model
  raw.traverse((o) => {
    if (o.geometry && !o.geometry.userData?.sharedAsset) o.geometry.dispose();
    if (o.material && !o.material.userData?.sharedAsset) {
      if (Array.isArray(o.material)) o.material.forEach((m) => m?.dispose?.());
      else o.material.dispose?.();
    }
  });

  const mergedGeo = geos.length > 0 ? mergeGeometries(geos, false) : new THREE.BoxGeometry(0.06, 0.08, 0.55);
  for (const g of geos) g.dispose();
  mergedGeo.userData.sharedAsset = true;

  if (!sharedBotWeaponMatLam) {
    sharedBotWeaponMatLam = new THREE.MeshLambertMaterial({ color: '#2b323d' });
    sharedBotWeaponMatLam.userData.sharedAsset = true;
  }
  if (!sharedBotWeaponMatStd) {
    sharedBotWeaponMatStd = new THREE.MeshStandardMaterial({ color: '#2b323d', roughness: 0.48, metalness: 0.58 });
    sharedBotWeaponMatStd.userData.sharedAsset = true;
  }
  const mat = perf ? sharedBotWeaponMatLam : sharedBotWeaponMatStd;

  const muzzleZ = raw.userData?.muzzlePoint?.z ?? -0.55;
  const entry = { geo: mergedGeo, mat, muzzleZ };
  sharedBotWeaponCache.set(key, entry);
  return entry;
}

export function clearBotWeaponCache() {
  for (const entry of sharedBotWeaponCache.values()) {
    if (entry.geo) entry.geo.dispose();
  }
  sharedBotWeaponCache.clear();
}

function getSharedRigidAssets(team) {
  const teamKey = team === 'blue' ? 'blue' : team === 'red' ? 'red' : 'ffa';
  if (!sharedRigidGeoCache.has('body')) {
    const bodyGeos = [
      normalizeForMerge(new THREE.BoxGeometry(0.50, 0.66, 0.28), new THREE.Matrix4().makeTranslation(0, 1.12, 0)),
      normalizeForMerge(new THREE.BoxGeometry(0.18, 0.54, 0.18), new THREE.Matrix4().makeTranslation(-0.34, 1.14, -0.10)),
      normalizeForMerge(new THREE.BoxGeometry(0.18, 0.54, 0.18), new THREE.Matrix4().makeTranslation(0.34, 1.14, -0.16)),
      normalizeForMerge(new THREE.BoxGeometry(0.34, 0.34, 0.34), new THREE.Matrix4().makeTranslation(0, 1.66, 0)),
    ];
    const bodyGeo = mergeGeometries(bodyGeos, false);
    bodyGeos.forEach((g) => g.dispose());
    bodyGeo.userData.sharedAsset = true;
    sharedRigidGeoCache.set('body', bodyGeo);

    const gearGeos = [
      normalizeForMerge(new THREE.BoxGeometry(0.22, 0.78, 0.22), new THREE.Matrix4().makeTranslation(-0.13, 0.39, 0)),
      normalizeForMerge(new THREE.BoxGeometry(0.22, 0.78, 0.22), new THREE.Matrix4().makeTranslation(0.13, 0.39, 0)),
      normalizeForMerge(new THREE.BoxGeometry(0.40, 0.19, 0.40), new THREE.Matrix4().makeTranslation(0, 1.79, 0)),
      normalizeForMerge(new THREE.BoxGeometry(0.54, 0.36, 0.32), new THREE.Matrix4().makeTranslation(0, 1.18, 0)),
    ];
    const gearGeo = mergeGeometries(gearGeos, false);
    gearGeos.forEach((g) => g.dispose());
    gearGeo.userData.sharedAsset = true;
    sharedRigidGeoCache.set('gear', gearGeo);

    const visorGeo = new THREE.BoxGeometry(0.28, 0.09, 0.04);
    visorGeo.translate(0, 1.66, -0.18);
    visorGeo.userData.sharedAsset = true;
    sharedRigidGeoCache.set('visor', visorGeo);
  }
  if (!sharedRigidMatCache.has(teamKey)) {
    const bodyMat = new THREE.MeshLambertMaterial({
      color: teamKey === 'blue' ? '#1e40af' : teamKey === 'red' ? '#991b1b' : '#475569',
    });
    bodyMat.userData.sharedAsset = true;
    const gearMat = new THREE.MeshLambertMaterial({ color: '#1f252e' });
    gearMat.userData.sharedAsset = true;
    const visorMat = new THREE.MeshBasicMaterial({
      color: teamKey === 'blue' ? '#22d3ee' : teamKey === 'red' ? '#f97316' : '#facc15',
    });
    visorMat.userData.sharedAsset = true;
    sharedRigidMatCache.set(teamKey, { bodyMat, gearMat, visorMat });
  }
  return {
    bodyGeo: sharedRigidGeoCache.get('body'),
    gearGeo: sharedRigidGeoCache.get('gear'),
    visorGeo: sharedRigidGeoCache.get('visor'),
    ...sharedRigidMatCache.get(teamKey),
  };
}

function makeBlobShadowMesh(g, shadowMode) {
  let blobShadow = null;
  const blobAssets = getSharedBlobShadow();
  if (blobAssets) {
    blobShadow = new THREE.Mesh(blobAssets.geo, blobAssets.mat);
    blobShadow.position.set(0, 0.025, 0);
    blobShadow.renderOrder = -1;
    blobShadow.castShadow = false;
    blobShadow.receiveShadow = false;
    blobShadow.visible = shadowMode === 'blob';
    blobShadow.userData.isBlobShadow = true;
    blobShadow.userData.sharedAsset = true;
    g.add(blobShadow);
  }
  return blobShadow;
}

function makeGlbSoldierRig(opts) {
  const { team = 'red', weaponId = 'm4a1', perf = false, castShadows = false, shadowMode = 'off', settings = {}, hw = {} } = opts;
  const g = new THREE.Group();
  const model = assetManager.cloneModel('soldier_base');
  if (!model) return makeRigidSoldierRig(opts);

  const hasEmbeddedMap = assetManager.hasEmbeddedMap('soldier_base');
  const teamMat = hasEmbeddedMap ? null : assetManager.getSoldierTeamMaterial(team, settings, hw);
  const lodMeshes = [];
  const shadowMeshes = [];
  const thermalMats = [];

  model.traverse((o) => {
    if (o.isSkinnedMesh || o.isMesh) {
      if (teamMat && o.name.startsWith('Soldier_LOD')) {
        o.material = teamMat;
      }
      o.castShadow = castShadows;
      o.receiveShadow = false;
      shadowMeshes.push(o);
      if (o.name.startsWith('Soldier_LOD')) {
        lodMeshes.push(o);
        o.visible = o.name === 'Soldier_LOD0';
        o.frustumCulled = false; // Avoid skinning bounding-box cull pop-in during death/aim clips
      }
      thermalMats.push({ mesh: o, origMat: o.material });
    }
  });
  lodMeshes.sort((a, b) => a.name.localeCompare(b.name));
  g.add(model);

  // Attach 1-draw-call merged weapon to weapon_socket_R
  const wAsset = getSharedBotWeaponAsset(weaponId, perf);
  const weaponMesh = new THREE.Mesh(wAsset.geo, wAsset.mat);
  weaponMesh.scale.setScalar(0.84);
  weaponMesh.castShadow = castShadows;
  weaponMesh.receiveShadow = false;
  shadowMeshes.push(weaponMesh);
  thermalMats.push({ mesh: weaponMesh, origMat: wAsset.mat });

  const flashAsset = getSharedMuzzleFlash();
  const muzzleFlash = new THREE.Mesh(flashAsset.geo, flashAsset.mat);
  muzzleFlash.position.set(0, 0.02, wAsset.muzzleZ - 0.05);
  muzzleFlash.visible = false;
  muzzleFlash.userData.isMuzzleFlash = true;
  weaponMesh.add(muzzleFlash);

  const socket = model.getObjectByName('weapon_socket_R');
  if (socket) {
    socket.add(weaponMesh);
  } else {
    weaponMesh.position.set(0.24, 1.18, -0.45);
    g.add(weaponMesh);
  }

  // Team IFF diamond marker
  const mk = getSharedTeamMarker(team);
  const marker = new THREE.Mesh(mk.geo, mk.mat);
  marker.position.set(0, 2.12, 0);
  marker.userData.isMarker = true;
  g.add(marker);

  const blobShadow = makeBlobShadowMesh(g, shadowMode);

  // AnimationMixer + 6 clips
  const clips = assetManager.getAnimations('soldier_base');
  const mixer = new THREE.AnimationMixer(model);
  const actions = {};
  for (const clip of clips) {
    const act = mixer.clipAction(clip);
    if (clip.name === 'hit' || clip.name === 'aim_fire') {
      act.setLoop(THREE.LoopOnce, 1);
      act.clampWhenFinished = false;
    } else if (clip.name === 'death') {
      act.setLoop(THREE.LoopOnce, 1);
      act.clampWhenFinished = true;
    } else {
      act.setLoop(THREE.LoopRepeat, Infinity);
    }
    actions[clip.name] = act;
  }
  if (actions.idle) {
    actions.idle.play();
  }

  return {
    group: g,
    isSkinnedGlb: true,
    model,
    mixer,
    actions,
    activeLoco: 'idle',
    lodMeshes,
    currentLod: 0,
    leftLeg: null,
    rightLeg: null,
    weaponMesh,
    muzzleFlash,
    thermalMats,
    blobShadow,
    shadowMeshes,
    marker,
  };
}

function makeRigidSoldierRig(opts) {
  const { team = 'red', weaponId = 'm4a1', castShadows = false, shadowMode = 'off' } = opts;
  const g = new THREE.Group();
  const r = getSharedRigidAssets(team);

  const body = new THREE.Mesh(r.bodyGeo, r.bodyMat);
  const gear = new THREE.Mesh(r.gearGeo, r.gearMat);
  const visor = new THREE.Mesh(r.visorGeo, r.visorMat);
  body.castShadow = castShadows;
  gear.castShadow = castShadows;
  g.add(body, gear, visor);

  const wAsset = getSharedBotWeaponAsset(weaponId, true);
  const weaponMesh = new THREE.Mesh(wAsset.geo, wAsset.mat);
  weaponMesh.position.set(0.24, 1.16, -0.42);
  weaponMesh.scale.setScalar(0.84);
  weaponMesh.castShadow = castShadows;
  g.add(weaponMesh);

  const flashAsset = getSharedMuzzleFlash();
  const muzzleFlash = new THREE.Mesh(flashAsset.geo, flashAsset.mat);
  muzzleFlash.position.set(0, 0.02, wAsset.muzzleZ - 0.05);
  muzzleFlash.visible = false;
  muzzleFlash.userData.isMuzzleFlash = true;
  weaponMesh.add(muzzleFlash);

  const mk = getSharedTeamMarker(team);
  const marker = new THREE.Mesh(mk.geo, mk.mat);
  marker.position.set(0, 2.12, 0);
  g.add(marker);

  const blobShadow = makeBlobShadowMesh(g, shadowMode);
  const thermalMats = [
    { mesh: body, origMat: r.bodyMat },
    { mesh: gear, origMat: r.gearMat },
    { mesh: visor, origMat: r.visorMat },
    { mesh: weaponMesh, origMat: wAsset.mat },
  ];

  return {
    group: g,
    isSkinnedGlb: false,
    mixer: null,
    actions: {},
    activeLoco: 'idle',
    lodMeshes: [],
    currentLod: 0,
    leftLeg: null,
    rightLeg: null,
    weaponMesh,
    muzzleFlash,
    thermalMats,
    blobShadow,
    shadowMeshes: [body, gear, weaponMesh],
    marker,
  };
}

function makeGlbZombieRig(opts = {}) {
  const { zombieType = 'walker', castShadows = false, shadowMode = 'off', settings = {}, hw = {} } = opts;
  const assetId = `zombie_${zombieType}`;
  const model = assetManager.cloneModel(assetId);
  if (!model) return makeZombieMesh(opts);

  const g = new THREE.Group();
  const zt = ZOMBIE_TYPES[zombieType] || ZOMBIE_TYPES.walker;
  const hasEmbeddedMap = assetManager.hasEmbeddedMap(assetId);
  const zMat = hasEmbeddedMap ? null : assetManager.getZombieMaterial(zombieType, settings, hw);
  const lodMeshes = [];
  const shadowMeshes = [];
  const thermalMats = [];

  model.traverse((o) => {
    if (o.isSkinnedMesh || o.isMesh) {
      if (zMat && o.name.startsWith('Zombie_LOD')) {
        o.material = zMat;
      }
      o.castShadow = castShadows;
      o.receiveShadow = false;
      shadowMeshes.push(o);
      if (o.name.startsWith('Zombie_LOD')) {
        lodMeshes.push(o);
        o.visible = o.name === 'Zombie_LOD0';
        o.frustumCulled = false;
      }
      thermalMats.push({ mesh: o, origMat: o.material });
    }
  });
  lodMeshes.sort((a, b) => a.name.localeCompare(b.name));
  g.add(model);

  const blobShadow = makeBlobShadowMesh(g, shadowMode);
  g.scale.setScalar(zt.scale);

  const clips = assetManager.getAnimations(assetId);
  const mixer = new THREE.AnimationMixer(model);
  const actions = {};
  for (const clip of clips) {
    const act = mixer.clipAction(clip);
    if (clip.name === 'hit' || clip.name === 'attack') {
      act.setLoop(THREE.LoopOnce, 1);
      act.clampWhenFinished = false;
    } else if (clip.name === 'death') {
      act.setLoop(THREE.LoopOnce, 1);
      act.clampWhenFinished = true;
    } else {
      act.setLoop(THREE.LoopRepeat, Infinity);
    }
    actions[clip.name] = act;
  }
  if (actions.idle) actions.idle.play();

  return {
    group: g,
    isSkinnedGlb: true,
    model,
    mixer,
    actions,
    activeLoco: 'idle',
    lodMeshes,
    currentLod: 0,
    leftLeg: null,
    rightLeg: null,
    weaponMesh: null,
    muzzleFlash: null,
    thermalMats,
    blobShadow,
    shadowMeshes,
    marker: null,
  };
}

// Procedural humanoid fallback for Zombies (used only when headless/GLB unavailable)
function makeZombieMesh(opts = {}) {
  const { zombieType = 'walker', perf = false, castShadows = false, shadowMode = 'off' } = opts;
  const g = new THREE.Group();
  const Mat = perf ? THREE.MeshLambertMaterial : THREE.MeshStandardMaterial;
  const zt = ZOMBIE_TYPES[zombieType] || ZOMBIE_TYPES.walker;
  const bodyCol = zt.body;
  const skinCol = zt.head;
  const accentCol = zombieType === 'explosive' ? '#bef264' : zombieType === 'boss' ? '#facc15' : '#2d3a29';
  const visorCol = zombieType === 'boss' ? '#fde047' : '#ef4444';

  const mBody = new Mat({ color: bodyCol });
  const mAccent = new Mat({ color: accentCol });
  const mSkin = new Mat({ color: skinCol });
  const mDark = new Mat({ color: '#1f2329' });
  const mVisor = new THREE.MeshBasicMaterial({ color: visorCol });

  const shadowMeshes = [];
  const registerBodyPart = (mesh) => {
    mesh.castShadow = castShadows;
    mesh.receiveShadow = false;
    shadowMeshes.push(mesh);
    return mesh;
  };

  const leftLeg = registerBodyPart(new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.78, 0.24), mDark));
  leftLeg.position.set(-0.14, 0.39, 0);
  g.add(leftLeg);
  const rightLeg = registerBodyPart(new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.78, 0.24), mDark));
  rightLeg.position.set(0.14, 0.39, 0);
  g.add(rightLeg);

  const torso = registerBodyPart(new THREE.Mesh(new THREE.BoxGeometry(0.56, 0.68, 0.30), mBody));
  torso.position.set(0, 1.12, 0);
  g.add(torso);
  const vest = new THREE.Mesh(new THREE.BoxGeometry(0.60, 0.44, 0.34), mAccent);
  vest.position.set(0, 1.16, 0);
  g.add(vest);

  const head = registerBodyPart(new THREE.Mesh(new THREE.BoxGeometry(0.36, 0.36, 0.36), mSkin));
  head.position.set(0, 1.66, 0);
  g.add(head);

  const eyeL = new THREE.Mesh(new THREE.BoxGeometry(0.07, 0.05, 0.04), mVisor);
  eyeL.position.set(-0.08, 1.68, -0.19);
  g.add(eyeL);
  const eyeR = eyeL.clone();
  eyeR.position.x = 0.08;
  g.add(eyeR);

  const armL = registerBodyPart(new THREE.Mesh(new THREE.BoxGeometry(0.18, 0.56, 0.18), mBody));
  const armR = registerBodyPart(new THREE.Mesh(new THREE.BoxGeometry(0.18, 0.56, 0.18), mBody));
  armL.position.set(-0.36, 1.28, -0.22);
  armL.rotation.x = Math.PI * 0.42;
  armR.position.set(0.36, 1.28, -0.22);
  armR.rotation.x = Math.PI * 0.42;
  g.add(armL, armR);

  const blobShadow = makeBlobShadowMesh(g, shadowMode);
  g.scale.setScalar(zt.scale);

  const thermalMats = [];
  g.traverse((o) => {
    if (o.isMesh && o.material && o.material.color && !o.userData?.isBlobShadow) {
      thermalMats.push({ mesh: o, origMat: o.material });
    }
  });

  return {
    group: g,
    isSkinnedGlb: false,
    mixer: null,
    actions: {},
    activeLoco: 'idle',
    lodMeshes: [],
    currentLod: 0,
    leftLeg,
    rightLeg,
    muzzleFlash: null,
    thermalMats,
    blobShadow,
    shadowMeshes,
    marker: null,
  };
}

export class BotEntity {
  constructor(id, opts) {
    this.id = id;
    this.name = opts.name || BOT_NAMES[id % BOT_NAMES.length];
    this.team = opts.team || 'red';
    this.isZombie = Boolean(opts.isZombie);
    this.zombieType = opts.zombieType || 'walker';
    this.isSupportBot = Boolean(opts.isSupportBot);
    this.weaponId = opts.weaponId || 'm4a1';
    this.difficulty = opts.difficulty || 'normal';

    const zDef = this.isZombie ? (ZOMBIE_TYPES[this.zombieType] || ZOMBIE_TYPES.walker) : null;
    this.maxHealth = zDef ? zDef.hp * (opts.waveMult || 1) : 100;
    this.health = this.maxHealth;
    this.armor = this.isZombie ? 0 : (opts.brMode ? 50 : 25);
    this.speed = zDef ? zDef.speed : (this.isSupportBot ? 6.6 : 6.1);
    this.damage = zDef ? zDef.dmg : (this.difficulty === 'hard' ? 14 : this.difficulty === 'easy' ? 7 : 10);
    this.pointsValue = zDef ? zDef.points : 100;
    this.radius = 0.52 * (zDef ? zDef.scale : 1);
    this.height = 1.9 * (zDef ? zDef.scale : 1);

    this.pos = new THREE.Vector3();
    this.yaw = 0;
    this.alive = true;
    this.respawnTimer = 0;
    this.ragdollTimer = 0;
    this.muzzleFlashTimer = 0;
    this.fireCooldown = 0.4 + Math.random() * 0.5;
    this.attackCooldown = 0;
    this.burnTimer = 0;
    this.burnTick = 0;
    this.flashTimer = 0;
    this.stunTimer = 0;
    this.walkPhase = Math.random() * 6.28;
    this.currentSpeed = 0;
    this.waypointIdx = -1;
    this.stuckTimer = 0;
    this.lastPos = new THREE.Vector3();
    this.strafeDir = Math.random() < 0.5 ? -1 : 1;
    this.strafeTimer = 1.2 + Math.random() * 1.5;

    this.kills = 0;
    this.deaths = 0;
    this.carryingFlag = null;
    this.isBot = true;
    this._dropSpawnedForDeath = false;
    this.perf = Boolean(opts.perf);

    // Ammo & environmental interaction state for armed bots
    const wDef = !this.isZombie ? (WEAPON_BY_ID[this.weaponId] || WEAPON_BY_ID.m4a1) : null;
    this.magSize = wDef ? Math.max(4, wDef.stats.magSize) : 0;
    this.reserveMax = wDef ? Math.max(this.magSize * 2, wDef.stats.reserve) : 0;
    this.mag = this.magSize;
    this.reserve = this.reserveMax;
    this.reloadTimer = 0;
    this.resupplyCount = 0;
    this.pickupCount = 0;
    this.lastWeaponName = wDef?.name || 'Rifle';

    this.shadowMode = opts.shadowMode || (opts.castShadows ? 'low' : 'off');
    const useZombieGlb = this.isZombie && assetManager.has(`zombie_${this.zombieType}`);
    const useRigidFallback = !this.isZombie && (opts.graphicsPreset === 'ultra_low' || !assetManager.has('soldier_base'));
    const rig = this.isZombie
      ? (useZombieGlb
        ? makeGlbZombieRig({
          zombieType: this.zombieType,
          castShadows: Boolean(opts.castShadows),
          shadowMode: this.shadowMode,
          settings: opts.settings || {},
          hw: opts.hw || {},
        })
        : makeZombieMesh({
          zombieType: this.zombieType,
          perf: this.perf,
          castShadows: Boolean(opts.castShadows),
          shadowMode: this.shadowMode,
        }))
      : useRigidFallback
        ? makeRigidSoldierRig({
          team: this.team,
          weaponId: this.weaponId,
          castShadows: Boolean(opts.castShadows),
          shadowMode: this.shadowMode,
        })
        : makeGlbSoldierRig({
          team: this.team,
          weaponId: this.weaponId,
          perf: this.perf,
          castShadows: Boolean(opts.castShadows),
          shadowMode: this.shadowMode,
          settings: opts.settings || {},
          hw: opts.hw || {},
        });

    this.mesh = rig.group;
    this.rig = rig;
    this.mesh.userData.botRef = this;
  }

  setWeapon(weaponId, perf = this.perf) {
    if (this.isZombie) return;
    const wDef = WEAPON_BY_ID[weaponId] || WEAPON_BY_ID.m4a1;
    this.weaponId = wDef.id;
    this.lastWeaponName = wDef.name;
    this.magSize = Math.max(4, wDef.stats.magSize);
    this.reserveMax = Math.max(this.magSize * 2, wDef.stats.reserve);
    this.mag = this.magSize;
    this.reserve = this.reserveMax;
    this.reloadTimer = 0;

    // Tune bot per-shot damage slightly by weapon category while keeping fair ttk
    const diffScale = this.difficulty === 'hard' ? 1.35 : this.difficulty === 'easy' ? 0.72 : 1.0;
    const catBase = wDef.category === 'sniper' ? 24 : wDef.category === 'shotgun' ? 15 : wDef.category === 'dmr' ? 16 : wDef.category === 'lmg' ? 11 : wDef.category === 'smg' ? 8 : 10;
    this.damage = Math.max(6, Math.round(catBase * diffScale));

    if (this.rig?.weaponMesh) {
      const wAsset = getSharedBotWeaponAsset(wDef.id, perf);
      this.rig.weaponMesh.geometry = wAsset.geo;
      if (this.rig.muzzleFlash) {
        this.rig.muzzleFlash.position.set(0, 0.02, wAsset.muzzleZ - 0.05);
      }
    }
  }

  needsAmmo() {
    if (this.isZombie || this.magSize <= 0) return false;
    return this.mag + this.reserve <= Math.ceil(this.magSize * 0.5);
  }

  refillAmmo() {
    if (this.isZombie) return;
    this.mag = this.magSize;
    this.reserve = this.reserveMax;
    this.reloadTimer = 0;
  }

  setShadowMode(mode) {
    this.shadowMode = mode || 'off';
    const dynamic = mode === 'low' || mode === 'medium' || mode === 'high';
    if (this.rig.blobShadow) {
      this.rig.blobShadow.visible = mode === 'blob' && this.alive;
    }
    if (this.rig.shadowMeshes) {
      for (const m of this.rig.shadowMeshes) {
        m.castShadow = dynamic;
        m.receiveShadow = false;
      }
    }
  }

  _playLocomotion(name) {
    if (!this.rig.mixer || !this.rig.actions[name]) return;
    if (this.rig.activeLoco === name) return;
    const prev = this.rig.actions[this.rig.activeLoco];
    const next = this.rig.actions[name];
    next.reset().setEffectiveWeight(1).play();
    if (prev && prev !== next) {
      prev.crossFadeTo(next, 0.16, false);
    }
    this.rig.activeLoco = name;
  }

  triggerShootFx() {
    this.muzzleFlashTimer = 0.055;
    if (this.rig.muzzleFlash) {
      this.rig.muzzleFlash.visible = true;
      this.rig.muzzleFlash.rotation.z = Math.random() * 6.28;
    }
    if (this.alive && this.rig.actions.aim_fire) {
      this.rig.actions.aim_fire.reset().setEffectiveWeight(0.85).play();
    }
  }

  triggerZombieAttack() {
    if (this.alive && this.rig.actions.attack) {
      this.rig.actions.attack.reset().setEffectiveWeight(0.95).play();
    }
  }

  spawnAt(x, y, z) {
    this.pos.set(x, y, z);
    this.lastPos.copy(this.pos);
    this.health = this.maxHealth;
    this.armor = this.isZombie ? 0 : 25;
    this.alive = true;
    this._dropSpawnedForDeath = false;
    this.carryingFlag = null;
    this.ragdollTimer = 0;
    this.muzzleFlashTimer = 0;
    this.burnTimer = 0;
    this.flashTimer = 0;
    this.stunTimer = 0;
    this.currentSpeed = 0;
    if (!this.isZombie) this.refillAmmo();
    if (this.rig.muzzleFlash) this.rig.muzzleFlash.visible = false;
    if (this.rig.blobShadow) this.rig.blobShadow.visible = this.shadowMode === 'blob';
    if (this.rig.mixer) {
      this.rig.mixer.stopAllAction();
      this.rig.mixer.setTime(0);
      this.rig.activeLoco = 'idle';
      if (this.rig.actions.idle) this.rig.actions.idle.reset().play();
      this.rig.mixer.update(0);
    }
    this.mesh.rotation.set(0, this.yaw, 0);
    this.mesh.position.copy(this.pos);
    this.mesh.visible = true;
  }

  takeDamage(amount, armorPen = 0.45) {
    if (!this.alive) return false;
    let rem = amount;
    if (this.armor > 0) {
      const abs = rem * (1 - armorPen * 0.5);
      const lost = Math.min(this.armor, abs);
      this.armor -= lost;
      rem -= lost * 0.8;
    }
    this.health -= rem;
    if (this.health <= 0) {
      this.health = 0;
      this.alive = false;
      this.deaths += 1;
      this.ragdollTimer = this.rig.isSkinnedGlb ? 0.95 : 0.75;
      this.respawnTimer = this.isZombie ? 999 : 3.2;
      if (this.rig.muzzleFlash) this.rig.muzzleFlash.visible = false;
      if (this.rig.blobShadow) this.rig.blobShadow.visible = false;
      if (this.rig.mixer && this.rig.actions.death) {
        this.rig.mixer.stopAllAction();
        this.rig.actions.death.reset().setEffectiveWeight(1).play();
        this.rig.activeLoco = 'death';
      }
      return true;
    }
    if (this.rig.mixer && this.rig.actions.hit) {
      this.rig.actions.hit.reset().setEffectiveWeight(0.9).play();
    }
    return false;
  }

  setThermalHighlight(enabled, thermalMat) {
    for (const entry of this.rig.thermalMats) {
      entry.mesh.material = enabled ? thermalMat : entry.origMat;
    }
  }

  updateVisuals(dt, playerPos, lodBias = 1.0, frameCounter = 0) {
    if (this.muzzleFlashTimer > 0) {
      this.muzzleFlashTimer = Math.max(0, this.muzzleFlashTimer - dt);
      if (this.rig.muzzleFlash) {
        this.rig.muzzleFlash.visible = this.muzzleFlashTimer > 0 && this.alive;
      }
    }

    if (this.rig.mixer) {
      if (this.alive) {
        const runThresh = this.isZombie ? 4.0 : 4.2;
        const targetClip = this.currentSpeed > runThresh ? 'run' : this.currentSpeed > 0.35 ? 'walk' : 'idle';
        this._playLocomotion(targetClip);
      }
      this.rig.mixer.update(dt);
    }

    // Distance-based LOD toggling every 6 frames
    if (this.rig.lodMeshes.length > 1 && playerPos && (frameCounter % 6 === Math.abs(this.id) % 6)) {
      const distSq = this.pos.distanceToSquared(playerPos);
      const biasInv = 1 / Math.max(0.5, lodBias || 1.0);
      const t0 = (18 * biasInv) ** 2;
      const t1 = (38 * biasInv) ** 2;
      const nextLod = distSq < t0 ? 0 : distSq < t1 ? 1 : Math.min(2, this.rig.lodMeshes.length - 1);
      if (nextLod !== this.rig.currentLod) {
        this.rig.currentLod = nextLod;
        for (let i = 0; i < this.rig.lodMeshes.length; i++) {
          this.rig.lodMeshes[i].visible = i === nextLod;
        }
      }
    }
  }

  updateAI(dt, ctx) {
    if (!this.alive) {
      if (!this.isZombie && !this.isSupportBot && !this._dropSpawnedForDeath && ctx.onBotEliminated) {
        this._dropSpawnedForDeath = true;
        ctx.onBotEliminated(this);
      }
      if (this.ragdollTimer > 0) {
        this.ragdollTimer = Math.max(0, this.ragdollTimer - dt);
        if (!this.rig.isSkinnedGlb) {
          this.mesh.rotation.x = Math.min(Math.PI / 2, this.mesh.rotation.x + dt * 4.5);
          this.mesh.position.y = Math.max(this.pos.y - 0.1, this.mesh.position.y - dt * 0.4);
        }
      } else if (this.isZombie) {
        this.mesh.visible = false;
      }
      if (!this.isZombie && !ctx.brMode) {
        this.respawnTimer -= dt;
      }
      return;
    }

    if (this.burnTimer > 0) {
      this.burnTimer -= dt;
      this.burnTick -= dt;
      if (this.burnTick <= 0) {
        this.burnTick = 0.45;
        const died = this.takeDamage(12, 0.9);
        if (died && ctx.onBotKilled) ctx.onBotKilled(this, 'player', false, 'Incendiaria');
        if (!this.alive) return;
      }
    }
    this.flashTimer = Math.max(0, this.flashTimer - dt);
    this.stunTimer = Math.max(0, this.stunTimer - dt);
    this.fireCooldown = Math.max(0, this.fireCooldown - dt);
    this.attackCooldown = Math.max(0, this.attackCooldown - dt);
    if (!this.isZombie && this.reloadTimer > 0) {
      this.reloadTimer -= dt;
      if (this.reloadTimer <= 0) {
        this.reloadTimer = 0;
        const need = this.magSize - this.mag;
        const take = Math.min(need, this.reserve);
        this.mag += take;
        this.reserve -= take;
      }
    }

    const effSpeed = this.speed * (this.stunTimer > 0 ? 0.45 : 1.0);
    const target = ctx.findTarget(this);
    const distToTarget = target ? Math.hypot(target.pos.x - this.pos.x, target.pos.z - this.pos.z) : Infinity;

    const canSee = target && !this.flashTimer && distToTarget < (this.isZombie ? 90 : 54)
      && ctx.hasLineOfSight(this.pos, target.pos, true);

    // Environmental interaction: armed bots low on ammo seek nearby dropped weapons or supply stations
    let supplyGoal = null;
    if (!this.isZombie && this.needsAmmo() && ctx.getBotSupplyOrWeaponGoal) {
      if (distToTarget > 6.0 || (this.mag + this.reserve <= 0)) {
        supplyGoal = ctx.getBotSupplyOrWeaponGoal(this);
        if (supplyGoal) {
          const sd = Math.hypot(supplyGoal.x - this.pos.x, supplyGoal.z - this.pos.z);
          if (supplyGoal.kind === 'drop' && sd < 2.5 && ctx.tryBotPickupWeapon) {
            if (ctx.tryBotPickupWeapon(this)) {
              this.pickupCount += 1;
              supplyGoal = null;
            }
          } else if (supplyGoal.kind === 'station' && sd < 3.2 && ctx.tryBotResupply) {
            if (ctx.tryBotResupply(this)) {
              this.resupplyCount += 1;
              supplyGoal = null;
            }
          }
        }
      }
    }

    let goalX = null, goalZ = null;
    if (supplyGoal) {
      goalX = supplyGoal.x;
      goalZ = supplyGoal.z;
    } else if (this.isZombie && target) {
      goalX = target.pos.x;
      goalZ = target.pos.z;
    } else if (this.isSupportBot && ctx.player.alive) {
      const pd = Math.hypot(ctx.player.pos.x - this.pos.x, ctx.player.pos.z - this.pos.z);
      if (pd > 9) {
        goalX = ctx.player.pos.x + (this.id % 2 === 0 ? 3.5 : -3.5);
        goalZ = ctx.player.pos.z + 2.5;
      } else if (target && distToTarget > 12) {
        goalX = target.pos.x;
        goalZ = target.pos.z;
      }
    } else if (ctx.getModeGoal) {
      const mg = ctx.getModeGoal(this);
      if (mg) {
        goalX = mg.x;
        goalZ = mg.z;
      }
    }

    if (goalX === null && target) {
      goalX = target.pos.x;
      goalZ = target.pos.z;
    }

    let moveX = 0, moveZ = 0;
    if (goalX !== null && goalZ !== null) {
      const gd = Math.hypot(goalX - this.pos.x, goalZ - this.pos.z);
      let steerX = goalX, steerZ = goalZ;
      const needWaypoints = ctx.mapData.waypoints.length > 0
        && (this.isZombie ? (!canSee && gd > 8) : gd > 14);
      if (needWaypoints) {
        if (this.waypointIdx < 0 || this.stuckTimer > 0.7) {
          this.waypointIdx = pickNearestWaypoint(ctx.mapData.waypoints, this.pos.x, this.pos.z);
          this.stuckTimer = 0;
        }
        const wp = ctx.mapData.waypoints[this.waypointIdx];
        if (wp) {
          const wd = Math.hypot(wp.x - this.pos.x, wp.z - this.pos.z);
          if (wd < 3.4 && wp.neighbors.length > 0) {
            let bestN = wp.neighbors[0];
            let bestScore = Infinity;
            for (const ni of wp.neighbors) {
              const nw = ctx.mapData.waypoints[ni];
              const s = Math.hypot(nw.x - goalX, nw.z - goalZ) + Math.random() * (this.isZombie ? 4 : 8);
              if (s < bestScore) { bestScore = s; bestN = ni; }
            }
            this.waypointIdx = bestN;
          }
          steerX = wp.x;
          steerZ = wp.z;
        }
      }
      const dx = steerX - this.pos.x;
      const dz = steerZ - this.pos.z;
      const dl = Math.hypot(dx, dz) || 1;
      moveX = dx / dl;
      moveZ = dz / dl;
    }

    if (this.isZombie && target && distToTarget < (this.zombieType === 'boss' ? 3.2 : 2.35)) {
      if (this.attackCooldown <= 0) {
        this.attackCooldown = 0.95;
        this.triggerZombieAttack();
        ctx.applyZombieHit(this, target);
      }
      moveX = 0; moveZ = 0;
    } else if (!this.isZombie && !supplyGoal && canSee && target && this.flashTimer <= 0) {
      this.strafeTimer -= dt;
      if (this.strafeTimer <= 0) {
        this.strafeDir = -this.strafeDir;
        this.strafeTimer = 1.1 + Math.random() * 1.4;
      }
      const toX = target.pos.x - this.pos.x;
      const toZ = target.pos.z - this.pos.z;
      const targetYaw = Math.atan2(-toX, -toZ);
      this.yaw = lerpAngle(this.yaw, targetYaw, dt * 8);

      const perpX = -Math.cos(this.yaw) * this.strafeDir;
      const perpZ = Math.sin(this.yaw) * this.strafeDir;
      if (distToTarget < 16) {
        moveX = perpX * 0.72;
        moveZ = perpZ * 0.72;
      } else {
        moveX = moveX * 0.65 + perpX * 0.45;
        moveZ = moveZ * 0.65 + perpZ * 0.45;
      }

      if (this.fireCooldown <= 0 && this.reloadTimer <= 0) {
        if (this.mag <= 0) {
          if (this.reserve > 0) this.reloadTimer = 1.5;
        } else {
          const diffRate = this.difficulty === 'hard' ? 0.24 : this.difficulty === 'easy' ? 0.62 : 0.4;
          this.fireCooldown = this.isSupportBot ? 0.28 + Math.random() * 0.14 : diffRate + Math.random() * 0.22;
          this.mag = Math.max(0, this.mag - 1);
          ctx.botShoot(this, target);
        }
      }
    } else if (Math.hypot(moveX, moveZ) > 0.1) {
      const targetYaw = Math.atan2(-moveX, -moveZ);
      this.yaw = lerpAngle(this.yaw, targetYaw, dt * 6);
    }

    const nextX = this.pos.x + moveX * effSpeed * dt;
    const nextZ = this.pos.z + moveZ * effSpeed * dt;
    const bound = ctx.mapData.halfSize - 1.0;

    if (!collidesWall(ctx.mapData, nextX, this.pos.y, this.pos.z, this.radius)) {
      this.pos.x = Math.max(-bound, Math.min(bound, nextX));
    } else {
      this.stuckTimer += dt;
    }
    if (!collidesWall(ctx.mapData, this.pos.x, this.pos.y, nextZ, this.radius)) {
      this.pos.z = Math.max(-bound, Math.min(bound, nextZ));
    } else {
      this.stuckTimer += dt;
    }

    if (this.stuckTimer > 1.2) {
      this.stuckTimer = 0;
      const rx = this.pos.x + (Math.random() - 0.5) * 2.2;
      const rz = this.pos.z + (Math.random() - 0.5) * 2.2;
      if (!collidesWall(ctx.mapData, rx, this.pos.y, rz, this.radius)) {
        this.pos.x = rx;
        this.pos.z = rz;
      }
    }

    const gy = sampleGroundHeight(ctx.mapData, this.pos.x, this.pos.z, this.pos.y);
    this.pos.y += (gy - this.pos.y) * Math.min(1, dt * 12);

    const moved = Math.hypot(this.pos.x - this.lastPos.x, this.pos.z - this.lastPos.z);
    this.lastPos.copy(this.pos);
    this.currentSpeed = dt > 1e-4 ? moved / dt : 0;

    // Legacy procedural leg swing only for zombies
    if (this.rig.leftLeg && this.rig.rightLeg) {
      if (moved > 0.008) {
        this.walkPhase += dt * (this.isZombie ? 7.5 : 10.5);
        this.rig.leftLeg.rotation.x = Math.sin(this.walkPhase) * 0.52;
        this.rig.rightLeg.rotation.x = -Math.sin(this.walkPhase) * 0.52;
      } else {
        this.rig.leftLeg.rotation.x *= 0.85;
        this.rig.rightLeg.rotation.x *= 0.85;
      }
    }

    this.mesh.position.copy(this.pos);
    this.mesh.rotation.set(0, this.yaw, 0);
  }
}

function collidesWall(mapData, x, y, z, r) {
  for (const c of mapData.colliders) {
    if (y + 1.6 <= c.minY + 0.1 || y >= c.maxY - 0.65) continue;
    if (x + r > c.minX && x - r < c.maxX && z + r > c.minZ && z - r < c.maxZ) return true;
  }
  return false;
}

function pickNearestWaypoint(waypoints, x, z) {
  let best = 0, bestD = Infinity;
  for (let i = 0; i < waypoints.length; i++) {
    const d = Math.hypot(waypoints[i].x - x, waypoints[i].z - z);
    if (d < bestD) { bestD = d; best = i; }
  }
  return best;
}

function lerpAngle(a, b, t) {
  let diff = ((b - a + Math.PI) % (Math.PI * 2)) - Math.PI;
  if (diff < -Math.PI) diff += Math.PI * 2;
  return a + diff * Math.min(1, t);
}

export function pickZombieTypeForWave(wave) {
  const r = Math.random();
  if (wave >= 5 && r < 0.08) return 'boss';
  if (wave >= 3 && r < 0.2) return 'brute';
  if (wave >= 2 && r < 0.34) return 'explosive';
  if (r < 0.62 && wave >= 2) return 'runner';
  return 'walker';
}
