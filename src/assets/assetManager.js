// Gestor central de assets GLB/GLTF (caché compartida, clonación de esqueletos y materiales PBR/atlas)
// Mantiene un contrato 100% drop-in para reemplazar .glb por modelos finales de Blender sin tocar el motor.
import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import * as SkeletonUtils from 'three/examples/jsm/utils/SkeletonUtils.js';
import manifestData from '../../assets/ASSETS_MANIFEST.json' with { type: 'json' };

function markSharedTree(root) {
  const sharedSkeletons = new Set();
  root.traverse((obj) => {
    if (obj.geometry) {
      obj.geometry.userData = obj.geometry.userData || {};
      obj.geometry.userData.sharedAsset = true;
    }
    if (obj.material) {
      const mats = Array.isArray(obj.material) ? obj.material : [obj.material];
      for (const m of mats) {
        if (!m) continue;
        m.userData = m.userData || {};
        m.userData.sharedAsset = true;
        for (const k of ['map', 'emissiveMap', 'normalMap', 'roughnessMap', 'metalnessMap', 'bumpMap']) {
          if (m[k]) {
            m[k].userData = m[k].userData || {};
            m[k].userData.sharedAsset = true;
          }
        }
      }
    }
    if (obj.isSkinnedMesh && obj.skeleton && !sharedSkeletons.has(obj.skeleton)) {
      sharedSkeletons.add(obj.skeleton);
      obj.skeleton.userData = obj.skeleton.userData || {};
      obj.skeleton.userData.sharedAsset = true;
    }
  });
}

function hash01(n) {
  const x = Math.sin(n) * 43758.5453123;
  return x - Math.floor(x);
}

function createWeaveBumpTexture(size) {
  const s = Math.max(128, Math.min(512, size));
  const c = document.createElement('canvas');
  c.width = s;
  c.height = s;
  const ctx = c.getContext('2d');
  ctx.fillStyle = '#808080';
  ctx.fillRect(0, 0, s, s);
  const step = Math.max(4, Math.round(s / 64));
  for (let y = 0; y < s; y += step) {
    for (let x = 0; x < s; x += step) {
      const v = ((x / step + y / step) % 2 === 0) ? 148 : 110;
      ctx.fillStyle = `rgb(${v},${v},${v})`;
      ctx.fillRect(x, y, step - 1, step - 1);
    }
  }
  const tex = new THREE.CanvasTexture(c);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.flipY = true;
  tex.userData = { sharedAsset: true };
  return tex;
}

class AssetManager {
  constructor() {
    this.manifest = manifestData;
    this.loader = new GLTFLoader();
    this.cache = new Map(); // id -> { scene, animations, entry }
    this.materialCache = new Map();
    this.textureCache = new Map();
    this.preloadPromise = null;
    this.loadedCount = 0;
    this.failedIds = [];
  }

  has(id) {
    return this.cache.has(id);
  }

  getEntry(id) {
    return this.manifest?.assets?.find((a) => a.id === id) || null;
  }

  getAnimations(id) {
    return this.cache.get(id)?.animations || [];
  }

  async loadAsset(entry) {
    if (!entry?.id || !entry?.path) return null;
    if (this.cache.has(entry.id)) return this.cache.get(entry.id);
    if (typeof window === 'undefined' || typeof fetch === 'undefined') return null;

    const url = `./${entry.path.replace(/^\.?\//, '')}`;
    try {
      const gltf = await this.loader.loadAsync(url);
      markSharedTree(gltf.scene);
      const record = {
        scene: gltf.scene,
        animations: gltf.animations || [],
        entry,
      };
      this.cache.set(entry.id, record);
      this.loadedCount = this.cache.size;
      return record;
    } catch (err) {
      if (!this.failedIds.includes(entry.id)) {
        this.failedIds.push(entry.id);
      }
      console.warn(`[AssetManager] No se pudo cargar ${entry.id} (${url}):`, err?.message || err);
      return null;
    }
  }

