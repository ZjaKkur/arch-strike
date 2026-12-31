// Reproducible GLB Asset Generator for Arch Strike 2.0 Vertical Slice (Node 22 + Three.js GLTFExporter)
// Generates real SkinnedMesh + AnimationClip characters/arms, socket-based M4A1/P320 + attachments,
// Dust Arena modular PBR props, and writes assets/ASSETS_MANIFEST.json.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import * as THREE from 'three';
import { GLTFExporter } from 'three/examples/jsm/exporters/GLTFExporter.js';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';

// Minimal FileReader polyfill so GLTFExporter works cleanly in Node 22
if (typeof globalThis.FileReader === 'undefined') {
  globalThis.FileReader = class FileReader {
    readAsArrayBuffer(blob) {
      blob.arrayBuffer().then((buf) => {
        this.result = buf;
        this.onloadend?.({ target: this });
        this.onload?.({ target: this });
      });
    }
    readAsDataURL(blob) {
      blob.arrayBuffer().then((buf) => {
        this.result = `data:${blob.type || 'application/octet-stream'};base64,${Buffer.from(buf).toString('base64')}`;
        this.onloadend?.({ target: this });
        this.onload?.({ target: this });
      });
    }
  };
}

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(__dirname, '..');
const OUT_ROOT = path.join(REPO_ROOT, 'public', 'assets', 'models');
const MANIFEST_PATH = path.join(REPO_ROOT, 'assets', 'ASSETS_MANIFEST.json');

const exporter = new GLTFExporter();
const manifestEntries = [];

function ensureDir(dirPath) {
  fs.mkdirSync(dirPath, { recursive: true });
}

function countTriangles(root) {
  let tris = 0;
  root.traverse((o) => {
    if (!o.isMesh || !o.geometry) return;
    const g = o.geometry;
    tris += g.index ? g.index.count / 3 : (g.attributes.position?.count || 0) / 3;
  });
  return Math.round(tris);
}

function collectNames(root, predicate) {
  const names = [];
  root.traverse((o) => {
    if (predicate(o) && o.name) names.push(o.name);
  });
  return names;
}

function normalizeGeo(rawGeo, mat4 = null, uvRect = null) {
  const g = rawGeo.index ? rawGeo.toNonIndexed() : rawGeo.clone();
  if (mat4) g.applyMatrix4(mat4);
  if (!g.attributes.normal) g.computeVertexNormals();
  if (!g.attributes.uv) {
    const count = g.attributes.position.count;
    g.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(count * 2), 2));
  }
  if (uvRect) {
    const [u0, v0, u1, v1] = uvRect;
    const uv = g.attributes.uv;
    for (let i = 0; i < uv.count; i++) {
      uv.setXY(i, u0 + uv.getX(i) * (u1 - u0), v0 + uv.getY(i) * (v1 - v0));
    }
    uv.needsUpdate = true;
  }
  for (const key of Object.keys(g.attributes)) {
    if (key !== 'position' && key !== 'normal' && key !== 'uv') {
      g.deleteAttribute(key);
    }
  }
  return g;
}

function makeTransform(x = 0, y = 0, z = 0, rx = 0, ry = 0, rz = 0, sx = 1, sy = 1, sz = 1) {
  const m = new THREE.Matrix4();
  const q = new THREE.Quaternion().setFromEuler(new THREE.Euler(rx, ry, rz));
  m.compose(new THREE.Vector3(x, y, z), q, new THREE.Vector3(sx, sy, sz));
  return m;
}

function attachSkin(geo, boneIdxA, boneIdxB = null, weightFn = null) {
  const pos = geo.attributes.position;
  const count = pos.count;
  const si = new Uint16Array(count * 4);
  const sw = new Float32Array(count * 4);
  for (let i = 0; i < count; i++) {
    if (boneIdxB !== null && weightFn) {
      const wB = Math.max(0, Math.min(1, weightFn(pos.getX(i), pos.getY(i), pos.getZ(i))));
      si[i * 4] = boneIdxA;
      si[i * 4 + 1] = boneIdxB;
      sw[i * 4] = 1 - wB;
      sw[i * 4 + 1] = wB;
    } else {
      si[i * 4] = boneIdxA;
      sw[i * 4] = 1.0;
    }
  }
  geo.setAttribute('skinIndex', new THREE.Uint16BufferAttribute(si, 4));
  geo.setAttribute('skinWeight', new THREE.Float32BufferAttribute(sw, 4));
  return geo;
}

function addSocket(parent, name, x = 0, y = 0, z = 0, rx = 0, ry = 0, rz = 0) {
  const s = new THREE.Object3D();
  s.name = name;
  s.position.set(x, y, z);
  if (rx || ry || rz) s.rotation.set(rx, ry, rz);
  parent.add(s);
  return s;
}

function quatTrack(boneName, times, eulerTriples) {
  const values = [];
  const q = new THREE.Quaternion();
  const e = new THREE.Euler();
  for (const [rx, ry, rz] of eulerTriples) {
    e.set(rx, ry, rz, 'XYZ');
    q.setFromEuler(e);
    values.push(q.x, q.y, q.z, q.w);
  }
  return new THREE.QuaternionKeyframeTrack(`${boneName}.quaternion`, times, values);
}

function posTrack(boneName, times, vecTriples) {
  const values = [];
  for (const [x, y, z] of vecTriples) values.push(x, y, z);
  return new THREE.VectorKeyframeTrack(`${boneName}.position`, times, values);
}

function mergeList(geos) {
  const merged = mergeGeometries(geos, false);
  if (!merged) throw new Error('mergeGeometries returned null!');
  for (const g of geos) g.dispose();
  return merged;
}

async function exportGlb(id, relPath, scene, { animations = [], lodLevels = 1, category = 'prop', extra = {} } = {}) {
  const fullPath = path.join(OUT_ROOT, relPath);
  ensureDir(path.dirname(fullPath));
  const arrayBuf = await exporter.parseAsync(scene, { binary: true, animations });
  const buf = Buffer.from(arrayBuf);
  fs.writeFileSync(fullPath, buf);

  const tris = countTriangles(scene);
  const sizeKB = +(buf.byteLength / 1024).toFixed(2);
  const bones = collectNames(scene, (o) => o.isBone).length;
  const sockets = collectNames(scene, (o) => !o.isMesh && !o.isBone && (/^(socket_|grip_|eye_point|muzzle_point|eject_point|weapon_socket_|laser_origin|flashlight_point|part_|reticle_mesh)/.test(o.name)));

  const entry = {
    id,
    path: `assets/models/${relPath.replace(/\\/g, '/')}`,
    category,
    author: 'Arch Strike First-Party Procedural Generator',
    license: 'MIT',
    triangles: tris,
    sizeKB,
    lodLevels,
    bones,
    animations: animations.map((a) => a.name),
    sockets,
    ...extra,
  };
  manifestEntries.push(entry);
  console.log(`GLB OK ${entry.id}: tris=${tris} size=${sizeKB}KB bones=${bones} anims=${entry.animations.length}`);
}

function makeMat(name, color, roughness = 0.62, metalness = 0.28, opts = {}) {
  return new THREE.MeshStandardMaterial({
    name,
    color,
    roughness,
    metalness,
    ...opts,
  });
}

// =========================================================================
// 1. TACTICAL SOLDIER GLB (24 bones, 3 SkinnedMesh LODs, 6 AnimationClips)
// =========================================================================
async function buildSoldierGlb() {
  const root = new THREE.Group();
  root.name = 'SoldierRoot';

  // 24-bone tactical armature
  const mkBone = (name, x, y, z, parent) => {
    const b = new THREE.Bone();
    b.name = name;
    b.position.set(x, y, z);
    if (parent) parent.add(b);
    return b;
  };
  const bRoot = mkBone('root', 0, 0, 0, null);
  const bHips = mkBone('hips', 0, 0.92, 0, bRoot);
  const bSpine = mkBone('spine', 0, 0.14, 0, bHips);
  const bChest = mkBone('chest', 0, 0.22, 0, bSpine);
  const bNeck = mkBone('neck', 0, 0.24, 0, bChest);
  const bHead = mkBone('head', 0, 0.10, 0, bNeck);
  const bClavL = mkBone('clavicle_L', -0.08, 0.18, 0, bChest);
  const bUpperArmL = mkBone('upperarm_L', -0.14, -0.02, 0, bClavL);
  const bForeArmL = mkBone('forearm_L', -0.02, -0.27, -0.02, bUpperArmL);
  const bHandL = mkBone('hand_L', 0, -0.25, -0.04, bForeArmL);
  const bClavR = mkBone('clavicle_R', 0.08, 0.18, 0, bChest);
  const bUpperArmR = mkBone('upperarm_R', 0.14, -0.02, 0, bClavR);
  const bForeArmR = mkBone('forearm_R', 0.02, -0.27, -0.02, bUpperArmR);
  const bHandR = mkBone('hand_R', 0, -0.25, -0.04, bForeArmR);
  const bThighL = mkBone('thigh_L', -0.11, -0.04, 0, bHips);
  const bCalfL = mkBone('calf_L', 0, -0.42, 0, bThighL);
  const bFootL = mkBone('foot_L', 0, -0.40, 0, bCalfL);
  const bToeL = mkBone('toe_L', 0, -0.04, -0.12, bFootL);
  const bThighR = mkBone('thigh_R', 0.11, -0.04, 0, bHips);
  const bCalfR = mkBone('calf_R', 0, -0.42, 0, bThighR);
  const bFootR = mkBone('foot_R', 0, -0.40, 0, bCalfR);
  const bToeR = mkBone('toe_R', 0, -0.04, -0.12, bFootR);
  const bPouchL = mkBone('gear_pouch_L', -0.14, -0.06, -0.15, bChest);
  const bPouchR = mkBone('gear_pouch_R', 0.14, -0.06, -0.15, bChest);

  // Weapon socket oriented -Z forward when arm raises forward (+PI/2 around X)
  addSocket(bHandR, 'weapon_socket_R', -0.02, -0.02, -0.10, -Math.PI / 2, 0, 0);

  const bones = [
    bRoot, bHips, bSpine, bChest, bNeck, bHead,
    bClavL, bUpperArmL, bForeArmL, bHandL,
    bClavR, bUpperArmR, bForeArmR, bHandR,
    bThighL, bCalfL, bFootL, bToeL,
    bThighR, bCalfR, bFootR, bToeR,
    bPouchL, bPouchR,
  ];
  const B = Object.fromEntries(bones.map((b, i) => [b.name, i]));
  root.add(bRoot);
  root.updateMatrixWorld(true);

  const worldPos = (bone) => {
    const v = new THREE.Vector3();
    bone.getWorldPosition(v);
    return v;
  };

  // UV Atlas Rects [u0, v0, u1, v1]
  const UV = {
    gear: [0.03, 0.03, 0.47, 0.47],
    uniform: [0.53, 0.03, 0.97, 0.47],
    vest: [0.03, 0.53, 0.47, 0.97],
    head: [0.53, 0.53, 0.74, 0.97],
    visor: [0.77, 0.53, 0.97, 0.97],
  };

  const buildSoldierParts = (lod) => {
    const parts = [];
    const seg = lod === 0 ? 10 : lod === 1 ? 7 : 5;
    const addPart = (geo, mat4, uvRect, boneA, boneB = null, wFn = null) => {
      const n = normalizeGeo(geo, mat4, uvRect);
      attachSkin(n, boneA, boneB, wFn);
      parts.push(n);
      geo.dispose();
    };

    const pHips = worldPos(bHips);
    const pSpine = worldPos(bSpine);
    const pChest = worldPos(bChest);
    const pHead = worldPos(bHead);
    const pUArmL = worldPos(bUpperArmL);
    const pFArmL = worldPos(bForeArmL);
    const pHandL = worldPos(bHandL);
    const pUArmR = worldPos(bUpperArmR);
    const pFArmR = worldPos(bForeArmR);
    const pHandR = worldPos(bHandR);
    const pThighL = worldPos(bThighL);
    const pCalfL = worldPos(bCalfL);
    const pFootL = worldPos(bFootL);
    const pThighR = worldPos(bThighR);
    const pCalfR = worldPos(bCalfR);
    const pFootR = worldPos(bFootR);

    // Pelvis & tactical belt
    addPart(new THREE.BoxGeometry(0.36, 0.18, 0.24), makeTransform(pHips.x, pHips.y + 0.01, pHips.z), UV.uniform, B.hips);
    if (lod <= 1) {
      addPart(new THREE.BoxGeometry(0.40, 0.075, 0.27), makeTransform(pHips.x, pHips.y + 0.07, pHips.z), UV.gear, B.hips);
      addPart(new THREE.BoxGeometry(0.08, 0.17, 0.12), makeTransform(pHips.x + 0.20, pHips.y - 0.12, pHips.z - 0.01), UV.gear, B.thigh_R);
    }

    // Abdomen + Chest + Plate carrier
    addPart(new THREE.BoxGeometry(0.34, 0.24, 0.22), makeTransform(pSpine.x, pSpine.y + 0.06, pSpine.z), UV.uniform, B.spine, B.chest, (_x, y) => (y - pSpine.y) / 0.22);
    addPart(new THREE.BoxGeometry(0.42, 0.34, 0.26), makeTransform(pChest.x, pChest.y + 0.06, pChest.z), UV.vest, B.chest);
    if (lod <= 1) {
      // Shoulder collar & beveled armor plates
      addPart(new THREE.BoxGeometry(0.36, 0.28, 0.06), makeTransform(pChest.x, pChest.y + 0.06, pChest.z - 0.14), UV.vest, B.chest);
      addPart(new THREE.BoxGeometry(0.32, 0.30, 0.09), makeTransform(pChest.x, pChest.y + 0.07, pChest.z + 0.15), UV.gear, B.chest);
      addPart(new THREE.BoxGeometry(0.24, 0.08, 0.22), makeTransform(pChest.x, pChest.y + 0.23, pChest.z), UV.gear, B.chest);
    }
    if (lod === 0) {
      // 3 front MOLLE mag pouches + radio + antenna + flank pouches
      for (let i = -1; i <= 1; i++) {
        addPart(new THREE.BoxGeometry(0.085, 0.14, 0.06), makeTransform(pChest.x + i * 0.105, pChest.y - 0.02, pChest.z - 0.18), UV.gear, B.chest);
      }
      addPart(new THREE.BoxGeometry(0.08, 0.12, 0.05), makeTransform(-0.14, pChest.y - 0.05, pChest.z - 0.16), UV.gear, B.gear_pouch_L);
      addPart(new THREE.BoxGeometry(0.08, 0.12, 0.05), makeTransform(0.14, pChest.y - 0.05, pChest.z - 0.16), UV.gear, B.gear_pouch_R);
      addPart(new THREE.CylinderGeometry(0.008, 0.01, 0.32, 6), makeTransform(-0.13, pChest.y + 0.28, pChest.z + 0.16), UV.gear, B.chest);
      addPart(new THREE.BoxGeometry(0.09, 0.15, 0.06), makeTransform(-0.12, pChest.y + 0.12, pChest.z + 0.19), UV.gear, B.chest);
    }

    // Neck & head + helmet + glowing visor goggles
    addPart(new THREE.CylinderGeometry(0.068, 0.075, 0.12, seg), makeTransform(0, pHead.y - 0.08, 0), UV.head, B.neck);
    addPart(new THREE.SphereGeometry(0.135, seg, Math.max(4, seg - 2)), makeTransform(0, pHead.y + 0.04, 0, 0, 0, 0, 0.94, 1.08, 0.98), UV.head, B.head);
    // Helmet dome
    addPart(new THREE.SphereGeometry(0.152, seg, Math.max(4, seg - 3), 0, Math.PI * 2, 0, Math.PI * 0.58), makeTransform(0, pHead.y + 0.065, 0.01, -0.08, 0, 0, 1.04, 0.98, 1.08), UV.gear, B.head);
    // Glowing tactical visor strip
    addPart(new THREE.BoxGeometry(0.20, 0.068, 0.065), makeTransform(0, pHead.y + 0.045, -0.118), UV.visor, B.head);
    if (lod <= 1) {
      // NVG shroud & side ears
      addPart(new THREE.BoxGeometry(0.065, 0.065, 0.04), makeTransform(0, pHead.y + 0.125, -0.145), UV.gear, B.head);
      addPart(new THREE.BoxGeometry(0.05, 0.09, 0.11), makeTransform(-0.145, pHead.y + 0.03, 0.02), UV.gear, B.head);
      addPart(new THREE.BoxGeometry(0.05, 0.09, 0.11), makeTransform(0.145, pHead.y + 0.03, 0.02), UV.gear, B.head);
    }

    // Helper for tapered limb segment
    const addLimb = (pA, pB, rTop, rBot, uv, boneA, boneB = null) => {
      const mid = pA.clone().lerp(pB, 0.5);
      const len = pA.distanceTo(pB);
      const dir = pB.clone().sub(pA).normalize();
      const q = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir);
      const m = new THREE.Matrix4().compose(mid, q, new THREE.Vector3(1, 1, 1));
      addPart(new THREE.CylinderGeometry(rTop, rBot, len * 1.06, seg), m, uv, boneA, boneB);
    };

    // Arms + shoulder pads + gloved hands
    addPart(new THREE.SphereGeometry(0.092, Math.max(5, seg - 2), 4), makeTransform(pUArmL.x, pUArmL.y + 0.01, pUArmL.z), UV.vest, B.upperarm_L);
    addPart(new THREE.SphereGeometry(0.092, Math.max(5, seg - 2), 4), makeTransform(pUArmR.x, pUArmR.y + 0.01, pUArmR.z), UV.vest, B.upperarm_R);
    addLimb(pUArmL, pFArmL, 0.068, 0.058, UV.uniform, B.upperarm_L);
    addLimb(pFArmL, pHandL, 0.056, 0.048, UV.uniform, B.forearm_L);
    addPart(new THREE.BoxGeometry(0.078, 0.10, 0.088), makeTransform(pHandL.x, pHandL.y - 0.02, pHandL.z - 0.01), UV.gear, B.hand_L);

    addLimb(pUArmR, pFArmR, 0.068, 0.058, UV.uniform, B.upperarm_R);
    addLimb(pFArmR, pHandR, 0.056, 0.048, UV.uniform, B.forearm_R);
    addPart(new THREE.BoxGeometry(0.078, 0.10, 0.088), makeTransform(pHandR.x, pHandR.y - 0.02, pHandR.z - 0.01), UV.gear, B.hand_R);

    if (lod === 0) {
      addPart(new THREE.BoxGeometry(0.09, 0.085, 0.075), makeTransform(pFArmL.x, pFArmL.y + 0.01, pFArmL.z + 0.025), UV.gear, B.forearm_L);
      addPart(new THREE.BoxGeometry(0.09, 0.085, 0.075), makeTransform(pFArmR.x, pFArmR.y + 0.01, pFArmR.z + 0.025), UV.gear, B.forearm_R);
    }

    // Legs + kneepads + combat boots
    addLimb(pThighL, pCalfL, 0.092, 0.076, UV.uniform, B.thigh_L);
    addLimb(pCalfL, pFootL, 0.074, 0.062, UV.uniform, B.calf_L);
    addPart(new THREE.BoxGeometry(0.115, 0.11, 0.24), makeTransform(pFootL.x, pFootL.y - 0.01, pFootL.z - 0.055), UV.gear, B.foot_L, B.toe_L, (_x, _y, z) => (z < pFootL.z - 0.08 ? 0.8 : 0.0));

    addLimb(pThighR, pCalfR, 0.092, 0.076, UV.uniform, B.thigh_R);
    addLimb(pCalfR, pFootR, 0.074, 0.062, UV.uniform, B.calf_R);
    addPart(new THREE.BoxGeometry(0.115, 0.11, 0.24), makeTransform(pFootR.x, pFootR.y - 0.01, pFootR.z - 0.055), UV.gear, B.foot_R, B.toe_R, (_x, _y, z) => (z < pFootR.z - 0.08 ? 0.8 : 0.0));

    if (lod <= 1) {
      addPart(new THREE.BoxGeometry(0.105, 0.11, 0.065), makeTransform(pCalfL.x, pCalfL.y - 0.01, pCalfL.z - 0.068), UV.gear, B.calf_L);
      addPart(new THREE.BoxGeometry(0.105, 0.11, 0.065), makeTransform(pCalfR.x, pCalfR.y - 0.01, pCalfR.z - 0.068), UV.gear, B.calf_R);
    }

    return mergeList(parts);
  };

  const matSoldier = makeMat('mat_soldier', '#cbd5e1', 0.68, 0.18);
  const skeleton = new THREE.Skeleton(bones);
  for (let lod = 0; lod < 3; lod++) {
    const geo = buildSoldierParts(lod);
    const mesh = new THREE.SkinnedMesh(geo, matSoldier);
    mesh.name = `Soldier_LOD${lod}`;
    mesh.bind(skeleton);
    root.add(mesh);
  }

  // 6 AnimationClips: idle, walk, run, aim_fire, hit, death
  const idleClip = new THREE.AnimationClip('idle', 2.0, [
    posTrack('hips', [0, 1.0, 2.0], [[0, 0.92, 0], [0, 0.905, 0], [0, 0.92, 0]]),
    quatTrack('spine', [0, 1.0, 2.0], [[0.03, 0, 0], [0.06, 0, 0], [0.03, 0, 0]]),
    quatTrack('upperarm_R', [0, 1.0, 2.0], [[1.16, 0.12, -0.08], [1.19, 0.12, -0.08], [1.16, 0.12, -0.08]]),
    quatTrack('forearm_R', [0, 1.0, 2.0], [[0.38, -0.08, 0], [0.36, -0.08, 0], [0.38, -0.08, 0]]),
    quatTrack('upperarm_L', [0, 1.0, 2.0], [[1.05, -0.45, 0.25], [1.08, -0.45, 0.25], [1.05, -0.45, 0.25]]),
    quatTrack('forearm_L', [0, 1.0, 2.0], [[0.42, -0.35, 0], [0.40, -0.35, 0], [0.42, -0.35, 0]]),
    quatTrack('head', [0, 1.0, 2.0], [[-0.02, 0.04, 0], [0.02, -0.04, 0], [-0.02, 0.04, 0]]),
  ]);

  const walkClip = new THREE.AnimationClip('walk', 0.88, [
    posTrack('hips', [0, 0.22, 0.44, 0.66, 0.88], [[0, 0.91, 0], [0, 0.94, 0], [0, 0.91, 0], [0, 0.94, 0], [0, 0.91, 0]]),
    quatTrack('thigh_L', [0, 0.22, 0.44, 0.66, 0.88], [[0.48, 0, 0], [0, 0, 0], [-0.46, 0, 0], [0.08, 0, 0], [0.48, 0, 0]]),
    quatTrack('calf_L', [0, 0.22, 0.44, 0.66, 0.88], [[-0.18, 0, 0], [-0.08, 0, 0], [-0.24, 0, 0], [-0.58, 0, 0], [-0.18, 0, 0]]),
    quatTrack('thigh_R', [0, 0.22, 0.44, 0.66, 0.88], [[-0.46, 0, 0], [0.08, 0, 0], [0.48, 0, 0], [0, 0, 0], [-0.46, 0, 0]]),
    quatTrack('calf_R', [0, 0.22, 0.44, 0.66, 0.88], [[-0.24, 0, 0], [-0.58, 0, 0], [-0.18, 0, 0], [-0.08, 0, 0], [-0.24, 0, 0]]),
    quatTrack('spine', [0, 0.44, 0.88], [[0.08, -0.05, 0], [0.08, 0.05, 0], [0.08, -0.05, 0]]),
    quatTrack('upperarm_R', [0, 0.44, 0.88], [[1.15, 0.12, -0.08], [1.21, 0.12, -0.08], [1.15, 0.12, -0.08]]),
    quatTrack('forearm_R', [0, 0.88], [[0.38, -0.08, 0], [0.38, -0.08, 0]]),
    quatTrack('upperarm_L', [0, 0.44, 0.88], [[1.05, -0.45, 0.25], [1.11, -0.45, 0.25], [1.05, -0.45, 0.25]]),
    quatTrack('forearm_L', [0, 0.88], [[0.42, -0.35, 0], [0.42, -0.35, 0]]),
  ]);

  const runClip = new THREE.AnimationClip('run', 0.60, [
    posTrack('hips', [0, 0.15, 0.30, 0.45, 0.60], [[0, 0.89, 0], [0, 0.96, 0], [0, 0.89, 0], [0, 0.96, 0], [0, 0.89, 0]]),
    quatTrack('thigh_L', [0, 0.15, 0.30, 0.45, 0.60], [[0.82, 0, 0], [0.1, 0, 0], [-0.72, 0, 0], [0.22, 0, 0], [0.82, 0, 0]]),
    quatTrack('calf_L', [0, 0.15, 0.30, 0.45, 0.60], [[-0.35, 0, 0], [-0.15, 0, 0], [-0.55, 0, 0], [-0.95, 0, 0], [-0.35, 0, 0]]),
    quatTrack('thigh_R', [0, 0.15, 0.30, 0.45, 0.60], [[-0.72, 0, 0], [0.22, 0, 0], [0.82, 0, 0], [0.1, 0, 0], [-0.72, 0, 0]]),
    quatTrack('calf_R', [0, 0.15, 0.30, 0.45, 0.60], [[-0.55, 0, 0], [-0.95, 0, 0], [-0.35, 0, 0], [-0.15, 0, 0], [-0.55, 0, 0]]),
    quatTrack('spine', [0, 0.30, 0.60], [[0.20, -0.09, 0], [0.20, 0.09, 0], [0.20, -0.09, 0]]),
    quatTrack('upperarm_R', [0, 0.30, 0.60], [[0.92, 0.25, -0.10], [1.05, 0.25, -0.10], [0.92, 0.25, -0.10]]),
    quatTrack('forearm_R', [0, 0.60], [[0.52, -0.15, 0], [0.52, -0.15, 0]]),
    quatTrack('upperarm_L', [0, 0.30, 0.60], [[0.84, -0.55, 0.22], [0.96, -0.55, 0.22], [0.84, -0.55, 0.22]]),
    quatTrack('forearm_L', [0, 0.60], [[0.58, -0.35, 0], [0.58, -0.35, 0]]),
  ]);

  const aimFireClip = new THREE.AnimationClip('aim_fire', 0.26, [
    quatTrack('chest', [0, 0.05, 0.26], [[0, 0, 0], [-0.09, 0.03, 0], [0, 0, 0]]),
    quatTrack('upperarm_R', [0, 0.05, 0.26], [[1.18, 0.12, -0.08], [1.34, 0.12, -0.08], [1.18, 0.12, -0.08]]),
    quatTrack('forearm_R', [0, 0.05, 0.26], [[0.38, -0.08, 0], [0.30, -0.08, 0], [0.38, -0.08, 0]]),
    quatTrack('upperarm_L', [0, 0.05, 0.26], [[1.06, -0.45, 0.25], [1.20, -0.45, 0.25], [1.06, -0.45, 0.25]]),
  ]);

  const hitClip = new THREE.AnimationClip('hit', 0.30, [
    quatTrack('spine', [0, 0.08, 0.30], [[0.04, 0, 0], [-0.28, 0.18, -0.12], [0.04, 0, 0]]),
    quatTrack('head', [0, 0.08, 0.30], [[0, 0, 0], [-0.32, 0.22, 0], [0, 0, 0]]),
  ]);

  const deathClip = new THREE.AnimationClip('death', 0.85, [
    posTrack('hips', [0, 0.28, 0.62, 0.85], [[0, 0.92, 0], [0, 0.72, 0.16], [0, 0.22, 0.42], [0, 0.16, 0.46]]),
    quatTrack('hips', [0, 0.28, 0.62, 0.85], [[0, 0, 0], [0.42, 0.08, 0.1], [1.35, 0.14, 0.12], [1.52, 0.14, 0.12]]),
    quatTrack('spine', [0, 0.45, 0.85], [[0, 0, 0], [-0.22, 0.1, 0], [-0.08, 0.1, 0]]),
    quatTrack('upperarm_R', [0, 0.5, 0.85], [[1.16, 0.12, -0.08], [0.25, 0.2, -0.55], [0.08, 0.2, -0.78]]),
    quatTrack('upperarm_L', [0, 0.5, 0.85], [[1.05, -0.45, 0.25], [0.25, -0.2, 0.55], [0.1, -0.2, 0.85]]),
    quatTrack('thigh_L', [0, 0.5, 0.85], [[0, 0, 0], [0.35, 0, 0.12], [0.12, 0, 0.18]]),
    quatTrack('thigh_R', [0, 0.5, 0.85], [[0, 0, 0], [0.18, 0, -0.1], [0.05, 0, -0.14]]),
  ]);

  await exportGlb('soldier_base', 'characters/soldier_base.glb', root, {
    category: 'character',
    lodLevels: 3,
    animations: [idleClip, walkClip, runClip, aimFireClip, hitClip, deathClip],
    extra: { budgetMaxKB: 1200, budgetMaxTrisLOD0: 4500 },
  });
}

