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
  // 3-dot combat iron sights integrated cleanly on slide (center line y = 0.052)
  const gRear = [];
  addB(gRear, 0.009, 0.013, 0.014, -0.010, 0.048, 0.082);
  addB(gRear, 0.009, 0.013, 0.014, 0.010, 0.048, 0.082);
  const gFront = [];
  addB(gFront, 0.005, 0.013, 0.014, 0, 0.048, -0.092);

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
  addSocket(root, 'grip_left', -0.026, -0.064, 0.046);
  addSocket(root, 'grip_right', 0.0, -0.066, 0.064);
  addSocket(root, 'eye_point', 0, 0.052, 0.125);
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
    addB(b, 0.052, 0.046, 0.145, 0, 0.033, -0.01);
    addC(b, 0.025, 0.027, 0.042, 12, 0, 0.035, -0.092);
    addC(l, 0.021, 0.021, 0.004, 12, 0, 0.035, -0.114);
    addB(ret, 0.018, 0.010, 0.024, -0.019, 0.058, 0.010);
    r.add(
      partMesh('mesh_body', b, mDark),
      partMesh('mesh_lens', l, makeMat('mat_flir_lens', '#0ea5e9', 0.12, 0.2, { emissive: '#0284c7', emissiveIntensity: 0.45 })),
      partMesh('reticle_mesh', ret, makeMat('reticle_mesh', '#22d3ee', 0.2, 0, { emissive: '#22d3ee', emissiveIntensity: 0.9 }))
    );
    addSocket(r, 'eye_point', 0, 0.035, 0.09);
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

  // Desert sun-tarp canopy overhead (8m x 5m)
  await makeProp('prop_dust_canopy', (r) => {
    const gF = [], gW = [];
    // Slight draped sag across 3 fabric strips
    addB(gF, 2.75, 0.06, 4.9, -2.65, 0.06, 0, 0, 0, -0.05);
    addB(gF, 2.75, 0.06, 4.9, 0, 0.0, 0);
    addB(gF, 2.75, 0.06, 4.9, 2.65, 0.06, 0, 0, 0, 0.05);
    for (const z of [-2.4, 2.4]) {
      addB(gW, 8.2, 0.12, 0.12, 0, 0.08, z);
    }
    r.add(partMesh('mesh_fabric', gF, mFabric), partMesh('mesh_wood', gW, mWood));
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

async function main() {
  ensureDir(OUT_ROOT);
  await buildSoldierGlb();
  await buildFpArmsGlb();
  await buildM4A1Glb();
  await buildP320Glb();
  await buildAttachmentsGlbs();
  await buildDustArenaPropsGlbs();

  const totalSizeKB = +manifestEntries.reduce((acc, e) => acc + e.sizeKB, 0).toFixed(2);
  const manifest = {
    version: '2.0-vertical-slice',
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