  async preloadVerticalSlice() {
    if (typeof window === 'undefined') return false;
    if (this.preloadPromise) return this.preloadPromise;

    this.preloadPromise = (async () => {
      const assets = this.manifest?.assets || [];
      const batchSize = 8;
      for (let i = 0; i < assets.length; i += batchSize) {
        const slice = assets.slice(i, i + batchSize);
        await Promise.allSettled(slice.map((entry) => this.loadAsset(entry)));
      }
      return this.cache.size > 0;
    })();
    return this.preloadPromise;
  }

  /**
   * Clona un modelo cacheado preservando geometrías/materiales compartidos.
   * Para modelos con múltiples LODs (Soldier_LOD0/1/2), re-enlaza LOD1 y LOD2 al esqueleto de LOD0
   * para usar una sola boneTexture en GPU por instancia.
   */
  cloneModel(id) {
    const rec = this.cache.get(id);
    if (!rec) return null;

    const hasSkinned = Boolean(rec.scene.getObjectByProperty?.('isSkinnedMesh', true));
    let clone = null;
    if (hasSkinned) {
      clone = SkeletonUtils.clone(rec.scene);
      // Re-bind sibling LOD SkinnedMeshes to primary LOD0 skeleton so each bot allocates 1 boneTexture
      const skinnedMeshes = [];
      clone.traverse((o) => {
        if (o.isSkinnedMesh) skinnedMeshes.push(o);
      });
      if (skinnedMeshes.length > 1) {
        const primary = skinnedMeshes.find((m) => m.name.endsWith('LOD0')) || skinnedMeshes[0];
        if (primary?.skeleton) {
          primary.skeleton.userData = primary.skeleton.userData || {};
          primary.skeleton.userData.sharedAsset = false;
          for (const sm of skinnedMeshes) {
            if (sm !== primary && sm.skeleton !== primary.skeleton) {
              if (typeof sm.skeleton?.dispose === 'function') sm.skeleton.dispose();
              sm.bind(primary.skeleton, sm.bindMatrix);
            }
          }
        }
      } else if (skinnedMeshes[0]?.skeleton) {
        skinnedMeshes[0].skeleton.userData = skinnedMeshes[0].skeleton.userData || {};
        skinnedMeshes[0].skeleton.userData.sharedAsset = false;
      }
    } else {
      clone = rec.scene.clone(true);
    }

    return clone;
  }

  hasEmbeddedMap(id) {
    const rec = this.cache.get(id);
    if (!rec) return false;
    let found = false;
    rec.scene.traverse((o) => {
      if (o.isMesh && o.material?.map) found = true;
    });
    return found;
  }