// =========================================================================
// 2. FIRST-PERSON TACTICAL ARMS GLB (22 bones, canonical -Z IK chain)
// =========================================================================
async function buildFpArmsGlb() {
  const root = new THREE.Group();
  root.name = 'FpArmsRoot';

  const mkBone = (name, x, y, z, parent) => {
    const b = new THREE.Bone();
    b.name = name;
    b.position.set(x, y, z);
    if (parent) parent.add(b);
    return b;
  };

  const bRoot = mkBone('arms_root', 0, 0, 0, null);
  // Left chain (world shoulder (-0.18, -0.27, -0.08), L1 = 0.44, L2 = 0.42 -> 0.86m reach)
  const bClavL = mkBone('clavicle_L', -0.13, -0.26, -0.06, bRoot);
  const bUArmL = mkBone('upperarm_L', -0.05, -0.01, -0.02, bClavL);
  const bFArmL = mkBone('forearm_L', 0, 0, -0.44, bUArmL);
  const bHandL = mkBone('hand_L', 0, 0, -0.42, bFArmL);
  const bLIdx1 = mkBone('index_1_L', 0.022, 0.014, -0.050, bHandL);
  const bLIdx2 = mkBone('index_2_L', 0, -0.012, -0.032, bLIdx1);
  const bLMid1 = mkBone('middle_1_L', 0.008, 0.014, -0.053, bHandL);
  const bLMid2 = mkBone('middle_2_L', 0, -0.014, -0.034, bLMid1);
  const bLThm1 = mkBone('thumb_1_L', 0.034, 0.010, -0.006, bHandL);
  const bLThm2 = mkBone('thumb_2_L', 0.008, 0.008, -0.028, bLThm1);
  const bWatchL = mkBone('wrist_gear_L', 0, 0.026, -0.37, bFArmL);

  // Right chain (world shoulder (0.22, -0.28, -0.04), L1 = 0.32, L2 = 0.30 -> 0.62m reach)
  const bClavR = mkBone('clavicle_R', 0.17, -0.27, -0.02, bRoot);
  const bUArmR = mkBone('upperarm_R', 0.05, -0.01, -0.02, bClavR);
  const bFArmR = mkBone('forearm_R', 0, 0, -0.32, bUArmR);
  const bHandR = mkBone('hand_R', 0, 0, -0.30, bFArmR);
  const bRIdx1 = mkBone('index_1_R', -0.022, 0.012, -0.050, bHandR);
  const bRIdx2 = mkBone('index_2_R', 0, -0.014, -0.032, bRIdx1);
  const bRMid1 = mkBone('middle_1_R', -0.006, 0.012, -0.052, bHandR);
  const bRMid2 = mkBone('middle_2_R', 0, -0.015, -0.034, bRMid1);
  const bRThm1 = mkBone('thumb_1_R', -0.034, 0.010, -0.006, bHandR);
  const bRThm2 = mkBone('thumb_2_R', -0.008, 0.006, -0.028, bRThm1);

  const bones = [
    bRoot,
    bClavL, bUArmL, bFArmL, bHandL, bLIdx1, bLIdx2, bLMid1, bLMid2, bLThm1, bLThm2, bWatchL,
    bClavR, bUArmR, bFArmR, bHandR, bRIdx1, bRIdx2, bRMid1, bRMid2, bRThm1, bRThm2,
  ];
  const B = Object.fromEntries(bones.map((b, i) => [b.name, i]));
  root.add(bRoot);
  root.updateMatrixWorld(true);

  const UV = {
    sleeve: [0.03, 0.03, 0.47, 0.47],
    glove: [0.53, 0.03, 0.97, 0.47],
    carbon: [0.03, 0.53, 0.47, 0.97],
    strap: [0.53, 0.53, 0.97, 0.97],
  };

  const parts = [];
  const addSkinned = (geo, mat4, uvRect, boneA, boneB = null, wFn = null) => {
    const n = normalizeGeo(geo, mat4, uvRect);
    attachSkin(n, boneA, boneB, wFn);
    parts.push(n);
    geo.dispose();
  };
  const wp = (b) => { const v = new THREE.Vector3(); b.getWorldPosition(v); return v; };

  const buildArm = (side) => {
    const isL = side === 'L';
    const bU = isL ? bUArmL : bUArmR;
    const bF = isL ? bFArmL : bFArmR;
    const bH = isL ? bHandL : bHandR;
    const uIdx = B[`upperarm_${side}`];
    const fIdx = B[`forearm_${side}`];
    const hIdx = B[`hand_${side}`];
    const pU = wp(bU), pF = wp(bF), pH = wp(bH);
    const l1 = pU.distanceTo(pF);
    const l2 = pF.distanceTo(pH);
    const sign = isL ? 1 : -1;

    // Upper sleeve (aligned along -Z)
    addSkinned(new THREE.CylinderGeometry(0.044, 0.052, l1 * 1.08, 10).rotateX(Math.PI / 2), makeTransform(pU.x, pU.y, pU.z - l1 * 0.5), UV.sleeve, uIdx);
    // Elbow pad
    addSkinned(new THREE.SphereGeometry(0.046, 8, 6), makeTransform(pF.x, pF.y, pF.z, 0, 0, 0, 1.0, 0.92, 1.15), UV.carbon, uIdx, fIdx, () => 0.5);
    // Forearm tactical sleeve + ribbed cuff
    addSkinned(new THREE.CylinderGeometry(0.036, 0.044, l2 * 0.96, 10).rotateX(Math.PI / 2), makeTransform(pF.x, pF.y, pF.z - l2 * 0.48), UV.sleeve, fIdx);
    addSkinned(new THREE.CylinderGeometry(0.038, 0.039, 0.048, 10).rotateX(Math.PI / 2), makeTransform(pH.x, pH.y, pH.z + 0.054), UV.strap, fIdx);
    if (isL) {
      // Tactical wrist watch on left wrist
      addSkinned(new THREE.BoxGeometry(0.044, 0.018, 0.042), makeTransform(pH.x, pH.y + 0.032, pH.z + 0.070), UV.carbon, B.wrist_gear_L);
    }

    // Gloved palm & carbon knuckle guard (shifted +0.022 so palm wraps around grip origin)
    addSkinned(new THREE.BoxGeometry(0.072, 0.036, 0.078), makeTransform(pH.x, pH.y, pH.z - 0.016), UV.glove, hIdx);
    addSkinned(new THREE.BoxGeometry(0.074, 0.016, 0.032), makeTransform(pH.x, pH.y + 0.018, pH.z - 0.034), UV.carbon, hIdx);

    // Curled tactical fingers (index, middle, ring/pinky mass, thumb)
    addSkinned(new THREE.BoxGeometry(0.018, 0.018, 0.036), makeTransform(pH.x + sign * 0.022, pH.y + 0.002, pH.z - 0.066, 0.45, 0, 0), UV.glove, B[`index_1_${side}`]);
    addSkinned(new THREE.BoxGeometry(0.016, 0.016, 0.032), makeTransform(pH.x + sign * 0.022, pH.y - 0.016, pH.z - 0.088, 1.05, 0, 0), UV.glove, B[`index_2_${side}`]);
    addSkinned(new THREE.BoxGeometry(0.019, 0.018, 0.038), makeTransform(pH.x + sign * 0.002, pH.y + 0.002, pH.z - 0.068, 0.55, 0, 0), UV.glove, B[`middle_1_${side}`]);
    addSkinned(new THREE.BoxGeometry(0.017, 0.017, 0.034), makeTransform(pH.x + sign * 0.002, pH.y - 0.018, pH.z - 0.090, 1.15, 0, 0), UV.glove, B[`middle_2_${side}`]);
    addSkinned(new THREE.BoxGeometry(0.030, 0.022, 0.050), makeTransform(pH.x - sign * 0.022, pH.y - 0.012, pH.z - 0.066, 0.92, 0, 0), UV.glove, hIdx);
    addSkinned(new THREE.BoxGeometry(0.020, 0.020, 0.036), makeTransform(pH.x + sign * 0.040, pH.y + 0.008, pH.z - 0.014, 0.15, -sign * 0.45, 0), UV.glove, B[`thumb_1_${side}`]);
    addSkinned(new THREE.BoxGeometry(0.018, 0.018, 0.030), makeTransform(pH.x + sign * 0.046, pH.y + 0.016, pH.z - 0.040, -0.1, -sign * 0.25, 0), UV.glove, B[`thumb_2_${side}`]);
  };

  buildArm('L');
  buildArm('R');

  const matArms = makeMat('mat_fp_arms', '#cbd5e1', 0.65, 0.18);
  const mesh = new THREE.SkinnedMesh(mergeList(parts), matArms);
  mesh.name = 'FP_Arms_Mesh';
  mesh.bind(new THREE.Skeleton(bones));
  root.add(mesh);

  await exportGlb('fp_arms', 'weapons/fp_arms.glb', root, {
    category: 'arms',
    lodLevels: 1,
    extra: { budgetMaxKB: 500, budgetMaxTris: 2800 },
  });
}

// Helper for composing static multi-material weapon parts cleanly
function partMesh(name, geos, mat) {
  const m = new THREE.Mesh(mergeList(geos), mat);
  m.name = name;
  return m;
}
const addB = (arr, w, h, d, x = 0, y = 0, z = 0, rx = 0, ry = 0, rz = 0) => {
  arr.push(normalizeGeo(new THREE.BoxGeometry(w, h, d), makeTransform(x, y, z, rx, ry, rz)));
};
const addC = (arr, rt, rb, len, seg, x = 0, y = 0, z = 0, rx = Math.PI / 2, ry = 0, rz = 0) => {
  arr.push(normalizeGeo(new THREE.CylinderGeometry(rt, rb, len, seg), makeTransform(x, y, z, rx, ry, rz)));
};

// =========================================================================
// 3. MODULAR M4A1 CHASSIS (sockets + aligned peep sights + PBR slots)
// =========================================================================
async function buildM4A1Glb() {
  const root = new THREE.Group();
  root.name = 'Weapon_M4A1';

  const mRec = makeMat('mat_receiver', '#3a414d', 0.56, 0.34);
  const mBar = makeMat('mat_barrel', '#282d36', 0.42, 0.68);
  const mStk = makeMat('mat_stock', '#323842', 0.62, 0.24);
  const mMag = makeMat('mat_mag', '#2c323b', 0.52, 0.45);
  const mDark = makeMat('mat_darkmetal', '#20252d', 0.38, 0.72);

  const gRec = [], gBar = [], gStk = [], gMag = [], gDark = [];

  // Forged upper + lower receiver with magwell flare, forward assist, shell deflector & dust cover
  addB(gRec, 0.054, 0.044, 0.27, 0, 0.016, 0.005); // Upper
  addB(gRec, 0.048, 0.036, 0.24, 0, -0.020, 0.015); // Lower
  addB(gRec, 0.056, 0.054, 0.088, 0, -0.022, -0.068); // Magwell
  addB(gDark, 0.060, 0.012, 0.092, 0, -0.046, -0.068); // Flared magwell lip
  addB(gRec, 0.016, 0.022, 0.028, 0.034, 0.018, 0.052); // Shell deflector
  addC(gDark, 0.009, 0.009, 0.026, 8, 0.033, 0.012, 0.095, 0, 0, Math.PI / 2 - 0.15); // Forward assist
  addB(gDark, 0.006, 0.020, 0.088, 0.030, 0.014, -0.012); // Ejection dust cover

  // Pistol grip + trigger guard + curved trigger
  addB(gStk, 0.033, 0.125, 0.050, 0, -0.086, 0.098, -0.28);
  addB(gDark, 0.035, 0.020, 0.052, 0, -0.034, 0.072, -0.12); // Backstrap
  addB(gDark, 0.012, 0.006, 0.056, 0, -0.048, 0.032); // Trigger guard bottom
  addB(gDark, 0.008, 0.024, 0.010, 0, -0.034, 0.044, -0.22); // Trigger blade

  // M-LOK octagonal ventilated handguard + top Picatinny rail teeth
  addB(gRec, 0.050, 0.052, 0.245, 0, 0.012, -0.248);
  addB(gDark, 0.034, 0.010, 0.50, 0, 0.042, -0.115); // Continuous top rail
  for (let z = -0.35; z <= 0.12; z += 0.026) {
    addB(gDark, 0.036, 0.005, 0.013, 0, 0.047, z);
  }
  // M-LOK cooling ribs & side slots
  for (let z = -0.33; z <= -0.17; z += 0.04) {
    addB(gDark, 0.055, 0.016, 0.024, 0, 0.012, z);
  }
  // Bottom rail under handguard
  addB(gDark, 0.028, 0.008, 0.20, 0, -0.018, -0.255);
  // Buffer tube castle nut
  addC(gDark, 0.018, 0.018, 0.022, 10, 0, 0.010, 0.145);

  // Add base chassis meshes
  root.add(partMesh('mesh_receiver', gRec, mRec));
  root.add(partMesh('mesh_stock_grip', gStk, mStk));
  root.add(partMesh('mesh_darkmetal', gDark, mDark));

  // Separate animated bolt / charging handle
  const gBolt = [];
  addB(gBolt, 0.056, 0.012, 0.018, 0, 0.036, 0.128); // Ambi charging handle T
  addB(gBolt, 0.018, 0.016, 0.11, 0, 0.034, 0.068);
  addB(gBolt, 0.008, 0.018, 0.068, 0.028, 0.016, -0.012); // Bolt carrier face
  const boltPart = partMesh('part_bolt', gBolt, mMag);
  root.add(boltPart);

  // Separate barrel assembly (adjustable for short CQB / long heavy / integrated silencer)
  const gBarrelGroup = [];
  addC(gBarrelGroup, 0.0105, 0.0125, 0.44, 12, 0, 0.015, -0.34);
  addC(gBarrelGroup, 0.015, 0.015, 0.026, 10, 0, 0.015, -0.42); // Gas block collar
  addC(gBarrelGroup, 0.0045, 0.0045, 0.27, 8, 0, 0.031, -0.28); // Gas tube
  const barrelPart = partMesh('part_barrel_assembly', gBarrelGroup, mBar);
  root.add(barrelPart);

  // Flip-up Iron Sights (aligned precisely at y = 0.075!)
  const gRear = [];
  addB(gRear, 0.034, 0.010, 0.028, 0, 0.052, 0.105);
  addB(gRear, 0.006, 0.028, 0.014, -0.012, 0.070, 0.105);
  addB(gRear, 0.006, 0.028, 0.014, 0.012, 0.070, 0.105);
  addB(gRear, 0.030, 0.006, 0.014, 0, 0.085, 0.105);
  const ironRear = partMesh('part_iron_rear', gRear, mDark);
  root.add(ironRear);

  const gFront = [];
  addB(gFront, 0.028, 0.010, 0.022, 0, 0.048, -0.345);
  addB(gFront, 0.005, 0.034, 0.012, -0.012, 0.068, -0.345);
  addB(gFront, 0.005, 0.034, 0.012, 0.012, 0.068, -0.345);
  addB(gFront, 0.004, 0.024, 0.005, 0, 0.063, -0.345); // Center front post (tip y=0.075)
  const ironFront = partMesh('part_iron_front', gFront, mDark);
  root.add(ironFront);

  // Named Sockets
  addSocket(root, 'socket_optic', 0, 0.047, 0.02);
  addSocket(root, 'socket_muzzle', 0, 0.015, -0.56);
  addSocket(root, 'socket_underbarrel', 0, -0.022, -0.255);
  addSocket(root, 'socket_laser', 0.031, 0.014, -0.285);
  addSocket(root, 'socket_mag', 0, -0.020, -0.068);
  addSocket(root, 'socket_stock', 0, 0.010, 0.145);
  addSocket(root, 'socket_charm', -0.035, 0.006, -0.015);
  addSocket(root, 'grip_left', -0.014, -0.028, -0.27);
  addSocket(root, 'grip_right', 0.0, -0.064, 0.105);
  addSocket(root, 'eye_point', 0, 0.075, 0.165);
  addSocket(root, 'muzzle_point', 0, 0.015, -0.575);
  addSocket(root, 'eject_point', 0.036, 0.016, -0.012);

  await exportGlb('weapon_m4a1', 'weapons/m4a1.glb', root, {
    category: 'weapon',
    extra: { weaponId: 'm4a1', budgetMaxKB: 600, budgetMaxTris: 3500 },
  });
}

// =========================================================================
// 4. MODULAR P320 CHASSIS (sockets + aligned 3-dot sights + PBR slots)
// =========================================================================
async function buildP320Glb() {
  const root = new THREE.Group();
  root.name = 'Weapon_P320';

  const mRec = makeMat('mat_receiver', '#bfa27a', 0.56, 0.24);
  const mBar = makeMat('mat_barrel', '#9c835e', 0.42, 0.65);
  const mStk = makeMat('mat_stock', '#a98d64', 0.64, 0.20);
  const mDark = makeMat('mat_darkmetal', '#22272f', 0.40, 0.72);

  const gFrame = [], gGrip = [], gDark = [], gSlide = [], gBar = [];

  // Polymer frame + dust cover rail + undercut trigger guard + beaver tail
  addB(gFrame, 0.033, 0.024, 0.205, 0, -0.002, -0.020);
  addB(gFrame, 0.028, 0.010, 0.052, 0, 0.006, 0.095, -0.18); // Beavertail
  addB(gDark, 0.024, 0.008, 0.072, 0, -0.016, -0.088); // Under-barrel Picatinny rail
  addB(gDark, 0.014, 0.006, 0.052, 0, -0.034, -0.008); // Trigger guard bottom
  addB(gDark, 0.010, 0.026, 0.008, 0, -0.020, -0.032, 0.15); // Trigger guard front
  addB(gDark, 0.008, 0.022, 0.008, 0, -0.018, 0.006, -0.24); // Curved trigger
  addB(gDark, 0.038, 0.010, 0.020, 0, 0.004, -0.028); // Takedown lever
  addB(gDark, 0.038, 0.009, 0.026, 0, 0.010, 0.032); // Slide catch

  // Sculpted ergonomic grip module (negative X rotation sweeps bottom backward +Z)
  addB(gGrip, 0.031, 0.125, 0.048, 0, -0.064, 0.062, -0.26);
  addB(gGrip, 0.033, 0.016, 0.054, 0, -0.122, 0.078, -0.26); // Grip flare

  // Slide (animated blowback part!) with cocking serrations + ejection port recess
  addB(gSlide, 0.035, 0.030, 0.210, 0, 0.023, -0.004);
  addB(gSlide, 0.026, 0.009, 0.204, 0, 0.038, -0.004); // Chamfered top flat
  for (let z = 0.052; z <= 0.088; z += 0.010) {
    addB(gDark, 0.037, 0.024, 0.004, 0, 0.023, z); // Rear serrations
  }
  for (let z = -0.088; z <= -0.060; z += 0.010) {
    addB(gDark, 0.037, 0.020, 0.004, 0, 0.022, z); // Front serrations
  }
  // Suppressor-height 3-dot combat iron sights integrated cleanly on slide (clear line above compact silencer)
  const gRear = [];
  addB(gRear, 0.009, 0.017, 0.014, -0.010, 0.052, 0.082);
  addB(gRear, 0.009, 0.017, 0.014, 0.010, 0.052, 0.082);
  const gFront = [];
  addB(gFront, 0.005, 0.017, 0.014, 0, 0.052, -0.092);

  // Barrel & muzzle crown
  addC(gBar, 0.0085, 0.009, 0.14, 12, 0, 0.022, -0.118);

  root.add(partMesh('mesh_frame', gFrame, mRec));
  root.add(partMesh('mesh_grip', gGrip, mStk));
  root.add(partMesh('mesh_darkmetal', gDark, mDark));
  root.add(partMesh('part_slide', gSlide, mBar));
  root.add(partMesh('part_barrel_assembly', gBar, mDark));
  root.add(partMesh('part_iron_rear', gRear, mDark));
  root.add(partMesh('part_iron_front', gFront, mDark));

  // Named Sockets
  addSocket(root, 'socket_optic', 0, 0.042, 0.022);
  addSocket(root, 'socket_muzzle', 0, 0.022, -0.188);
  addSocket(root, 'socket_underbarrel', 0, -0.018, -0.090);
  addSocket(root, 'socket_laser', 0, -0.020, -0.096);
  addSocket(root, 'socket_mag', 0, -0.032, 0.056);
  addSocket(root, 'socket_stock', 0, -0.038, 0.10);
  addSocket(root, 'socket_charm', -0.022, 0.006, 0.025);
  addSocket(root, 'grip_left', -0.016, -0.094, 0.056);
  addSocket(root, 'grip_right', 0.008, -0.082, 0.068);
  addSocket(root, 'eye_point', 0, 0.059, 0.125);
  addSocket(root, 'muzzle_point', 0, 0.022, -0.195);
  addSocket(root, 'eject_point', 0.022, 0.026, -0.008);

  await exportGlb('weapon_p320', 'weapons/p320.glb', root, {
    category: 'weapon',
    extra: { weaponId: 'p320', budgetMaxKB: 600, budgetMaxTris: 2200 },
  });
}

// =========================================================================
// 5. REUSABLE MODULAR ATTACHMENTS (<= 600 tris, <= 180 KB each)
// =========================================================================
async function buildAttachmentsGlbs() {
  const mDark = makeMat('mat_darkmetal', '#252b34', 0.42, 0.72);
  const mMag = makeMat('mat_mag', '#303640', 0.54, 0.44);
  const mStk = makeMat('mat_stock', '#363d48', 0.60, 0.28);
  const mLens = makeMat('mat_lens', '#7dd3fc', 0.08, 0.1, { transparent: true, opacity: 0.28 });
  const mRet = makeMat('reticle_mesh', '#ef4444', 0.2, 0.0, { emissive: '#ef4444', emissiveIntensity: 1.0 });

  const makeAtt = async (id, fn) => {
    const r = new THREE.Group();
    r.name = id;
    fn(r);
    await exportGlb(id, `weapons/attachments/${id}.glb`, r, {
      category: 'attachment',
      extra: { budgetMaxKB: 180, budgetMaxTris: 600 },
    });
  };

  await makeAtt('att_optic_reflex', (r) => {
    const b = [], l = [], ret = [];
    addB(b, 0.042, 0.012, 0.062, 0, 0.006, 0);
    addB(b, 0.005, 0.036, 0.014, -0.019, 0.029, -0.016);
    addB(b, 0.005, 0.036, 0.014, 0.019, 0.029, -0.016);
    addB(b, 0.042, 0.005, 0.014, 0, 0.046, -0.016);
    addB(l, 0.034, 0.032, 0.003, 0, 0.029, -0.016);
    ret.push(normalizeGeo(new THREE.SphereGeometry(0.0028, 6, 6), makeTransform(0, 0.029, -0.014)));
    r.add(partMesh('mesh_body', b, mDark), partMesh('mesh_lens', l, mLens), partMesh('reticle_mesh', ret, mRet));
    addSocket(r, 'eye_point', 0, 0.029, 0.08);
  });

  await makeAtt('att_optic_holo', (r) => {
    const b = [], l = [], ret = [];
    addB(b, 0.054, 0.016, 0.082, 0, 0.008, 0);
    addB(b, 0.008, 0.044, 0.048, -0.024, 0.035, 0);
    addB(b, 0.008, 0.044, 0.048, 0.024, 0.035, 0);
    addB(b, 0.056, 0.007, 0.048, 0, 0.056, 0);
    addB(l, 0.040, 0.036, 0.003, 0, 0.035, -0.01);
    ret.push(normalizeGeo(new THREE.RingGeometry(0.007, 0.0095, 14), makeTransform(0, 0.035, -0.008)));
    r.add(partMesh('mesh_body', b, mDark), partMesh('mesh_lens', l, mLens), partMesh('reticle_mesh', ret, mRet));
    addSocket(r, 'eye_point', 0, 0.035, 0.09);
  });

  await makeAtt('att_optic_acog', (r) => {
    const b = [], l = [], ret = [];
    addB(b, 0.034, 0.020, 0.062, 0, 0.010, 0);
    addC(b, 0.020, 0.023, 0.132, 12, 0, 0.040, -0.004);
    addC(b, 0.025, 0.020, 0.032, 12, 0, 0.040, -0.072);
    addC(l, 0.019, 0.019, 0.004, 12, 0, 0.040, -0.088);
    addB(ret, 0.006, 0.006, 0.054, 0, 0.063, -0.010);
    r.add(partMesh('mesh_body', b, mDark), partMesh('mesh_lens', l, mLens), partMesh('reticle_mesh', ret, mRet));
    addSocket(r, 'eye_point', 0, 0.040, 0.08);
  });

  await makeAtt('att_optic_scope', (r) => {
    const b = [], l = [];
    addB(b, 0.032, 0.024, 0.024, 0, 0.016, -0.036);
    addB(b, 0.032, 0.024, 0.024, 0, 0.016, 0.036);
    addC(b, 0.018, 0.018, 0.22, 12, 0, 0.044, -0.01);
    addC(b, 0.026, 0.019, 0.056, 12, 0, 0.044, -0.132);
    addC(b, 0.023, 0.019, 0.044, 12, 0, 0.044, 0.104);
    addC(b, 0.011, 0.011, 0.024, 8, 0, 0.070, 0, 0, 0, 0);
    addC(b, 0.010, 0.010, 0.020, 8, 0.025, 0.044, 0, 0, 0, Math.PI / 2);
    addC(l, 0.023, 0.023, 0.004, 12, 0, 0.044, -0.158);
    r.add(partMesh('mesh_body', b, mDark), partMesh('mesh_lens', l, mLens));
    addSocket(r, 'eye_point', 0, 0.044, 0.125);
  });

  await makeAtt('att_optic_thermal', (r) => {
    const b = [], l = [], ret = [];
    // Sculpted FLIR thermal housing body
    addB(b, 0.050, 0.044, 0.138, 0, 0.032, -0.008);
    addB(b, 0.054, 0.012, 0.092, 0, 0.011, -0.004); // QD rail mount clamp
    addB(b, 0.018, 0.010, 0.026, -0.016, 0.057, 0.008); // Top battery/button pad (dark metal, NOT reticle!)
    addB(b, 0.016, 0.008, 0.022, 0.014, 0.056, -0.006); // Top turret knob
    // Heat-sink cooling ribs along top housing
    for (const rz of [-0.048, -0.034, -0.020]) {
      addB(b, 0.042, 0.005, 0.006, 0, 0.056, rz);
    }
    // Objective bell & rubber eyecup
    addC(b, 0.026, 0.028, 0.044, 12, 0, 0.034, -0.092);
    addC(b, 0.028, 0.028, 0.008, 12, 0, 0.034, -0.082); // Focus knurl ring
    addC(b, 0.021, 0.024, 0.024, 12, 0, 0.034, 0.072); // Rear eyepiece bellows
    addC(l, 0.021, 0.021, 0.004, 12, 0, 0.034, -0.115);
    // Tiny internal crosshair reticle only (zero external red patch!)
    addB(ret, 0.008, 0.0014, 0.0014, 0, 0.034, 0.068);
    addB(ret, 0.0014, 0.008, 0.0014, 0, 0.034, 0.068);
    r.add(
      partMesh('mesh_body', b, mDark),
      partMesh('mesh_lens', l, makeMat('mat_flir_lens', '#0ea5e9', 0.12, 0.2, { emissive: '#0284c7', emissiveIntensity: 0.45 })),
      partMesh('reticle_mesh', ret, makeMat('reticle_mesh', '#22d3ee', 0.2, 0, { emissive: '#22d3ee', emissiveIntensity: 0.9 }))
    );
    addSocket(r, 'eye_point', 0, 0.034, 0.095);
  });

  await makeAtt('att_muzzle_silencer', (r) => {
    const b = [];
    addC(b, 0.020, 0.020, 0.185, 14, 0, 0, -0.088);
    addC(b, 0.022, 0.022, 0.022, 12, 0, 0, -0.008);
    addC(b, 0.017, 0.020, 0.014, 12, 0, 0, -0.182);
    r.add(partMesh('mesh_body', b, mDark));
    addSocket(r, 'muzzle_point', 0, 0, -0.195);
  });

  await makeAtt('att_muzzle_brake', (r) => {
    const b = [];
    addB(b, 0.038, 0.024, 0.064, 0, 0, -0.028);
    addB(b, 0.044, 0.020, 0.012, 0, 0, -0.016);
    addB(b, 0.044, 0.020, 0.012, 0, 0, -0.044);
    r.add(partMesh('mesh_body', b, mDark));
    addSocket(r, 'muzzle_point', 0, 0, -0.066);
  });

  await makeAtt('att_muzzle_flash_hider', (r) => {
    const b = [];
    addC(b, 0.016, 0.014, 0.046, 8, 0, 0, -0.020);
    r.add(partMesh('mesh_body', b, mDark));
    addSocket(r, 'muzzle_point', 0, 0, -0.048);
  });

  await makeAtt('att_under_vertical', (r) => {
    const b = [];
    addB(b, 0.034, 0.016, 0.044, 0, 0.0, 0);
    addC(b, 0.014, 0.016, 0.102, 10, 0, -0.056, 0, 0, 0, 0);
    r.add(partMesh('mesh_body', b, mDark));
    addSocket(r, 'grip_left', -0.012, -0.062, 0.008);
  });

  await makeAtt('att_under_angled', (r) => {
    const b = [];
    addB(b, 0.030, 0.014, 0.095, 0, -0.004, 0);
    addB(b, 0.026, 0.036, 0.088, 0, -0.024, 0.008, -0.44);
    r.add(partMesh('mesh_body', b, mDark));
    addSocket(r, 'grip_left', -0.014, -0.028, 0.018);
  });

  await makeAtt('att_under_bipod', (r) => {
    const b = [];
    addB(b, 0.038, 0.020, 0.038, 0, -0.006, 0);
    addC(b, 0.006, 0.006, 0.165, 8, -0.036, -0.058, -0.018, 0.42, 0, -0.32);
    addC(b, 0.006, 0.006, 0.165, 8, 0.036, -0.058, -0.018, 0.42, 0, 0.32);
    r.add(partMesh('mesh_body', b, mDark));
  });

  await makeAtt('att_under_flashlight', (r) => {
    const b = [], lens = [];
    addC(b, 0.015, 0.015, 0.088, 10, 0, -0.012, 0);
    addC(b, 0.018, 0.015, 0.024, 10, 0, -0.012, -0.044);
    addC(lens, 0.015, 0.015, 0.004, 10, 0, -0.012, -0.057);
    r.add(
      partMesh('mesh_body', b, mDark),
      partMesh('mesh_lens', lens, makeMat('mat_fl_lens', '#fef9c3', 0.1, 0, { emissive: '#fef08a', emissiveIntensity: 0.9 }))
    );
    addSocket(r, 'flashlight_point', 0, -0.012, -0.062);
  });

  await makeAtt('att_laser_peq', (r) => {
    const b = [];
    addB(b, 0.024, 0.026, 0.072, 0.010, 0, 0);
    addC(b, 0.007, 0.007, 0.012, 8, 0.012, 0, -0.040);
    r.add(partMesh('mesh_body', b, mDark));
    addSocket(r, 'laser_origin', 0.012, 0, -0.046);
  });

  await makeAtt('att_mag_ar_std', (r) => {
    const b = [];
    addB(b, 0.028, 0.158, 0.052, 0, -0.076, -0.008, 0.10);
    addB(b, 0.032, 0.012, 0.056, 0, -0.154, -0.016, 0.10);
    r.add(partMesh('mesh_mag', b, mMag));
  });

  await makeAtt('att_mag_ar_drum', (r) => {
    const b = [];
    addB(b, 0.030, 0.056, 0.054, 0, -0.024, 0);
    addC(b, 0.070, 0.070, 0.064, 16, 0, -0.088, 0.0);
    r.add(partMesh('mesh_mag', b, mMag));
  });

  await makeAtt('att_mag_pistol_std', (r) => {
    const b = [];
    addB(b, 0.023, 0.102, 0.034, 0, -0.050, 0.012, -0.26);
    addB(b, 0.026, 0.012, 0.042, 0, -0.098, 0.025, -0.26);
    r.add(partMesh('mesh_mag', b, mMag));
  });

  await makeAtt('att_stock_tactical', (r) => {
    const b = [], d = [];
    addC(d, 0.0155, 0.0155, 0.185, 10, 0, 0, 0.092);
    addB(b, 0.040, 0.092, 0.118, 0, -0.014, 0.175);
    addB(d, 0.043, 0.106, 0.018, 0, -0.016, 0.236);
    r.add(partMesh('mesh_stock', b, mStk), partMesh('mesh_stock_dark', d, mDark));
  });

  await makeAtt('att_stock_skeleton', (r) => {
    const b = [], d = [];
    addB(b, 0.018, 0.014, 0.21, 0, 0.008, 0.105);
    addB(b, 0.018, 0.014, 0.22, 0, -0.036, 0.108, 0.14);
    addB(d, 0.036, 0.102, 0.020, 0, -0.020, 0.214);
    r.add(partMesh('mesh_stock', b, mStk), partMesh('mesh_stock_dark', d, mDark));
  });

  await makeAtt('att_stock_heavy', (r) => {
    const b = [], d = [];
    addB(b, 0.044, 0.090, 0.238, 0, -0.016, 0.118, 0.05);
    addB(d, 0.042, 0.028, 0.115, 0, 0.028, 0.112);
    addB(d, 0.048, 0.116, 0.024, 0, -0.022, 0.238);
    r.add(partMesh('mesh_stock', b, mStk), partMesh('mesh_stock_dark', d, mDark));
  });
}

// =========================================================================
// 6. DUST ARENA MODULAR PBR PROPS (150–1200 tris each, total <= 3.5 MB)
// =========================================================================
async function buildDustArenaPropsGlbs() {
  const mSand = makeMat('mat_sand', '#c9b185', 0.85, 0.05);
  const mSandDark = makeMat('mat_sand_dark', '#a6895e', 0.88, 0.05);
  const mTerra = makeMat('mat_terracotta', '#b56547', 0.82, 0.06);
  const mWood = makeMat('mat_wood', '#6b4728', 0.80, 0.06);
  const mCrate = makeMat('mat_crate', '#9b7448', 0.82, 0.08);
  const mSteel = makeMat('mat_steel', '#5b6573', 0.44, 0.62);
  const mFabric = makeMat('mat_fabric', '#d6c39c', 0.92, 0.0);

  const makeProp = async (id, fn) => {
    const r = new THREE.Group();
    r.name = id;
    fn(r);
    await exportGlb(id, `props/dust_arena/${id}.glb`, r, {
      category: 'prop_dust_arena',
      extra: { budgetMaxTris: 2500 },
    });
  };

  // Architectural sandstone arch (unit width ~8m span, 6.2m height)
  await makeProp('prop_dust_arch', (r) => {
    const gSD = [], gT = [];
    // Stepped pilasters
    addB(gSD, 0.95, 6.2, 2.7, -3.55, 3.1, 0);
    addB(gSD, 0.95, 6.2, 2.7, 3.55, 3.1, 0);
    addB(gT, 1.15, 0.35, 2.9, -3.55, 0.175, 0);
    addB(gT, 1.15, 0.35, 2.9, 3.55, 0.175, 0);
    // Arch voussoirs across the opening
    const steps = 7;
    for (let i = 0; i < steps; i++) {
      const a = Math.PI * (0.1 + 0.8 * (i / (steps - 1)));
      const x = Math.cos(a) * 3.1;
      const y = 4.65 + Math.sin(a) * 1.45;
      addB(i % 2 === 0 ? gSD : gT, 1.18, 0.52, 2.65, x, y, 0, 0, 0, a - Math.PI / 2);
    }
    // Crown lintel
    addB(gSD, 8.6, 0.62, 2.85, 0, 6.45, 0);
    addB(gT, 8.9, 0.24, 3.05, 0, 6.86, 0);
    r.add(partMesh('mesh_sand_dark', gSD, mSandDark), partMesh('mesh_terra', gT, mTerra));
  });

  // Recessed wooden doorframe
  await makeProp('prop_dust_doorframe', (r) => {
    const gS = [], gW = [];
    addB(gS, 0.35, 4.4, 0.48, -1.65, 2.2, 0);
    addB(gS, 0.35, 4.4, 0.48, 1.65, 2.2, 0);
    addB(gS, 3.65, 0.44, 0.56, 0, 4.55, 0);
    addB(gW, 3.0, 0.16, 0.28, 0, 4.28, 0);
    addB(gW, 0.18, 4.2, 0.28, -1.42, 2.1, 0);
    addB(gW, 0.18, 4.2, 0.28, 1.42, 2.1, 0);
    r.add(partMesh('mesh_sand_dark', gS, mSandDark), partMesh('mesh_wood', gW, mWood));
  });

  // Decorative shuttered window
  await makeProp('prop_dust_window', (r) => {
    const gW = [], gT = [], gD = [];
    addB(gT, 1.9, 0.22, 0.38, 0, 0.0, 0); // Sill
    addB(gT, 1.85, 0.24, 0.34, 0, 1.72, 0); // Lintel
    addB(gW, 0.14, 1.65, 0.22, -0.78, 0.86, 0);
    addB(gW, 0.14, 1.65, 0.22, 0.78, 0.86, 0);
    addB(gW, 1.42, 0.10, 0.18, 0, 0.86, 0);
    addB(gD, 1.42, 1.54, 0.08, 0, 0.86, -0.04); // Dark recessed opening
    for (let y = 0.26; y <= 1.48; y += 0.30) {
      addB(gW, 1.38, 0.06, 0.14, 0, y, 0.05, 0.32);
    }
    r.add(partMesh('mesh_wood', gW, mWood), partMesh('mesh_terra', gT, mTerra), partMesh('mesh_steel', gD, mSteel));
  });

  // Steel safety railing (4m span)
  await makeProp('prop_dust_railing', (r) => {
    const gSt = [];
    addB(gSt, 4.0, 0.075, 0.075, 0, 1.05, 0);
    addB(gSt, 4.0, 0.055, 0.055, 0, 0.56, 0);
    for (const x of [-1.95, -0.65, 0.65, 1.95]) {
      addB(gSt, 0.075, 1.08, 0.075, x, 0.54, 0);
      addB(gSt, 0.16, 0.04, 0.16, x, 0.02, 0);
    }
    r.add(partMesh('mesh_steel', gSt, mSteel));
  });

  // Reinforced military crate (unit 1x1x1 centered on bottom y=0 -> scaled cleanly)
  await makeProp('prop_dust_crate', (r) => {
    const gC = [], gW = [];
    addB(gC, 0.96, 0.96, 0.96, 0, 0.50, 0);
    // Corner posts & cross braces
    for (const sx of [-0.46, 0.46]) {
      for (const sz of [-0.46, 0.46]) {
        addB(gW, 0.09, 1.0, 0.09, sx, 0.50, sz);
      }
    }
    for (const sy of [0.06, 0.94]) {
      addB(gW, 1.0, 0.08, 1.0, 0, sy, 0);
    }
    addB(gW, 0.07, 1.04, 0.05, 0, 0.50, 0.485, 0, 0, Math.PI / 4);
    addB(gW, 0.07, 1.04, 0.05, 0, 0.50, -0.485, 0, 0, -Math.PI / 4);
    addB(gW, 0.05, 1.04, 0.07, 0.485, 0.50, 0, Math.PI / 4, 0, 0);
    addB(gW, 0.05, 1.04, 0.07, -0.485, 0.50, 0, -Math.PI / 4, 0, 0);
    r.add(partMesh('mesh_crate', gC, mCrate), partMesh('mesh_wood', gW, mWood));
  });

  // Steel tactical oil barrel
  await makeProp('prop_dust_barrel', (r) => {
    const gSt = [], gT = [];
    addC(gSt, 0.34, 0.34, 1.04, 12, 0, 0.52, 0, 0, 0, 0);
    for (const y of [0.16, 0.52, 0.88]) {
      addC(gT, 0.36, 0.36, 0.06, 12, 0, y, 0, 0, 0, 0);
    }
    r.add(partMesh('mesh_steel', gSt, mSteel), partMesh('mesh_terra', gT, mTerra));
  });

  // Desert sun-tarp canopy grounded at y = 0 (height 5.4m, 8m x 5m span, anchored timber posts + steel footings + knee braces)
  await makeProp('prop_dust_canopy', (r) => {
    const gF = [], gW = [], gSt = [];
    // 4 corner timber posts + 4 steel/stone footing baseplates
    for (const sx of [-3.92, 3.92]) {
      for (const sz of [-2.38, 2.38]) {
        addB(gW, 0.18, 5.45, 0.18, sx, 2.725, sz);
        addB(gSt, 0.36, 0.18, 0.36, sx, 0.09, sz);
        // Longitudinal & cross diagonal knee braces near top (y = 4.92)
        const dirX = sx < 0 ? 1 : -1;
        const dirZ = sz < 0 ? 1 : -1;
        addB(gW, 0.12, 0.92, 0.12, sx + dirX * 0.34, 4.92, sz, 0, 0, dirX * -0.78);
        addB(gW, 0.12, 0.92, 0.12, sx, 4.92, sz + dirZ * 0.34, dirZ * 0.78, 0, 0);
      }
    }
    // 2 longitudinal beams + 3 cross rafters
    for (const sz of [-2.38, 2.38]) {
      addB(gW, 8.2, 0.14, 0.14, 0, 5.44, sz);
    }
    for (const sx of [-3.85, 0, 3.85]) {
      addB(gW, 0.12, 0.12, 4.9, sx, 5.46, 0);
    }
    // Slight draped sag across 3 fabric strips
    addB(gF, 2.75, 0.06, 4.9, -2.65, 5.46, 0, 0, 0, -0.05);
    addB(gF, 2.75, 0.06, 4.9, 0, 5.40, 0);
    addB(gF, 2.75, 0.06, 4.9, 2.65, 5.46, 0, 0, 0, 0.05);
    r.add(partMesh('mesh_fabric', gF, mFabric), partMesh('mesh_wood', gW, mWood), partMesh('mesh_steel', gSt, mSteel));
  });

  // Sandstone rubble / curb cluster
  await makeProp('prop_dust_rubble', (r) => {
    const gS = [], gSD = [];
    addB(gS, 0.72, 0.24, 0.42, 0, 0.12, 0, 0, 0.22);
    addB(gSD, 0.46, 0.32, 0.38, 0.48, 0.16, 0.22, 0.08, -0.45);
    addB(gS, 0.34, 0.18, 0.32, -0.44, 0.09, 0.26, -0.06, 0.65);
    addB(gSD, 0.24, 0.16, 0.22, 0.18, 0.08, -0.34, 0.12, 0.35);
    r.add(partMesh('mesh_sand', gS, mSand), partMesh('mesh_sand_dark', gSD, mSandDark));
  });
}