  getSoldierTeamMaterial(team = 'red', settings = {}, hw = {}) {
    const perf = Boolean(settings.performanceMode);
    const preset = settings.graphicsPreset || (perf ? 'performance' : 'balanced');
    const rawQ = Number(settings.textureQuality) || (perf ? 256 : 512);
    const texSize = perf ? 256 : Math.min(1024, Math.max(256, rawQ));
    const aniso = Math.min(Math.max(1, settings.anisotropy || 1), hw?.maxAnisotropy || 1);
    const teamKey = team === 'blue' ? 'blue' : team === 'red' ? 'red' : 'ffa';
    const key = `soldier|${teamKey}|${perf ? 'L' : 'S'}|${preset === 'ultra_low' ? 'ul' : 'ok'}|sz:${texSize}`;

    if (this.materialCache.has(key)) {
      const mat = this.materialCache.get(key);
      if (mat.map && mat.map.anisotropy !== aniso) {
        mat.map.anisotropy = aniso;
        mat.map.needsUpdate = true;
      }
      return mat;
    }

    if (typeof document === 'undefined') {
      const fallback = new THREE.MeshLambertMaterial({
        color: teamKey === 'blue' ? '#2563eb' : teamKey === 'red' ? '#dc2626' : '#64748b',
      });
      fallback.userData = { sharedAsset: true };
      this.materialCache.set(key, fallback);
      return fallback;
    }

    // Atlas layout matches scripts/build_vertical_slice_assets.mjs with flipY = true (raw Three.js UVs):
    // Top half of canvas (y: 0..s/2) = v 0.5..1.0 (vest, head, visor)
    // Bottom half of canvas (y: s/2..s) = v 0.0..0.5 (gear, uniform)
    const size = texSize;
    const half = size / 2;
    const c = document.createElement('canvas');
    c.width = size;
    c.height = size;
    const ctx = c.getContext('2d');

    const emC = document.createElement('canvas');
    emC.width = size;
    emC.height = size;
    const emCtx = emC.getContext('2d');
    emCtx.fillStyle = '#000000';
    emCtx.fillRect(0, 0, size, size);

    const palettes = {
      blue: {
        uniform: '#274c8f', uniformB: '#1e3a6e', uniformC: '#334c6e',
        vest: '#1e2c44', patch: '#38bdf8', visor: '#22d3ee',
      },
      red: {
        uniform: '#8f2929', uniformB: '#6d1f1f', uniformC: '#4a3030',
        vest: '#3a2224', patch: '#f87171', visor: '#fb923c',
      },
      ffa: {
        uniform: '#475569', uniformB: '#334155', uniformC: '#1f2937',
        vest: '#2e343d', patch: '#eab308', visor: '#fde047',
      },
    };
    const pal = palettes[teamKey];
    const sc = size / 256;

    // 1) gear [u:0..0.5, y:half..size]
    ctx.fillStyle = '#222831';
    ctx.fillRect(0, half, half, half);
    ctx.strokeStyle = '#333d4a';
    ctx.lineWidth = 3 * sc;
    for (let y = half + 12 * sc; y < size; y += 22 * sc) {
      ctx.beginPath(); ctx.moveTo(0, y); ctx.lineTo(half, y); ctx.stroke();
    }
    for (let i = 0; i < 120; i++) {
      ctx.fillStyle = i % 2 ? 'rgba(255,255,255,0.04)' : 'rgba(0,0,0,0.09)';
      ctx.fillRect(hash01(i * 11.7) * half, half + hash01(i * 29.3) * half, 4 * sc, 4 * sc);
    }

    // 2) uniform [u:0.5..1.0, y:half..size]
    ctx.fillStyle = pal.uniform;
    ctx.fillRect(half, half, half, half);
    const cell = 14 * sc;
    for (let y = half; y < size; y += cell) {
      for (let x = half; x < size; x += cell) {
        const r = hash01(x * 0.71 + y * 1.13);
        ctx.fillStyle = r < 0.34 ? pal.uniformB : r < 0.56 ? pal.uniformC : pal.uniform;
        ctx.fillRect(x, y, cell, cell);
      }
    }

    // 3) vest [u:0..0.5, y:0..half]
    ctx.fillStyle = pal.vest;
    ctx.fillRect(0, 0, half, half);
    ctx.fillStyle = 'rgba(0,0,0,0.28)';
    for (let y = 18 * sc; y < half; y += 18 * sc) {
      ctx.fillRect(6 * sc, y, half - 12 * sc, 5 * sc);
    }
    // High-visibility team IFF shoulder/chest band
    ctx.fillStyle = pal.patch;
    ctx.fillRect(10 * sc, 10 * sc, half - 20 * sc, 12 * sc);

    // 4) head [u:0.5..0.75, y:0..half]
    const qW = size * 0.25;
    ctx.fillStyle = '#cfa984';
    ctx.fillRect(half, 0, qW, half);
    ctx.fillStyle = '#252c35';
    ctx.fillRect(half, 0, qW, half * 0.56);
    ctx.fillRect(half, half * 0.76, qW, half * 0.24);

    // 5) visor [u:0.75..1.0, y:0..half]
    ctx.fillStyle = pal.visor;
    ctx.fillRect(half + qW, 0, qW, half);
    ctx.fillStyle = 'rgba(255,255,255,0.45)';
    ctx.fillRect(half + qW + 6 * sc, 10 * sc, qW - 12 * sc, 18 * sc);

    // Visor emissive mask (glowing goggles only)
    emCtx.fillStyle = pal.visor;
    emCtx.fillRect(half + qW, 0, qW, half);

    const map = new THREE.CanvasTexture(c);
    map.colorSpace = THREE.SRGBColorSpace;
    map.flipY = true;
    map.anisotropy = aniso;
    map.userData = { sharedAsset: true };

    const emMap = new THREE.CanvasTexture(emC);
    emMap.colorSpace = THREE.SRGBColorSpace;
    emMap.flipY = true;
    emMap.userData = { sharedAsset: true };

    this.textureCache.set(`${key}|map`, map);
    this.textureCache.set(`${key}|em`, emMap);

    let mat;
    if (perf) {
      mat = new THREE.MeshLambertMaterial({
        map,
        emissive: new THREE.Color('#ffffff'),
        emissiveMap: emMap,
        emissiveIntensity: 0.75,
      });
    } else {
      const bumpKey = `weave_bump|${Math.min(256, texSize)}`;
      if (!this.textureCache.has(bumpKey)) {
        this.textureCache.set(bumpKey, createWeaveBumpTexture(Math.min(256, texSize)));
      }
      mat = new THREE.MeshStandardMaterial({
        map,
        emissive: new THREE.Color('#ffffff'),
        emissiveMap: emMap,
        emissiveIntensity: 0.92,
        roughness: 0.72,
        metalness: 0.16,
        bumpMap: this.textureCache.get(bumpKey),
        bumpScale: 0.012,
      });
    }
    mat.userData = { sharedAsset: true };
    this.materialCache.set(key, mat);
    return mat;
  }