// =========================================================================
// 7. STAGE 2 MODULAR PBR MAP PROPS (27 assets across the 5 other maps)
// =========================================================================
async function buildStage2MapPropsGlbs() {
  const mSand = makeMat('mat_sand', '#c9b185', 0.85, 0.05);
  const mSandDark = makeMat('mat_sand_dark', '#a6895e', 0.88, 0.05);
  const mTerra = makeMat('mat_terracotta', '#b56547', 0.82, 0.06);
  const mWood = makeMat('mat_wood', '#6b4728', 0.80, 0.06);
  const mCrate = makeMat('mat_crate', '#9b7448', 0.82, 0.08);
  const mSteel = makeMat('mat_steel', '#5b6573', 0.44, 0.62);
  const mFabric = makeMat('mat_fabric', '#d6c39c', 0.92, 0.0);
  const mConc = makeMat('mat_concrete', '#78808a', 0.86, 0.06);
  const mRust = makeMat('mat_rust', '#7c4c34', 0.64, 0.42);
  const mWhite = makeMat('mat_white', '#dfd6c7', 0.84, 0.04);
  const mRoof = makeMat('mat_roof', '#4f5966', 0.78, 0.15);
  const mBus = makeMat('mat_bus', '#eab308', 0.45, 0.25);
  const mContB = makeMat('mat_cont_blue', '#2b547e', 0.56, 0.35);
  const mContR = makeMat('mat_cont_red', '#8b2f2f', 0.56, 0.35);
  const mYel = makeMat('mat_yellow', '#b5892a', 0.55, 0.32);
  const mDark = makeMat('mat_dark', '#1f2630', 0.48, 0.68);
  const mFoliage = makeMat('mat_foliage', '#3b6a37', 0.88, 0.0);
  const mGlass = makeMat('mat_glass', '#3b6a94', 0.12, 0.82);
  const mEmWarm = makeMat('mat_emissive_warm', '#ffe49e', 0.2, 0.0, { emissive: '#fde047', emissiveIntensity: 1.1 });
  const mEmCyan = makeMat('mat_emissive_cyan', '#67e8f9', 0.2, 0.0, { emissive: '#22d3ee', emissiveIntensity: 1.2 });
  const mHazard = makeMat('mat_hazard', '#eab308', 0.62, 0.18);

  const makeMapProp = async (id, folder, category, fn, maxTris = 2500) => {
    const r = new THREE.Group();
    r.name = id;
    fn(r);
    await exportGlb(id, `props/${folder}/${id}.glb`, r, {
      category,
      extra: { budgetMaxTris: maxTris },
    });
  };

  // --- NUKETOWN 2099 (7 props) ---
  await makeMapProp('prop_nuke_window', 'nuketown', 'prop_nuketown', (r) => {
    const gW = [], gG = [], gD = [];
    addB(gW, 2.1, 0.18, 0.30, 0, -0.02, 0); // Sill
    addB(gW, 2.0, 0.16, 0.24, 0, 1.56, 0); // Header
    addB(gW, 0.14, 1.62, 0.20, -0.92, 0.77, 0);
    addB(gW, 0.14, 1.62, 0.20, 0.92, 0.77, 0);
    addB(gD, 1.72, 0.06, 0.14, 0, 0.77, 0.03); // Cross mullion
    addB(gD, 0.06, 1.48, 0.14, 0, 0.77, 0.03);
    addB(gG, 1.72, 1.48, 0.08, 0, 0.77, -0.02);
    r.add(partMesh('mesh_white', gW, mWhite), partMesh('mesh_dark', gD, mDark), partMesh('mesh_glass', gG, mGlass));
  });

  await makeMapProp('prop_nuke_doorframe', 'nuketown', 'prop_nuketown', (r) => {
    const gW = [], gR = [], gD = [];
    addB(gW, 0.32, 3.65, 0.34, -1.78, 1.825, 0);
    addB(gW, 0.32, 3.65, 0.34, 1.78, 1.825, 0);
    addB(gW, 3.88, 0.30, 0.40, 0, 3.65, 0);
    addB(gR, 4.15, 0.18, 1.15, 0, 3.82, 0.45, 0.14); // Porch awning
    addB(gD, 0.10, 0.90, 0.10, -1.78, 3.35, 0.42, 0.75);
    addB(gD, 0.10, 0.90, 0.10, 1.78, 3.35, 0.42, 0.75);
    r.add(partMesh('mesh_white', gW, mWhite), partMesh('mesh_roof', gR, mRoof), partMesh('mesh_dark', gD, mDark));
  });

  // Sized to exact Nuketown school bus footprint (3.2 x 2.8 x 12.0)
  await makeMapProp('prop_nuke_bus_details', 'nuketown', 'prop_nuketown', (r) => {
    const gD = [], gSt = [], gG = [], gEm = [], gY = [];
    // 4 tires + steel rims
    for (const sx of [-1.52, 1.52]) {
      for (const sz of [-3.8, 3.6]) {
        addC(gD, 0.56, 0.56, 0.34, 12, sx, 0.56, sz, 0, 0, Math.PI / 2);
        addC(gSt, 0.28, 0.28, 0.38, 10, sx, 0.56, sz, 0, 0, Math.PI / 2);
      }
    }
    // Front & rear bumpers + grille
    addB(gD, 3.36, 0.32, 0.32, 0, 0.58, -6.08);
    addB(gD, 3.36, 0.32, 0.30, 0, 0.58, 6.08);
    addB(gD, 2.1, 0.82, 0.16, 0, 1.24, -6.04);
    for (let y = 0.96; y <= 1.52; y += 0.18) addB(gSt, 1.9, 0.06, 0.20, 0, y, -6.07);
    // Windshield + rear glass + side windows
    addB(gG, 2.9, 0.92, 0.10, 0, 2.12, -6.02);
    addB(gG, 2.6, 0.82, 0.10, 0, 2.12, 6.02);
    for (let sz = -4.2; sz <= 4.2; sz += 1.68) {
      addB(gG, 0.08, 0.72, 1.28, -1.61, 2.08, sz);
      addB(gG, 0.08, 0.72, 1.28, 1.61, 2.08, sz);
    }
    // Side rub rails + roof escape hatches
    for (const sx of [-1.62, 1.62]) {
      addB(gD, 0.06, 0.10, 11.8, sx, 1.38, 0);
      addB(gD, 0.06, 0.09, 11.8, sx, 0.94, 0);
    }
    addB(gY, 0.92, 0.12, 0.92, 0, 2.86, -2.4);
    addB(gY, 0.92, 0.12, 0.92, 0, 2.86, 2.2);
    // Headlights & marker lamps
    for (const sx of [-1.22, 1.22]) {
      addC(gEm, 0.16, 0.16, 0.08, 10, sx, 1.22, -6.08, Math.PI / 2);
      addC(gEm, 0.10, 0.10, 0.08, 8, sx, 2.58, -6.06, Math.PI / 2);
    }
    r.add(
      partMesh('mesh_dark', gD, mDark),
      partMesh('mesh_steel', gSt, mSteel),
      partMesh('mesh_glass', gG, mGlass),
      partMesh('mesh_emissive_warm', gEm, mEmWarm),
      partMesh('mesh_bus', gY, mBus)
    );
  });

  // Sized to exact Nuketown blue moving truck footprint (3.6 x 3.1 x 10.2)
  await makeMapProp('prop_nuke_truck_details', 'nuketown', 'prop_nuketown', (r) => {
    const gD = [], gSt = [], gG = [], gEm = [], gB = [];
    for (const sx of [-1.72, 1.72]) {
      for (const sz of [-3.3, 3.0]) {
        addC(gD, 0.58, 0.58, 0.38, 12, sx, 0.58, sz, 0, 0, Math.PI / 2);
        addC(gSt, 0.28, 0.28, 0.42, 10, sx, 0.58, sz, 0, 0, Math.PI / 2);
      }
    }
    // Cab nose, bumpers & roll-up rear shutter ribs
    addB(gB, 3.3, 1.15, 0.85, 0, 0.96, -5.28);
    addB(gSt, 3.74, 0.30, 0.34, 0, 0.52, -5.66);
    addB(gSt, 3.72, 0.28, 0.36, 0, 0.52, 5.20);
    addB(gD, 2.1, 0.62, 0.14, 0, 1.05, -5.70);
    addB(gG, 2.95, 0.88, 0.10, 0, 2.12, -5.12);
    addB(gG, 0.08, 0.72, 1.45, -1.81, 2.08, -3.5);
    addB(gG, 0.08, 0.72, 1.45, 1.81, 2.08, -3.5);
    for (let y = 0.85; y <= 2.75; y += 0.38) addB(gSt, 3.0, 0.06, 0.10, 0, y, 5.14);
    for (const sx of [-1.26, 1.26]) {
      addB(gEm, 0.34, 0.20, 0.08, sx, 1.12, -5.72);
    }
    r.add(
      partMesh('mesh_dark', gD, mDark),
      partMesh('mesh_steel', gSt, mSteel),
      partMesh('mesh_glass', gG, mGlass),
      partMesh('mesh_emissive_warm', gEm, mEmWarm),
      partMesh('mesh_cont_blue', gB, mContB)
    );
  });

  await makeMapProp('prop_nuke_fence', 'nuketown', 'prop_nuketown', (r) => {
    const gW = [];
    addB(gW, 4.0, 0.10, 0.09, 0, 0.42, 0);
    addB(gW, 4.0, 0.10, 0.09, 0, 1.08, 0);
    for (let x = -1.9; x <= 1.91; x += 0.475) {
      addB(gW, 0.12, 1.38, 0.07, x, 0.69, 0);
    }
    r.add(partMesh('mesh_white', gW, mWhite));
  });

  await makeMapProp('prop_nuke_lamp', 'nuketown', 'prop_nuketown', (r) => {
    const gD = [], gEm = [];
    addC(gD, 0.20, 0.26, 0.45, 8, 0, 0.225, 0, 0, 0, 0);
    addC(gD, 0.07, 0.11, 5.8, 8, 0, 3.1, 0, 0, 0, 0);
    addB(gD, 0.12, 0.12, 1.15, 0, 5.95, 0.52);
    addB(gD, 0.46, 0.10, 0.52, 0, 5.86, 1.02);
    addB(gEm, 0.34, 0.14, 0.38, 0, 5.76, 1.02);
    r.add(partMesh('mesh_dark', gD, mDark), partMesh('mesh_emissive_warm', gEm, mEmWarm));
  });

  await makeMapProp('prop_nuke_tree', 'nuketown', 'prop_nuketown', (r) => {
    const gW = [], gF = [];
    addC(gW, 0.22, 0.34, 3.2, 7, 0, 1.6, 0, 0, 0, 0);
    gF.push(normalizeGeo(new THREE.DodecahedronGeometry(1.75, 0), makeTransform(0, 4.1, 0)));
    gF.push(normalizeGeo(new THREE.DodecahedronGeometry(1.25, 0), makeTransform(0.9, 3.6, 0.4)));
    gF.push(normalizeGeo(new THREE.DodecahedronGeometry(1.15, 0), makeTransform(-0.85, 3.7, -0.5)));
    r.add(partMesh('mesh_wood', gW, mWood), partMesh('mesh_foliage', gF, mFoliage));
  });

  // --- SHIPMENT YARD (4 props) ---
  // Unit 1x1x1 open-ended frame so it scales onto both closed & walk-through containers cleanly
  await makeMapProp('prop_ship_container_trim', 'shipment', 'prop_shipment', (r) => {
    const gD = [];
    for (const sx of [-0.502, 0.502]) {
      for (const sz of [-0.502, 0.502]) {
        addB(gD, 0.042, 1.03, 0.042, sx, 0.50, sz);
      }
      addB(gD, 0.036, 0.055, 1.03, sx, 0.985, 0);
      addB(gD, 0.036, 0.055, 1.03, sx, 0.03, 0);
      for (const rz of [-0.30, 0.0, 0.30]) {
        addB(gD, 0.022, 0.92, 0.024, sx, 0.50, rz);
      }
    }
    for (const sz of [-0.502, 0.502]) {
      addB(gD, 1.03, 0.055, 0.036, 0, 0.985, sz);
    }
    r.add(partMesh('mesh_dark', gD, mDark));
  });

  await makeMapProp('prop_ship_floodlight', 'shipment', 'prop_shipment', (r) => {
    const gSt = [], gD = [], gEm = [];
    addB(gSt, 0.85, 0.55, 0.85, 0, 0.275, 0);
    addC(gSt, 0.12, 0.20, 9.2, 8, 0, 4.9, 0, 0, 0, 0);
    addB(gD, 2.2, 0.16, 0.18, 0, 9.55, 0);
    for (const lx of [-0.75, 0, 0.75]) {
      addB(gD, 0.48, 0.32, 0.26, lx, 9.48, 0.16, 0.38);
      addB(gEm, 0.40, 0.22, 0.06, lx, 9.43, 0.29, 0.38);
    }
    r.add(partMesh('mesh_steel', gSt, mSteel), partMesh('mesh_dark', gD, mDark), partMesh('mesh_emissive_warm', gEm, mEmWarm));
  });

  await makeMapProp('prop_ship_pallet', 'shipment', 'prop_shipment', (r) => {
    const gW = [], gC = [];
    addB(gW, 1.4, 0.14, 1.1, 0, 0.07, 0);
    addB(gC, 0.62, 0.46, 0.52, -0.32, 0.37, -0.18);
    addB(gC, 0.58, 0.56, 0.54, 0.30, 0.42, 0.16);
    addB(gW, 0.44, 0.34, 0.44, -0.20, 0.76, 0.22, 0, 0.28);
    r.add(partMesh('mesh_wood', gW, mWood), partMesh('mesh_crate', gC, mCrate));
  });

  await makeMapProp('prop_ship_sign', 'shipment', 'prop_shipment', (r) => {
    const gSt = [], gH = [];
    addC(gSt, 0.12, 0.15, 0.95, 8, 0, 0.475, 0, 0, 0, 0);
    addC(gH, 0.14, 0.14, 0.22, 8, 0, 0.72, 0, 0, 0, 0);
    addB(gSt, 0.08, 1.65, 0.08, 0, 1.65, 0);
    addB(gH, 0.72, 0.48, 0.08, 0, 2.35, 0.04);
    r.add(partMesh('mesh_steel', gSt, mSteel), partMesh('mesh_hazard', gH, mHazard));
  });

  // --- RUST FOUNDRY (4 props) ---
  await makeMapProp('prop_rust_truss', 'rust', 'prop_rust', (r) => {
    const gSt = [], gRu = [];
    addB(gSt, 4.0, 0.16, 0.16, 0, 3.92, 0);
    addB(gSt, 4.0, 0.16, 0.16, 0, 0.08, 0);
    addB(gRu, 0.16, 5.4, 0.16, 0, 2.0, 0, 0, 0, 0.78);
    addB(gRu, 0.16, 5.4, 0.16, 0, 2.0, 0, 0, 0, -0.78);
    addB(gSt, 0.14, 4.0, 0.14, -1.94, 2.0, 0);
    addB(gSt, 0.14, 4.0, 0.14, 1.94, 2.0, 0);
    r.add(partMesh('mesh_steel', gSt, mSteel), partMesh('mesh_rust', gRu, mRust));
  });

  await makeMapProp('prop_rust_pipe', 'rust', 'prop_rust', (r) => {
    const gSt = [], gR = [];
    addC(gSt, 0.34, 0.34, 4.0, 10, 0, 0.68, 0, 0, 0, Math.PI / 2);
    for (const px of [-1.85, 0, 1.85]) {
      addC(gSt, 0.44, 0.44, 0.14, 10, px, 0.68, 0, 0, 0, Math.PI / 2);
      addB(gSt, 0.20, 0.52, 0.20, px, 0.26, 0);
    }
    // Red industrial handwheel valve
    addC(gR, 0.06, 0.06, 0.42, 8, 0.55, 1.08, 0, 0, 0, 0);
    gR.push(normalizeGeo(new THREE.TorusGeometry(0.24, 0.04, 6, 12), makeTransform(0.55, 1.30, 0, Math.PI / 2)));
    r.add(partMesh('mesh_steel', gSt, mSteel), partMesh('mesh_cont_red', gR, mContR));
  });

  await makeMapProp('prop_rust_tank_cap', 'rust', 'prop_rust', (r) => {
    const gSt = [], gRu = [];
    addC(gRu, 2.4, 2.4, 0.45, 14, 0, 0.22, 0, 0, 0, 0);
    addC(gSt, 1.65, 2.25, 0.65, 14, 0, 0.72, 0, 0, 0, 0);
    addC(gSt, 0.16, 0.16, 1.5, 8, 0.9, 1.35, 0.5, 0, 0, 0);
    addC(gSt, 0.30, 0.30, 0.18, 10, -0.8, 1.08, -0.4, 0, 0, 0);
    gSt.push(normalizeGeo(new THREE.TorusGeometry(2.15, 0.055, 6, 16), makeTransform(0, 1.15, 0, Math.PI / 2)));
    for (let i = 0; i < 6; i++) {
      const a = (i / 6) * Math.PI * 2;
      addB(gSt, 0.08, 0.85, 0.08, Math.cos(a) * 2.15, 0.75, Math.sin(a) * 2.15);
    }
    r.add(partMesh('mesh_steel', gSt, mSteel), partMesh('mesh_rust', gRu, mRust));
  });

  await makeMapProp('prop_rust_smokestack', 'rust', 'prop_rust', (r) => {
    const gRu = [], gSt = [], gY = [];
    addC(gRu, 0.68, 1.05, 10.5, 12, 0, 5.25, 0, 0, 0, 0);
    addC(gSt, 0.78, 0.78, 0.32, 12, 0, 10.35, 0, 0, 0, 0);
    addC(gY, 0.74, 0.78, 0.85, 12, 0, 8.75, 0, 0, 0, 0);
    addC(gY, 0.82, 0.86, 0.72, 12, 0, 6.2, 0, 0, 0, 0);
    r.add(partMesh('mesh_rust', gRu, mRust), partMesh('mesh_steel', gSt, mSteel), partMesh('mesh_yellow', gY, mYel));
  });

  // --- MIRAGE KASBAH (5 props) ---
  await makeMapProp('prop_mirage_arch', 'mirage', 'prop_mirage', (r) => {
    const gW = [], gT = [];
    addB(gW, 0.90, 5.8, 2.2, -3.35, 2.9, 0);
    addB(gW, 0.90, 5.8, 2.2, 3.35, 2.9, 0);
    addB(gT, 1.08, 0.36, 2.4, -3.35, 0.18, 0);
    addB(gT, 1.08, 0.36, 2.4, 3.35, 0.18, 0);
    for (let i = 0; i < 7; i++) {
      const a = Math.PI * (0.08 + 0.84 * (i / 6));
      const x = Math.cos(a) * 2.95;
      const y = 4.3 + Math.sin(a) * 1.45;
      addB(i % 2 === 0 ? gW : gT, 1.12, 0.48, 2.15, x, y, 0, 0, 0, a - Math.PI / 2);
    }
    addB(gW, 8.1, 0.56, 2.35, 0, 6.02, 0);
    addB(gT, 8.4, 0.24, 2.55, 0, 6.40, 0);
    r.add(partMesh('mesh_white', gW, mWhite), partMesh('mesh_terracotta', gT, mTerra));
  });

  await makeMapProp('prop_mirage_balcony', 'mirage', 'prop_mirage', (r) => {
    const gW = [], gWd = [];
    addB(gW, 5.2, 0.28, 1.55, 0, 0.14, 0.65);
    addB(gWd, 5.2, 0.10, 0.10, 0, 1.18, 1.38);
    for (let x = -2.4; x <= 2.41; x += 0.6) {
      addB(gWd, 0.08, 1.0, 0.08, x, 0.68, 1.38);
      addB(gWd, 0.22, 0.28, 1.15, x, -0.10, 0.52); // Corbel support
    }
    // Mashrabiya lattice bars
    for (let x = -2.1; x <= 2.11; x += 0.6) {
      addB(gWd, 0.05, 0.82, 0.05, x, 0.68, 1.36, 0, 0, 0.45);
      addB(gWd, 0.05, 0.82, 0.05, x, 0.68, 1.36, 0, 0, -0.45);
    }
    r.add(partMesh('mesh_white', gW, mWhite), partMesh('mesh_wood', gWd, mWood));
  });

  // Grounded Kasbah market canopy at y = 0 (4 timber posts + stone footings + braces + awning at y = 4.5m)
  await makeMapProp('prop_mirage_canopy', 'mirage', 'prop_mirage', (r) => {
    const gWd = [], gF = [], gT = [], gW = [];
    for (const sx of [-3.4, 3.4]) {
      for (const sz of [-1.85, 1.85]) {
        addB(gWd, 0.16, 4.5, 0.16, sx, 2.25, sz);
        addB(gW, 0.34, 0.20, 0.34, sx, 0.10, sz);
        const dx = sx < 0 ? 1 : -1;
        const dz = sz < 0 ? 1 : -1;
        addB(gWd, 0.10, 0.78, 0.10, sx + dx * 0.28, 4.02, sz, 0, 0, dx * -0.78);
        addB(gWd, 0.10, 0.78, 0.10, sx, 4.02, sz + dz * 0.28, dz * 0.78, 0, 0);
      }
    }
    for (const sz of [-1.85, 1.85]) addB(gWd, 7.1, 0.12, 0.12, 0, 4.52, sz);
    for (let i = 0; i < 4; i++) {
      const x = -2.55 + i * 1.7;
      addB(i % 2 === 0 ? gF : gT, 1.72, 0.08, 4.0, x, 4.58 + (i % 2 === 0 ? 0.04 : 0), 0);
    }
    r.add(
      partMesh('mesh_wood', gWd, mWood),
      partMesh('mesh_white', gW, mWhite),
      partMesh('mesh_fabric', gF, mFabric),
      partMesh('mesh_terracotta', gT, mTerra)
    );
  });

  await makeMapProp('prop_mirage_stall', 'mirage', 'prop_mirage', (r) => {
    const gWd = [], gF = [], gT = [];
    addB(gWd, 3.2, 0.96, 1.25, 0, 0.48, 0);
    addB(gF, 3.3, 0.08, 1.35, 0, 1.00, 0);
    addC(gT, 0.26, 0.18, 0.42, 8, -0.9, 1.24, 0, 0, 0, 0);
    addC(gT, 0.22, 0.15, 0.34, 8, -0.35, 1.20, 0.15, 0, 0, 0);
    addB(gF, 0.68, 0.34, 0.56, 0.75, 1.20, 0, 0, 0.2);
    r.add(partMesh('mesh_wood', gWd, mWood), partMesh('mesh_fabric', gF, mFabric), partMesh('mesh_terracotta', gT, mTerra));
  });

  await makeMapProp('prop_mirage_lantern', 'mirage', 'prop_mirage', (r) => {
    const gD = [], gEm = [];
    addC(gD, 0.18, 0.24, 0.36, 8, 0, 0.18, 0, 0, 0, 0);
    addC(gD, 0.06, 0.08, 4.1, 8, 0, 2.25, 0, 0, 0, 0);
    addB(gD, 0.44, 0.08, 0.44, 0, 4.32, 0);
    addB(gD, 0.32, 0.08, 0.32, 0, 4.86, 0);
    addB(gEm, 0.26, 0.44, 0.26, 0, 4.58, 0);
    r.add(partMesh('mesh_dark', gD, mDark), partMesh('mesh_emissive_warm', gEm, mEmWarm));
  });

  // --- BLACKOUT ISLAND (7 props) ---
  await makeMapProp('prop_bo_radar_base', 'blackout', 'prop_blackout', (r) => {
    const gCo = [], gSt = [];
    addC(gCo, 2.35, 2.65, 1.0, 10, 0, 0.5, 0, 0, 0, 0);
    addC(gSt, 1.15, 1.45, 1.6, 10, 0, 1.8, 0, 0, 0, 0);
    addC(gSt, 1.55, 1.55, 0.28, 12, 0, 2.7, 0, 0, 0, 0);
    r.add(partMesh('mesh_concrete', gCo, mConc), partMesh('mesh_steel', gSt, mSteel));
  });

  // Rotating radar dish (kept out of static merge and rotated by fpsEngine.js)
  await makeMapProp('prop_bo_radar_dish', 'blackout', 'prop_blackout', (r) => {
    const gSt = [], gD = [], gCy = [];
    addB(gSt, 1.4, 2.6, 1.2, 0, 1.3, 0);
    addB(gSt, 8.8, 1.9, 0.48, 0, 2.7, 1.1);
    addB(gD, 8.2, 1.45, 0.24, 0, 2.7, 1.35);
    addB(gSt, 0.22, 0.22, 3.4, -2.4, 2.7, 2.6, 0, -0.35);
    addB(gSt, 0.22, 0.22, 3.4, 2.4, 2.7, 2.6, 0, 0.35);
    addC(gCy, 0.28, 0.28, 0.45, 8, 0, 4.1, 0, 0, 0, 0);
    addC(gD, 0.34, 0.34, 0.14, 8, 0, 3.82, 0, 0, 0, 0);
    r.add(partMesh('mesh_steel', gSt, mSteel), partMesh('mesh_dark', gD, mDark), partMesh('mesh_emissive_cyan', gCy, mEmCyan));
  });

  await makeMapProp('prop_bo_hangar_truss', 'blackout', 'prop_blackout', (r) => {
    const gSt = [], gEm = [];
    addB(gSt, 0.36, 6.2, 0.36, -6.95, 3.1, 0);
    addB(gSt, 0.36, 6.2, 0.36, 6.95, 3.1, 0);
    addB(gSt, 14.3, 0.42, 0.38, 0, 6.22, 0);
    addB(gSt, 7.2, 0.26, 0.26, -3.4, 6.72, 0, 0, 0, 0.18);
    addB(gSt, 7.2, 0.26, 0.26, 3.4, 6.72, 0, 0, 0, -0.18);
    addB(gEm, 3.6, 0.14, 0.26, 0, 5.95, 0);
    r.add(partMesh('mesh_steel', gSt, mSteel), partMesh('mesh_emissive_warm', gEm, mEmWarm));
  });

  await makeMapProp('prop_bo_fuel_tank', 'blackout', 'prop_blackout', (r) => {
    const gSt = [], gR = [], gD = [];
    addC(gR, 1.55, 1.55, 7.2, 12, 0, 2.25, 0, 0, 0, Math.PI / 2);
    addC(gSt, 1.62, 1.62, 0.22, 12, -2.4, 2.25, 0, 0, 0, Math.PI / 2);
    addC(gSt, 1.62, 1.62, 0.22, 12, 2.4, 2.25, 0, 0, 0, Math.PI / 2);
    addB(gD, 0.65, 1.15, 2.6, -2.4, 0.58, 0);
    addB(gD, 0.65, 1.15, 2.6, 2.4, 0.58, 0);
    addC(gSt, 0.28, 0.28, 0.55, 8, 0, 3.92, 0, 0, 0, 0);
    r.add(partMesh('mesh_steel', gSt, mSteel), partMesh('mesh_cont_red', gR, mContR), partMesh('mesh_dark', gD, mDark));
  });

  // Watchtower canopy + rails (open on +X side where ramp attaches!)
  await makeMapProp('prop_bo_watchtower_top', 'blackout', 'prop_blackout', (r) => {
    const gSt = [], gR = [], gEm = [];
    for (const sx of [-2.35, 2.35]) {
      for (const sz of [-2.35, 2.35]) {
        addB(gSt, 0.18, 2.9, 0.18, sx, 1.45, sz);
      }
    }
    // 3-sided safety rails (north, south, west) — open east (+X) for ramp!
    addB(gSt, 4.85, 0.10, 0.10, 0, 1.05, -2.38);
    addB(gSt, 4.85, 0.10, 0.10, 0, 1.05, 2.38);
    addB(gSt, 0.10, 0.10, 4.85, -2.38, 1.05, 0);
    addB(gSt, 4.85, 0.08, 0.08, 0, 0.56, -2.38);
    addB(gSt, 4.85, 0.08, 0.08, 0, 0.56, 2.38);
    addB(gSt, 0.08, 0.08, 4.85, -2.38, 0.56, 0);
    addB(gR, 5.4, 0.24, 5.4, 0, 2.98, 0);
    addB(gEm, 0.45, 0.22, 0.22, 2.45, 2.72, 0);
    r.add(partMesh('mesh_steel', gSt, mSteel), partMesh('mesh_roof', gR, mRoof), partMesh('mesh_emissive_warm', gEm, mEmWarm));
  });

  // Low-poly pine tree for InstancedMesh (1 wood mesh + 1 foliage mesh)
  await makeMapProp('prop_bo_pine_tree', 'blackout', 'prop_blackout', (r) => {
    const gW = [], gF = [];
    addC(gW, 0.22, 0.34, 2.6, 6, 0, 1.3, 0, 0, 0, 0);
    addC(gF, 0.05, 2.1, 3.2, 7, 0, 3.6, 0, 0, 0, 0);
    addC(gF, 0.05, 1.65, 2.9, 7, 0, 5.4, 0, 0, 0, 0);
    addC(gF, 0.05, 1.15, 2.3, 7, 0, 7.0, 0, 0, 0, 0);
    r.add(partMesh('mesh_trunk', gW, mWood), partMesh('mesh_foliage', gF, mFoliage));
  });

  // Low-poly boulder cluster for InstancedMesh
  await makeMapProp('prop_bo_rock', 'blackout', 'prop_blackout', (r) => {
    const gCo = [];
    gCo.push(normalizeGeo(new THREE.DodecahedronGeometry(1.15, 0), makeTransform(0, 0.65, 0, 0.2, 0.4, 0, 1.2, 0.85, 1.0)));
    gCo.push(normalizeGeo(new THREE.DodecahedronGeometry(0.75, 0), makeTransform(0.85, 0.38, 0.35, 0.1, 1.2, 0.2, 1.0, 0.72, 0.9)));
    r.add(partMesh('mesh_rock', gCo, mConc));
  });
}

// =========================================================================
// 8. STAGE 3 — ALL FIREARM FAMILIES (13 new modular GLB chassis)
// =========================================================================
async function buildStage3WeaponFamiliesGlbs() {
  const mRec = makeMat('mat_receiver', '#3a414d', 0.56, 0.34);
  const mBar = makeMat('mat_barrel', '#282d36', 0.42, 0.68);
  const mStk = makeMat('mat_stock', '#323842', 0.62, 0.24);
  const mMag = makeMat('mat_mag', '#2c323b', 0.52, 0.45);
  const mDark = makeMat('mat_darkmetal', '#20252d', 0.38, 0.72);

  const makeWeapon = async (id, fileBase, budgetMaxTris, fn) => {
    const r = new THREE.Group();
    r.name = `Weapon_${fileBase}`;
    fn(r);
    await exportGlb(id, `weapons/${fileBase}.glb`, r, {
      category: 'weapon',
      extra: { budgetMaxKB: 600, budgetMaxTris },
    });
  };

  // Helper to add a standard top Picatinny rail
  const addRail = (arr, w, h, z0, z1, y, step = 0.028) => {
    addB(arr, w, h, Math.abs(z1 - z0), 0, y, (z0 + z1) * 0.5);
    for (let z = Math.min(z0, z1) + 0.014; z <= Math.max(z0, z1) - 0.012; z += step) {
      addB(arr, w + 0.002, 0.005, 0.013, 0, y + h * 0.5 + 0.0025, z);
    }
  };

  // 1) SCAR / Battle Rifle / DMR (chunky monolithic upper, side vents, folding hooded sight)
  await makeWeapon('weapon_scar_dmr', 'scar_dmr', 3500, (r) => {
    const gRec = [], gStk = [], gDark = [], gBolt = [], gBar = [], gRear = [], gFront = [];
    // Tall monolithic extruded upper + lower + flared magwell
    addB(gRec, 0.062, 0.062, 0.46, 0, 0.019, -0.075);
    addB(gRec, 0.052, 0.016, 0.45, 0, 0.050, -0.075);
    addB(gRec, 0.050, 0.036, 0.25, 0, -0.022, 0.018);
    addB(gRec, 0.056, 0.048, 0.095, 0, -0.024, -0.068);
    addB(gDark, 0.060, 0.012, 0.100, 0, -0.046, -0.068);
    // Side vent cooling slots & side rails
    for (let z = -0.27; z <= -0.15; z += 0.04) {
      addB(gDark, 0.066, 0.014, 0.020, 0, 0.022, z);
    }
    addB(gDark, 0.008, 0.014, 0.16, 0.034, 0.008, -0.215);
    addB(gDark, 0.008, 0.014, 0.16, -0.034, 0.008, -0.215);
    addB(gDark, 0.030, 0.009, 0.21, 0, -0.016, -0.215);
    addB(gDark, 0.006, 0.022, 0.074, 0.033, 0.018, -0.018); // Ejection port
    addRail(gDark, 0.034, 0.009, -0.30, 0.14, 0.060);
    // Grip & trigger guard
    addB(gStk, 0.034, 0.124, 0.050, 0, -0.086, 0.100, -0.27);
    addB(gDark, 0.012, 0.006, 0.058, 0, -0.048, 0.034);
    addB(gDark, 0.008, 0.022, 0.010, 0, -0.034, 0.046, -0.22);
    // Rear stock hinge adapter
    addB(gDark, 0.054, 0.076, 0.026, 0, 0.008, 0.158);
    // Reciprocating side charging handle (animated)
    addC(gBolt, 0.007, 0.007, 0.034, 8, -0.040, 0.030, -0.14, 0, 0, Math.PI / 2);
    addB(gBolt, 0.008, 0.016, 0.064, 0.032, 0.018, -0.018);
    // Heavy barrel + gas regulator block
    addC(gBar, 0.0125, 0.014, 0.34, 12, 0, 0.016, -0.44);
    addB(gBar, 0.028, 0.040, 0.048, 0, 0.026, -0.325);
    // Aligned iron sights (y = 0.090)
    addB(gRear, 0.032, 0.010, 0.026, 0, 0.070, 0.115);
    addB(gRear, 0.006, 0.026, 0.012, -0.011, 0.086, 0.115);
    addB(gRear, 0.006, 0.026, 0.012, 0.011, 0.086, 0.115);
    addB(gRear, 0.028, 0.006, 0.012, 0, 0.100, 0.115);
    addB(gFront, 0.028, 0.010, 0.022, 0, 0.068, -0.31);
    addB(gFront, 0.005, 0.030, 0.012, -0.011, 0.086, -0.31);
    addB(gFront, 0.005, 0.030, 0.012, 0.011, 0.086, -0.31);
    addB(gFront, 0.004, 0.020, 0.005, 0, 0.080, -0.31);

    r.add(
      partMesh('mesh_receiver', gRec, mRec),
      partMesh('mesh_stock_grip', gStk, mStk),
      partMesh('mesh_darkmetal', gDark, mDark),
      partMesh('part_bolt', gBolt, mMag),
      partMesh('part_barrel_assembly', gBar, mBar),
      partMesh('part_iron_rear', gRear, mDark),
      partMesh('part_iron_front', gFront, mDark)
    );
    addSocket(r, 'socket_optic', 0, 0.065, 0.015);
    addSocket(r, 'socket_muzzle', 0, 0.016, -0.61);
    addSocket(r, 'socket_underbarrel', 0, -0.020, -0.225);
    addSocket(r, 'socket_laser', 0.035, 0.012, -0.245);
    addSocket(r, 'socket_mag', 0, -0.024, -0.068);
    addSocket(r, 'socket_stock', 0, 0.010, 0.165);
    addSocket(r, 'socket_charm', -0.036, 0.004, -0.010);
    addSocket(r, 'grip_left', -0.016, -0.028, -0.24);
    addSocket(r, 'grip_right', 0.0, -0.064, 0.105);
    addSocket(r, 'eye_point', 0, 0.090, 0.175);
    addSocket(r, 'muzzle_point', 0, 0.016, -0.625);
    addSocket(r, 'eject_point', 0.038, 0.018, -0.018);
  });

  // 2) AK / Eastern Assault (stamped receiver, ribbed dust cover, wood/poly handguard, elevated gas tube)
  await makeWeapon('weapon_ak', 'ak', 3500, (r) => {
    const gRec = [], gStk = [], gDark = [], gBolt = [], gBar = [], gRear = [], gFront = [];
    // Stamped receiver + ribbed dust cover
    addB(gRec, 0.048, 0.056, 0.285, 0, -0.004, 0.005);
    addB(gRec, 0.044, 0.020, 0.255, 0, 0.030, 0.020);
    for (let z = -0.08; z <= 0.11; z += 0.038) {
      addB(gDark, 0.046, 0.008, 0.012, 0, 0.040, z);
    }
    // Lower/upper wood or polymer handguard (mat_stock so AKM shows iconic wood!)
    addB(gStk, 0.044, 0.034, 0.185, 0, -0.010, -0.228);
    addB(gStk, 0.034, 0.022, 0.155, 0, 0.028, -0.215);
    addB(gDark, 0.048, 0.054, 0.016, 0, 0.008, -0.320); // Retainer cap
    addB(gDark, 0.046, 0.040, 0.028, 0, 0.018, -0.145); // Rear sight block
    // Classic angled pistol grip + steel trigger guard
    addB(gStk, 0.031, 0.122, 0.046, 0, -0.084, 0.100, -0.32);
    addB(gDark, 0.012, 0.006, 0.058, 0, -0.052, 0.036);
    addB(gDark, 0.008, 0.022, 0.009, 0, -0.038, 0.048, -0.22);
    // Low-profile side dovetail optic rail
    addRail(gDark, 0.030, 0.007, -0.10, 0.12, 0.046);
    // Right-side AK bolt carrier & curved charging handle
    addB(gBolt, 0.010, 0.020, 0.095, 0.026, 0.016, -0.025);
    addC(gBolt, 0.006, 0.007, 0.030, 8, 0.040, 0.016, -0.045, 0, 0, Math.PI / 2);
    // Barrel + angled gas block + cleaning rod
    addC(gBar, 0.010, 0.012, 0.30, 12, 0, 0.002, -0.455);
    addC(gBar, 0.009, 0.009, 0.14, 10, 0, 0.028, -0.35);
    addB(gBar, 0.022, 0.042, 0.028, 0, 0.016, -0.41, 0.35);
    addC(gBar, 0.003, 0.003, 0.25, 6, 0, -0.014, -0.425);
    // Tangent rear sight + hooded front sight (aligned y = 0.068)
    addB(gRear, 0.026, 0.014, 0.028, 0, 0.054, -0.13);
    addB(gRear, 0.006, 0.014, 0.012, -0.009, 0.066, -0.13);
    addB(gRear, 0.006, 0.014, 0.012, 0.009, 0.066, -0.13);
    addB(gFront, 0.020, 0.034, 0.020, 0, 0.024, -0.56);
    addB(gFront, 0.005, 0.034, 0.012, -0.011, 0.056, -0.56);
    addB(gFront, 0.005, 0.034, 0.012, 0.011, 0.056, -0.56);
    addB(gFront, 0.024, 0.005, 0.012, 0, 0.073, -0.56);
    addB(gFront, 0.004, 0.024, 0.005, 0, 0.056, -0.56);

    r.add(
      partMesh('mesh_receiver', gRec, mRec),
      partMesh('mesh_stock_grip', gStk, mStk),
      partMesh('mesh_darkmetal', gDark, mDark),
      partMesh('part_bolt', gBolt, mMag),
      partMesh('part_barrel_assembly', gBar, mBar),
      partMesh('part_iron_rear', gRear, mDark),
      partMesh('part_iron_front', gFront, mDark)
    );
    addSocket(r, 'socket_optic', 0, 0.050, 0.01);
    addSocket(r, 'socket_muzzle', 0, 0.002, -0.605);
    addSocket(r, 'socket_underbarrel', 0, -0.028, -0.23);
    addSocket(r, 'socket_laser', 0.026, 0.004, -0.27);
    addSocket(r, 'socket_mag', 0, -0.030, -0.072);
    addSocket(r, 'socket_stock', 0, -0.004, 0.148);
    addSocket(r, 'socket_charm', -0.028, 0.002, -0.02);
    addSocket(r, 'grip_left', -0.014, -0.032, -0.235);
    addSocket(r, 'grip_right', 0.0, -0.064, 0.105);
    addSocket(r, 'eye_point', 0, 0.068, 0.165);
    addSocket(r, 'muzzle_point', 0, 0.002, -0.62);
    addSocket(r, 'eject_point', 0.032, 0.018, -0.022);
  });

  // 3) Bullpup (FAMAS / AUG: rear mag behind grip, integrated buttstock shell)
  await makeWeapon('weapon_bullpup', 'bullpup', 3500, (r) => {
    const gRec = [], gStk = [], gDark = [], gBolt = [], gBar = [], gRear = [], gFront = [];
    // Contoured bullpup shell extending back into buttpad
    addB(gRec, 0.056, 0.078, 0.50, 0, -0.004, 0.065);
    addB(gStk, 0.058, 0.118, 0.175, 0, -0.022, 0.255); // Integrated rear buttstock body
    addB(gDark, 0.060, 0.124, 0.020, 0, -0.024, 0.348); // Buttpad
    // Forward grip & enclosed knuckle guard
    addB(gStk, 0.032, 0.122, 0.048, 0, -0.086, -0.040, -0.24);
    addB(gDark, 0.016, 0.008, 0.095, 0, -0.052, -0.100);
    addB(gDark, 0.012, 0.054, 0.014, 0, -0.026, -0.145, 0.2);
    // Raised optic rail bridge
    addB(gRec, 0.034, 0.024, 0.29, 0, 0.046, -0.035);
    addRail(gDark, 0.034, 0.008, -0.18, 0.11, 0.061);
    // Rear magwell flare behind trigger hand
    addB(gDark, 0.058, 0.024, 0.078, 0, -0.040, 0.145);
    // Forward charging handle
    addC(gBolt, 0.008, 0.008, 0.036, 8, -0.036, 0.030, -0.125, 0, 0, Math.PI / 2);
    // Long inner barrel protruding forward
    addC(gBar, 0.010, 0.012, 0.28, 12, 0, 0.018, -0.32);
    addC(gBar, 0.015, 0.015, 0.024, 10, 0, 0.018, -0.26);
    // Backup iron sights (y = 0.090)
    addB(gRear, 0.028, 0.012, 0.022, 0, 0.072, 0.08);
    addB(gRear, 0.005, 0.024, 0.012, -0.010, 0.086, 0.08);
    addB(gRear, 0.005, 0.024, 0.012, 0.010, 0.086, 0.08);
    addB(gFront, 0.024, 0.012, 0.018, 0, 0.070, -0.16);
    addB(gFront, 0.005, 0.026, 0.010, -0.010, 0.086, -0.16);
    addB(gFront, 0.005, 0.026, 0.010, 0.010, 0.086, -0.16);
    addB(gFront, 0.004, 0.020, 0.005, 0, 0.080, -0.16);

    r.add(
      partMesh('mesh_receiver', gRec, mRec),
      partMesh('mesh_stock_grip', gStk, mStk),
      partMesh('mesh_darkmetal', gDark, mDark),
      partMesh('part_bolt', gBolt, mMag),
      partMesh('part_barrel_assembly', gBar, mBar),
      partMesh('part_iron_rear', gRear, mDark),
      partMesh('part_iron_front', gFront, mDark)
    );
    addSocket(r, 'socket_optic', 0, 0.066, -0.035);
    addSocket(r, 'socket_muzzle', 0, 0.018, -0.46);
    addSocket(r, 'socket_underbarrel', 0, -0.044, -0.175);
    addSocket(r, 'socket_laser', 0.032, 0.014, -0.155);
    addSocket(r, 'socket_mag', 0, -0.036, 0.145);
    addSocket(r, 'socket_stock', 0, 0.0, 0.34);
    addSocket(r, 'socket_charm', -0.032, 0.008, -0.015);
    addSocket(r, 'grip_left', -0.015, -0.048, -0.175);
    addSocket(r, 'grip_right', 0.0, -0.064, -0.032);
    addSocket(r, 'eye_point', 0, 0.090, 0.165);
    addSocket(r, 'muzzle_point', 0, 0.018, -0.475);
    addSocket(r, 'eject_point', 0.034, 0.016, 0.165);
  });

  // 4) P90 (futuristic thumbhole polymer shell + horizontal top magazine slot)
  await makeWeapon('weapon_p90', 'p90', 3500, (r) => {
    const gRec = [], gStk = [], gDark = [], gBolt = [], gBar = [], gRear = [], gFront = [];
    // Ergonomic sculpted P90 body
    addB(gRec, 0.054, 0.088, 0.44, 0, -0.008, 0.045);
    addB(gStk, 0.056, 0.118, 0.145, 0, -0.022, 0.22); // Rear buttstock
    addB(gDark, 0.058, 0.122, 0.018, 0, -0.022, 0.298);
    // Forward angled vertical grip loop
    addB(gStk, 0.036, 0.086, 0.042, 0, -0.068, -0.145, 0.22);
    addB(gStk, 0.034, 0.090, 0.044, 0, -0.072, -0.022, -0.22);
    addB(gDark, 0.030, 0.014, 0.130, 0, -0.104, -0.085);
    // Raised optic bridge ahead of top magazine
    addB(gDark, 0.036, 0.036, 0.105, 0, 0.050, -0.105);
    addRail(gDark, 0.032, 0.008, -0.16, -0.05, 0.071);
    // Charging slide handle (left/right)
    addB(gBolt, 0.066, 0.014, 0.026, 0, 0.004, -0.135);
    // Compact shrouded muzzle
    addC(gBar, 0.010, 0.012, 0.09, 12, 0, 0.012, -0.215);
    // Low integrated ring iron sights (y = 0.096)
    addB(gRear, 0.024, 0.012, 0.016, 0, 0.080, -0.06);
    addB(gRear, 0.005, 0.020, 0.010, -0.009, 0.094, -0.06);
    addB(gRear, 0.005, 0.020, 0.010, 0.009, 0.094, -0.06);
    addB(gFront, 0.004, 0.020, 0.005, 0, 0.090, -0.145);

    r.add(
      partMesh('mesh_receiver', gRec, mRec),
      partMesh('mesh_stock_grip', gStk, mStk),
      partMesh('mesh_darkmetal', gDark, mDark),
      partMesh('part_bolt', gBolt, mMag),
      partMesh('part_barrel_assembly', gBar, mBar),
      partMesh('part_iron_rear', gRear, mDark),
      partMesh('part_iron_front', gFront, mDark)
    );
    addSocket(r, 'socket_optic', 0, 0.075, -0.105);
    addSocket(r, 'socket_muzzle', 0, 0.012, -0.26);
    addSocket(r, 'socket_underbarrel', 0, -0.056, -0.165);
    addSocket(r, 'socket_laser', 0.030, 0.044, -0.115);
    addSocket(r, 'socket_mag', 0, 0.042, 0.085); // Horizontal top mag recess!
    addSocket(r, 'socket_stock', 0, -0.01, 0.295);
    addSocket(r, 'socket_charm', -0.030, 0.008, -0.02);
    addSocket(r, 'grip_left', -0.014, -0.064, -0.145);
    addSocket(r, 'grip_right', 0.0, -0.064, -0.022);
    addSocket(r, 'eye_point', 0, 0.096, 0.14);
    addSocket(r, 'muzzle_point', 0, 0.012, -0.275);
    addSocket(r, 'eject_point', 0.0, -0.056, 0.155);
  });

  // 5) SMG (MP5 / MP7 / MPX / UMP-45: sleek tubular upper, cocking tube, HK hooded front sight)
  await makeWeapon('weapon_smg', 'smg', 3500, (r) => {
    const gRec = [], gStk = [], gDark = [], gBolt = [], gBar = [], gRear = [], gFront = [];
    // Compact faceted upper + cylindrical cocking tube
    addB(gRec, 0.044, 0.050, 0.255, 0, 0.008, -0.005);
    addC(gRec, 0.015, 0.015, 0.175, 10, 0, 0.026, -0.205);
    // Angled polymer handguard
    addB(gStk, 0.046, 0.044, 0.155, 0, -0.006, -0.195);
    addB(gDark, 0.048, 0.010, 0.140, 0, -0.028, -0.195);
    // Lower trigger housing & magwell
    addB(gDark, 0.042, 0.030, 0.185, 0, -0.022, 0.018);
    addB(gStk, 0.031, 0.118, 0.046, 0, -0.082, 0.092, -0.28);
    addB(gDark, 0.012, 0.006, 0.052, 0, -0.046, 0.030);
    // Top low rail
    addRail(gDark, 0.030, 0.008, -0.12, 0.10, 0.038);
    // Left-side cocking handle
    addC(gBolt, 0.006, 0.006, 0.028, 8, -0.024, 0.028, -0.245, 0, 0, Math.PI / 2);
    // Short SMG barrel
    addC(gBar, 0.0095, 0.011, 0.16, 12, 0, 0.008, -0.31);
    // Rear diopter drum + hooded HK circular front sight (y = 0.068)
    addC(gRear, 0.012, 0.012, 0.016, 10, 0, 0.054, 0.095, 0, 0, 0);
    addB(gRear, 0.024, 0.008, 0.020, 0, 0.046, 0.095);
    gFront.push(normalizeGeo(new THREE.TorusGeometry(0.015, 0.0032, 6, 14), makeTransform(0, 0.068, -0.295)));
    addB(gFront, 0.004, 0.018, 0.005, 0, 0.060, -0.295);

    r.add(
      partMesh('mesh_receiver', gRec, mRec),
      partMesh('mesh_stock_grip', gStk, mStk),
      partMesh('mesh_darkmetal', gDark, mDark),
      partMesh('part_bolt', gBolt, mMag),
      partMesh('part_barrel_assembly', gBar, mBar),
      partMesh('part_iron_rear', gRear, mDark),
      partMesh('part_iron_front', gFront, mDark)
    );
    addSocket(r, 'socket_optic', 0, 0.042, 0.01);
    addSocket(r, 'socket_muzzle', 0, 0.008, -0.39);
    addSocket(r, 'socket_underbarrel', 0, -0.030, -0.195);
    addSocket(r, 'socket_laser', 0.026, 0.004, -0.205);
    addSocket(r, 'socket_mag', 0, -0.026, -0.072);
    addSocket(r, 'socket_stock', 0, 0.006, 0.125);
    addSocket(r, 'socket_charm', -0.026, 0.004, -0.01);
    addSocket(r, 'grip_left', -0.014, -0.032, -0.20);
    addSocket(r, 'grip_right', 0.0, -0.062, 0.098);
    addSocket(r, 'eye_point', 0, 0.068, 0.15);
    addSocket(r, 'muzzle_point', 0, 0.008, -0.405);
    addSocket(r, 'eject_point', 0.028, 0.012, -0.01);
  });

  // 6) Vector .45 (distinctive rearward-swept ~22° Super-V housing + recessed dark-metal panel details)
  await makeWeapon('weapon_smg_vector', 'smg_vector', 3500, (r) => {
    const gRec = [], gStk = [], gDark = [], gBolt = [], gBar = [], gRear = [], gFront = [];
    // Boxy low-bore upper with chamfered top cover
    addB(gRec, 0.052, 0.044, 0.34, 0, 0.016, -0.045);
    addB(gRec, 0.042, 0.010, 0.32, 0, 0.040, -0.045);
    // Super-V downward magwell slab swept backward (-0.38 rad = ~21.8° so bottom sweeps +Z, parallel to grip!)
    addB(gRec, 0.048, 0.128, 0.092, 0, -0.056, -0.105, -0.38);
    addB(gDark, 0.052, 0.018, 0.088, 0, -0.114, -0.082, -0.38); // Flared magwell collar
    // Dark recessed structural panels, vents, selector & hinge to eliminate flat-white look
    addB(gDark, 0.054, 0.020, 0.068, 0, 0.018, -0.028); // Ejection port / side upper recess
    addB(gDark, 0.052, 0.018, 0.058, 0, -0.050, -0.105, -0.38); // Diagonal Super-V side relief plate
    addB(gDark, 0.052, 0.014, 0.046, 0, -0.084, -0.092, -0.38); // Lower Super-V pin channel
    addB(gDark, 0.054, 0.024, 0.024, 0, 0.014, 0.118); // Folding stock hinge block
    addB(gDark, 0.050, 0.014, 0.056, 0, -0.010, -0.180); // Handguard vent shroud
    addB(gDark, 0.054, 0.010, 0.022, 0, -0.008, 0.032); // Ambi fire selector bar
    // Receiver cross-pins
    addC(gDark, 0.004, 0.004, 0.058, 6, 0, 0.002, -0.092, 0, 0, Math.PI / 2);
    addC(gDark, 0.004, 0.004, 0.058, 6, 0, -0.036, -0.132, 0, 0, Math.PI / 2);
    // High-mounted pistol grip & bridge
    addB(gStk, 0.032, 0.118, 0.048, 0, -0.072, 0.082, -0.26);
    addB(gDark, 0.012, 0.006, 0.064, 0, -0.036, 0.016);
    addB(gDark, 0.008, 0.020, 0.008, 0, -0.022, 0.032, -0.22); // Trigger blade
    // Long continuous top rail
    addRail(gDark, 0.034, 0.009, -0.21, 0.12, 0.045);
    addB(gBolt, 0.012, 0.014, 0.034, -0.030, 0.016, -0.105);
    // Low-axis barrel flush ahead of Super-V block
    addC(gBar, 0.010, 0.012, 0.14, 12, 0, 0.010, -0.265);
    // Backup flip sights (y = 0.075)
    addB(gRear, 0.028, 0.010, 0.022, 0, 0.054, 0.095);
    addB(gRear, 0.005, 0.024, 0.012, -0.010, 0.070, 0.095);
    addB(gRear, 0.005, 0.024, 0.012, 0.010, 0.070, 0.095);
    addB(gFront, 0.026, 0.010, 0.020, 0, 0.054, -0.195);
    addB(gFront, 0.005, 0.024, 0.010, -0.010, 0.070, -0.195);
    addB(gFront, 0.005, 0.024, 0.010, 0.010, 0.070, -0.195);
    addB(gFront, 0.004, 0.018, 0.005, 0, 0.066, -0.195);

    r.add(
      partMesh('mesh_receiver', gRec, mRec),
      partMesh('mesh_stock_grip', gStk, mStk),
      partMesh('mesh_darkmetal', gDark, mDark),
      partMesh('part_bolt', gBolt, mMag),
      partMesh('part_barrel_assembly', gBar, mBar),
      partMesh('part_iron_rear', gRear, mDark),
      partMesh('part_iron_front', gFront, mDark)
    );
    addSocket(r, 'socket_optic', 0, 0.048, -0.02);
    addSocket(r, 'socket_muzzle', 0, 0.010, -0.335);
    addSocket(r, 'socket_underbarrel', 0, -0.016, -0.205);
    addSocket(r, 'socket_laser', 0.028, 0.014, -0.185);
    addSocket(r, 'socket_mag', 0, -0.094, -0.090, -0.38, 0, 0);
    addSocket(r, 'socket_stock', 0, 0.016, 0.128);
    addSocket(r, 'socket_charm', -0.030, 0.008, -0.015);
    addSocket(r, 'grip_left', -0.014, -0.068, -0.135);
    addSocket(r, 'grip_right', 0.0, -0.056, 0.086);
    addSocket(r, 'eye_point', 0, 0.075, 0.155);
    addSocket(r, 'muzzle_point', 0, 0.010, -0.35);
    addSocket(r, 'eject_point', 0.030, 0.018, -0.04);
  });

  // 7) MAC-10 (compact boxy stamped machine pistol, grip-fed mag, top knob)
  await makeWeapon('weapon_smg_mac10', 'smg_mac10', 2800, (r) => {
    const gRec = [], gStk = [], gDark = [], gBolt = [], gBar = [], gRear = [], gFront = [];
    addB(gRec, 0.046, 0.058, 0.215, 0, 0.008, -0.01);
    addB(gStk, 0.034, 0.122, 0.048, 0, -0.074, 0.042, -0.08);
    addB(gDark, 0.012, 0.006, 0.054, 0, -0.038, -0.018);
    addB(gDark, 0.008, 0.022, 0.008, 0, -0.024, -0.006, -0.16);
    // Top slotted charging knob
    addC(gBolt, 0.011, 0.011, 0.022, 10, 0, 0.048, -0.035, 0, 0, 0);
    // Threaded thick barrel stub
    addC(gBar, 0.012, 0.012, 0.095, 12, 0, 0.010, -0.165);
    // Simple stamped sights (y = 0.052)
    addB(gRear, 0.026, 0.018, 0.008, 0, 0.046, 0.085);
    addB(gFront, 0.006, 0.016, 0.012, 0, 0.045, -0.105);

    r.add(
      partMesh('mesh_receiver', gRec, mRec),
      partMesh('mesh_stock_grip', gStk, mStk),
      partMesh('mesh_darkmetal', gDark, mDark),
      partMesh('part_bolt', gBolt, mMag),
      partMesh('part_barrel_assembly', gBar, mBar),
      partMesh('part_iron_rear', gRear, mDark),
      partMesh('part_iron_front', gFront, mDark)
    );
    addSocket(r, 'socket_optic', 0, 0.039, 0.02);
    addSocket(r, 'socket_muzzle', 0, 0.010, -0.212);
    addSocket(r, 'socket_underbarrel', 0, -0.024, -0.095);
    addSocket(r, 'socket_laser', 0.025, 0.006, -0.09);
    addSocket(r, 'socket_mag', 0, -0.098, 0.046, -0.10, 0, 0);
    addSocket(r, 'socket_stock', 0, 0.006, 0.100);
    addSocket(r, 'socket_charm', -0.026, 0.006, 0.01);
    addSocket(r, 'grip_left', -0.018, -0.082, 0.028);
    addSocket(r, 'grip_right', 0.006, -0.068, 0.048);
    addSocket(r, 'eye_point', 0, 0.052, 0.14);
    addSocket(r, 'muzzle_point', 0, 0.010, -0.225);
    addSocket(r, 'eject_point', 0.026, 0.018, -0.015);
  });

  // 8) Sniper (long precision chassis, cylindrical bolt + angled handle knob, heavy fluted barrel)
  await makeWeapon('weapon_sniper', 'sniper', 3500, (r) => {
    const gRec = [], gStk = [], gDark = [], gBolt = [], gBar = [], gRear = [], gFront = [];
    // Chassis body + long precision forend
    addB(gRec, 0.050, 0.056, 0.30, 0, 0.004, 0.01);
    addB(gRec, 0.048, 0.044, 0.34, 0, -0.004, -0.295);
    addB(gDark, 0.052, 0.012, 0.32, 0, -0.028, -0.295); // Arca/bipod bottom rail
    for (let z = -0.41; z <= -0.19; z += 0.055) {
      addB(gDark, 0.052, 0.014, 0.026, 0, 0.004, z);
    }
    // Raised scope rail
    addRail(gDark, 0.032, 0.012, -0.18, 0.14, 0.042);
    // Ergonomic precision pistol grip
    addB(gStk, 0.034, 0.126, 0.052, 0, -0.082, 0.118, -0.22);
    addB(gDark, 0.012, 0.006, 0.062, 0, -0.046, 0.046);
    // Bolt action cylinder + angled lever handle + round knob (animated!)
    addC(gBolt, 0.013, 0.013, 0.165, 10, 0, 0.016, 0.04);
    addC(gBolt, 0.006, 0.006, 0.052, 8, 0.028, 0.006, 0.098, 0, 0, 1.05);
    gBolt.push(normalizeGeo(new THREE.SphereGeometry(0.013, 8, 8), makeTransform(0.050, -0.004, 0.098)));
    // Heavy free-floating precision barrel
    addC(gBar, 0.0125, 0.016, 0.54, 14, 0, 0.016, -0.49);
    addC(gBar, 0.019, 0.019, 0.032, 12, 0, 0.016, -0.25); // Barrel nut
    // Low flip backup irons (y = 0.072)
    addB(gRear, 0.028, 0.010, 0.022, 0, 0.054, 0.115);
    addB(gRear, 0.005, 0.022, 0.012, -0.010, 0.068, 0.115);
    addB(gRear, 0.005, 0.022, 0.012, 0.010, 0.068, 0.115);
    addB(gFront, 0.022, 0.010, 0.018, 0, 0.052, -0.44);
    addB(gFront, 0.004, 0.022, 0.005, 0, 0.065, -0.44);

    r.add(
      partMesh('mesh_receiver', gRec, mRec),
      partMesh('mesh_stock_grip', gStk, mStk),
      partMesh('mesh_darkmetal', gDark, mDark),
      partMesh('part_bolt', gBolt, mMag),
      partMesh('part_barrel_assembly', gBar, mBar),
      partMesh('part_iron_rear', gRear, mDark),
      partMesh('part_iron_front', gFront, mDark)
    );
    addSocket(r, 'socket_optic', 0, 0.050, -0.01);
    addSocket(r, 'socket_muzzle', 0, 0.016, -0.76);
    addSocket(r, 'socket_underbarrel', 0, -0.034, -0.39);
    addSocket(r, 'socket_laser', 0.029, 0.008, -0.35);
    addSocket(r, 'socket_mag', 0, -0.026, -0.055);
    addSocket(r, 'socket_stock', 0, 0.002, 0.162);
    addSocket(r, 'socket_charm', -0.030, 0.006, 0.01);
    addSocket(r, 'grip_left', -0.016, -0.032, -0.28);
    addSocket(r, 'grip_right', 0.0, -0.064, 0.122);
    addSocket(r, 'eye_point', 0, 0.072, 0.185);
    addSocket(r, 'muzzle_point', 0, 0.016, -0.78);
    addSocket(r, 'eject_point', 0.032, 0.020, 0.01);
  });

  // 9) Shotgun Pump/Auto (R870, BM4, SPAS-12, AA-12: mag tube + animated ribbed pump forend!)
  await makeWeapon('weapon_shotgun_pump', 'shotgun_pump', 3500, (r) => {
    const gRec = [], gStk = [], gDark = [], gBolt = [], gBar = [], gPump = [], gRear = [], gFront = [];
    // Smooth combat shotgun receiver
    addB(gRec, 0.054, 0.064, 0.28, 0, 0.004, 0.0);
    addB(gRec, 0.048, 0.014, 0.27, 0, 0.036, 0.0);
    addRail(gDark, 0.032, 0.008, -0.13, 0.12, 0.044);
    // Pistol grip / stock wrist
    addB(gStk, 0.034, 0.118, 0.052, 0, -0.074, 0.122, -0.34);
    addB(gDark, 0.012, 0.006, 0.058, 0, -0.042, 0.054);
    // Bolt face visible in right ejection port
    addB(gBolt, 0.008, 0.020, 0.088, 0.028, 0.012, -0.01);
    // Upper 12-gauge barrel + lower tubular magazine + barrel clamp
    addC(gBar, 0.0135, 0.0145, 0.49, 12, 0, 0.020, -0.385);
    addC(gDark, 0.012, 0.012, 0.43, 12, 0, -0.014, -0.355);
    addB(gDark, 0.028, 0.048, 0.018, 0, 0.004, -0.52);
    // Dedicated animated ribbed pump forend!
    addC(gPump, 0.025, 0.027, 0.185, 10, 0, -0.016, -0.265);
    for (let z = -0.33; z <= -0.19; z += 0.026) {
      addC(gPump, 0.029, 0.029, 0.008, 10, 0, -0.016, z);
    }
    // Ghost-ring rear sight + bright ramp bead front (y = 0.068)
    addB(gRear, 0.026, 0.010, 0.020, 0, 0.050, 0.10);
    gRear.push(normalizeGeo(new THREE.TorusGeometry(0.012, 0.003, 6, 12), makeTransform(0, 0.066, 0.10)));
    addB(gFront, 0.012, 0.032, 0.016, 0, 0.044, -0.56);
    addB(gFront, 0.005, 0.016, 0.006, 0, 0.064, -0.56);

    r.add(
      partMesh('mesh_receiver', gRec, mRec),
      partMesh('mesh_stock_grip', gStk, mStk),
      partMesh('mesh_darkmetal', gDark, mDark),
      partMesh('part_bolt', gBolt, mMag),
      partMesh('part_barrel_assembly', gBar, mBar),
      partMesh('part_pump', gPump, mStk),
      partMesh('part_iron_rear', gRear, mDark),
      partMesh('part_iron_front', gFront, mDark)
    );
    addSocket(r, 'socket_optic', 0, 0.048, 0.005);
    addSocket(r, 'socket_muzzle', 0, 0.020, -0.63);
    addSocket(r, 'socket_underbarrel', 0, -0.042, -0.265);
    addSocket(r, 'socket_laser', 0.028, 0.006, -0.34);
    addSocket(r, 'socket_mag', 0, -0.026, -0.072);
    addSocket(r, 'socket_stock', 0, -0.008, 0.145);
    addSocket(r, 'socket_charm', -0.030, 0.004, 0.0);
    addSocket(r, 'grip_left', -0.014, -0.036, -0.265);
    addSocket(r, 'grip_right', 0.0, -0.056, 0.118);
    addSocket(r, 'eye_point', 0, 0.068, 0.17);
    addSocket(r, 'muzzle_point', 0, 0.020, -0.645);
    addSocket(r, 'eject_point', 0.032, 0.014, -0.01);
  });

  // 10) Double-barrel break-action shotgun (DBS-12 & Shorty-12)
  await makeWeapon('weapon_shotgun_double', 'shotgun_double', 2800, (r) => {
    const gRec = [], gStk = [], gFore = [], gDark = [], gBar = [], gRear = [], gFront = [];
    // Breech block + break lever + stationary grip tang
    addB(gRec, 0.062, 0.054, 0.165, 0, -0.002, 0.015);
    addB(gDark, 0.012, 0.010, 0.058, 0, 0.030, 0.072, -0.1);
    addB(gStk, 0.036, 0.116, 0.050, 0, -0.064, 0.105, -0.42);
    addB(gDark, 0.014, 0.006, 0.062, 0, -0.040, 0.042);

    // Hinged break-action assembly pivoted at breech hinge (0, -0.008, -0.065)
    const breakGroup = new THREE.Group();
    breakGroup.name = 'part_barrel_break';
    breakGroup.position.set(0, -0.008, -0.065);
    // Twin side-by-side barrels (0.50m forward from hinge)
    addC(gBar, 0.015, 0.0155, 0.50, 12, -0.016, 0.022, -0.25);
    addC(gBar, 0.015, 0.0155, 0.50, 12, 0.016, 0.022, -0.25);
    addB(gBar, 0.014, 0.012, 0.50, 0, 0.033, -0.25); // Center ventilated rib
    addB(gFore, 0.056, 0.032, 0.215, 0, -0.002, -0.112); // Wood forend (swings with barrels)
    addB(gFront, 0.007, 0.014, 0.007, 0, 0.045, -0.485); // Brass bead
    addB(gRear, 0.024, 0.012, 0.016, 0, 0.036, 0.055);
    const barMesh = partMesh('part_barrel_assembly', gBar, mBar);
    breakGroup.add(barMesh, partMesh('mesh_forend', gFore, mStk), partMesh('part_iron_front', gFront, mDark));
    addSocket(breakGroup, 'socket_muzzle', 0, 0.022, -0.50);
    addSocket(breakGroup, 'muzzle_point', 0, 0.022, -0.52);

    r.add(
      partMesh('mesh_receiver', gRec, mRec),
      partMesh('mesh_stock_grip', gStk, mStk),
      partMesh('mesh_darkmetal', gDark, mDark),
      partMesh('part_iron_rear', gRear, mDark),
      breakGroup
    );
    addSocket(r, 'socket_optic', 0, 0.028, 0.01);
    addSocket(r, 'socket_underbarrel', 0, -0.028, -0.185);
    addSocket(r, 'socket_laser', 0.034, 0.006, -0.16);
    addSocket(r, 'socket_mag', 0, -0.02, -0.05);
    addSocket(r, 'socket_stock', 0, -0.012, 0.132);
    addSocket(r, 'socket_charm', -0.034, 0.002, 0.01);
    addSocket(r, 'grip_left', -0.016, -0.026, -0.20);
    addSocket(r, 'grip_right', 0.0, -0.052, 0.105);
    addSocket(r, 'eye_point', 0, 0.044, 0.145);
    addSocket(r, 'eject_point', 0.0, 0.036, -0.05);
  });

  // 11) LMG (M249 / HAMR / MG36 / RPK-16: heavy receiver, hinged top feed cover, heat-shield shroud)
  await makeWeapon('weapon_lmg', 'lmg', 3500, (r) => {
    const gRec = [], gStk = [], gDark = [], gBolt = [], gBar = [], gTop = [], gRear = [], gFront = [];
    // Wide heavy receiver + carry bar
    addB(gRec, 0.078, 0.076, 0.34, 0, 0.006, 0.005);
    addB(gDark, 0.076, 0.018, 0.25, 0, -0.036, -0.265); // Lower handguard tray
    addB(gRec, 0.068, 0.052, 0.22, 0, 0.016, -0.265); // Ventilated heat shield
    for (let z = -0.35; z <= -0.18; z += 0.038) {
      addB(gDark, 0.072, 0.016, 0.018, 0, 0.018, z);
    }
    // Carry handle angled off top right
    addC(gDark, 0.008, 0.008, 0.11, 8, 0.042, 0.062, -0.245, Math.PI / 2, 0, 0);
    addB(gDark, 0.010, 0.032, 0.016, 0.040, 0.046, -0.20);
    // Pistol grip & heavy trigger guard
    addB(gStk, 0.036, 0.126, 0.052, 0, -0.084, 0.115, -0.25);
    addB(gDark, 0.014, 0.007, 0.062, 0, -0.050, 0.042);
    // Side charging handle
    addC(gBolt, 0.008, 0.008, 0.036, 8, 0.048, 0.010, 0.025, 0, 0, Math.PI / 2);
    // Hinged top feed cover (pivoted at front hinge z = -0.125 so rotation.x opens lid upward!)
    const topGroup = new THREE.Group();
    topGroup.name = 'part_topcover';
    topGroup.position.set(0, 0.044, -0.125);
    addB(gTop, 0.074, 0.022, 0.27, 0, 0.010, 0.135);
    addRail(gTop, 0.034, 0.009, 0.01, 0.26, 0.025);
    topGroup.add(partMesh('mesh_topcover', gTop, mDark));
    // Heavy quick-change barrel
    addC(gBar, 0.013, 0.016, 0.34, 12, 0, 0.014, -0.49);
    addC(gBar, 0.019, 0.019, 0.045, 10, 0, -0.012, -0.43); // Gas block
    // Iron sights (y = 0.095)
    addB(gRear, 0.034, 0.014, 0.024, 0, 0.082, 0.115);
    addB(gRear, 0.006, 0.022, 0.012, -0.011, 0.094, 0.115);
    addB(gRear, 0.006, 0.022, 0.012, 0.011, 0.094, 0.115);
    addB(gFront, 0.028, 0.046, 0.020, 0, 0.056, -0.56);
    addB(gFront, 0.005, 0.028, 0.010, -0.010, 0.092, -0.56);
    addB(gFront, 0.005, 0.028, 0.010, 0.010, 0.092, -0.56);
    addB(gFront, 0.004, 0.022, 0.005, 0, 0.086, -0.56);

    r.add(
      partMesh('mesh_receiver', gRec, mRec),
      partMesh('mesh_stock_grip', gStk, mStk),
      partMesh('mesh_darkmetal', gDark, mDark),
      partMesh('part_bolt', gBolt, mMag),
      topGroup,
      partMesh('part_barrel_assembly', gBar, mBar),
      partMesh('part_iron_rear', gRear, mDark),
      partMesh('part_iron_front', gFront, mDark)
    );
    addSocket(r, 'socket_optic', 0, 0.074, 0.015);
    addSocket(r, 'socket_muzzle', 0, 0.014, -0.66);
    addSocket(r, 'socket_underbarrel', 0, -0.045, -0.285);
    addSocket(r, 'socket_laser', 0.042, 0.014, -0.255);
    addSocket(r, 'socket_mag', 0, -0.036, -0.048);
    addSocket(r, 'socket_stock', 0, 0.004, 0.175);
    addSocket(r, 'socket_charm', -0.042, 0.008, -0.01);
    addSocket(r, 'grip_left', -0.016, -0.046, -0.265);
    addSocket(r, 'grip_right', 0.0, -0.064, 0.118);
    addSocket(r, 'eye_point', 0, 0.095, 0.185);
    addSocket(r, 'muzzle_point', 0, 0.014, -0.678);
    addSocket(r, 'eject_point', 0.044, 0.012, -0.02);
  });

  // 12) Heavy pistol (M1911 / Desert Eagle: thick beveled slide, exposed hammer)
  await makeWeapon('weapon_pistol_heavy', 'pistol_heavy', 2200, (r) => {
    const gFrame = [], gGrip = [], gDark = [], gSlide = [], gBar = [], gBolt = [], gRear = [], gFront = [];
    addB(gFrame, 0.034, 0.024, 0.215, 0, -0.002, -0.025);
    addB(gFrame, 0.028, 0.012, 0.056, 0, 0.008, 0.095, -0.22);
    addB(gDark, 0.024, 0.008, 0.088, 0, -0.016, -0.095);
    addB(gDark, 0.014, 0.006, 0.054, 0, -0.034, -0.005);
    addB(gDark, 0.010, 0.026, 0.008, 0, -0.020, -0.030, 0.14);
    addB(gDark, 0.008, 0.022, 0.008, 0, -0.018, 0.008, -0.24);
    addB(gGrip, 0.033, 0.128, 0.052, 0, -0.066, 0.064, -0.28);
    // Exposed spur hammer (seated flush inside rear slide/beavertail slot)
    addB(gBolt, 0.012, 0.026, 0.014, 0, 0.026, 0.095, 0.45);
    // Thick triangular-chamfer slide
    addB(gSlide, 0.040, 0.034, 0.228, 0, 0.026, -0.012);
    addB(gSlide, 0.028, 0.010, 0.222, 0, 0.043, -0.012);
    for (let z = 0.055; z <= 0.092; z += 0.010) {
      addB(gDark, 0.042, 0.026, 0.004, 0, 0.026, z);
    }
    addC(gBar, 0.010, 0.011, 0.16, 12, 0, 0.026, -0.142);
    addB(gRear, 0.010, 0.017, 0.014, -0.011, 0.055, 0.088);
    addB(gRear, 0.010, 0.017, 0.014, 0.011, 0.055, 0.088);
    addB(gFront, 0.006, 0.017, 0.016, 0, 0.055, -0.112);

    r.add(
      partMesh('mesh_frame', gFrame, mRec),
      partMesh('mesh_grip', gGrip, mStk),
      partMesh('mesh_darkmetal', gDark, mDark),
      partMesh('part_bolt', gBolt, mMag),
      partMesh('part_slide', gSlide, mBar),
      partMesh('part_barrel_assembly', gBar, mDark),
      partMesh('part_iron_rear', gRear, mDark),
      partMesh('part_iron_front', gFront, mDark)
    );
    addSocket(r, 'socket_optic', 0, 0.047, 0.02);
    addSocket(r, 'socket_muzzle', 0, 0.026, -0.222);
    addSocket(r, 'socket_underbarrel', 0, -0.018, -0.095);
    addSocket(r, 'socket_laser', 0, -0.020, -0.105);
    addSocket(r, 'socket_mag', 0, -0.032, 0.058);
    addSocket(r, 'socket_stock', 0, -0.040, 0.105);
    addSocket(r, 'socket_charm', -0.024, 0.008, 0.028);
    addSocket(r, 'grip_left', -0.016, -0.094, 0.058);
    addSocket(r, 'grip_right', 0.008, -0.082, 0.070);
    addSocket(r, 'eye_point', 0, 0.062, 0.125);
    addSocket(r, 'muzzle_point', 0, 0.026, -0.232);
    addSocket(r, 'eject_point', 0.024, 0.030, -0.012);
  });

  // 13) Revolver (Python .357: sculpted solid frame, 6-chamber fluted cylinder, ventilated full-lug barrel!)
  await makeWeapon('weapon_revolver', 'revolver', 2200, (r) => {
    const gFrame = [], gGrip = [], gDark = [], gCyl = [], gBar = [], gBolt = [], gRear = [], gFront = [];
    // Top strap + solid frame + bottom guard
    addB(gFrame, 0.028, 0.014, 0.122, 0, 0.044, -0.010);
    addB(gFrame, 0.030, 0.068, 0.054, 0, 0.012, 0.039);
    addB(gFrame, 0.028, 0.066, 0.026, 0, 0.012, -0.060);
    addB(gFrame, 0.026, 0.014, 0.118, 0, -0.018, -0.012);
    // Curved walnut revolver grip (seated cleanly inside rear frame tang)
    addB(gGrip, 0.030, 0.128, 0.046, 0, -0.058, 0.068, -0.34);
    addB(gGrip, 0.032, 0.024, 0.050, 0, -0.116, 0.089, -0.34);
    // Trigger guard & double-action trigger
    gDark.push(normalizeGeo(new THREE.TorusGeometry(0.022, 0.004, 6, 12), makeTransform(0, -0.034, 0.002, 0, Math.PI / 2)));
    addB(gDark, 0.007, 0.022, 0.008, 0, -0.028, 0.010, -0.25);
    // Exposed spurred hammer (seated flush inside rear frame slot, leaning backward)
    addB(gBolt, 0.010, 0.030, 0.016, 0, 0.036, 0.059, 0.45);
    // 6-chamber fluted cylinder (animated rotation + swing-out on reload!)
    const cylGroup = new THREE.Group();
    cylGroup.name = 'part_cylinder';
    cylGroup.position.set(0, 0.014, -0.012);
    addC(gCyl, 0.025, 0.025, 0.058, 18, 0, 0, 0);
    for (let i = 0; i < 6; i++) {
      const a = (i / 6) * Math.PI * 2;
      addC(gCyl, 0.0068, 0.0068, 0.060, 8, Math.cos(a) * 0.016, Math.sin(a) * 0.016, 0);
    }
    cylGroup.add(partMesh('mesh_cylinder', gCyl, mMag));
    // Ventilated full-underlug Python barrel (aligned flush at z = -0.073 -> -0.268!)
    addC(gBar, 0.0115, 0.012, 0.195, 14, 0, 0.024, -0.170);
    addB(gBar, 0.016, 0.020, 0.190, 0, 0.004, -0.168); // Full underlug shroud
    addB(gBar, 0.015, 0.006, 0.195, 0, 0.044, -0.170); // Ventilated top rib
    addB(gBar, 0.013, 0.012, 0.018, 0, 0.037, -0.105);
    addB(gBar, 0.013, 0.012, 0.018, 0, 0.037, -0.170);
    addB(gBar, 0.013, 0.012, 0.018, 0, 0.037, -0.235);
    // Adjustable rear target sight + ramp blade front (y = 0.056)
    addB(gRear, 0.010, 0.012, 0.014, -0.009, 0.055, 0.036);
    addB(gRear, 0.010, 0.012, 0.014, 0.009, 0.055, 0.036);
    addB(gFront, 0.006, 0.016, 0.026, 0, 0.054, -0.252, -0.24);

    r.add(
      partMesh('mesh_frame', gFrame, mRec),
      partMesh('mesh_grip', gGrip, mStk),
      partMesh('mesh_darkmetal', gDark, mDark),
      partMesh('part_bolt', gBolt, mDark),
      cylGroup,
      partMesh('part_barrel_assembly', gBar, mBar),
      partMesh('part_iron_rear', gRear, mDark),
      partMesh('part_iron_front', gFront, mDark)
    );
    addSocket(r, 'socket_optic', 0, 0.051, -0.01);
    addSocket(r, 'socket_muzzle', 0, 0.024, -0.268);
    addSocket(r, 'socket_underbarrel', 0, -0.012, -0.155);
    addSocket(r, 'socket_laser', 0, -0.012, -0.165);
    addSocket(r, 'socket_mag', 0, 0.014, -0.012);
    addSocket(r, 'socket_stock', 0, -0.044, 0.11);
    addSocket(r, 'socket_charm', -0.022, 0.006, 0.03);
    addSocket(r, 'grip_left', -0.016, -0.094, 0.068);
    addSocket(r, 'grip_right', 0.008, -0.080, 0.078);
    addSocket(r, 'eye_point', 0, 0.058, 0.125);
    addSocket(r, 'muzzle_point', 0, 0.024, -0.278);
    addSocket(r, 'eject_point', 0.030, 0.014, -0.012);
  });
}