  getZombieMaterial(zombieType = 'walker', settings = {}, hw = {}) {
    const perf = Boolean(settings.performanceMode);
    const rawQ = Number(settings.textureQuality) || (perf ? 256 : 512);
    const texSize = perf ? 256 : Math.min(512, Math.max(256, rawQ));
    const aniso = Math.min(Math.max(1, settings.anisotropy || 1), hw?.maxAnisotropy || 1);
    const zType = ['walker', 'runner', 'brute', 'explosive', 'boss'].includes(zombieType) ? zombieType : 'walker';
    const key = `zombie|${zType}|${perf ? 'L' : 'S'}|sz:${texSize}`;

    if (this.materialCache.has(key)) {
      const mat = this.materialCache.get(key);
      if (mat.map && mat.map.anisotropy !== aniso) {
        mat.map.anisotropy = aniso;
        mat.map.needsUpdate = true;
      }
      return mat;
    }

    const palettes = {
      walker: { skin: '#6a8f63', cloth: '#455c42', vest: '#313d30', gear: '#1f2622', visor: '#ef4444' },
      runner: { skin: '#8a7456', cloth: '#544533', vest: '#3c2e22', gear: '#241e1a', visor: '#f97316' },
      brute: { skin: '#6b515e', cloth: '#3a2b34', vest: '#2a2026', gear: '#1b1d24', visor: '#f43f5e' },
      explosive: { skin: '#899c35', cloth: '#4d5924', vest: '#353e18', gear: '#242916', visor: '#a3e635' },
      boss: { skin: '#992d2d', cloth: '#521818', vest: '#341111', gear: '#1e1618', visor: '#fde047' },
    };
    const pal = palettes[zType];

    if (typeof document === 'undefined') {
      const fallback = new THREE.MeshLambertMaterial({ color: pal.cloth });
      fallback.userData = { sharedAsset: true };
      this.materialCache.set(key, fallback);
      return fallback;
    }

    const size = texSize;
    const half = size / 2;
    const sc = size / 256;
    const c = document.createElement('canvas');
    c.width = size;
    c.height = size;
    const ctx = c.getContext('2d');

    const emC = document.createElement('canvas');
    emC.width = size;
    emC.height = size;
    const emCtx = emC.getContext('2d');
    emCtx.fillStyle = '#000000';
    emCtx.fillRect(0, 0, size, size);

    // 1) gear [u:0..0.5, y:half..size]
    ctx.fillStyle = pal.gear;
    ctx.fillRect(0, half, half, half);
    for (let i = 0; i < 90; i++) {
      ctx.fillStyle = i % 2 ? 'rgba(255,255,255,0.05)' : 'rgba(0,0,0,0.18)';
      ctx.fillRect(hash01(i * 15.1) * half, half + hash01(i * 27.9) * half, 6 * sc, 5 * sc);
    }

    // 2) uniform / tattered cloth [u:0.5..1.0, y:half..size]
    ctx.fillStyle = pal.cloth;
    ctx.fillRect(half, half, half, half);
    for (let i = 0; i < 110; i++) {
      ctx.fillStyle = i % 3 === 0 ? 'rgba(20,10,10,0.22)' : 'rgba(180,190,150,0.06)';
      ctx.fillRect(half + hash01(i * 19.3) * half, half + hash01(i * 33.7) * half, 10 * sc, 6 * sc);
    }

    // 3) vest / torso armor [u:0..0.5, y:0..half]
    ctx.fillStyle = pal.vest;
    ctx.fillRect(0, 0, half, half);
    ctx.fillStyle = 'rgba(0,0,0,0.28)';
    for (let y = 14 * sc; y < half; y += 16 * sc) {
      ctx.fillRect(6 * sc, y, half - 12 * sc, 4 * sc);
    }
    if (zType === 'boss' || zType === 'brute') {
      ctx.fillStyle = pal.visor;
      ctx.fillRect(10 * sc, 10 * sc, half - 20 * sc, 6 * sc);
    }

    // 4) head / decayed skin [u:0.5..0.75, y:0..half]
    const qW = size * 0.25;
    ctx.fillStyle = pal.skin;
    ctx.fillRect(half, 0, qW, half);
    for (let i = 0; i < 45; i++) {
      ctx.fillStyle = i % 2 ? 'rgba(0,0,0,0.16)' : 'rgba(255,255,255,0.06)';
      ctx.fillRect(half + hash01(i * 7.3) * qW, hash01(i * 13.7) * half, 5 * sc, 5 * sc);
    }

    // 5) visor / emissive eyes, pustules, claws, horns, chest core [u:0.75..1.0, y:0..half]
    ctx.fillStyle = pal.visor;
    ctx.fillRect(half + qW, 0, qW, half);
    emCtx.fillStyle = pal.visor;
    emCtx.fillRect(half + qW, 0, qW, half);

    const map = new THREE.CanvasTexture(c);
    map.colorSpace = THREE.SRGBColorSpace;
    map.flipY = true;
    map.anisotropy = aniso;
    map.userData = { sharedAsset: true };

    const emMap = new THREE.CanvasTexture(emC);
    emMap.colorSpace = THREE.SRGBColorSpace;
    emMap.flipY = true;
    emMap.userData = { sharedAsset: true };

    this.textureCache.set(`${key}|map`, map);
    this.textureCache.set(`${key}|em`, emMap);

    let mat;
    if (perf) {
      mat = new THREE.MeshLambertMaterial({
        map,
        emissive: new THREE.Color('#ffffff'),
        emissiveMap: emMap,
        emissiveIntensity: zType === 'explosive' || zType === 'boss' ? 1.05 : 0.85,
      });
    } else {
      const bumpKey = `weave_bump|${Math.min(256, texSize)}`;
      if (!this.textureCache.has(bumpKey)) {
        this.textureCache.set(bumpKey, createWeaveBumpTexture(Math.min(256, texSize)));
      }
      mat = new THREE.MeshStandardMaterial({
        map,
        emissive: new THREE.Color('#ffffff'),
        emissiveMap: emMap,
        emissiveIntensity: zType === 'explosive' || zType === 'boss' ? 1.25 : 0.95,
        roughness: zType === 'explosive' ? 0.52 : 0.80,
        metalness: zType === 'brute' || zType === 'boss' ? 0.28 : 0.08,
        bumpMap: this.textureCache.get(bumpKey),
        bumpScale: 0.015,
      });
    }
    mat.userData = { sharedAsset: true };
    this.materialCache.set(key, mat);
    return mat;
  }