// =========================================================================
// 9. STAGE 3 — 6 DEDICATED MELEE GLBS (beveled blades & sculpted grips)
// =========================================================================
async function buildStage3MeleeGlbs() {
  const mBlade = makeMat('mat_receiver', '#94a3b8', 0.28, 0.86);
  const mEdge = makeMat('mat_barrel', '#cbd5e1', 0.18, 0.94);
  const mGrip = makeMat('mat_stock', '#2b3036', 0.68, 0.18);
  const mGuard = makeMat('mat_mag', '#475569', 0.36, 0.72);

  const makeBladeTip = (rad, len, scaleX, rx, x, y, z) => {
    const raw = new THREE.ConeGeometry(rad, len, 4);
    raw.rotateY(Math.PI / 4);
    raw.scale(scaleX, 1, 1);
    raw.rotateX(rx);
    raw.translate(x, y, z);
    const out = normalizeGeo(raw);
    raw.dispose();
    return out;
  };

  const makeMelee = async (id, fn) => {
    const r = new THREE.Group();
    r.name = `Melee_${id}`;
    fn(r);
    addSocket(r, 'eye_point', 0, 0.08, 0.1);
    addSocket(r, 'muzzle_point', 0, 0.02, -0.32);
    addSocket(r, 'eject_point', 0.02, 0.02, 0);
    await exportGlb(`melee_${id}`, `weapons/melee_${id}.glb`, r, {
      category: 'melee',
      extra: { budgetMaxKB: 250, budgetMaxTris: 1800 },
    });
  };

  await makeMelee('kabar', (r) => {
    const gB = [], gE = [], gG = [], gGu = [];
    // Stacked leather washer grip + pommel cap + steel crossguard
    addC(gG, 0.017, 0.018, 0.155, 10, 0, 0, 0.105, Math.PI / 2);
    for (let z = 0.04; z <= 0.165; z += 0.024) {
      addC(gGu, 0.0185, 0.0185, 0.005, 10, 0, 0, z, Math.PI / 2);
    }
    addC(gGu, 0.021, 0.019, 0.016, 10, 0, 0, 0.19, Math.PI / 2);
    addB(gGu, 0.018, 0.088, 0.016, 0, 0.004, 0.02);
    // Clip-point combat blade with fuller & single sharp tip
    addB(gB, 0.009, 0.036, 0.215, 0, 0.008, -0.095);
    addB(gE, 0.005, 0.012, 0.215, 0, -0.014, -0.095);
    gB.push(makeBladeTip(0.030, 0.098, 0.22, -Math.PI / 2, 0, 0.002, -0.251));
    r.add(partMesh('mesh_blade', gB, mBlade), partMesh('mesh_edge', gE, mEdge), partMesh('mesh_grip', gG, mGrip), partMesh('mesh_guard', gGu, mGuard));
    addSocket(r, 'grip_right', 0, -0.014, 0.115);
    addSocket(r, 'grip_left', -0.32, -0.36, -0.06);
    addSocket(r, 'socket_charm', 0.022, -0.01, 0.185);
  });

  await makeMelee('karambit', (r) => {
    const gB = [], gE = [], gG = [], gGu = [];
    // Finger ring + sculpted continuous curved handle + hawkbill blade (right-handed +X connects seamlessly)
    gGu.push(normalizeGeo(new THREE.TorusGeometry(0.032, 0.008, 8, 18), makeTransform(0, -0.014, 0.168, 0, Math.PI / 2)));
    // Handle runs from ring (0, -0.006, 0.140) up-forward to guard (0, 0.012, 0.004)
    addB(gG, 0.022, 0.040, 0.148, 0, 0.004, 0.072, 0.13);
    addB(gGu, 0.026, 0.044, 0.020, 0, 0.013, 0.002);
    // Blade seg 1 arches forward-up slightly from guard (0, 0.016, -0.004) -> (0, 0.032, -0.094)
    addB(gB, 0.010, 0.032, 0.102, 0, 0.024, -0.050, 0.18);
    addB(gE, 0.006, 0.012, 0.100, 0, 0.005, -0.047, 0.18);
    // Blade seg 2 curves sharply down into hawkbill claw (0, 0.032, -0.094) -> (0, -0.028, -0.172)
    addB(gB, 0.009, 0.026, 0.108, 0, 0.002, -0.132, -0.68);
    addB(gE, 0.005, 0.012, 0.106, 0, -0.012, -0.122, -0.68);
    gE.push(makeBladeTip(0.016, 0.068, 0.28, -Math.PI / 2 - 0.92, 0, -0.046, -0.188));
    r.add(partMesh('mesh_blade', gB, mBlade), partMesh('mesh_edge', gE, mEdge), partMesh('mesh_grip', gG, mGrip), partMesh('mesh_guard', gGu, mGuard));
    addSocket(r, 'grip_right', 0, 0.0, 0.095);
    addSocket(r, 'grip_left', -0.32, -0.36, -0.06);
    addSocket(r, 'socket_charm', 0.024, -0.016, 0.168);
  });

  await makeMelee('balisong', (r) => {
    const gB = [], gE = [], gG = [], gGu = [];
    // Dual ventilated butterfly handles + latch + spear blade
    addB(gG, 0.012, 0.017, 0.165, 0, 0.015, 0.095, -0.06);
    addB(gG, 0.012, 0.017, 0.165, 0, -0.015, 0.095, 0.06);
    addB(gGu, 0.014, 0.010, 0.024, 0, -0.020, 0.182);
    addB(gGu, 0.015, 0.046, 0.014, 0, 0, 0.010);
    addB(gB, 0.008, 0.028, 0.195, 0, 0.002, -0.095);
    addB(gE, 0.005, 0.010, 0.195, 0, -0.014, -0.095);
    gE.push(makeBladeTip(0.020, 0.072, 0.25, -Math.PI / 2, 0, -0.001, -0.226));
    r.add(partMesh('mesh_blade', gB, mBlade), partMesh('mesh_edge', gE, mEdge), partMesh('mesh_grip', gG, mGrip), partMesh('mesh_guard', gGu, mGuard));
    addSocket(r, 'grip_right', 0, -0.008, 0.105);
    addSocket(r, 'grip_left', -0.32, -0.36, -0.06);
    addSocket(r, 'socket_charm', 0.018, -0.01, 0.175);
  });

  await makeMelee('katana', (r) => {
    const gB = [], gE = [], gG = [], gGu = [];
    // Wrapped tsuka handle sloping down toward pommel (+rx tilts +Z end DOWN!)
    addC(gG, 0.016, 0.017, 0.29, 10, 0, -0.018, 0.22, Math.PI / 2 + 0.08);
    for (let z = 0.10; z <= 0.34; z += 0.032) {
      addB(gGu, 0.032, 0.024, 0.010, 0, -0.008 - (z - 0.10) * 0.08, z, 0, 0, Math.PI / 4);
    }
    addC(gGu, 0.052, 0.052, 0.012, 16, 0, -0.004, 0.075, Math.PI / 2); // Round tsuba
    addB(gGu, 0.020, 0.044, 0.028, 0, 0.0, 0.056); // Habaki collar
    // Smoothly curving katana blade (+rx raises -Z forward end seamlessly!)
    // Seg 1: z = 0.052 .. -0.308 (center -0.128, rx = +0.035 -> dy = +/-0.0063)
    addB(gB, 0.008, 0.032, 0.36, 0, 0.006, -0.128, 0.035);
    addB(gE, 0.004, 0.012, 0.36, 0, -0.014, -0.128, 0.035);
    // Seg 2: z = -0.308 .. -0.648 (center -0.478, rx = +0.095 -> meets seg 1 at y=+0.0123, rises to +0.0446)
    addB(gB, 0.007, 0.030, 0.344, 0, 0.0285, -0.478, 0.095);
    addB(gE, 0.004, 0.011, 0.344, 0, 0.009, -0.478, 0.095);
    // Kissaki tip aligned flush to blade end (z = -0.648, sloped +0.095)
    gB.push(makeBladeTip(0.026, 0.105, 0.19, -Math.PI / 2 + 0.095, 0, 0.044, -0.698));
    r.add(partMesh('mesh_blade', gB, mBlade), partMesh('mesh_edge', gE, mEdge), partMesh('mesh_grip', gG, mGrip), partMesh('mesh_guard', gGu, mGuard));
    addSocket(r, 'grip_right', 0, -0.015, 0.16);
    addSocket(r, 'grip_left', 0, -0.026, 0.285);
    addSocket(r, 'socket_charm', 0.026, -0.026, 0.34);
  });

  await makeMelee('tomahawk', (r) => {
    const gB = [], gE = [], gG = [], gGu = [];
    // Nearly vertical ergonomic shaft entering steel socket cleanly (+rx maps -Z -> +Y!)
    addB(gG, 0.024, 0.036, 0.44, 0, -0.095, 0.015, 1.32);
    addB(gGu, 0.030, 0.048, 0.072, 0, 0.088, -0.036);
    addB(gB, 0.020, 0.135, 0.145, 0, 0.092, -0.115);
    addB(gE, 0.008, 0.164, 0.032, 0, 0.092, -0.195);
    gB.push(makeBladeTip(0.024, 0.115, 0.42, Math.PI / 2 - 0.10, 0, 0.096, 0.052));
    r.add(partMesh('mesh_blade', gB, mBlade), partMesh('mesh_edge', gE, mEdge), partMesh('mesh_grip', gG, mGrip), partMesh('mesh_guard', gGu, mGuard));
    addSocket(r, 'grip_right', 0, -0.10, 0.025);
    addSocket(r, 'grip_left', -0.32, -0.36, -0.06);
    addSocket(r, 'socket_charm', 0.024, -0.26, 0.06);
  });

  await makeMelee('baton', (r) => {
    const gB = [], gE = [], gG = [], gGu = [];
    // Ribbed rubber handle + knuckle collar + telescoping shafts + stun tip
    addC(gG, 0.017, 0.019, 0.19, 10, 0, 0, 0.145, Math.PI / 2);
    for (let z = 0.07; z <= 0.22; z += 0.03) {
      addC(gGu, 0.020, 0.020, 0.007, 10, 0, 0, z, Math.PI / 2);
    }
    addC(gGu, 0.027, 0.027, 0.018, 12, 0, 0, 0.045, Math.PI / 2);
    addC(gB, 0.013, 0.015, 0.21, 10, 0, 0, -0.068, Math.PI / 2);
    addC(gB, 0.010, 0.012, 0.21, 10, 0, 0, -0.265, Math.PI / 2);
    addC(gE, 0.013, 0.013, 0.042, 10, 0, 0, -0.382, Math.PI / 2);
    r.add(partMesh('mesh_blade', gB, mBlade), partMesh('mesh_edge', gE, mEdge), partMesh('mesh_grip', gG, mGrip), partMesh('mesh_guard', gGu, mGuard));
    addSocket(r, 'grip_right', 0, -0.012, 0.145);
    addSocket(r, 'grip_left', -0.32, -0.36, -0.06);
    addSocket(r, 'socket_charm', 0.022, -0.01, 0.235);
  });
}

// =========================================================================
// 10. STAGE 3 — FAMILY-ADAPTED ATTACHMENTS (21 new modular GLBs)
// =========================================================================
async function buildStage3AttachmentsGlbs() {
  const mDark = makeMat('mat_darkmetal', '#252b34', 0.42, 0.72);
  const mMag = makeMat('mat_mag', '#303640', 0.54, 0.44);
  const mStk = makeMat('mat_stock', '#363d48', 0.60, 0.28);
  const mBrass = makeMat('mat_brass', '#c7a44a', 0.30, 0.88);

  const makeAtt = async (id, fn) => {
    const r = new THREE.Group();
    r.name = id;
    fn(r);
    await exportGlb(id, `weapons/attachments/${id}.glb`, r, {
      category: 'attachment',
      extra: { budgetMaxKB: 180, budgetMaxTris: 600 },
    });
  };

  // --- Family-adapted Stocks ---
  await makeAtt('att_stock_scar_std', (r) => {
    const s = [], d = [];
    // Iconic FN SCAR "UGG boot" folding stock + angled cheek riser
    addB(s, 0.044, 0.088, 0.185, 0, -0.012, 0.095, 0.04);
    addB(s, 0.046, 0.032, 0.125, 0, -0.060, 0.148);
    addB(s, 0.040, 0.022, 0.115, 0, 0.034, 0.105);
    addB(d, 0.048, 0.124, 0.022, 0, -0.022, 0.194);
    r.add(partMesh('mesh_stock', s, mStk), partMesh('mesh_stock_dark', d, mDark));
  });

  await makeAtt('att_stock_scar_heavy', (r) => {
    const s = [], d = [];
    // SCAR SSR precision sniper boot stock with tall adjustable cheekpiece & rear monopod
    addB(s, 0.048, 0.094, 0.235, 0, -0.016, 0.118);
    addB(d, 0.042, 0.038, 0.132, 0, 0.038, 0.125); // Tall cheek riser
    addB(d, 0.052, 0.132, 0.026, 0, -0.022, 0.242);
    addC(d, 0.009, 0.011, 0.068, 8, 0, -0.088, 0.195, 0, 0, 0); // Rear bag-rider monopod
    r.add(partMesh('mesh_stock', s, mStk), partMesh('mesh_stock_dark', d, mDark));
  });

  await makeAtt('att_stock_scar_skeleton', (r) => {
    const s = [], d = [];
    addB(s, 0.024, 0.018, 0.195, 0, 0.016, 0.098);
    addB(s, 0.022, 0.016, 0.205, 0, -0.038, 0.098, 0.14);
    addB(d, 0.040, 0.108, 0.018, 0, -0.016, 0.204);
    r.add(partMesh('mesh_stock', s, mStk), partMesh('mesh_stock_dark', d, mDark));
  });

  await makeAtt('att_stock_ak_wood', (r) => {
    const s = [], d = [];
    // Classic sloped AKM wooden buttstock + steel buttplate
    addB(s, 0.036, 0.092, 0.235, 0, -0.024, 0.115, 0.14);
    addB(d, 0.038, 0.108, 0.012, 0, -0.038, 0.234, 0.14);
    r.add(partMesh('mesh_stock', s, mStk), partMesh('mesh_stock_dark', d, mDark));
  });

  await makeAtt('att_stock_ak_triangle', (r) => {
    const s = [], d = [];
    // AKS-74U / AS VAL steel triangle side-folder
    addB(d, 0.012, 0.012, 0.22, -0.008, 0.004, 0.11);
    addB(d, 0.012, 0.012, 0.235, -0.008, -0.042, 0.11, 0.20);
    addB(s, 0.022, 0.098, 0.016, -0.008, -0.024, 0.220);
    r.add(partMesh('mesh_stock', s, mStk), partMesh('mesh_stock_dark', d, mDark));
  });

  await makeAtt('att_stock_smg_retract', (r) => {
    const s = [], d = [];
    // MP5 twin-rail retractable wire stock
    addC(d, 0.0055, 0.0055, 0.185, 8, -0.024, 0.0, 0.092);
    addC(d, 0.0055, 0.0055, 0.185, 8, 0.024, 0.0, 0.092);
    addB(s, 0.056, 0.096, 0.024, 0, -0.022, 0.186);
    addB(d, 0.054, 0.102, 0.012, 0, -0.022, 0.198);
    r.add(partMesh('mesh_stock', s, mStk), partMesh('mesh_stock_dark', d, mDark));
  });

  await makeAtt('att_stock_sniper_heavy', (r) => {
    const s = [], d = [];
    // Heavy precision thumbhole sniper chassis stock (AWP / R700 / Barrett)
    addB(s, 0.046, 0.096, 0.245, 0, -0.024, 0.125);
    addB(d, 0.040, 0.032, 0.125, 0, 0.034, 0.140);
    addB(d, 0.050, 0.128, 0.026, 0, -0.026, 0.252);
    addC(d, 0.010, 0.012, 0.072, 8, 0, -0.092, 0.215, 0, 0, 0);
    r.add(partMesh('mesh_stock', s, mStk), partMesh('mesh_stock_dark', d, mDark));
  });

  await makeAtt('att_stock_shotgun_full', (r) => {
    const s = [], d = [];
    // Curved classic shotgun buttstock + rubber recoil pad
    addB(s, 0.040, 0.098, 0.255, 0, -0.048, 0.125, 0.24);
    addB(d, 0.042, 0.120, 0.024, 0, -0.074, 0.250, 0.24);
    r.add(partMesh('mesh_stock', s, mStk), partMesh('mesh_stock_dark', d, mDark));
  });

  await makeAtt('att_stock_shotgun_fold', (r) => {
    const s = [], d = [];
    // SPAS-12 metal top-folding strut + shoulder hook
    addB(d, 0.016, 0.010, 0.215, -0.018, 0.018, 0.105);
    addB(d, 0.016, 0.010, 0.215, 0.018, 0.018, 0.105);
    addB(s, 0.052, 0.096, 0.018, 0, -0.024, 0.215);
    addB(d, 0.050, 0.022, 0.068, 0, -0.072, 0.188);
    r.add(partMesh('mesh_stock', s, mStk), partMesh('mesh_stock_dark', d, mDark));
  });

  await makeAtt('att_stock_lmg_heavy', (r) => {
    const s = [], d = [];
    // M249 heavy SAW club-foot buttstock + flip shoulder rest
    addB(s, 0.052, 0.108, 0.235, 0, -0.022, 0.118);
    addB(d, 0.056, 0.132, 0.024, 0, -0.026, 0.240);
    addB(d, 0.048, 0.014, 0.088, 0, 0.038, 0.212);
    r.add(partMesh('mesh_stock', s, mStk), partMesh('mesh_stock_dark', d, mDark));
  });

  // --- Family-adapted Magazines ---
  await makeAtt('att_mag_scar_762', (r) => {
    const b = [];
    addB(b, 0.032, 0.165, 0.068, 0, -0.080, 0);
    addB(b, 0.036, 0.014, 0.072, 0, -0.164, 0);
    r.add(partMesh('mesh_mag', b, mMag));
  });

  await makeAtt('att_mag_ak_curved', (r) => {
    const b = [];
    // Two-segment iconic banana curve!
    addB(b, 0.029, 0.098, 0.052, 0, -0.046, -0.010, 0.16);
    addB(b, 0.029, 0.108, 0.050, 0, -0.132, -0.040, 0.42);
    addB(b, 0.032, 0.012, 0.054, 0, -0.180, -0.062, 0.42);
    r.add(partMesh('mesh_mag', b, mMag));
  });

  await makeAtt('att_mag_smg_curved', (r) => {
    const b = [];
    addB(b, 0.022, 0.092, 0.034, 0, -0.042, -0.008, 0.12);
    addB(b, 0.022, 0.094, 0.033, 0, -0.122, -0.028, 0.30);
    r.add(partMesh('mesh_mag', b, mMag));
  });

  await makeAtt('att_mag_smg_stick', (r) => {
    const b = [];
    addB(b, 0.022, 0.185, 0.034, 0, -0.090, 0.005, -0.06);
    addB(b, 0.026, 0.012, 0.038, 0, -0.182, 0.012, -0.06);
    r.add(partMesh('mesh_mag', b, mMag));
  });

  await makeAtt('att_mag_p90_top', (r) => {
    const b = [], br = [];
    // Horizontal top 50-rd P90 magazine with subtle brass cartridge stack!
    addB(b, 0.042, 0.030, 0.245, 0, 0.014, 0);
    addB(br, 0.028, 0.018, 0.180, 0, 0.014, 0.012);
    r.add(partMesh('mesh_mag', b, mMag), partMesh('mesh_brass_rounds', br, mBrass));
  });

  await makeAtt('att_mag_sniper_box', (r) => {
    const b = [];
    addB(b, 0.034, 0.118, 0.088, 0, -0.058, 0);
    addB(b, 0.038, 0.012, 0.092, 0, -0.118, 0);
    r.add(partMesh('mesh_mag', b, mMag));
  });

  await makeAtt('att_mag_lmg_box', (r) => {
    const b = [], br = [];
    // Wide 100-rd SAW pouch + visible brass belt rising into feed tray!
    addB(b, 0.092, 0.118, 0.082, 0, -0.072, 0);
    for (let i = 0; i < 4; i++) {
      addC(br, 0.0045, 0.0045, 0.044, 6, -0.034, -0.014 + i * 0.014, -0.018 + i * 0.008);
    }
    r.add(partMesh('mesh_mag', b, mMag), partMesh('mesh_brass_belt', br, mBrass));
  });

  await makeAtt('att_mag_pistol_ext', (r) => {
    const b = [];
    addB(b, 0.023, 0.175, 0.034, 0, -0.086, 0.022, -0.26);
    addB(b, 0.027, 0.014, 0.042, 0, -0.172, 0.046, -0.26);
    r.add(partMesh('mesh_mag', b, mMag));
  });

  // --- Family Muzzles & Carry Handle ---
  await makeAtt('att_muzzle_sniper_brake', (r) => {
    const b = [];
    // Large .50 / .338 dual-baffle arrowhead muzzle brake
    addB(b, 0.056, 0.032, 0.098, 0, 0, -0.046);
    addB(b, 0.068, 0.026, 0.016, 0, 0, -0.028);
    addB(b, 0.068, 0.026, 0.016, 0, 0, -0.066);
    r.add(partMesh('mesh_body', b, mDark));
    addSocket(r, 'muzzle_point', 0, 0, -0.098);
  });

  await makeAtt('att_muzzle_shotgun_choke', (r) => {
    const b = [];
    addC(b, 0.019, 0.017, 0.062, 12, 0, 0, -0.028);
    addC(b, 0.022, 0.019, 0.016, 12, 0, 0, -0.056);
    r.add(partMesh('mesh_body', b, mDark));
    addSocket(r, 'muzzle_point', 0, 0, -0.066);
  });

  await makeAtt('att_carry_handle', (r) => {
    const b = [];
    // Raised M16A4/SS2/FAMAS/G36C carry handle bridge with peep aperture at y = 0.030
    addB(b, 0.024, 0.012, 0.215, 0, 0.044, -0.01);
    addB(b, 0.022, 0.040, 0.024, 0, 0.022, -0.105);
    addB(b, 0.022, 0.040, 0.026, 0, 0.022, 0.085);
    addB(b, 0.005, 0.018, 0.010, -0.009, 0.030, 0.092);
    addB(b, 0.005, 0.018, 0.010, 0.009, 0.030, 0.092);
    r.add(partMesh('mesh_darkmetal', b, mDark));
    addSocket(r, 'eye_point', 0, 0.030, 0.14);
  });
}