  getFpArmsMaterial(settings = {}, hw = {}) {
    const perf = Boolean(settings.performanceMode);
    const rawQ = Number(settings.textureQuality) || (perf ? 256 : 512);
    const texSize = perf ? 256 : Math.min(1024, Math.max(256, rawQ));
    const aniso = Math.min(Math.max(1, settings.anisotropy || 1), hw?.maxAnisotropy || 1);
    const key = `fp_arms|${perf ? 'L' : 'S'}|sz:${texSize}`;

    if (this.materialCache.has(key)) {
      const mat = this.materialCache.get(key);
      if (mat.map && mat.map.anisotropy !== aniso) {
        mat.map.anisotropy = aniso;
        mat.map.needsUpdate = true;
      }
      return mat;
    }

    if (typeof document === 'undefined') {
      const fallback = new THREE.MeshLambertMaterial({ color: '#334155' });
      fallback.userData = { sharedAsset: true };
      this.materialCache.set(key, fallback);
      return fallback;
    }

    const size = texSize;
    const half = size / 2;
    const sc = size / 256;
    const c = document.createElement('canvas');
    c.width = size;
    c.height = size;
    const ctx = c.getContext('2d');

    // Bottom half (flipY=true -> v 0..0.5): sleeve (left), glove (right)
    ctx.fillStyle = '#334039';
    ctx.fillRect(0, half, half, half);
    ctx.strokeStyle = 'rgba(255,255,255,0.06)';
    ctx.lineWidth = 1.5 * sc;
    for (let i = 0; i < half; i += 10 * sc) {
      ctx.beginPath(); ctx.moveTo(i, half); ctx.lineTo(i, size); ctx.stroke();
      ctx.beginPath(); ctx.moveTo(0, half + i); ctx.lineTo(half, half + i); ctx.stroke();
    }
    for (let i = 0; i < 65; i++) {
      ctx.fillStyle = i % 2 ? 'rgba(0,0,0,0.12)' : 'rgba(130,150,120,0.09)';
      ctx.fillRect(hash01(i * 17.1) * half, half + hash01(i * 41.3) * half, 12 * sc, 8 * sc);
    }

    // Glove leather
    ctx.fillStyle = '#252b34';
    ctx.fillRect(half, half, half, half);
    ctx.strokeStyle = 'rgba(148,163,184,0.18)';
    ctx.lineWidth = 2 * sc;
    for (let y = half + 16 * sc; y < size; y += 20 * sc) {
      ctx.beginPath(); ctx.moveTo(half + 6 * sc, y); ctx.lineTo(size - 6 * sc, y); ctx.stroke();
    }

    // Top half (flipY=true -> v 0.5..1.0): carbon (left), strap/cuff (right)
    ctx.fillStyle = '#1b2028';
    ctx.fillRect(0, 0, half, half);
    const step = 8 * sc;
    for (let y = 0; y < half; y += step) {
      for (let x = 0; x < half; x += step) {
        const even = Math.round((x + y) / step) % 2 === 0;
        ctx.fillStyle = even ? '#2d3642' : '#191e26';
        ctx.fillRect(x, y, step - sc, step / 2);
      }
    }

    // Cuff strap + tactical watch detail
    ctx.fillStyle = '#47505c';
    ctx.fillRect(half, 0, half, half);
    ctx.fillStyle = '#0f172a';
    ctx.fillRect(half + 18 * sc, 24 * sc, half - 36 * sc, half - 48 * sc);
    ctx.fillStyle = '#38bdf8';
    ctx.fillRect(half + 26 * sc, 36 * sc, 20 * sc, 6 * sc);

    const map = new THREE.CanvasTexture(c);
    map.colorSpace = THREE.SRGBColorSpace;
    map.flipY = true;
    map.anisotropy = aniso;
    map.userData = { sharedAsset: true };
    this.textureCache.set(`${key}|map`, map);

    let mat;
    if (perf) {
      mat = new THREE.MeshLambertMaterial({ map });
    } else {
      const bumpKey = `weave_bump|${Math.min(256, texSize)}`;
      if (!this.textureCache.has(bumpKey)) {
        this.textureCache.set(bumpKey, createWeaveBumpTexture(Math.min(256, texSize)));
      }
      mat = new THREE.MeshStandardMaterial({
        map,
        roughness: 0.66,
        metalness: 0.22,
        bumpMap: this.textureCache.get(bumpKey),
        bumpScale: 0.01,
      });
    }
    mat.userData = { sharedAsset: true };
    this.materialCache.set(key, mat);
    return mat;
  }

  getStats() {
    return {
      totalManifestAssets: this.manifest?.totalAssets || 0,
      loadedCount: this.loadedCount,
      failedIds: [...this.failedIds],
      totalSizeMB: this.manifest?.totalSizeMB || 0,
    };
  }
}

export const assetManager = new AssetManager();