// =========================================================================
// 11. STAGE 4 — 5 SKINNED ZOMBIE GLBs (22 bones, 3 LODs, 6 AnimationClips)
// =========================================================================
async function buildStage4ZombiesGlbs() {
  const ZOMBIE_SPECS = [
    {
      id: 'zombie_walker',
      color: '#5a7852',
      hunch: 0.20,
      armScale: 1.02,
      chestScale: [1.0, 1.0, 0.96],
      limbThick: 0.95,
      walkDur: 1.15,
      runDur: 0.80,
      atkDur: 0.62,
      style: 'walker',
    },
    {
      id: 'zombie_runner',
      color: '#6e5e46',
      hunch: 0.36,
      armScale: 1.14,
      chestScale: [0.88, 0.96, 0.88],
      limbThick: 0.82,
      walkDur: 0.72,
      runDur: 0.44,
      atkDur: 0.40,
      style: 'runner',
    },
    {
      id: 'zombie_brute',
      color: '#4c3843',
      hunch: 0.14,
      armScale: 1.08,
      chestScale: [1.45, 1.16, 1.32],
      limbThick: 1.34,
      walkDur: 1.25,
      runDur: 0.86,
      atkDur: 0.74,
      style: 'brute',
    },
    {
      id: 'zombie_explosive',
      color: '#7a8f28',
      hunch: 0.18,
      armScale: 0.98,
      chestScale: [1.14, 1.08, 1.24],
      limbThick: 1.0,
      walkDur: 1.05,
      runDur: 0.68,
      atkDur: 0.56,
      style: 'explosive',
    },
    {
      id: 'zombie_boss',
      color: '#8f2424',
      hunch: 0.16,
      armScale: 1.15,
      chestScale: [1.42, 1.22, 1.30],
      limbThick: 1.28,
      walkDur: 1.18,
      runDur: 0.78,
      atkDur: 0.68,
      style: 'boss',
    },
  ];

  // UV Atlas Rects [u0, v0, u1, v1] matching assetManager.getZombieMaterial (flipY=true)
  const UV = {
    gear: [0.03, 0.03, 0.47, 0.47],
    uniform: [0.53, 0.03, 0.97, 0.47],
    vest: [0.03, 0.53, 0.47, 0.97],
    head: [0.53, 0.53, 0.74, 0.97],
    visor: [0.77, 0.53, 0.97, 0.97],
  };

  for (const spec of ZOMBIE_SPECS) {
    const root = new THREE.Group();
    root.name = `${spec.id}_Root`;

    const mkBone = (name, x, y, z, parent) => {
      const b = new THREE.Bone();
      b.name = name;
      b.position.set(x, y, z);
      if (parent) parent.add(b);
      return b;
    };

    const cw = spec.chestScale[0];
    const bRoot = mkBone('root', 0, 0, 0, null);
    const bHips = mkBone('hips', 0, 0.90, 0, bRoot);
    const bSpine = mkBone('spine', 0, 0.14, 0, bHips);
    const bChest = mkBone('chest', 0, 0.22, 0, bSpine);
    const bNeck = mkBone('neck', 0, 0.23, -0.02, bChest);
    const bHead = mkBone('head', 0, 0.11, -0.02, bNeck);
    const bClavL = mkBone('clavicle_L', -0.08 * cw, 0.17, 0, bChest);
    const bUpperArmL = mkBone('upperarm_L', -0.15 * cw, -0.02, 0, bClavL);
    const bForeArmL = mkBone('forearm_L', -0.02, -0.26 * spec.armScale, -0.03, bUpperArmL);
    const bHandL = mkBone('hand_L', 0, -0.25 * spec.armScale, -0.05, bForeArmL);
    const bClavR = mkBone('clavicle_R', 0.08 * cw, 0.17, 0, bChest);
    const bUpperArmR = mkBone('upperarm_R', 0.15 * cw, -0.02, 0, bClavR);
    const bForeArmR = mkBone('forearm_R', 0.02, -0.26 * spec.armScale, -0.03, bUpperArmR);
    const bHandR = mkBone('hand_R', 0, -0.25 * spec.armScale, -0.05, bForeArmR);
    const legSpread = spec.style === 'brute' || spec.style === 'boss' ? 0.14 : 0.11;
    const bThighL = mkBone('thigh_L', -legSpread, -0.04, 0, bHips);
    const bCalfL = mkBone('calf_L', 0, -0.41, 0, bThighL);
    const bFootL = mkBone('foot_L', 0, -0.39, 0, bCalfL);
    const bToeL = mkBone('toe_L', 0, -0.04, -0.12, bFootL);
    const bThighR = mkBone('thigh_R', legSpread, -0.04, 0, bHips);
    const bCalfR = mkBone('calf_R', 0, -0.41, 0, bThighR);
    const bFootR = mkBone('foot_R', 0, -0.39, 0, bCalfR);
    const bToeR = mkBone('toe_R', 0, -0.04, -0.12, bFootR);

    const bones = [
      bRoot, bHips, bSpine, bChest, bNeck, bHead,
      bClavL, bUpperArmL, bForeArmL, bHandL,
      bClavR, bUpperArmR, bForeArmR, bHandR,
      bThighL, bCalfL, bFootL, bToeL,
      bThighR, bCalfR, bFootR, bToeR,
    ];
    const B = Object.fromEntries(bones.map((b, i) => [b.name, i]));
    root.add(bRoot);
    root.updateMatrixWorld(true);

    const wp = (b) => {
      const v = new THREE.Vector3();
      b.getWorldPosition(v);
      return v;
    };

    const buildZombieLod = (lod) => {
      const parts = [];
      const seg = lod === 0 ? 8 : lod === 1 ? 6 : 4;
      const addPart = (geo, mat4, uvRect, boneA, boneB = null, wFn = null) => {
        const n = normalizeGeo(geo, mat4, uvRect);
        attachSkin(n, boneA, boneB, wFn);
        parts.push(n);
        geo.dispose();
      };
      const addLimb = (pA, pB, rTop, rBot, uv, boneA) => {
        const mid = pA.clone().lerp(pB, 0.5);
        const len = pA.distanceTo(pB);
        const dir = pB.clone().sub(pA).normalize();
        const q = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir);
        const m = new THREE.Matrix4().compose(mid, q, new THREE.Vector3(1, 1, 1));
        addPart(new THREE.CylinderGeometry(rTop, rBot, len * 1.06, Math.max(4, seg)), m, uv, boneA);
      };

      const pHips = wp(bHips);
      const pSpine = wp(bSpine);
      const pChest = wp(bChest);
      const pHead = wp(bHead);
      const pUArmL = wp(bUpperArmL);
      const pFArmL = wp(bForeArmL);
      const pHandL = wp(bHandL);
      const pUArmR = wp(bUpperArmR);
      const pFArmR = wp(bForeArmR);
      const pHandR = wp(bHandR);
      const pThighL = wp(bThighL);
      const pCalfL = wp(bCalfL);
      const pFootL = wp(bFootL);
      const pThighR = wp(bThighR);
      const pCalfR = wp(bCalfR);
      const pFootR = wp(bFootR);

      const lt = spec.limbThick;
      // Pelvis & abdomen
      addPart(new THREE.BoxGeometry(0.36 * cw * 0.88, 0.18, 0.23 * spec.chestScale[2]), makeTransform(pHips.x, pHips.y + 0.01, pHips.z), UV.gear, B.hips);
      addPart(new THREE.BoxGeometry(0.33 * cw * 0.86, 0.24, 0.22 * spec.chestScale[2]), makeTransform(pSpine.x, pSpine.y + 0.06, pSpine.z), UV.uniform, B.spine, B.chest, (_x, y) => (y - pSpine.y) / 0.22);
      // Chest
      addPart(new THREE.BoxGeometry(0.42 * cw, 0.34 * spec.chestScale[1], 0.26 * spec.chestScale[2]), makeTransform(pChest.x, pChest.y + 0.06, pChest.z), UV.vest, B.chest);

      // Head & jaw + glowing eyes
      const headScale = spec.style === 'brute' ? 1.12 : spec.style === 'boss' ? 1.18 : 1.0;
      addPart(new THREE.BoxGeometry(0.11, 0.11, 0.11), makeTransform(0, pHead.y - 0.08, -0.01), UV.head, B.neck);
      addPart(new THREE.BoxGeometry(0.24 * headScale, 0.26 * headScale, 0.25 * headScale), makeTransform(0, pHead.y + 0.05, -0.02), UV.head, B.head);
      // Glowing eyes (UV.visor)
      addPart(new THREE.BoxGeometry(0.06 * headScale, 0.045 * headScale, 0.03), makeTransform(-0.055 * headScale, pHead.y + 0.065, -0.14 * headScale - 0.01), UV.visor, B.head);
      addPart(new THREE.BoxGeometry(0.06 * headScale, 0.045 * headScale, 0.03), makeTransform(0.055 * headScale, pHead.y + 0.065, -0.14 * headScale - 0.01), UV.visor, B.head);

      // Distinctive silhouette features per zombie type
      if (spec.style === 'walker') {
        // Asymmetrical torn jacket shoulder & exposed rib bars on LOD0
        addPart(new THREE.BoxGeometry(0.14, 0.09, 0.22), makeTransform(-0.22, pChest.y + 0.16, 0.02, 0, 0, 0.18), UV.gear, B.chest);
        if (lod <= 1) {
          addPart(new THREE.BoxGeometry(0.26, 0.05, 0.04), makeTransform(0.0, pSpine.y + 0.14, -0.13), UV.gear, B.chest);
          addPart(new THREE.BoxGeometry(0.24, 0.045, 0.04), makeTransform(0.0, pSpine.y + 0.05, -0.13), UV.gear, B.spine);
        }
      } else if (spec.style === 'runner') {
        // Feral dorsal spine fins & jagged extended claws
        addPart(new THREE.ConeGeometry(0.045, 0.19, 4), makeTransform(0, pChest.y + 0.22, 0.16, 0.72), UV.gear, B.chest);
        if (lod <= 1) {
          addPart(new THREE.ConeGeometry(0.038, 0.16, 4), makeTransform(0, pChest.y + 0.08, 0.17, 0.85), UV.gear, B.chest);
          addPart(new THREE.ConeGeometry(0.035, 0.14, 4), makeTransform(0, pSpine.y + 0.06, 0.14, 0.90), UV.gear, B.spine);
        }
        addPart(new THREE.ConeGeometry(0.026, 0.14, 4), makeTransform(pHandL.x, pHandL.y - 0.10, pHandL.z - 0.06, -2.5), UV.visor, B.hand_L);
        addPart(new THREE.ConeGeometry(0.026, 0.14, 4), makeTransform(pHandR.x, pHandR.y - 0.10, pHandR.z - 0.06, -2.5), UV.visor, B.hand_R);
      } else if (spec.style === 'brute') {
        // Heavy riot shoulder pauldrons, cracked chest plate & collar guard
        addPart(new THREE.BoxGeometry(0.24, 0.22, 0.30), makeTransform(pUArmL.x - 0.02, pUArmL.y + 0.06, 0, 0, 0, 0.2), UV.gear, B.upperarm_L);
        addPart(new THREE.BoxGeometry(0.24, 0.22, 0.30), makeTransform(pUArmR.x + 0.02, pUArmR.y + 0.06, 0, 0, 0, -0.2), UV.gear, B.upperarm_R);
        addPart(new THREE.BoxGeometry(0.46, 0.28, 0.09), makeTransform(0, pChest.y + 0.08, -0.20), UV.gear, B.chest);
        addPart(new THREE.BoxGeometry(0.32, 0.12, 0.28), makeTransform(0, pHead.y + 0.16, 0.02), UV.gear, B.head);
      } else if (spec.style === 'explosive') {
        // Bloated abdomen + glowing asymmetric toxic pustules / bulbs (UV.visor!)
        addPart(new THREE.IcosahedronGeometry(0.22, lod === 0 ? 1 : 0), makeTransform(0, pSpine.y + 0.06, -0.06, 0, 0, 0, 1.15, 0.95, 1.12), UV.visor, B.spine);
        addPart(new THREE.IcosahedronGeometry(0.11, 0), makeTransform(0.16, pChest.y + 0.18, 0.09), UV.visor, B.chest);
        addPart(new THREE.IcosahedronGeometry(0.10, 0), makeTransform(-0.15, pChest.y + 0.06, -0.14), UV.visor, B.chest);
        if (lod <= 1) {
          addPart(new THREE.IcosahedronGeometry(0.13, 0), makeTransform(0.0, pChest.y + 0.12, 0.20), UV.visor, B.chest);
          addPart(new THREE.IcosahedronGeometry(0.075, 0), makeTransform(-0.18, pChest.y + 0.22, 0.08), UV.visor, B.chest);
        }
      } else if (spec.style === 'boss') {
        // Horned skull helm, spiked pauldrons, glowing chest core & dorsal spines
        addPart(new THREE.BoxGeometry(0.14, 0.14, 0.08), makeTransform(0, pChest.y + 0.09, -0.19, 0, 0, Math.PI / 4), UV.visor, B.chest);
        addPart(new THREE.ConeGeometry(0.055, 0.30, 5), makeTransform(-0.17, pHead.y + 0.22, -0.04, -0.35, 0, 0.65), UV.visor, B.head);
        addPart(new THREE.ConeGeometry(0.055, 0.30, 5), makeTransform(0.17, pHead.y + 0.22, -0.04, -0.35, 0, -0.65), UV.visor, B.head);
        addPart(new THREE.BoxGeometry(0.28, 0.22, 0.30), makeTransform(pUArmL.x - 0.03, pUArmL.y + 0.08, 0, 0, 0, 0.22), UV.gear, B.upperarm_L);
        addPart(new THREE.BoxGeometry(0.28, 0.22, 0.30), makeTransform(pUArmR.x + 0.03, pUArmR.y + 0.08, 0, 0, 0, -0.22), UV.gear, B.upperarm_R);
        addPart(new THREE.ConeGeometry(0.05, 0.22, 4), makeTransform(pUArmL.x - 0.10, pUArmL.y + 0.24, 0, 0, 0, 0.35), UV.gear, B.upperarm_L);
        addPart(new THREE.ConeGeometry(0.05, 0.22, 4), makeTransform(pUArmR.x + 0.10, pUArmR.y + 0.24, 0, 0, 0, -0.35), UV.gear, B.upperarm_R);
        if (lod <= 1) {
          addPart(new THREE.ConeGeometry(0.055, 0.26, 4), makeTransform(0, pChest.y + 0.24, 0.20, 0.62), UV.gear, B.chest);
          addPart(new THREE.ConeGeometry(0.045, 0.20, 4), makeTransform(0, pSpine.y + 0.14, 0.19, 0.78), UV.gear, B.spine);
        }
      }

      // Arms & hands
      addLimb(pUArmL, pFArmL, 0.068 * lt, 0.056 * lt, UV.uniform, B.upperarm_L);
      addLimb(pFArmL, pHandL, 0.056 * lt, 0.048 * lt, UV.head, B.forearm_L);
      addPart(new THREE.BoxGeometry(0.082 * lt, 0.10 * lt, 0.095 * lt), makeTransform(pHandL.x, pHandL.y - 0.02, pHandL.z - 0.02), UV.head, B.hand_L);

      addLimb(pUArmR, pFArmR, 0.068 * lt, 0.056 * lt, UV.uniform, B.upperarm_R);
      addLimb(pFArmR, pHandR, 0.056 * lt, 0.048 * lt, UV.head, B.forearm_R);
      addPart(new THREE.BoxGeometry(0.082 * lt, 0.10 * lt, 0.095 * lt), makeTransform(pHandR.x, pHandR.y - 0.02, pHandR.z - 0.02), UV.head, B.hand_R);

      // Legs & boots
      addLimb(pThighL, pCalfL, 0.092 * lt, 0.074 * lt, UV.gear, B.thigh_L);
      addLimb(pCalfL, pFootL, 0.072 * lt, 0.058 * lt, UV.gear, B.calf_L);
      addPart(new THREE.BoxGeometry(0.11 * lt, 0.10, 0.22), makeTransform(pFootL.x, pFootL.y - 0.01, pFootL.z - 0.05), UV.gear, B.foot_L, B.toe_L, (_x, _y, z) => (z < pFootL.z - 0.07 ? 0.8 : 0.0));

      addLimb(pThighR, pCalfR, 0.092 * lt, 0.074 * lt, UV.gear, B.thigh_R);
      addLimb(pCalfR, pFootR, 0.072 * lt, 0.058 * lt, UV.gear, B.calf_R);
      addPart(new THREE.BoxGeometry(0.11 * lt, 0.10, 0.22), makeTransform(pFootR.x, pFootR.y - 0.01, pFootR.z - 0.05), UV.gear, B.foot_R, B.toe_R, (_x, _y, z) => (z < pFootR.z - 0.07 ? 0.8 : 0.0));

      return mergeList(parts);
    };

    const matZombie = makeMat('mat_zombie', spec.color, 0.80, 0.12);
    const skeleton = new THREE.Skeleton(bones);
    for (let lod = 0; lod < 3; lod++) {
      const geo = buildZombieLod(lod);
      const mesh = new THREE.SkinnedMesh(geo, matZombie);
      mesh.name = `Zombie_LOD${lod}`;
      mesh.bind(skeleton);
      root.add(mesh);
    }

    const h = spec.hunch;
    const isRunner = spec.style === 'runner';
    const isBrute = spec.style === 'brute';

    const idleClip = new THREE.AnimationClip('idle', 2.0, [
      posTrack('hips', [0, 1.0, 2.0], [[0, 0.90, 0], [0, 0.875, 0], [0, 0.90, 0]]),
      quatTrack('spine', [0, 1.0, 2.0], [[h, 0.04, 0.03], [h + 0.06, -0.04, -0.03], [h, 0.04, 0.03]]),
      quatTrack('upperarm_L', [0, 1.0, 2.0], [[1.28, -0.10, 0.08], [1.38, -0.06, 0.08], [1.28, -0.10, 0.08]]),
      quatTrack('upperarm_R', [0, 1.0, 2.0], [[1.22, 0.10, -0.08], [1.32, 0.06, -0.08], [1.22, 0.10, -0.08]]),
      quatTrack('head', [0, 1.0, 2.0], [[-0.10, 0.08, 0.06], [-0.04, -0.08, -0.06], [-0.10, 0.08, 0.06]]),
    ]);

    const wd = spec.walkDur;
    const walkClip = new THREE.AnimationClip('walk', wd, [
      posTrack('hips', [0, wd * 0.25, wd * 0.5, wd * 0.75, wd], [[0, 0.89, 0], [0, 0.92, 0], [0, 0.87, 0], [0, 0.91, 0], [0, 0.89, 0]]),
      quatTrack('thigh_L', [0, wd * 0.25, wd * 0.5, wd * 0.75, wd], [[0.46, 0, 0], [0.04, 0, 0], [-0.42, 0, 0], [0.10, 0, 0], [0.46, 0, 0]]),
      quatTrack('calf_L', [0, wd * 0.25, wd * 0.5, wd * 0.75, wd], [[-0.16, 0, 0], [-0.08, 0, 0], [-0.26, 0, 0], [-0.52, 0, 0], [-0.16, 0, 0]]),
      quatTrack('thigh_R', [0, wd * 0.25, wd * 0.5, wd * 0.75, wd], [[-0.42, 0, 0], [0.10, 0, 0], [0.46, 0, 0], [0.04, 0, 0], [-0.42, 0, 0]]),
      quatTrack('calf_R', [0, wd * 0.25, wd * 0.5, wd * 0.75, wd], [[-0.26, 0, 0], [-0.52, 0, 0], [-0.16, 0, 0], [-0.08, 0, 0], [-0.26, 0, 0]]),
      quatTrack('spine', [0, wd * 0.5, wd], [[h + 0.06, -0.10, 0.05], [h + 0.06, 0.10, -0.05], [h + 0.06, -0.10, 0.05]]),
      quatTrack('upperarm_L', [0, wd * 0.5, wd], [[1.36, -0.08, 0.08], [1.48, -0.04, 0.08], [1.36, -0.08, 0.08]]),
      quatTrack('upperarm_R', [0, wd * 0.5, wd], [[1.44, 0.08, -0.08], [1.28, 0.04, -0.08], [1.44, 0.08, -0.08]]),
    ]);

    const rd = spec.runDur;
    const runClip = new THREE.AnimationClip('run', rd, [
      posTrack('hips', [0, rd * 0.25, rd * 0.5, rd * 0.75, rd], [[0, 0.86, 0], [0, 0.94, 0], [0, 0.86, 0], [0, 0.94, 0], [0, 0.86, 0]]),
      quatTrack('thigh_L', [0, rd * 0.25, rd * 0.5, rd * 0.75, rd], [[0.84, 0, 0], [0.10, 0, 0], [-0.74, 0, 0], [0.22, 0, 0], [0.84, 0, 0]]),
      quatTrack('calf_L', [0, rd * 0.25, rd * 0.5, rd * 0.75, rd], [[-0.36, 0, 0], [-0.14, 0, 0], [-0.54, 0, 0], [-0.94, 0, 0], [-0.36, 0, 0]]),
      quatTrack('thigh_R', [0, rd * 0.25, rd * 0.5, rd * 0.75, rd], [[-0.74, 0, 0], [0.22, 0, 0], [0.84, 0, 0], [0.10, 0, 0], [-0.74, 0, 0]]),
      quatTrack('calf_R', [0, rd * 0.25, rd * 0.5, rd * 0.75, rd], [[-0.54, 0, 0], [-0.94, 0, 0], [-0.36, 0, 0], [-0.14, 0, 0], [-0.54, 0, 0]]),
      quatTrack('spine', [0, rd * 0.5, rd], [[h + (isRunner ? 0.26 : 0.16), -0.12, 0], [h + (isRunner ? 0.26 : 0.16), 0.12, 0], [h + (isRunner ? 0.26 : 0.16), -0.12, 0]]),
      quatTrack('upperarm_L', [0, rd * 0.5, rd], [[1.52, -0.16, 0.12], [1.18, -0.16, 0.12], [1.52, -0.16, 0.12]]),
      quatTrack('upperarm_R', [0, rd * 0.5, rd], [[1.18, 0.16, -0.12], [1.52, 0.16, -0.12], [1.18, 0.16, -0.12]]),
    ]);

    const ad = spec.atkDur;
    const attackClip = new THREE.AnimationClip('attack', ad, [
      quatTrack('spine', [0, ad * 0.35, ad * 0.68, ad], [[h, 0, 0], [h - 0.18, isBrute ? 0 : 0.18, 0], [h + 0.38, isBrute ? 0 : -0.22, 0], [h, 0, 0]]),
      quatTrack('upperarm_L', [0, ad * 0.35, ad * 0.68, ad], [[1.28, -0.10, 0.08], [2.45, -0.28, 0.22], [0.82, 0.15, -0.12], [1.28, -0.10, 0.08]]),
      quatTrack('upperarm_R', [0, ad * 0.35, ad * 0.68, ad], [[1.22, 0.10, -0.08], [2.45, 0.28, -0.22], [0.82, -0.15, 0.12], [1.22, 0.10, -0.08]]),
      quatTrack('forearm_L', [0, ad * 0.35, ad * 0.68, ad], [[0.32, 0, 0], [0.65, 0, 0], [0.18, 0, 0], [0.32, 0, 0]]),
      quatTrack('forearm_R', [0, ad * 0.35, ad * 0.68, ad], [[0.32, 0, 0], [0.65, 0, 0], [0.18, 0, 0], [0.32, 0, 0]]),
    ]);

    const hitClip = new THREE.AnimationClip('hit', 0.28, [
      quatTrack('spine', [0, 0.08, 0.28], [[h, 0, 0], [h - 0.32, 0.20, -0.12], [h, 0, 0]]),
      quatTrack('head', [0, 0.08, 0.28], [[0, 0, 0], [-0.34, 0.24, 0], [0, 0, 0]]),
    ]);

    const deathClip = new THREE.AnimationClip('death', 0.85, [
      posTrack('hips', [0, 0.28, 0.62, 0.85], [[0, 0.90, 0], [0, 0.68, 0.18], [0, 0.20, 0.42], [0, 0.15, 0.46]]),
      quatTrack('hips', [0, 0.28, 0.62, 0.85], [[0, 0, 0], [0.46, 0.08, 0.12], [1.38, 0.12, 0.14], [1.54, 0.12, 0.14]]),
      quatTrack('spine', [0, 0.45, 0.85], [[h, 0, 0], [-0.18, 0.10, 0], [-0.05, 0.10, 0]]),
      quatTrack('upperarm_L', [0, 0.5, 0.85], [[1.28, -0.10, 0.08], [0.22, -0.22, 0.58], [0.08, -0.22, 0.88]]),
      quatTrack('upperarm_R', [0, 0.5, 0.85], [[1.22, 0.10, -0.08], [0.22, 0.22, -0.58], [0.08, 0.22, -0.88]]),
    ]);

    await exportGlb(spec.id, `characters/${spec.id}.glb`, root, {
      category: 'zombie',
      lodLevels: 3,
      animations: [idleClip, walkClip, runClip, attackClip, hitClip, deathClip],
      extra: { budgetMaxKB: 320, zombieType: spec.style },
    });
  }
}

async function main() {
  ensureDir(OUT_ROOT);
  await buildSoldierGlb();
  await buildStage4ZombiesGlbs();
  await buildFpArmsGlb();
  await buildM4A1Glb();
  await buildP320Glb();
  await buildStage3WeaponFamiliesGlbs();
  await buildStage3MeleeGlbs();
  await buildAttachmentsGlbs();
  await buildStage3AttachmentsGlbs();
  await buildDustArenaPropsGlbs();
  await buildStage2MapPropsGlbs();

  const totalSizeKB = +manifestEntries.reduce((acc, e) => acc + e.sizeKB, 0).toFixed(2);
  const manifest = {
    version: '2.0-stage5',
    generatedBy: 'scripts/build_vertical_slice_assets.mjs',
    license: 'MIT',
    totalAssets: manifestEntries.length,
    totalSizeKB,
    totalSizeMB: +(totalSizeKB / 1024).toFixed(3),
    budgetMaxTotalMB: 8.0,
    assets: manifestEntries,
  };
  fs.writeFileSync(MANIFEST_PATH, JSON.stringify(manifest, null, 2) + '\n', 'utf-8');
  console.log(`\nManifest written: ${MANIFEST_PATH} (${manifest.totalAssets} assets, ${manifest.totalSizeKB} KB / ${manifest.totalSizeMB} MB)`);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
