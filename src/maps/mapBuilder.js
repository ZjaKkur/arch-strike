// Constructor procedural de los 6 mapas tácticos en Three.js + colisionadores AABB, rampas,
// grafo de waypoints para IA, spawns, zonas Dominación A/B/C, banderas CTF, loot BR y estaciones Zombies.
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { MAP_BY_ID } from './mapCatalog.js';
import { assetManager } from '../assets/assetManager.js';

const texCache = new Map();

function makeTileTexture(key, base, accent, pattern = 'grid', texSize = 256, anisotropy = 1) {
  const size = [256, 512, 1024].includes(Number(texSize)) ? Number(texSize) : 256;
  const cacheKey = `${key}|sz:${size}`;
  if (texCache.has(cacheKey)) {
    const cached = texCache.get(cacheKey);
    if (cached && cached.anisotropy !== anisotropy) {
      cached.anisotropy = Math.max(1, anisotropy || 1);
      cached.needsUpdate = true;
    }
    return cached;
  }
  // Support headless Node verification where document may not exist
  if (typeof document === 'undefined') return null;

  const c = document.createElement('canvas');
  c.width = size;
  c.height = size;
  const ctx = c.getContext('2d');
  const s = size / 256;
  ctx.fillStyle = base;
  ctx.fillRect(0, 0, size, size);

  const hash01 = (n) => {
    const x = Math.sin(n) * 43758.5453123;
    return x - Math.floor(x);
  };

  if (pattern === 'sandstone') {
    const rowH = 32 * s;
    for (let y = 0; y < size; y += rowH) {
      const idx = Math.round(y / rowH);
      ctx.fillStyle = idx % 2 === 0 ? 'rgba(0,0,0,0.06)' : 'rgba(255,255,255,0.05)';
      ctx.fillRect(0, y, size, rowH - 2 * s);
      ctx.strokeStyle = accent;
      ctx.lineWidth = 2 * s;
      ctx.beginPath();
      ctx.moveTo(0, y);
      ctx.lineTo(size, y);
      ctx.stroke();
      const offset = idx % 2 === 0 ? 0 : 32 * s;
      for (let x = offset; x < size; x += 64 * s) {
        ctx.beginPath();
        ctx.moveTo(x, y);
        ctx.lineTo(x, y + rowH);
        ctx.stroke();
      }
    }
    if (size >= 512) {
      // Subtle mineral grain for sharper HiDPI PBR look
      for (let i = 0; i < 600; i++) {
        ctx.fillStyle = i % 2 === 0 ? 'rgba(255,250,235,0.05)' : 'rgba(50,35,15,0.06)';
        ctx.fillRect(hash01(i * 12.9898 + 1.23) * size, hash01(i * 78.233 + 4.56) * size, 2 * s, 2 * s);
      }
    }
  } else if (pattern === 'crate') {
    ctx.strokeStyle = accent;
    ctx.lineWidth = 14 * s;
    ctx.strokeRect(7 * s, 7 * s, size - 14 * s, size - 14 * s);
    ctx.lineWidth = 8 * s;
    ctx.beginPath();
    ctx.moveTo(14 * s, 14 * s);
    ctx.lineTo(size - 14 * s, size - 14 * s);
    ctx.moveTo(size - 14 * s, 14 * s);
    ctx.lineTo(14 * s, size - 14 * s);
    ctx.stroke();
    ctx.strokeStyle = 'rgba(0,0,0,0.18)';
    ctx.lineWidth = 2 * s;
    for (let y = 32 * s; y < size; y += 32 * s) {
      ctx.beginPath();
      ctx.moveTo(16 * s, y);
      ctx.lineTo(size - 16 * s, y);
      ctx.stroke();
    }
  } else if (pattern === 'container') {
    for (let x = 0; x < size; x += 24 * s) {
      ctx.fillStyle = (Math.round(x / (24 * s))) % 2 === 0 ? 'rgba(0,0,0,0.14)' : 'rgba(255,255,255,0.09)';
      ctx.fillRect(x, 0, 12 * s, size);
    }
    ctx.strokeStyle = 'rgba(0,0,0,0.28)';
    ctx.lineWidth = 10 * s;
    ctx.strokeRect(5 * s, 5 * s, size - 10 * s, size - 10 * s);
  } else if (pattern === 'asphalt') {
    const dots = size >= 512 ? 1600 : 900;
    for (let i = 0; i < dots; i++) {
      ctx.fillStyle = i % 2 === 0 ? 'rgba(255,255,255,0.05)' : 'rgba(0,0,0,0.11)';
      ctx.fillRect(hash01(i * 19.31 + 0.7) * size, hash01(i * 47.73 + 2.1) * size, 3 * s, 3 * s);
    }
  } else if (pattern === 'grass') {
    // Organic multi-tone soil/moss patches so large maps (Blackout Island) never show blocky squares
    const patches = size >= 512 ? 90 : 42;
    for (let i = 0; i < patches; i++) {
      const px = hash01(i * 11.73 + 0.4) * size;
      const py = hash01(i * 37.91 + 2.8) * size;
      const pr = (18 + hash01(i * 53.21 + 1.3) * 34) * s;
      const grad = ctx.createRadialGradient(px, py, 2 * s, px, py, pr);
      if (i % 3 === 0) {
        grad.addColorStop(0, 'rgba(116,96,62,0.22)');
        grad.addColorStop(1, 'rgba(116,96,62,0)');
      } else if (i % 3 === 1) {
        grad.addColorStop(0, 'rgba(104,142,74,0.24)');
        grad.addColorStop(1, 'rgba(104,142,74,0)');
      } else {
        grad.addColorStop(0, 'rgba(46,72,34,0.20)');
        grad.addColorStop(1, 'rgba(46,72,34,0)');
      }
      ctx.fillStyle = grad;
      ctx.beginPath();
      ctx.arc(px, py, pr, 0, Math.PI * 2);
      ctx.fill();
    }
    const grains = size >= 512 ? 1400 : 500;
    for (let i = 0; i < grains; i++) {
      ctx.fillStyle = i % 2 === 0 ? 'rgba(92,76,48,0.12)' : 'rgba(210,224,180,0.06)';
      ctx.fillRect(hash01(i * 17.13 + 0.9) * size, hash01(i * 41.37 + 1.5) * size, 1.8 * s, 1.8 * s);
    }
    const blades = size >= 512 ? 2400 : 900;
    ctx.lineWidth = Math.max(1, 1.1 * s);
    for (let i = 0; i < blades; i++) {
      const bx = hash01(i * 23.17 + 3.4) * size;
      const by = hash01(i * 61.89 + 1.9) * size;
      const tilt = (hash01(i * 9.41 + 0.3) - 0.5) * 4 * s;
      const bh = (3.5 + hash01(i * 31.7 + 4.2) * 5.5) * s;
      ctx.strokeStyle = i % 3 === 0 ? accent : i % 3 === 1 ? 'rgba(34,56,26,0.34)' : 'rgba(128,158,86,0.28)';
      ctx.beginPath();
      ctx.moveTo(bx, by);
      ctx.lineTo(bx + tilt, by - bh);
      ctx.stroke();
    }
  } else if (pattern === 'hazard') {
    ctx.fillStyle = base;
    ctx.fillRect(0, 0, size, size);
    ctx.fillStyle = accent;
    const stripe = 36 * s;
    for (let x = -size; x < size * 2; x += stripe * 2) {
      ctx.beginPath();
      ctx.moveTo(x, 0);
      ctx.lineTo(x + stripe, 0);
      ctx.lineTo(x + stripe - size, size);
      ctx.lineTo(x - size, size);
      ctx.closePath();
      ctx.fill();
    }
  } else {
    ctx.strokeStyle = accent;
    ctx.lineWidth = 3 * s;
    for (let i = 0; i < size; i += 64 * s) {
      ctx.beginPath(); ctx.moveTo(i, 0); ctx.lineTo(i, size); ctx.stroke();
      ctx.beginPath(); ctx.moveTo(0, i); ctx.lineTo(size, i); ctx.stroke();
    }
  }

  const tex = new THREE.CanvasTexture(c);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.generateMipmaps = true;
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  tex.anisotropy = Math.max(1, anisotropy || 1);
  tex.userData = { sharedAsset: true };
  texCache.set(cacheKey, tex);
  return tex;
}

function makeDetailBumpTexture(pattern, texSize = 256, anisotropy = 1, repeatX = 1, repeatY = 1) {
  if (typeof document === 'undefined') return null;
  const size = Math.min(512, [256, 512, 1024].includes(Number(texSize)) ? Number(texSize) : 256);
  const key = `bump|${pattern}|sz:${size}|rep:${repeatX}x${repeatY}`;
  if (texCache.has(key)) {
    const cached = texCache.get(key);
    if (cached && cached.anisotropy !== anisotropy) {
      cached.anisotropy = Math.max(1, anisotropy || 1);
      cached.needsUpdate = true;
    }
    return cached;
  }

  const baseKey = `bump|${pattern}|sz:${size}`;
  let baseTex = texCache.get(baseKey);
  if (!baseTex) {
    const c = document.createElement('canvas');
    c.width = size;
    c.height = size;
    const ctx = c.getContext('2d');
    const s = size / 256;
    const hash01 = (n) => {
      const x = Math.sin(n) * 43758.5453123;
      return x - Math.floor(x);
    };
    ctx.fillStyle = '#808080';
    ctx.fillRect(0, 0, size, size);
    if (pattern === 'container') {
      for (let x = 0; x < size; x += 24 * s) {
        ctx.fillStyle = Math.round(x / (24 * s)) % 2 === 0 ? '#505050' : '#b2b2b2';
        ctx.fillRect(x, 0, 12 * s, size);
      }
    } else if (pattern === 'sandstone') {
      const rowH = 32 * s;
      ctx.strokeStyle = '#383838';
      ctx.lineWidth = 2.5 * s;
      for (let y = 0; y < size; y += rowH) {
        ctx.beginPath(); ctx.moveTo(0, y); ctx.lineTo(size, y); ctx.stroke();
        const offset = Math.round(y / rowH) % 2 === 0 ? 0 : 32 * s;
        for (let x = offset; x < size; x += 64 * s) {
          ctx.beginPath(); ctx.moveTo(x, y); ctx.lineTo(x, y + rowH); ctx.stroke();
        }
      }
    } else if (pattern === 'grass') {
      const nCount = size >= 512 ? 3200 : 1200;
      for (let i = 0; i < nCount; i++) {
        const v = Math.round(80 + hash01(i * 19.7 + 1.1) * 100);
        ctx.fillStyle = `rgb(${v},${v},${v})`;
        ctx.fillRect(hash01(i * 13.3 + 0.5) * size, hash01(i * 43.9 + 2.2) * size, 2 * s, 4 * s);
      }
    } else {
      const nCount = size >= 512 ? 2400 : 950;
      for (let i = 0; i < nCount; i++) {
        const v = Math.round(88 + hash01(i * 29.1 + 0.7) * 86);
        ctx.fillStyle = `rgb(${v},${v},${v})`;
        ctx.fillRect(hash01(i * 15.7 + 3.1) * size, hash01(i * 51.3 + 0.8) * size, 2.5 * s, 2.5 * s);
      }
    }
    baseTex = new THREE.CanvasTexture(c);
    baseTex.wrapS = THREE.RepeatWrapping;
    baseTex.wrapT = THREE.RepeatWrapping;
    baseTex.generateMipmaps = true;
    baseTex.minFilter = THREE.LinearMipmapLinearFilter;
    baseTex.anisotropy = Math.max(1, anisotropy || 1);
    baseTex.userData = { sharedAsset: true };
    texCache.set(baseKey, baseTex);
  }

  let out = baseTex;
  if (repeatX !== 1 || repeatY !== 1) {
    out = baseTex.clone();
    out.repeat.set(repeatX, repeatY);
    out.anisotropy = Math.max(1, anisotropy || 1);
    out.userData = { sharedAsset: true };
    out.needsUpdate = true;
    texCache.set(key, out);
  }
  return out;
}

function makeMat(texKey, color, accent, pattern, opts = {}) {
  const perf = Boolean(opts.performanceMode);
  const texSize = opts.textureQuality || 256;
  const aniso = Math.max(1, opts.anisotropy || 1);
  const map = makeTileTexture(texKey, color, accent, pattern, texSize, aniso);
  let matTex = map;
  const rx = opts.repeatX || 1;
  const ry = opts.repeatY || 1;
  if (map && (opts.repeatX || opts.repeatY)) {
    const repKey = `${texKey}|sz:${texSize}|rep:${rx}x${ry}`;
    if (texCache.has(repKey)) {
      matTex = texCache.get(repKey);
      if (matTex.anisotropy !== aniso) {
        matTex.anisotropy = aniso;
        matTex.needsUpdate = true;
      }
    } else {
      matTex = map.clone();
      matTex.repeat.set(rx, ry);
      matTex.anisotropy = aniso;
      matTex.userData = { sharedAsset: true };
      matTex.needsUpdate = true;
      texCache.set(repKey, matTex);
    }
  }
  const params = {
    color: matTex ? '#ffffff' : color,
  };
  if (matTex) params.map = matTex;
  if (perf) return new THREE.MeshLambertMaterial(params);
  const useBump = pattern === 'grass' || pattern === 'sandstone' || pattern === 'asphalt' || pattern === 'container';
  const bumpMap = useBump ? makeDetailBumpTexture(pattern, texSize, aniso, rx, ry) : null;
  return new THREE.MeshStandardMaterial({
    ...params,
    bumpMap: bumpMap || undefined,
    bumpScale: bumpMap ? (pattern === 'grass' ? 0.028 : 0.018) : 0,
    roughness: opts.roughness ?? 0.85,
    metalness: opts.metalness ?? 0.08,
  });
}

class MapBuilderCtx {
  constructor(mapDef, opts = {}) {
    const perf = Boolean(opts.performanceMode);
    this.mapDef = mapDef;
    this.perf = perf;
    this.castShadows = opts.castShadows !== undefined ? Boolean(opts.castShadows) : !perf;
    this.textureQuality = opts.textureQuality || (perf ? 256 : 512);
    this.anisotropy = Math.max(1, opts.anisotropy || 1);
    this.propDensity = opts.propDensity || (perf ? 'low' : 'medium');
    this.particlesEnabled = opts.particles !== false;
    this.lodBias = opts.lodBias || 1.0;

    this.group = new THREE.Group();
    this.colliders = [];
    this.ramps = [];
    this.waypoints = [];
    this.props = [];
    this.detailProps = [];
    this.animatedObjects = [];
    this.dustParticles = null;
    this.teamSpawns = { blue: [], red: [] };
    this.ffaSpawns = [];
    this.dominationZones = [];
    this.ctfFlags = { blue: new THREE.Vector3(), red: new THREE.Vector3() };
    this.lootSpots = [];
    this.zombieStations = {};
    this.supplyStations = [];
    this.explosiveBarrels = [];
    this.explosiveBarrelBodyInst = null;
    this.explosiveBarrelBandInst = null;
    const mOpts = (extra = {}) => ({
      performanceMode: perf,
      textureQuality: this.textureQuality,
      anisotropy: this.anisotropy,
      ...extra,
    });
    const floorRep = Math.max(14, Math.round((mapDef.size || 96) * 0.42));
    this.mats = {
      sand: makeMat('sand', '#c9b185', '#a98e63', 'sandstone', mOpts({ repeatX: 2, repeatY: 1 })),
      sandDark: makeMat('sandDark', '#a6895e', '#7f6743', 'sandstone', mOpts({ repeatX: 2, repeatY: 1 })),
      sandFloor: makeMat('sandFloor', '#d4be92', '#bfa574', 'sandstone', mOpts({ repeatX: floorRep, repeatY: floorRep })),
      concrete: makeMat('concrete', '#78808a', '#5a616b', 'grid', mOpts({ repeatX: 2, repeatY: 2 })),
      concreteFloor: makeMat('concreteFloor', '#5f6770', '#484f57', 'asphalt', mOpts({ repeatX: Math.round(floorRep * 0.85), repeatY: Math.round(floorRep * 0.85) })),
      asphalt: makeMat('asphalt', '#3b4047', '#2b3036', 'asphalt', mOpts({ repeatX: Math.round(floorRep * 0.7), repeatY: Math.round(floorRep * 0.7) })),
      grass: makeMat('grass', '#4f6e3d', '#6d9152', 'grass', mOpts({ repeatX: floorRep, repeatY: floorRep })),
      crate: makeMat('crate', '#9b7448', '#5e4327', 'crate', mOpts()),
      rustMetal: makeMat('rustMetal', '#7c4c34', '#522e1d', 'container', mOpts({ metalness: 0.42, roughness: 0.62 })),
      rustFloor: makeMat('rustFloor', '#b07b51', '#8c5f3b', 'asphalt', mOpts({ repeatX: Math.round(floorRep * 0.85), repeatY: Math.round(floorRep * 0.85) })),
      contBlue: makeMat('contBlue', '#2b547e', '#1a3552', 'container', mOpts({ repeatX: 2, repeatY: 1, metalness: 0.35, roughness: 0.56 })),
      contRed: makeMat('contRed', '#8b2f2f', '#5c1e1e', 'container', mOpts({ repeatX: 2, repeatY: 1, metalness: 0.35, roughness: 0.56 })),
      contGreen: makeMat('contGreen', '#2d6a4f', '#1b4332', 'container', mOpts({ repeatX: 2, repeatY: 1, metalness: 0.35, roughness: 0.56 })),
      contYellow: makeMat('contYellow', '#b5892a', '#7c5c19', 'container', mOpts({ repeatX: 2, repeatY: 1, metalness: 0.35, roughness: 0.56 })),
      houseA: makeMat('houseA', '#e8d9a8', '#c4b17a', 'grid', mOpts()),
      houseB: makeMat('houseB', '#d8e2ea', '#9fb1c0', 'grid', mOpts()),
      busYellow: makeMat('busYellow', '#eab308', '#ca8a04', 'grid', mOpts({ metalness: 0.25, roughness: 0.45 })),
      roofDark: makeMat('roofDark', '#4f5966', '#2e3540', 'grid', mOpts({ roughness: 0.78 })),
      whiteWall: makeMat('whiteWall', '#dfd6c7', '#bfb39f', 'sandstone', mOpts({ repeatX: 2, repeatY: 1 })),
      terracotta: makeMat('terracotta', '#b56547', '#82432c', 'grid', mOpts()),
      steel: makeMat('steel', '#5b6573', '#374151', 'grid', mOpts({ metalness: 0.62, roughness: 0.38 })),
      woodDoor: makeMat('woodDoor', '#6b4728', '#422914', 'crate', mOpts()),
      fabric: makeMat('fabric', '#d6c39c', '#bda77e', 'grid', mOpts({ roughness: 0.92, metalness: 0.0 })),
      darkMetal: perf
        ? new THREE.MeshLambertMaterial({ color: '#1f2630' })
        : new THREE.MeshStandardMaterial({ color: '#1f2630', roughness: 0.48, metalness: 0.68 }),
      foliage: perf
        ? new THREE.MeshLambertMaterial({ color: '#3b6a37' })
        : new THREE.MeshStandardMaterial({ color: '#3b6a37', roughness: 0.88, metalness: 0.0 }),
      glass: perf
        ? new THREE.MeshLambertMaterial({ color: '#264a73' })
        : new THREE.MeshStandardMaterial({ color: '#3b6a94', roughness: 0.12, metalness: 0.82 }),
      barrelBlue: perf
        ? new THREE.MeshLambertMaterial({ color: '#2563eb' })
        : new THREE.MeshStandardMaterial({ color: '#2563eb', roughness: 0.42, metalness: 0.55 }),
      emissiveWarm: new THREE.MeshBasicMaterial({ color: '#fde68a' }),
      emissiveCyan: new THREE.MeshBasicMaterial({ color: '#22d3ee' }),
      hazard: makeMat('hazard', '#eab308', '#18181b', 'hazard', mOpts({ roughness: 0.62, metalness: 0.18 })),
      windowGlass: new THREE.MeshBasicMaterial({ color: '#1e3a5f', transparent: true, opacity: 0.5 }),
    };
  }

  addGround(size, mat) {
    const geo = new THREE.PlaneGeometry(size, size);
    const mesh = new THREE.Mesh(geo, mat);
    mesh.rotation.x = -Math.PI / 2;
    mesh.receiveShadow = this.castShadows;
    this.group.add(mesh);
  }

  addDetailTrim(x, y, z, w, h, d, mat, minDensity = 'medium') {
    const rank = { low: 0, medium: 1, high: 2 };
    if ((rank[this.propDensity] ?? 1) < (rank[minDensity] ?? 1)) return null;
    const mesh = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat);
    mesh.position.set(x, y + h / 2, z);
    mesh.castShadow = false;
    mesh.receiveShadow = this.castShadows;
    mesh.userData.isDetailProp = true;
    this.group.add(mesh);
    this.detailProps.push(mesh);
    return mesh;
  }

  addModularProp(id, x, y, z, opts = {}) {
    const rank = { low: 0, medium: 1, high: 2 };
    const minDensity = opts.minDensity || 'low';
    if ((rank[this.propDensity] ?? 1) < (rank[minDensity] ?? 1)) return null;
    if (!assetManager.has(id)) return null;

    const clone = assetManager.cloneModel(id);
    if (!clone) return null;
    clone.position.set(x, y, z);
    if (opts.rotY) clone.rotation.y = opts.rotY;
    if (opts.scale) {
      if (typeof opts.scale === 'number') clone.scale.setScalar(opts.scale);
      else clone.scale.set(opts.scale[0], opts.scale[1], opts.scale[2]);
    }
    if (opts.noMerge) {
      clone.userData.noMerge = true;
    }

    const matMap = {
      mat_sand: this.mats.sand,
      mat_sand_dark: this.mats.sandDark,
      mat_terracotta: this.mats.terracotta,
      mat_wood: this.mats.woodDoor,
      mat_crate: this.mats.crate,
      mat_steel: this.mats.steel,
      mat_fabric: this.mats.fabric,
      mat_concrete: this.mats.concrete,
      mat_rust: this.mats.rustMetal,
      mat_white: this.mats.whiteWall,
      mat_roof: this.mats.roofDark,
      mat_bus: this.mats.busYellow,
      mat_cont_blue: this.mats.contBlue,
      mat_cont_red: this.mats.contRed,
      mat_yellow: this.mats.contYellow,
      mat_dark: this.mats.darkMetal,
      mat_foliage: this.mats.foliage,
      mat_glass: this.mats.glass,
      mat_emissive_warm: this.mats.emissiveWarm,
      mat_emissive_cyan: this.mats.emissiveCyan,
      mat_hazard: this.mats.hazard,
    };

    clone.traverse((o) => {
      if (!o.isMesh) return;
      const mn = o.material?.name || '';
      if (matMap[mn]) o.material = matMap[mn];
      o.castShadow = opts.castShadow !== undefined ? Boolean(opts.castShadow && this.castShadows) : Boolean(this.castShadows && !opts.isDetail);
      o.receiveShadow = this.castShadows;
      if (opts.isDetail) o.userData.isDetailProp = true;
      if (opts.noMerge) o.userData.noMerge = true;
    });

    this.group.add(clone);
    this.props.push(clone);
    return clone;
  }

  addBox(x, y, z, w, h, d, mat, opts = {}) {
    // y is BOTTOM of the box for crystal-clear placement
    const mesh = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat);
    mesh.position.set(x, y + h / 2, z);
    mesh.castShadow = this.castShadows && opts.collide !== false && h >= 1.2;
    mesh.receiveShadow = this.castShadows;
    this.group.add(mesh);

    if (opts.collide !== false) {
      this.colliders.push({
        minX: x - w / 2,
        maxX: x + w / 2,
        minY: y,
        maxY: y + h,
        minZ: z - d / 2,
        maxZ: z + d / 2,
        penetrable: Boolean(opts.penetrable),
        tag: opts.tag || 'wall',
        mesh,
      });
    }
    return mesh;
  }

  addCrate(x, y, z, s = 2.0) {
    if (assetManager.has('prop_dust_crate')) {
      this.colliders.push({
        minX: x - s / 2,
        maxX: x + s / 2,
        minY: y,
        maxY: y + s,
        minZ: z - s / 2,
        maxZ: z + s / 2,
        penetrable: true,
        tag: 'crate',
        mesh: null,
      });
      return this.addModularProp('prop_dust_crate', x, y, z, {
        scale: s,
        castShadow: true,
        minDensity: 'low',
        isDetail: false,
      });
    }
    return this.addBox(x, y, z, s, s, s, this.mats.crate, { penetrable: true, tag: 'crate' });
  }

  addWallsBorder(size, h, mat) {
    const half = size / 2;
    const t = 2;
    this.addBox(0, 0, -half - t / 2, size + t * 2, h, t, mat);
    this.addBox(0, 0, half + t / 2, size + t * 2, h, t, mat);
    this.addBox(-half - t / 2, 0, 0, t, h, size, mat);
    this.addBox(half + t / 2, 0, 0, t, h, size, mat);
  }

  // axis: 'x' -> height interpolates from minX to maxX; 'z' -> from minZ to maxZ
  addRamp(x, y0, z, w, d, yStart, yEnd, axis, mat) {
    const rise = yEnd - yStart;
    const run = axis === 'x' ? w : d;
    const slopeLen = Math.sqrt(run * run + rise * rise);
    const angle = Math.atan2(rise, run);
    const geo = axis === 'x'
      ? new THREE.BoxGeometry(slopeLen, 0.35, d)
      : new THREE.BoxGeometry(w, 0.35, slopeLen);
    const mesh = new THREE.Mesh(geo, mat);
    mesh.position.set(x, y0 + (yStart + yEnd) / 2 - 0.175, z);
    if (axis === 'x') mesh.rotation.z = angle;
    else mesh.rotation.x = -angle;
    mesh.receiveShadow = this.castShadows;
    this.group.add(mesh);

    this.ramps.push({
      minX: x - w / 2,
      maxX: x + w / 2,
      minZ: z - d / 2,
      maxZ: z + d / 2,
      yStart: y0 + yStart,
      yEnd: y0 + yEnd,
      axis,
    });
  }

  addContainer(x, y, z, len, h, w, mat, rotY = false, openEnds = false) {
    const W = rotY ? w : len;
    const D = rotY ? len : w;
    if (!openEnds) {
      this.addBox(x, y, z, W, h, D, mat, { tag: 'container' });
    } else {
      // Walk-through open container: two side walls + roof
      const t = 0.25;
      this.addBox(x, y + h - t, z, W, t, D, mat, { tag: 'container' });
      if (rotY) {
        this.addBox(x - W / 2 + t / 2, y, z, t, h, D, mat);
        this.addBox(x + W / 2 - t / 2, y, z, t, h, D, mat);
      } else {
        this.addBox(x, y, z - D / 2 + t / 2, W, h, t, mat);
        this.addBox(x, y, z + D / 2 - t / 2, W, h, t, mat);
      }
    }
    if ((this.mapDef.id === 'shipment_yard' || this.mapDef.id === 'blackout_island') && assetManager.has('prop_ship_container_trim')) {
      this.addModularProp('prop_ship_container_trim', x, y, z, {
        rotY: rotY ? Math.PI / 2 : 0,
        scale: [len, h, w],
        minDensity: 'low',
        castShadow: false,
        isDetail: true,
      });
    }
  }

  addWaypoints(list) {
    for (let i = 0; i < list.length; i++) {
      const p = list[i];
      this.waypoints.push({ id: i, x: p[0], y: p[1] || 0, z: p[2], neighbors: [] });
    }
    // Auto-connect nearby unobstructed waypoints (scaled for large BR maps)
    const maxDist = Math.max(32, this.mapDef.size * 0.3);
    for (let i = 0; i < this.waypoints.length; i++) {
      for (let j = i + 1; j < this.waypoints.length; j++) {
        const a = this.waypoints[i];
        const b = this.waypoints[j];
        const dist = Math.hypot(a.x - b.x, a.z - b.z);
        if (dist <= maxDist && Math.abs(a.y - b.y) <= 4.5 && !this.segmentBlocked(a, b)) {
          a.neighbors.push(j);
          b.neighbors.push(i);
        }
      }
    }
    // Guarantee single connected component across all waypoints
    const getComp = () => {
      const seen = new Set([0]);
      const q = [0];
      while (q.length) {
        const cur = q.shift();
        for (const ni of this.waypoints[cur].neighbors) {
          if (!seen.has(ni)) { seen.add(ni); q.push(ni); }
        }
      }
      return seen;
    };
    let comp = getComp();
    while (comp.size < this.waypoints.length) {
      let bestA = -1, bestB = -1, bestD = Infinity;
      for (const aIdx of comp) {
        for (let bIdx = 0; bIdx < this.waypoints.length; bIdx++) {
          if (comp.has(bIdx)) continue;
          const d = Math.hypot(this.waypoints[aIdx].x - this.waypoints[bIdx].x, this.waypoints[aIdx].z - this.waypoints[bIdx].z);
          if (d < bestD) { bestD = d; bestA = aIdx; bestB = bIdx; }
        }
      }
      if (bestA < 0 || bestB < 0) break;
      this.waypoints[bestA].neighbors.push(bestB);
      this.waypoints[bestB].neighbors.push(bestA);
      comp = getComp();
    }
  }

  segmentBlocked(a, b) {
    const steps = 6;
    for (let s = 1; s < steps; s++) {
      const t = s / steps;
      const px = a.x + (b.x - a.x) * t;
      const pz = a.z + (b.z - a.z) * t;
      const py = a.y + (b.y - a.y) * t + 1.0;
      for (const c of this.colliders) {
        if (px > c.minX + 0.1 && px < c.maxX - 0.1 && pz > c.minZ + 0.1 && pz < c.maxZ - 0.1 && py > c.minY && py < c.maxY) {
          return true;
        }
      }
    }
    return false;
  }

  buildZombieStations(coords) {
    this.zombieStations = {
      mysteryBox: { x: coords.mysteryBox[0], y: coords.mysteryBox[1] || 0, z: coords.mysteryBox[2], label: 'Caja Misteriosa', cost: 950 },
      packAPunch: { x: coords.packAPunch[0], y: coords.packAPunch[1] || 0, z: coords.packAPunch[2], label: 'Pack-a-Punch', cost: 5000 },
      ammoCrate: { x: coords.ammoCrate[0], y: coords.ammoCrate[1] || 0, z: coords.ammoCrate[2], label: 'Caja de Munición', cost: 500 },
      perks: [
        { id: 'juggernog', label: 'Juggernog (+Salud)', cost: 2500, color: '#ef4444', x: coords.perks[0][0], y: coords.perks[0][1] || 0, z: coords.perks[0][2] },
        { id: 'speed_cola', label: 'Speed Cola (Recarga)', cost: 2000, color: '#22c55e', x: coords.perks[1][0], y: coords.perks[1][1] || 0, z: coords.perks[1][2] },
        { id: 'double_tap', label: 'Double Tap (+Daño)', cost: 2000, color: '#f59e0b', x: coords.perks[2][0], y: coords.perks[2][1] || 0, z: coords.perks[2][2] },
        { id: 'stamin_up', label: 'Stamin-Up (Velocidad)', cost: 1500, color: '#38bdf8', x: coords.perks[3][0], y: coords.perks[3][1] || 0, z: coords.perks[3][2] },
      ],
    };
  }
}

function buildDustArena(ctx) {
  const S = 96;
  ctx.addGround(S, ctx.mats.sandFloor);
  ctx.addWallsBorder(S, 9, ctx.mats.sandDark);

  // Mid double doors
  ctx.addBox(-11, 0, 0, 14, 6.2, 2.2, ctx.mats.sand);
  ctx.addBox(11, 0, 0, 14, 6.2, 2.2, ctx.mats.sand);
  ctx.addBox(-2.2, 0, 0, 2.8, 4.4, 0.7, ctx.mats.woodDoor, { penetrable: true });
  ctx.addBox(2.2, 0, 0, 2.8, 4.4, 0.7, ctx.mats.woodDoor, { penetrable: true });

  // A Long side (+X)
  ctx.addBox(28, 0, -14, 2.5, 6.2, 22, ctx.mats.sand);
  ctx.addBox(28, 0, 18, 2.5, 6.2, 18, ctx.mats.sand);
  // A Site raised platform & ramps
  ctx.addBox(34, 0, -30, 18, 2.2, 14, ctx.mats.sandDark);
  ctx.addRamp(21, 0, -30, 8, 5, 0, 2.2, 'x', ctx.mats.sand);
  ctx.addRamp(34, 0, -19, 6, 8, 2.2, 0, 'z', ctx.mats.sand);
  ctx.addCrate(34, 2.2, -30, 2.2);
  ctx.addCrate(38, 2.2, -28, 2.0);
  // Catwalk
  ctx.addBox(14, 0, -24, 18, 2.2, 5, ctx.mats.sandDark);
  ctx.addRamp(14, 0, -17, 5, 9, 2.2, 0, 'z', ctx.mats.sand);

  // B Tunnels side (-X)
  ctx.addBox(-28, 0, -12, 2.5, 6.2, 22, ctx.mats.sand);
  ctx.addBox(-28, 0, 18, 2.5, 6.2, 18, ctx.mats.sand);
  ctx.addBox(-34, 0, -30, 16, 1.8, 12, ctx.mats.sandDark);
  ctx.addRamp(-34, 0, -20, 6, 8, 1.8, 0, 'z', ctx.mats.sand);
  ctx.addCrate(-35, 1.8, -31, 2.2);
  ctx.addCrate(-30, 0, -26, 2.0);

  // Cover crates around mid & spawns
  [
    [0, 0, -14], [0, 0, 14], [14, 0, 16], [-14, 0, 16],
    [16, 0, -10], [-16, 0, -10], [36, 0, 8], [-36, 0, 8],
    [22, 0, 32], [-22, 0, 32], [8, 0, -36], [-8, 0, -36],
  ].forEach(([cx, cy, cz]) => ctx.addCrate(cx, cy, cz, 2.2));

  // Decorative palms / pillars
  ctx.addBox(-10, 0, -26, 3, 5.5, 3, ctx.mats.sandDark);
  ctx.addBox(10, 0, 26, 3, 5.5, 3, ctx.mats.sandDark);

  // Purely visual architectural trims (collide: false — zero physics/waypoint changes)
  ctx.addDetailTrim(0, 6.2, 0, 36, 0.45, 2.55, ctx.mats.sandDark, 'low');
  ctx.addDetailTrim(-11, 6.65, 0, 14.4, 0.25, 2.7, ctx.mats.terracotta, 'medium');
  ctx.addDetailTrim(11, 6.65, 0, 14.4, 0.25, 2.7, ctx.mats.terracotta, 'medium');
  ctx.addDetailTrim(-10, 5.5, -26, 3.6, 0.38, 3.6, ctx.mats.sand, 'medium');
  ctx.addDetailTrim(10, 5.5, 26, 3.6, 0.38, 3.6, ctx.mats.sand, 'medium');
  ctx.addDetailTrim(28, 6.2, -14, 2.9, 0.32, 22.4, ctx.mats.terracotta, 'high');
  ctx.addDetailTrim(-28, 6.2, -12, 2.9, 0.32, 22.4, ctx.mats.terracotta, 'high');
  ctx.addDetailTrim(34, 2.2, -37.2, 18.2, 0.28, 0.45, ctx.mats.sand, 'high');

  // Vertical Slice modular PBR architecture & props (zero collider/spawn/waypoint changes!)
  // Iconic sandstone archways framing Mid, A Long, and B Tunnels
  ctx.addModularProp('prop_dust_arch', 0, 0, 0, { minDensity: 'low', castShadow: true });
  ctx.addModularProp('prop_dust_arch', 28, 0, 3, { rotY: Math.PI / 2, minDensity: 'low', castShadow: true });
  ctx.addModularProp('prop_dust_arch', -28, 0, 4, { rotY: Math.PI / 2, minDensity: 'low', castShadow: true });

  // Overhead sun-tarp canopies grounded flush with anchored timber posts & stone footings (zero floating, zero new colliders)
  ctx.addModularProp('prop_dust_canopy', 0, 0, -4.2, { scale: [1, 6.25 / 5.4, 1], minDensity: 'low', castShadow: true });
  ctx.addModularProp('prop_dust_canopy', 34, 2.2, -30, { scale: [1, 3.8 / 5.4, 1], minDensity: 'low', castShadow: true });
  ctx.addModularProp('prop_dust_canopy', -34, 1.8, -30, { scale: [1, 4.0 / 5.4, 1], minDensity: 'low', castShadow: true });
  ctx.addModularProp('prop_dust_canopy', 16, 0, 36, { rotY: 0.12, scale: [1, 5.2 / 5.4, 1], minDensity: 'medium', castShadow: false });
  ctx.addModularProp('prop_dust_canopy', -16, 0, -36, { rotY: -0.1, scale: [1, 5.2 / 5.4, 1], minDensity: 'medium', castShadow: false });

  // Recessed wooden doorframes on side corridors
  ctx.addModularProp('prop_dust_doorframe', 26.65, 0, -14, { rotY: Math.PI / 2, minDensity: 'medium', isDetail: true });
  ctx.addModularProp('prop_dust_doorframe', -26.65, 0, -12, { rotY: Math.PI / 2, minDensity: 'medium', isDetail: true });

  // Shuttered sandstone windows
  [
    [-11, 2.8, 1.15, 0], [11, 2.8, 1.15, 0],
    [-11, 2.8, -1.15, Math.PI], [11, 2.8, -1.15, Math.PI],
    [26.65, 2.7, 18, Math.PI / 2], [-26.65, 2.7, 18, -Math.PI / 2],
    [34, 3.2, -47.7, 0], [-34, 3.2, -47.7, 0],
  ].forEach(([wx, wy, wz, ry]) => {
    ctx.addModularProp('prop_dust_window', wx, wy, wz, { rotY: ry, minDensity: 'medium', isDetail: true });
  });

  // Steel safety railings along elevated Catwalk & A/B Site back edges
  ctx.addModularProp('prop_dust_railing', 10, 2.2, -26.35, { scale: [2.0, 1, 1], minDensity: 'medium', isDetail: true });
  ctx.addModularProp('prop_dust_railing', 18, 2.2, -26.35, { scale: [2.0, 1, 1], minDensity: 'medium', isDetail: true });
  ctx.addModularProp('prop_dust_railing', 30, 2.2, -36.8, { scale: [2.0, 1, 1], minDensity: 'medium', isDetail: true });
  ctx.addModularProp('prop_dust_railing', 38, 2.2, -36.8, { scale: [2.0, 1, 1], minDensity: 'medium', isDetail: true });
  ctx.addModularProp('prop_dust_railing', 42.8, 2.2, -30, { rotY: Math.PI / 2, scale: [2.8, 1, 1], minDensity: 'medium', isDetail: true });
  ctx.addModularProp('prop_dust_railing', -34, 1.8, -35.8, { scale: [3.6, 1, 1], minDensity: 'medium', isDetail: true });

  // Tactical barrels tucked beside crates and wall corners (clear of lanes/spawns)
  [
    [-17.2, 0, 2.0], [17.2, 0, -2.0], [25.8, 0, -18], [-25.8, 0, -16],
    [41.2, 2.2, -26.5], [-40.5, 1.8, -26.5], [1.9, 0, 14.5], [-1.9, 0, -14.5],
  ].forEach(([bx, by, bz]) => {
    ctx.addModularProp('prop_dust_barrel', bx, by, bz, { minDensity: 'low', castShadow: true });
  });

  // Sandstone rubble clusters on high density
  [
    [-44, 0, 12, 0.2], [44, 0, -10, 1.1], [-24, 0, 24, 0.8], [24, 0, -4, 2.0],
    [-6, 0, 44, 0.5], [12, 0, -44, 1.7], [42, 0, 28, 2.6], [-42, 0, -22, 0.9],
  ].forEach(([rx, ry, rz, rot]) => {
    ctx.addModularProp('prop_dust_rubble', rx, ry, rz, { rotY: rot, minDensity: 'high', isDetail: true });
  });

  // Aggressive static mergeGeometries batching per material/shadow bucket
  mergeStaticMapMeshes(ctx);
  // Single-draw-call ambient desert dust motes
  buildDustAmbientParticles(ctx);

  ctx.teamSpawns = {
    blue: [[0, 0, 38], [-12, 0, 38], [12, 0, 38], [-24, 0, 38], [24, 0, 38], [0, 0, 32]],
    red: [[0, 0, -38], [-14, 0, -38], [14, 0, -38], [-26, 0, -38], [26, 0, -38], [0, 0, -30]],
  };
  ctx.ffaSpawns = [...ctx.teamSpawns.blue, ...ctx.teamSpawns.red, [38, 0, 0], [-38, 0, 0], [18, 0, -6], [-18, 0, -6]];
  ctx.dominationZones = [
    { id: 'A', x: 34, y: 2.2, z: -30, radius: 6 },
    { id: 'B', x: 0, y: 0, z: 0, radius: 6 },
    { id: 'C', x: -34, y: 1.8, z: -30, radius: 6 },
  ];
  ctx.ctfFlags = { blue: new THREE.Vector3(0, 0, 39), red: new THREE.Vector3(0, 0, -39) };
  ctx.lootSpots = [
    [0, 0, 0], [30, 2.2, -30], [-34, 1.8, -30], [20, 0, 20], [-20, 0, 20],
    [14, 2.2, -24], [38, 0, 12], [-38, 0, 12], [0, 0, 22], [0, 0, -22],
    [22, 0, -6], [-22, 0, -6], [36, 0, 32], [-36, 0, 32], [12, 0, 30], [-12, 0, 30],
  ];
  ctx.buildZombieStations({
    mysteryBox: [0, 0, -18],
    packAPunch: [34, 2.2, -34],
    ammoCrate: [0, 0, 18],
    perks: [[38, 0, 4], [-38, 0, 4], [-34, 1.8, -34], [18, 0, 34]],
  });
  ctx.supplyStations = [
    { id: 'sup_mid', x: 4.2, y: 0, z: 24, label: 'Suministros Mid' },
    { id: 'sup_a', x: 38, y: 0, z: -2, label: 'Suministros A' },
    { id: 'sup_b', x: -38, y: 0, z: -2, label: 'Suministros B' },
  ];
  ctx.addWaypoints([
    [0, 0, 36], [-18, 0, 36], [18, 0, 36], [-36, 0, 30], [36, 0, 30],
    [-18, 0, 14], [0, 0, 14], [18, 0, 14], [-38, 0, 8], [38, 0, 8],
    [0, 0, 0], [-20, 0, -8], [20, 0, -8], [-38, 0, -12], [38, 0, -12],
    [0, 0, -16], [14, 2.2, -24], [-34, 1.8, -30], [34, 2.2, -30],
    [-14, 0, -34], [0, 0, -36], [14, 0, -34],
  ]);
}

function buildNuketown2099(ctx) {
  const S = 68;
  ctx.addGround(S, ctx.mats.grass);
  ctx.addBox(0, 0.01, 0, 24, 0.06, S, ctx.mats.asphalt, { collide: false });
  ctx.addWallsBorder(S, 5.2, ctx.mats.roofDark);

  // Two symmetrical 2-story houses (-Z blue house, +Z red house)
  const buildHouse = (zSign, wallMat) => {
    const hz = zSign * 19;
    // Ground floor sides + front & back walls (both doorways open at center)
    ctx.addBox(-9, 0, hz, 1.2, 4.0, 11, wallMat);
    ctx.addBox(9, 0, hz, 1.2, 4.0, 11, wallMat);
    ctx.addBox(-5.6, 0, hz - zSign * 5.2, 6.2, 4.0, 1.2, wallMat);
    ctx.addBox(5.6, 0, hz - zSign * 5.2, 6.2, 4.0, 1.2, wallMat);
    ctx.addBox(-5.6, 0, hz + zSign * 5.2, 6.2, 4.0, 1.2, wallMat);
    ctx.addBox(5.6, 0, hz + zSign * 5.2, 6.2, 4.0, 1.2, wallMat);
    // Floor 2 deck
    ctx.addBox(0, 3.8, hz, 19.2, 0.4, 11.4, ctx.mats.roofDark);
    // Bright interior ceiling soffit & beams so inside ceilings are never pitch-black
    ctx.addDetailTrim(0, 3.73, hz, 16.7, 0.07, 11.36, ctx.mats.whiteWall, 'low');
    ctx.addDetailTrim(0, 3.59, hz - 3.0, 16.7, 0.14, 0.34, ctx.mats.woodDoor, 'medium');
    ctx.addDetailTrim(0, 3.59, hz, 16.7, 0.14, 0.34, ctx.mats.woodDoor, 'medium');
    ctx.addDetailTrim(0, 3.59, hz + 3.0, 16.7, 0.14, 0.34, ctx.mats.woodDoor, 'medium');
    // Balcony parapet facing center + front corner walls framing window opening
    ctx.addBox(-5.5, 4.2, hz - zSign * 5.2, 6.2, 1.2, 0.8, wallMat);
    ctx.addBox(5.5, 4.2, hz - zSign * 5.2, 6.2, 1.2, 0.8, wallMat);
    ctx.addBox(-7.8, 4.2, hz - zSign * 5.2, 2.4, 3.4, 0.9, wallMat);
    ctx.addBox(7.8, 4.2, hz - zSign * 5.2, 2.4, 3.4, 0.9, wallMat);
    // Roof overhang + light underside soffit + eave lintel
    ctx.addBox(0, 7.6, hz, 20.5, 0.6, 12.2, ctx.mats.roofDark);
    ctx.addDetailTrim(0, 7.53, hz, 19.6, 0.07, 11.4, ctx.mats.whiteWall, 'low');
    ctx.addDetailTrim(0, 7.56, hz - zSign * 6.0, 20.7, 0.22, 0.36, ctx.mats.whiteWall, 'medium');
    // 2nd floor left wall, shortened right wall (leaves rear-right entry to ramp landing), and back wall
    ctx.addBox(-9, 4.2, hz, 1.2, 3.4, 11, wallMat);
    ctx.addBox(9, 4.2, hz - zSign * 1.8, 1.2, 3.4, 7.4, wallMat);
    ctx.addBox(-1.6, 4.2, hz + zSign * 5.2, 14.4, 3.4, 0.9, wallMat);
    // Doorway lintel trims (front & back, always visible so doorways frame cleanly)
    ctx.addDetailTrim(0, 3.45, hz - zSign * 5.2, 5.2, 0.35, 1.42, ctx.mats.whiteWall, 'low');
    ctx.addDetailTrim(0, 3.45, hz + zSign * 5.2, 5.2, 0.35, 1.42, ctx.mats.whiteWall, 'low');
    // Stage 2/4 Nuketown modular facade details (doorframes, seated windows, balcony railings, backyard fence)
    ctx.addModularProp('prop_nuke_doorframe', 0, 0, hz - zSign * 5.82, {
      rotY: zSign > 0 ? Math.PI : 0, minDensity: 'low', isDetail: true,
    });
    ctx.addModularProp('prop_nuke_doorframe', 0, 0, hz + zSign * 5.82, {
      rotY: zSign > 0 ? 0 : Math.PI, minDensity: 'low', isDetail: true,
    });
    for (const wx of [-5.6, 5.6]) {
      ctx.addModularProp('prop_nuke_window', wx, 1.35, hz - zSign * 5.80, {
        rotY: zSign > 0 ? Math.PI : 0, minDensity: 'low', isDetail: true,
      });
      ctx.addModularProp('prop_nuke_window', wx, 1.35, hz + zSign * 5.80, {
        rotY: zSign > 0 ? 0 : Math.PI, minDensity: 'low', isDetail: true,
      });
    }
    ctx.addModularProp('prop_nuke_window', -1.6, 5.1, hz + zSign * 5.68, {
      rotY: zSign > 0 ? 0 : Math.PI, minDensity: 'low', isDetail: true,
    });
    for (const rx of [-5.5, 5.5]) {
      ctx.addModularProp('prop_dust_railing', rx, 5.4, hz - zSign * 5.2, {
        scale: [1.45, 0.85, 1], minDensity: 'low', isDetail: true,
      });
    }
    ctx.addModularProp('prop_nuke_window', -9.64, 5.1, hz, { rotY: -Math.PI / 2, minDensity: 'medium', isDetail: true });
    ctx.addModularProp('prop_nuke_window', 9.64, 5.1, hz - zSign * 1.8, { rotY: Math.PI / 2, minDensity: 'medium', isDetail: true });
    ctx.addModularProp('prop_nuke_fence', -14.5, 0, hz + zSign * 5.4, { minDensity: 'medium', isDetail: true });
    ctx.addModularProp('prop_nuke_fence', 18.5, 0, hz + zSign * 5.4, { minDensity: 'medium', isDetail: true });
    // Ramp up from side + grounded upper landing connecting seamlessly into 2nd floor
    ctx.addRamp(11.6, 0, hz + zSign * 0.5, 4.2, 11, zSign > 0 ? 0 : 4.2, zSign > 0 ? 4.2 : 0, 'z', ctx.mats.steel);
    ctx.addBox(10.6, 3.8, hz + zSign * 5.0, 6.4, 0.4, 3.6, ctx.mats.roofDark);
    ctx.addBox(13.4, 0, hz + zSign * 3.6, 0.45, 3.8, 0.45, ctx.mats.steel, { collide: false });
    ctx.addBox(13.4, 0, hz + zSign * 6.4, 0.45, 3.8, 0.45, ctx.mats.steel, { collide: false });
    // Garage side cover
    ctx.addCrate(-18, 0, hz, 2.2);
    ctx.addCrate(18, 0, hz - zSign * 4, 2.2);
  };
  buildHouse(1, ctx.mats.houseA);
  buildHouse(-1, ctx.mats.houseB);

  // Center yellow school bus & blue moving truck (+ modular wheels/glass/bumpers/headlights)
  ctx.addBox(-4.2, 0, -1.5, 3.2, 2.8, 12.0, ctx.mats.busYellow, { tag: 'bus' });
  ctx.addModularProp('prop_nuke_bus_details', -4.2, 0, -1.5, { minDensity: 'low', castShadow: false });
  ctx.addBox(5.0, 0, 2.0, 3.6, 3.1, 10.2, ctx.mats.contBlue, { tag: 'truck' });
  ctx.addModularProp('prop_nuke_truck_details', 5.0, 0, 2.0, { minDensity: 'low', castShadow: false });

  // Suburban streetlamps & shade trees tucked safely near perimeter
  [
    [-12.6, 0, -11.5, Math.PI / 2], [12.6, 0, 11.5, -Math.PI / 2],
    [-12.6, 0, 11.5, Math.PI / 2], [12.6, 0, -11.5, -Math.PI / 2],
  ].forEach(([lx, ly, lz, ry]) => {
    ctx.addModularProp('prop_nuke_lamp', lx, ly, lz, { rotY: ry, minDensity: 'medium', isDetail: true });
  });
  [
    [-29.0, 0, -24.0, 0.3], [29.0, 0, -24.0, 1.8],
    [-29.0, 0, 24.0, 2.6], [29.0, 0, 24.0, 0.9],
    [-30.0, 0, -3.0, 1.1], [30.0, 0, 3.0, 2.2],
  ].forEach(([tx, ty, tz, ry]) => {
    ctx.addModularProp('prop_nuke_tree', tx, ty, tz, { rotY: ry, minDensity: 'medium', castShadow: true });
  });
  // Perimeter privacy fencing
  for (const fx of [-22, -18, 18, 22]) {
    ctx.addModularProp('prop_nuke_fence', fx, 0, -33.2, { minDensity: 'high', isDetail: true });
    ctx.addModularProp('prop_nuke_fence', fx, 0, 33.2, { minDensity: 'high', isDetail: true });
  }

  // Center Jeep / crates
  ctx.addCrate(0, 0, -7, 1.8);
  ctx.addCrate(0, 0, 7, 1.8);
  ctx.addBox(-19, 0, 0, 3.5, 2.1, 6.5, ctx.mats.contRed);
  ctx.addBox(19, 0, 0, 3.5, 2.1, 6.5, ctx.mats.contGreen);

  mergeStaticMapMeshes(ctx);

  ctx.teamSpawns = {
    blue: [[0, 0, 29], [-10, 0, 29], [10, 0, 29], [-20, 0, 28], [20, 0, 28], [0, 0, 22]],
    red: [[0, 0, -29], [-10, 0, -29], [10, 0, -29], [-20, 0, -28], [20, 0, -28], [0, 0, -22]],
  };
  ctx.ffaSpawns = [...ctx.teamSpawns.blue, ...ctx.teamSpawns.red, [-24, 0, 0], [24, 0, 0]];
  ctx.dominationZones = [
    { id: 'A', x: 0, y: 0, z: 22, radius: 5.5 },
    { id: 'B', x: 0.4, y: 0, z: 0, radius: 5.2 },
    { id: 'C', x: 0, y: 0, z: -22, radius: 5.5 },
  ];
  ctx.ctfFlags = { blue: new THREE.Vector3(0, 0, 29), red: new THREE.Vector3(0, 0, -29) };
  ctx.lootSpots = [
    [0, 0, 0], [-14, 0, 0], [14, 0, 0], [0, 4.2, 19], [0, 4.2, -19],
    [-22, 0, 12], [22, 0, 12], [-22, 0, -12], [22, 0, -12],
    [0, 0, 28], [0, 0, -28], [-12, 0, 26], [12, 0, -26],
  ];
  ctx.buildZombieStations({
    mysteryBox: [0, 0, 14],
    packAPunch: [0, 4.2, -19],
    ammoCrate: [0, 0, -14],
    perks: [[-24, 0, 18], [24, 0, 18], [-24, 0, -18], [24, 0, -18]],
  });
  ctx.supplyStations = [
    { id: 'sup_blue', x: -13.5, y: 0, z: 27.0, label: 'Suministros Azul' },
    { id: 'sup_red', x: 13.5, y: 0, z: -27.0, label: 'Suministros Rojo' },
  ];
  ctx.addWaypoints([
    [0, 0, 29], [-16, 0, 28], [16, 0, 28], [0, 0, 19], [-14, 0, 10], [14, 0, 10],
    [-24, 0, 0], [0, 0, 0], [24, 0, 0], [-14, 0, -10], [14, 0, -10],
    [0, 0, -19], [-16, 0, -28], [16, 0, -28], [0, 0, -29],
  ]);
}

function buildShipmentYard(ctx) {
  const S = 48;
  ctx.addGround(S, ctx.mats.concreteFloor);
  ctx.addWallsBorder(S, 5.5, ctx.mats.steel);

  const mats = [ctx.mats.contBlue, ctx.mats.contRed, ctx.mats.contGreen, ctx.mats.contYellow];
  // Outer ring containers (automatically receive prop_ship_container_trim overlay!)
  ctx.addContainer(-14, 0, -15, 9, 3.2, 3.2, mats[0], false, false);
  ctx.addContainer(14, 0, -15, 9, 3.2, 3.2, mats[1], false, false);
  ctx.addContainer(-14, 0, 15, 9, 3.2, 3.2, mats[2], false, false);
  ctx.addContainer(14, 0, 15, 9, 3.2, 3.2, mats[3], false, false);
  ctx.addContainer(-16, 0, 0, 9, 3.2, 3.2, mats[1], true, true);
  ctx.addContainer(16, 0, 0, 9, 3.2, 3.2, mats[0], true, true);

  // Inner angled / walk-through containers
  ctx.addContainer(-6, 0, -5, 7, 3.0, 2.8, mats[3], false, true);
  ctx.addContainer(6, 0, 5, 7, 3.0, 2.8, mats[2], false, true);
  // Central crate cross
  ctx.addCrate(0, 0, 0, 2.1);
  ctx.addCrate(-8, 0, 8, 2.0);
  ctx.addCrate(8, 0, -8, 2.0);
  // Second tier decorative stacked containers
  ctx.addContainer(-14, 3.2, -15, 8.5, 3.0, 3.0, mats[3], false, false);
  ctx.addContainer(14, 3.2, 15, 8.5, 3.0, 3.0, mats[0], false, false);

  // Stage 2 Shipment industrial floodlights, floor lane markings, pallets, barrels & hazard signs
  [
    [-22.2, 0, -22.2, Math.PI / 4], [22.2, 0, -22.2, -Math.PI / 4],
    [-22.2, 0, 22.2, 3 * Math.PI / 4], [22.2, 0, 22.2, -3 * Math.PI / 4],
  ].forEach(([fx, fy, fz, ry]) => {
    ctx.addModularProp('prop_ship_floodlight', fx, fy, fz, { rotY: ry, minDensity: 'low', castShadow: false });
  });
  [
    [-10.5, 0, -18.8, 0.2], [10.5, 0, 18.8, -0.3],
    [-21.2, 0, 8.0, 0.5], [21.2, 0, -8.0, 1.1],
  ].forEach(([px, py, pz, ry]) => {
    ctx.addModularProp('prop_ship_pallet', px, py, pz, { rotY: ry, minDensity: 'medium', isDetail: true });
  });
  // Decorative blue barrels (non-explosive, merged statically for zero extra draw calls)
  [
    [-18.8, 0, -15.0], [18.8, 0, -15.0], [-18.8, 0, 15.0], [18.8, 0, 15.0],
    [-10.0, 0, 0.0], [10.0, 0, 0.0],
  ].forEach(([bx, by, bz]) => {
    const body = new THREE.Mesh(new THREE.CylinderGeometry(0.37, 0.37, 1.16, 12), ctx.mats.barrelBlue);
    body.position.set(bx, by + 0.58, bz);
    body.castShadow = ctx.castShadows;
    body.receiveShadow = ctx.castShadows;
    body.userData.isDetailProp = true;
    ctx.group.add(body);
    const rimTop = new THREE.Mesh(new THREE.CylinderGeometry(0.39, 0.39, 0.08, 12), ctx.mats.steel);
    rimTop.position.set(bx, by + 1.06, bz);
    rimTop.castShadow = ctx.castShadows;
    rimTop.receiveShadow = ctx.castShadows;
    rimTop.userData.isDetailProp = true;
    ctx.group.add(rimTop);
    const rimMid = new THREE.Mesh(new THREE.CylinderGeometry(0.39, 0.39, 0.08, 12), ctx.mats.steel);
    rimMid.position.set(bx, by + 0.58, bz);
    rimMid.castShadow = ctx.castShadows;
    rimMid.receiveShadow = ctx.castShadows;
    rimMid.userData.isDetailProp = true;
    ctx.group.add(rimMid);
  });

  // 6 interactive RED explosive barrels (2 instanced draw calls total, noMerge:true)
  const expCoords = [
    [-2.2, 0, 2.2], [2.2, 0, -2.2], [-20.8, 0, -11.0], [20.8, 0, 11.0],
    [-9.2, 0, -11.6], [9.2, 0, 11.6],
  ];
  const expBodyGeo = new THREE.CylinderGeometry(0.38, 0.38, 1.18, 12);
  const expBodyMat = ctx.perf
    ? new THREE.MeshLambertMaterial({ color: '#ffffff' })
    : new THREE.MeshStandardMaterial({ color: '#ffffff', roughness: 0.38, metalness: 0.45 });
  const expBandGeo = new THREE.CylinderGeometry(0.395, 0.395, 0.22, 12);
  const expBandMat = ctx.mats.hazard;
  const bodyInst = new THREE.InstancedMesh(expBodyGeo, expBodyMat, expCoords.length);
  const bandInst = new THREE.InstancedMesh(expBandGeo, expBandMat, expCoords.length);
  bodyInst.userData.noMerge = true;
  bandInst.userData.noMerge = true;
  bodyInst.castShadow = ctx.castShadows;
  bodyInst.receiveShadow = ctx.castShadows;
  bodyInst.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  bandInst.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  const expDummy = new THREE.Object3D();
  const baseRed = new THREE.Color('#dc2626');
  ctx.explosiveBarrels = [];
  expCoords.forEach(([bx, by, bz], idx) => {
    expDummy.position.set(bx, by + 0.59, bz);
    expDummy.rotation.set(0, 0, 0);
    expDummy.scale.set(1, 1, 1);
    expDummy.updateMatrix();
    bodyInst.setMatrixAt(idx, expDummy.matrix);
    bodyInst.setColorAt(idx, baseRed);
    expDummy.position.set(bx, by + 0.68, bz);
    expDummy.updateMatrix();
    bandInst.setMatrixAt(idx, expDummy.matrix);
    ctx.explosiveBarrels.push({
      id: `ship_barrel_${idx}`,
      index: idx,
      pos: new THREE.Vector3(bx, by, bz),
      radius: 0.42,
      height: 1.24,
      hits: 0,
      maxHits: 3,
      alive: true,
    });
  });
  bodyInst.instanceMatrix.needsUpdate = true;
  if (bodyInst.instanceColor) bodyInst.instanceColor.needsUpdate = true;
  bandInst.instanceMatrix.needsUpdate = true;
  ctx.group.add(bodyInst, bandInst);
  ctx.explosiveBarrelBodyInst = bodyInst;
  ctx.explosiveBarrelBandInst = bandInst;

  [
    [-22.0, 0, -15.0, Math.PI / 2], [22.0, 0, 15.0, -Math.PI / 2],
    [0, 0, -22.6, 0], [0, 0, 22.6, Math.PI],
  ].forEach(([sx, sy, sz, ry]) => {
    ctx.addModularProp('prop_ship_sign', sx, sy, sz, { rotY: ry, minDensity: 'medium', isDetail: true });
  });
  // Painted industrial lane safety markings flush on concrete floor
  ctx.addDetailTrim(0, 0.015, 0, 44, 0.02, 0.35, ctx.mats.hazard, 'low');
  ctx.addDetailTrim(0, 0.015, 0, 0.35, 0.02, 44, ctx.mats.hazard, 'low');
  ctx.addDetailTrim(-16, 0.015, 0, 4.4, 0.02, 0.28, ctx.mats.contYellow, 'medium');
  ctx.addDetailTrim(16, 0.015, 0, 4.4, 0.02, 0.28, ctx.mats.contYellow, 'medium');

  mergeStaticMapMeshes(ctx);

  ctx.teamSpawns = {
    blue: [[-19, 0, 19], [-6, 0, 19], [6, 0, 19], [19, 0, 19], [0, 0, 14]],
    red: [[-19, 0, -19], [-6, 0, -19], [6, 0, -19], [19, 0, -19], [0, 0, -14]],
  };
  ctx.ffaSpawns = [...ctx.teamSpawns.blue, ...ctx.teamSpawns.red, [-19, 0, 0], [19, 0, 0]];
  ctx.dominationZones = [
    { id: 'A', x: -14, y: 0, z: 9, radius: 4.5 },
    { id: 'B', x: 0, y: 0, z: 0, radius: 4.5 },
    { id: 'C', x: 14, y: 0, z: -9, radius: 4.5 },
  ];
  ctx.ctfFlags = { blue: new THREE.Vector3(0, 0, 20), red: new THREE.Vector3(0, 0, -20) };
  ctx.lootSpots = [
    [0, 0, 6], [0, 0, -6], [-10, 0, 0], [10, 0, 0],
    [-19, 0, 10], [19, 0, -10], [-19, 0, -10], [19, 0, 10],
  ];
  ctx.buildZombieStations({
    mysteryBox: [0, 0, -10],
    packAPunch: [0, 0, 10],
    ammoCrate: [-10, 0, 10],
    perks: [[-20, 0, -20], [20, 0, -20], [-20, 0, 20], [20, 0, 20]],
  });
  ctx.supplyStations = [
    { id: 'sup_s', x: -12, y: 0, z: 21, label: 'Suministros Sur' },
    { id: 'sup_n', x: 12, y: 0, z: -21, label: 'Suministros Norte' },
  ];
  ctx.addWaypoints([
    [-18, 0, 18], [0, 0, 18], [18, 0, 18], [-11, 0, 9], [0, 0, 9], [11, 0, 9],
    [-19, 0, 0], [-6, 0, 0], [6, 0, 0], [19, 0, 0],
    [-11, 0, -9], [0, 0, -9], [11, 0, -9], [-18, 0, -18], [0, 0, -18], [18, 0, -18],
  ]);
}

function buildRustFoundry(ctx) {
  const S = 72;
  ctx.addGround(S, ctx.mats.rustFloor);
  ctx.addWallsBorder(S, 5.0, ctx.mats.rustMetal);

  // Iconic central 3-tier tower
  ctx.addBox(0, 0, 0, 12, 0.5, 12, ctx.mats.steel);
  // 4 corner pillars
  const pOff = 5.2;
  ctx.addBox(-pOff, 0, -pOff, 1.3, 12, 1.3, ctx.mats.rustMetal);
  ctx.addBox(pOff, 0, -pOff, 1.3, 12, 1.3, ctx.mats.rustMetal);
  ctx.addBox(-pOff, 0, pOff, 1.3, 12, 1.3, ctx.mats.rustMetal);
  ctx.addBox(pOff, 0, pOff, 1.3, 12, 1.3, ctx.mats.rustMetal);
  // Mid platform (y = 4.2) & top platform (y = 8.4)
  ctx.addBox(0, 4.0, 0, 12, 0.4, 12, ctx.mats.steel);
  ctx.addBox(0, 8.2, 0, 9.5, 0.4, 9.5, ctx.mats.steel);
  // Top sniper cover rails (north rail shortened so NW walkway opens cleanly onto top deck)
  ctx.addBox(2.0, 8.6, -4.4, 4.2, 1.1, 0.4, ctx.mats.rustMetal);
  ctx.addBox(0, 8.6, 4.4, 8, 1.1, 0.4, ctx.mats.rustMetal);
  // Continuous connected ramps up to Level 2 (y=4.4) and Level 3 (y=8.6)
  ctx.addRamp(0, 0, 11.6, 4.2, 11.6, 4.4, 0, 'z', ctx.mats.steel);
  ctx.addBox(-8.1, 4.0, 3.8, 4.4, 0.4, 4.4, ctx.mats.steel);
  ctx.addRamp(-8.1, 0, -2.2, 3.8, 8.4, 8.6, 4.4, 'z', ctx.mats.steel);
  ctx.addBox(-5.2, 8.2, -6.5, 9.8, 0.4, 3.8, ctx.mats.steel);
  // Grounded steel support legs & safety rail trims for elevated landings/walkway
  ctx.addBox(-10.0, 0, 5.7, 0.45, 4.0, 0.45, ctx.mats.steel, { collide: false });
  ctx.addBox(-10.0, 0, 1.9, 0.45, 4.0, 0.45, ctx.mats.steel, { collide: false });
  ctx.addBox(-9.8, 0, -8.1, 0.45, 8.2, 0.45, ctx.mats.steel, { collide: false });
  ctx.addBox(-5.4, 0, -8.1, 0.45, 8.2, 0.45, ctx.mats.steel, { collide: false });
  ctx.addModularProp('prop_dust_railing', -5.2, 8.6, -8.25, { scale: [2.4, 1, 1], minDensity: 'low', isDetail: true });

  // Stage 2 Rust Foundry central tower trusses, guardrails, pipes, tank domes & smokestacks
  for (const ty of [0.5, 4.4, 8.6]) {
    const half = ty > 8 ? 4.7 : 5.2;
    const scX = ty > 8 ? 1.18 : 2.55;
    if (ty < 8) {
      ctx.addModularProp('prop_rust_truss', 0, ty, -half, { scale: [scX, 0.92, 1], minDensity: 'low', castShadow: false });
      ctx.addModularProp('prop_rust_truss', half, ty, 0, { rotY: Math.PI / 2, scale: [scX, 0.92, 1], minDensity: 'low', castShadow: false });
    }
  }
  ctx.addModularProp('prop_dust_railing', 0, 4.4, -5.85, { scale: [2.8, 1, 1], minDensity: 'low', isDetail: true });
  ctx.addModularProp('prop_dust_railing', 5.85, 4.4, 0, { rotY: Math.PI / 2, scale: [2.8, 1, 1], minDensity: 'low', isDetail: true });
  ctx.addModularProp('prop_dust_railing', 4.6, 8.6, 0, { rotY: Math.PI / 2, scale: [2.1, 1, 1], minDensity: 'medium', isDetail: true });
  ctx.addModularProp('prop_rust_truss', 2.0, 9.7, -4.4, { scale: [1.1, 0.65, 1], minDensity: 'medium', isDetail: true });
  ctx.addModularProp('prop_rust_truss', 0, 9.7, 4.4, { scale: [2.1, 0.65, 1], minDensity: 'medium', isDetail: true });
  ctx.addDetailTrim(0, 12.0, 0, 11.4, 0.35, 11.4, ctx.mats.steel, 'medium');

  // Oil tanks & pipelines around perimeter
  ctx.addBox(-22, 0, -18, 9, 4.5, 6, ctx.mats.rustMetal);
  ctx.addBox(22, 0, 18, 9, 4.5, 6, ctx.mats.rustMetal);
  ctx.addBox(-22, 0, 18, 7, 3.8, 7, ctx.mats.contYellow);
  ctx.addBox(22, 0, -18, 7, 3.8, 7, ctx.mats.contRed);
  ctx.addBox(0, 0, -24, 14, 1.8, 2.2, ctx.mats.steel);
  ctx.addBox(0, 0, 24, 14, 1.8, 2.2, ctx.mats.steel);
  ctx.addCrate(-14, 0, 0, 2.4);
  ctx.addCrate(14, 0, 0, 2.4);
  ctx.addCrate(0, 0, -14, 2.2);
  ctx.addCrate(7.5, 0, 14, 2.2);

  // Tank domes, overhead/perimeter flanged pipes with valves & outer smokestacks
  ctx.addModularProp('prop_rust_tank_cap', -22, 4.5, -18, { minDensity: 'low', castShadow: false });
  ctx.addModularProp('prop_rust_tank_cap', 22, 4.5, 18, { rotY: Math.PI, minDensity: 'low', castShadow: false });
  ctx.addModularProp('prop_rust_tank_cap', -22, 3.8, 18, { scale: 0.9, minDensity: 'medium', castShadow: false });
  ctx.addModularProp('prop_rust_tank_cap', 22, 3.8, -18, { scale: 0.9, minDensity: 'medium', castShadow: false });
  for (const pz of [-24, 24]) {
    for (const px of [-4.5, 0, 4.5]) {
      ctx.addModularProp('prop_rust_pipe', px, 1.8, pz, { minDensity: 'low', isDetail: true });
    }
  }
  [
    [-33.5, 0, -32.0, 1.0], [33.5, 0, -32.0, 1.15],
    [-33.5, 0, 32.0, 0.95], [33.5, 0, 32.0, 1.08],
  ].forEach(([sx, sy, sz, sc]) => {
    ctx.addModularProp('prop_rust_smokestack', sx, sy, sz, { scale: [1, sc, 1], minDensity: 'low', castShadow: true });
  });
  [
    [-16.2, 0, -2.0], [16.2, 0, 2.0], [-25.5, 0, 14.0], [25.5, 0, -14.0],
    [-29.5, 0, -16.5], [29.5, 0, 16.5],
  ].forEach(([bx, by, bz]) => {
    ctx.addModularProp('prop_dust_barrel', bx, by, bz, { minDensity: 'medium', castShadow: true });
  });
  ctx.addDetailTrim(0, 0.02, 0, 26, 0.02, 26, ctx.mats.hazard, 'high');

  mergeStaticMapMeshes(ctx);
  buildDustAmbientParticles(ctx, '#e2a773');

  ctx.teamSpawns = {
    blue: [[0, 0, 30], [-14, 0, 30], [14, 0, 30], [-28, 0, 26], [28, 0, 26]],
    red: [[0, 0, -30], [-14, 0, -30], [14, 0, -30], [-28, 0, -26], [28, 0, -26]],
  };
  ctx.ffaSpawns = [...ctx.teamSpawns.blue, ...ctx.teamSpawns.red, [-28, 0, 0], [28, 0, 0]];
  ctx.dominationZones = [
    { id: 'A', x: -24, y: 0, z: 0, radius: 5.5 },
    { id: 'B', x: 0, y: 4.4, z: 0, radius: 5.2 },
    { id: 'C', x: 24, y: 0, z: 0, radius: 5.5 },
  ];
  ctx.ctfFlags = { blue: new THREE.Vector3(0, 0, 31), red: new THREE.Vector3(0, 0, -31) };
  ctx.lootSpots = [
    [0, 8.6, 0], [0, 4.4, 0], [-24, 0, 0], [24, 0, 0],
    [-16, 0, 24], [16, 0, 24], [-16, 0, -24], [16, 0, -24],
    [-30, 0, 12], [30, 0, -12],
  ];
  ctx.buildZombieStations({
    mysteryBox: [0, 0, 20],
    packAPunch: [0, 8.6, 0],
    ammoCrate: [0, 0, -20],
    perks: [[-30, 0, 24], [30, 0, 24], [-30, 0, -24], [30, 0, -24]],
  });
  ctx.supplyStations = [
    { id: 'sup_s', x: 12, y: 0, z: 21, label: 'Suministros Sur' },
    { id: 'sup_n', x: -12, y: 0, z: -21, label: 'Suministros Norte' },
  ];
  ctx.addWaypoints([
    [0, 0, 30], [-16, 0, 28], [16, 0, 28], [-24, 0, 8], [24, 0, 8],
    [0, 0, 18], [0, 4.4, 0], [0, 0, -18], [-24, 0, -8], [24, 0, -8],
    [-16, 0, -28], [0, 0, -30], [16, 0, -28],
  ]);
}

function buildMirageKasbah(ctx) {
  const S = 92;
  ctx.addGround(S, ctx.mats.sandFloor);
  ctx.addWallsBorder(S, 8.5, ctx.mats.whiteWall);

  // Mid courtyard house: passable ground floor archway + open E-W 2nd floor sniper nest + roof
  ctx.addBox(-5.5, 0, 0, 5.0, 2.85, 6.0, ctx.mats.terracotta);
  ctx.addBox(5.5, 0, 0, 5.0, 2.85, 6.0, ctx.mats.terracotta);
  ctx.addBox(0, 2.85, 0, 16.4, 0.35, 6.4, ctx.mats.sandDark);
  ctx.addBox(-5.5, 3.2, -2.6, 5.0, 3.2, 0.8, ctx.mats.whiteWall);
  ctx.addBox(5.5, 3.2, -2.6, 5.0, 3.2, 0.8, ctx.mats.whiteWall);
  ctx.addBox(-5.5, 3.2, 2.6, 5.0, 3.2, 0.8, ctx.mats.whiteWall);
  ctx.addBox(5.5, 3.2, 2.6, 5.0, 3.2, 0.8, ctx.mats.whiteWall);
  ctx.addBox(0, 3.2, -2.6, 6.0, 1.0, 0.6, ctx.mats.sandDark);
  ctx.addBox(0, 3.2, 2.6, 6.0, 1.0, 0.6, ctx.mats.sandDark);
  ctx.addBox(0, 6.4, 0, 16.6, 0.4, 6.8, ctx.mats.roofDark);
  ctx.addRamp(-11.5, 0, 0, 7.5, 4.4, 0, 3.2, 'x', ctx.mats.sandDark);
  ctx.addRamp(11.5, 0, 0, 7.5, 4.4, 3.2, 0, 'x', ctx.mats.sandDark);

  // A Palace (+X, -Z) with open pavilion roof & unobstructed ramps
  ctx.addBox(26, 0, -20, 18, 2.4, 14, ctx.mats.whiteWall);
  ctx.addRamp(14, 0, -20, 7, 5, 0, 2.4, 'x', ctx.mats.sand);
  ctx.addRamp(26, 0, -9, 6, 8, 2.4, 0, 'z', ctx.mats.sand);
  ctx.addBox(18.0, 2.4, -26.0, 0.7, 3.8, 0.7, ctx.mats.terracotta, { collide: false });
  ctx.addBox(34.0, 2.4, -26.0, 0.7, 3.8, 0.7, ctx.mats.terracotta, { collide: false });
  ctx.addBox(18.0, 2.4, -14.0, 0.7, 3.8, 0.7, ctx.mats.terracotta, { collide: false });
  ctx.addBox(34.0, 2.4, -14.0, 0.7, 3.8, 0.7, ctx.mats.terracotta, { collide: false });
  ctx.addBox(26, 6.2, -20, 17.6, 0.4, 13.6, ctx.mats.roofDark);
  ctx.addCrate(28, 2.4, -22, 2.2);
  ctx.addCrate(22, 2.4, -18, 2.0);

  // B Apartments (-X, -Z) with open ramp doorway into upper room & roof
  ctx.addBox(-28, 0, -18, 16, 2.2, 16, ctx.mats.whiteWall);
  ctx.addRamp(-28, 0, -6, 6, 8, 2.2, 0, 'z', ctx.mats.sand);
  ctx.addBox(-28, 2.2, -25, 14, 3.4, 2, ctx.mats.terracotta);
  ctx.addBox(-35.2, 2.2, -18, 1.6, 3.4, 14, ctx.mats.whiteWall);
  ctx.addBox(-33.4, 2.2, -10.8, 5.2, 3.4, 1.6, ctx.mats.whiteWall);
  ctx.addBox(-22.6, 2.2, -10.8, 5.2, 3.4, 1.6, ctx.mats.whiteWall);
  ctx.addBox(-28, 5.6, -18, 16.4, 0.4, 16.4, ctx.mats.roofDark);
  ctx.addCrate(-28, 2.2, -16, 2.2);

  // Market stalls & connector walls
  ctx.addBox(-16, 0, 18, 12, 4.2, 2.4, ctx.mats.terracotta);
  ctx.addBox(16, 0, 18, 12, 4.2, 2.4, ctx.mats.terracotta);
  ctx.addCrate(-20, 0, 6, 2.2);
  ctx.addCrate(20, 0, 6, 2.2);
  ctx.addCrate(0, 0, 18, 2.2);
  ctx.addCrate(0, 0, -18, 2.2);
  ctx.addCrate(34, 0, 10, 2.4);
  ctx.addCrate(-34, 0, 10, 2.4);

  // Stage 2/4 Mirage Kasbah Mediterranean arches, balconies (clear of ramps!), grounded canopies, market stalls & lanterns
  ctx.addModularProp('prop_mirage_arch', 0, 0, -10.5, { minDensity: 'low', castShadow: true });
  ctx.addModularProp('prop_mirage_arch', 0, 0, 10.5, { minDensity: 'low', castShadow: true });
  ctx.addModularProp('prop_mirage_arch', -16, 0, 28, { rotY: Math.PI / 2, minDensity: 'medium', castShadow: true });
  ctx.addModularProp('prop_mirage_arch', 16, 0, 28, { rotY: Math.PI / 2, minDensity: 'medium', castShadow: true });
  ctx.addModularProp('prop_mirage_balcony', 20.2, 2.4, -13.0, { minDensity: 'low', isDetail: true });
  ctx.addModularProp('prop_mirage_balcony', -28, 3.8, -24.0, { rotY: 0, minDensity: 'low', isDetail: true });
  ctx.addModularProp('prop_mirage_balcony', 0, 3.2, 3.05, { minDensity: 'medium', isDetail: true });
  // Grounded market canopies (posts anchored flush on y=0 / platform y=2.4)
  ctx.addModularProp('prop_mirage_canopy', -16, 0, 21.2, { minDensity: 'low', castShadow: true });
  ctx.addModularProp('prop_mirage_canopy', 16, 0, 21.2, { minDensity: 'low', castShadow: true });
  ctx.addModularProp('prop_mirage_canopy', 26, 2.4, -20.0, { scale: [1, 0.85, 1], minDensity: 'medium', castShadow: false });
  ctx.addModularProp('prop_mirage_canopy', -28, 0, 22.0, { rotY: Math.PI / 2, minDensity: 'medium', castShadow: false });
  // Market stalls & wrought-iron lanterns
  [
    [-16, 0, 20.6, 0], [16, 0, 20.6, 0], [-22, 0, 18, Math.PI / 2], [22, 0, 18, -Math.PI / 2],
  ].forEach(([sx, sy, sz, ry]) => {
    ctx.addModularProp('prop_mirage_stall', sx, sy, sz, { rotY: ry, minDensity: 'medium', isDetail: true });
  });
  [
    [-9, 0, 14], [9, 0, 14], [-9, 0, -14], [9, 0, -14],
    [-38, 0, 24], [38, 0, 24], [-38, 0, -24], [38, 0, -24],
  ].forEach(([lx, ly, lz]) => {
    ctx.addModularProp('prop_mirage_lantern', lx, ly, lz, { minDensity: 'low', isDetail: true });
  });
  ctx.addModularProp('prop_dust_window', -4.5, 4.0, 3.05, { minDensity: 'medium', isDetail: true });
  ctx.addModularProp('prop_dust_window', 4.5, 4.0, 3.05, { minDensity: 'medium', isDetail: true });
  ctx.addModularProp('prop_dust_railing', 26, 2.4, -26.8, { scale: [4.2, 1, 1], minDensity: 'medium', isDetail: true });
  ctx.addModularProp('prop_dust_rubble', -40, 0, 6, { rotY: 0.7, minDensity: 'high', isDetail: true });
  ctx.addModularProp('prop_dust_rubble', 40, 0, -8, { rotY: 1.9, minDensity: 'high', isDetail: true });

  mergeStaticMapMeshes(ctx);
  buildDustAmbientParticles(ctx, '#efe0c4');

  ctx.teamSpawns = {
    blue: [[0, 0, 36], [-14, 0, 36], [14, 0, 36], [-28, 0, 34], [28, 0, 34]],
    red: [[0, 0, -36], [-14, 0, -36], [14, 0, -36], [-28, 0, -34], [28, 0, -34]],
  };
  ctx.ffaSpawns = [...ctx.teamSpawns.blue, ...ctx.teamSpawns.red, [-36, 0, 0], [36, 0, 0]];
  ctx.dominationZones = [
    { id: 'A', x: 26, y: 2.4, z: -20, radius: 5.8 },
    { id: 'B', x: 0, y: 0, z: 10, radius: 5.5 },
    { id: 'C', x: -28, y: 2.2, z: -18, radius: 5.8 },
  ];
  ctx.ctfFlags = { blue: new THREE.Vector3(0, 0, 37), red: new THREE.Vector3(0, 0, -37) };
  ctx.lootSpots = [
    [0, 3.2, 0], [26, 2.4, -20], [-28, 2.2, -18], [0, 0, 14], [0, 0, -14],
    [-22, 0, 24], [22, 0, 24], [-36, 0, 0], [36, 0, 0], [18, 0, -32], [-18, 0, -32],
  ];
  ctx.buildZombieStations({
    mysteryBox: [0, 0, 22],
    packAPunch: [26, 2.4, -24],
    ammoCrate: [0, 0, -24],
    perks: [[36, 0, 24], [-36, 0, 24], [-28, 2.2, -22], [18, 0, 4]],
  });
  ctx.supplyStations = [
    { id: 'sup_mid', x: 0, y: 0, z: 26, label: 'Suministros Mid' },
    { id: 'sup_a', x: 36, y: 0, z: -6, label: 'Suministros A' },
    { id: 'sup_b', x: -36, y: 0, z: -6, label: 'Suministros B' },
  ];
  ctx.addWaypoints([
    [0, 0, 34], [-18, 0, 34], [18, 0, 34], [-28, 0, 14], [0, 0, 14], [28, 0, 14],
    [-34, 0, 0], [-16, 0, 0], [0, 3.2, 0], [16, 0, 0], [34, 0, 0],
    [-28, 2.2, -18], [0, 0, -16], [26, 2.4, -20], [-16, 0, -34], [0, 0, -34], [16, 0, -34],
  ]);
}

function buildBlackoutIsland(ctx) {
  const S = 176;
  ctx.addGround(S, ctx.mats.grass);
  // Cross road network
  ctx.addBox(0, 0.02, 0, 12, 0.05, S, ctx.mats.asphalt, { collide: false });
  ctx.addBox(0, 0.02, 0, S, 0.05, 12, ctx.mats.asphalt, { collide: false });
  ctx.addWallsBorder(S, 6.0, ctx.mats.concrete);

  // Central Military Compound
  ctx.addBox(-14, 0, -14, 22, 4.5, 2.0, ctx.mats.concrete);
  ctx.addBox(14, 0, 14, 22, 4.5, 2.0, ctx.mats.concrete);
  ctx.addBox(0, 0, 0, 16, 0.5, 16, ctx.mats.concrete);
  ctx.addBox(0, 0, 0, 10, 4.2, 10, ctx.mats.steel);
  ctx.addRamp(-11, 0, 0, 12, 4.5, 0, 4.2, 'x', ctx.mats.concrete);
  ctx.addCrate(3.2, 4.2, -3.2, 2.0);
  // Central compound architectural trim & perimeter safety railings
  ctx.addModularProp('prop_dust_railing', 0, 4.2, -4.85, { scale: [2.4, 1, 1], minDensity: 'low', isDetail: true });
  ctx.addModularProp('prop_dust_railing', 0, 4.2, 4.85, { scale: [2.4, 1, 1], minDensity: 'low', isDetail: true });
  ctx.addModularProp('prop_dust_railing', 4.85, 4.2, 0, { rotY: Math.PI / 2, scale: [2.4, 1, 1], minDensity: 'low', isDetail: true });
  ctx.addDetailTrim(-14, 4.5, -14, 22.4, 0.25, 2.4, ctx.mats.hazard, 'medium');
  ctx.addDetailTrim(14, 4.5, 14, 22.4, 0.25, 2.4, ctx.mats.hazard, 'medium');
  ctx.addModularProp('prop_ship_floodlight', -12, 0, 12, { rotY: Math.PI / 4, minDensity: 'low', castShadow: false });
  ctx.addModularProp('prop_ship_floodlight', 12, 0, -12, { rotY: -3 * Math.PI / 4, minDensity: 'low', castShadow: false });

  // 4 Quadrant POIs (Hangars, Radar Hill, Village, Bunker)
  // NW Hangar (+ steel arch trusses & lights)
  ctx.addContainer(-46, 0, -46, 24, 6.0, 14, ctx.mats.contBlue, false, true);
  ctx.addCrate(-46, 0, -32, 2.4);
  for (const hx of [-54, -46, -38]) {
    ctx.addModularProp('prop_bo_hangar_truss', hx, 0, -46, { rotY: Math.PI / 2, minDensity: 'low', castShadow: false });
  }
  ctx.addModularProp('prop_ship_sign', -34.5, 0, -39, { rotY: Math.PI / 2, minDensity: 'medium', isDetail: true });
  // NE Radar Hill (+ pedestal & rotating radar dish!)
  ctx.addBox(46, 0, -46, 24, 3.2, 24, ctx.mats.sandDark);
  ctx.addRamp(30, 0, -46, 10, 6, 0, 3.2, 'x', ctx.mats.sand);
  ctx.addBox(46, 3.2, -46, 4, 9, 4, ctx.mats.steel);
  ctx.addModularProp('prop_bo_radar_base', 46, 12.2, -46, { minDensity: 'low', castShadow: false });
  const radarDish = ctx.addModularProp('prop_bo_radar_dish', 46, 14.95, -46, {
    minDensity: 'low', castShadow: false, noMerge: true,
  });
  if (radarDish) {
    ctx.animatedObjects.push({ obj: radarDish, spinY: 0.65, id: 'radar_dish' });
  } else {
    const fb = new THREE.Group();
    fb.position.set(46, 14.95, -46);
    fb.userData.noMerge = true;
    const dishMesh = new THREE.Mesh(new THREE.BoxGeometry(7.2, 1.5, 0.45), ctx.mats.steel);
    dishMesh.position.y = 2.4;
    fb.add(dishMesh);
    ctx.group.add(fb);
    ctx.animatedObjects.push({ obj: fb, spinY: 0.65, id: 'radar_dish' });
  }
  // SW Fuel Depot (+ cylindrical fuel tanks & drums)
  ctx.addContainer(-48, 0, 46, 16, 4.0, 5.0, ctx.mats.contRed, false, false);
  ctx.addContainer(-48, 0, 34, 16, 4.0, 5.0, ctx.mats.contYellow, false, false);
  ctx.addContainer(-34, 0, 42, 14, 4.0, 5.0, ctx.mats.contGreen, true, true);
  ctx.addModularProp('prop_bo_fuel_tank', -48, 4.0, 46, { scale: [1.5, 0.85, 0.95], minDensity: 'low', castShadow: false });
  ctx.addModularProp('prop_bo_fuel_tank', -48, 4.0, 34, { scale: [1.5, 0.85, 0.95], minDensity: 'medium', castShadow: false });
  ctx.addModularProp('prop_dust_barrel', -39, 0, 40, { minDensity: 'low', castShadow: true });
  ctx.addModularProp('prop_dust_barrel', -39, 0, 42, { minDensity: 'low', castShadow: true });
  // SE Bunker / Houses (+ windows, doors & pitched trim)
  ctx.addBox(46, 0, 44, 18, 4.5, 14, ctx.mats.houseB);
  ctx.addBox(28, 0, 48, 10, 3.4, 8, ctx.mats.houseA);
  ctx.addDetailTrim(46, 4.5, 44, 18.8, 0.45, 14.8, ctx.mats.roofDark, 'low');
  ctx.addDetailTrim(28, 3.4, 48, 10.6, 0.4, 8.6, ctx.mats.roofDark, 'low');
  ctx.addModularProp('prop_nuke_window', 42, 1.8, 36.92, { rotY: Math.PI, minDensity: 'low', isDetail: true });
  ctx.addModularProp('prop_nuke_window', 50, 1.8, 36.92, { rotY: Math.PI, minDensity: 'low', isDetail: true });
  ctx.addModularProp('prop_nuke_doorframe', 46, 0, 51.08, { minDensity: 'medium', isDetail: true });
  ctx.addModularProp('prop_nuke_window', 28, 1.4, 43.92, { rotY: Math.PI, minDensity: 'medium', isDetail: true });

  // 4 Watchtowers around mid perimeter (+ detailed roof canopies & 3-sided safety rails open on +X ramp side)
  const towers = [[-32, -16], [32, -16], [-32, 16], [32, 16]];
  for (const [tx, tz] of towers) {
    ctx.addBox(tx, 0, tz, 5, 5.0, 5, ctx.mats.steel);
    ctx.addRamp(tx + 5.5, 0, tz, 6.5, 3.0, 5.0, 0, 'x', ctx.mats.steel);
    ctx.addModularProp('prop_bo_watchtower_top', tx, 5.0, tz, { minDensity: 'low', castShadow: false });
  }

  // Natural cover crates / boulders across field
  [
    [-18, 0, 48], [18, 0, -48], [-58, 0, 0], [58, 0, 0],
    [0, 0, -56], [0, 0, 56], [-64, 0, -24], [64, 0, 24],
    [-24, 0, -64], [24, 0, 64], [-64, 0, 24], [64, 0, -24],
  ].forEach(([cx, cy, cz]) => ctx.addCrate(cx, cy, cz, 2.8));

  ctx.teamSpawns = {
    blue: [[0, 0, 68], [-22, 0, 66], [22, 0, 66], [-48, 0, 60], [48, 0, 60]],
    red: [[0, 0, -68], [-22, 0, -66], [22, 0, -66], [-48, 0, -60], [48, 0, -60]],
  };
  ctx.ffaSpawns = [
    ...ctx.teamSpawns.blue, ...ctx.teamSpawns.red,
    [-68, 0, 0], [68, 0, 0], [-62, 0, -32], [62, 0, 32], [-62, 0, 32], [62, 0, -32],
    [-28, 0, -28], [28, 0, 28], [-28, 0, 28], [28, 0, -28],
    [0, 0, 28], [0, 0, -28], [-46, 0, -46], [40, 3.2, -46],
  ];
  ctx.dominationZones = [
    { id: 'A', x: -46, y: 0, z: -46, radius: 7.5 },
    { id: 'B', x: 0, y: 4.2, z: 0, radius: 7.0 },
    { id: 'C', x: 46, y: 0, z: 44, radius: 7.5 },
  ];
  ctx.ctfFlags = { blue: new THREE.Vector3(0, 0, 66), red: new THREE.Vector3(0, 0, -66) };
  ctx.lootSpots = [
    [0, 4.2, 0], [-46, 0, -46], [40, 3.2, -46], [-48, 0, 40], [46, 0, 56],
    [-32, 5.0, -16], [32, 5.0, -16], [-32, 5.0, 16], [32, 5.0, 16],
    [0, 0, 24], [0, 0, -24], [-24, 0, 0], [24, 0, 0],
    [-64, 0, -18], [64, 0, 18], [-64, 0, 18], [64, 0, -18],
    [0, 0, 52], [0, 0, -52], [-18, 0, 52], [18, 0, -52],
    [-58, 0, -58], [58, 0, -58], [-58, 0, 58], [58, 0, 58],
  ];
  ctx.buildZombieStations({
    mysteryBox: [0, 0, 20],
    packAPunch: [0, 4.2, 0],
    ammoCrate: [0, 0, -20],
    perks: [[-36, 0, 26], [36, 0, 26], [-36, 0, -26], [36, 0, -26]],
  });
  ctx.supplyStations = [
    { id: 'sup_c', x: 14, y: 0, z: 20, label: 'Suministros Centro' },
    { id: 'sup_nw', x: -36, y: 0, z: -32, label: 'Suministros Hangar' },
    { id: 'sup_ne', x: 36, y: 0, z: -28, label: 'Suministros Radar' },
    { id: 'sup_se', x: 32, y: 0, z: 36, label: 'Suministros Búnker' },
  ];
  ctx.addWaypoints([
    [0, 0, 62], [-28, 0, 56], [28, 0, 56], [-48, 0, 26], [0, 0, 28], [48, 0, 26],
    [-62, 0, 0], [-22, 0, 0], [0, 4.2, 0], [22, 0, 0], [62, 0, 0],
    [-46, 0, -26], [0, 0, -28], [46, 0, -26], [-28, 0, -56], [0, 0, -62], [28, 0, -56],
    [-46, 0, -46], [40, 3.2, -46], [-48, 0, 42], [46, 0, 56],
  ]);

  mergeStaticMapMeshes(ctx);
  addBlackoutNatureInstances(ctx);
}

function addBlackoutNatureInstances(ctx) {
  if (typeof document === 'undefined') return;
  const rank = { low: 0, medium: 1, high: 2 };
  const dRank = rank[ctx.propDensity] ?? 1;
  const maxTrees = dRank === 0 ? 18 : dRank === 1 ? 36 : 58;
  const maxRocks = dRank === 0 ? 12 : dRank === 1 ? 24 : 38;

  const isClearSpot = (x, z, pad = 4.2) => {
    if (Math.abs(x) < 11.5 || Math.abs(z) < 11.5) return false; // Cross asphalt roads
    if (Math.abs(x) > 81 || Math.abs(z) > 81) return false;
    for (const c of ctx.colliders) {
      if (x >= c.minX - pad && x <= c.maxX + pad && z >= c.minZ - pad && z <= c.maxZ + pad) return false;
    }
    for (const r of ctx.ramps) {
      if (x >= r.minX - pad && x <= r.maxX + pad && z >= r.minZ - pad && z <= r.maxZ + pad) return false;
    }
    for (const sp of ctx.ffaSpawns) {
      if (Math.hypot(x - sp[0], z - sp[2]) < 5.5) return false;
    }
    for (const wp of ctx.waypoints) {
      if (Math.hypot(x - wp.x, z - wp.z) < 5.0) return false;
    }
    for (const ls of ctx.lootSpots) {
      if (Math.hypot(x - ls[0], z - ls[2]) < 4.5) return false;
    }
    for (const dz of ctx.dominationZones) {
      if (Math.hypot(x - dz.x, z - dz.z) < dz.radius + 3.0) return false;
    }
    return true;
  };

  const rand = (n) => {
    const x = Math.sin(n * 12.9898 + 78.233) * 43758.5453;
    return x - Math.floor(x);
  };
  const dummy = new THREE.Object3D();

  // Instanced pine trees (2 draw calls total for entire island forest!)
  if (assetManager.has('prop_bo_pine_tree')) {
    const proto = assetManager.cloneModel('prop_bo_pine_tree');
    let trunkGeo = null, folGeo = null;
    proto.traverse((o) => {
      if (!o.isMesh) return;
      if (o.name.includes('trunk')) trunkGeo = o.geometry;
      if (o.name.includes('foliage')) folGeo = o.geometry;
    });
    const pts = [];
    for (let i = 0; i < 420 && pts.length < maxTrees; i++) {
      const tx = (rand(i * 3.1 + 1) * 2 - 1) * 79;
      const tz = (rand(i * 5.7 + 2) * 2 - 1) * 79;
      if (isClearSpot(tx, tz, 4.4)) {
        const s = 0.85 + rand(i * 9.3 + 4) * 0.55;
        pts.push([tx, tz, s, rand(i * 7.1 + 3) * Math.PI * 2]);
      }
    }
    if (trunkGeo && folGeo && pts.length > 0) {
      const trunkInst = new THREE.InstancedMesh(trunkGeo, ctx.mats.woodDoor, pts.length);
      const folInst = new THREE.InstancedMesh(folGeo, ctx.mats.foliage, pts.length);
      trunkInst.castShadow = false;
      trunkInst.receiveShadow = ctx.castShadows;
      folInst.castShadow = ctx.castShadows;
      folInst.receiveShadow = ctx.castShadows;
      for (let i = 0; i < pts.length; i++) {
        dummy.position.set(pts[i][0], 0, pts[i][1]);
        dummy.rotation.set(0, pts[i][3], 0);
        dummy.scale.setScalar(pts[i][2]);
        dummy.updateMatrix();
        trunkInst.setMatrixAt(i, dummy.matrix);
        folInst.setMatrixAt(i, dummy.matrix);
      }
      trunkInst.instanceMatrix.needsUpdate = true;
      folInst.instanceMatrix.needsUpdate = true;
      ctx.group.add(trunkInst, folInst);
    }
  }

  // Instanced boulder clusters (1 draw call total!)
  if (assetManager.has('prop_bo_rock')) {
    const proto = assetManager.cloneModel('prop_bo_rock');
    let rockGeo = null;
    proto.traverse((o) => {
      if (o.isMesh && !rockGeo) rockGeo = o.geometry;
    });
    const pts = [];
    for (let i = 0; i < 360 && pts.length < maxRocks; i++) {
      const rx = (rand(i * 4.3 + 501) * 2 - 1) * 78;
      const rz = (rand(i * 6.9 + 502) * 2 - 1) * 78;
      if (isClearSpot(rx, rz, 3.6)) {
        pts.push([rx, rz, 0.72 + rand(i * 8.1 + 503) * 0.65, rand(i * 2.7 + 504) * Math.PI * 2]);
      }
    }
    if (rockGeo && pts.length > 0) {
      const rockInst = new THREE.InstancedMesh(rockGeo, ctx.mats.concrete, pts.length);
      rockInst.castShadow = false;
      rockInst.receiveShadow = ctx.castShadows;
      for (let i = 0; i < pts.length; i++) {
        dummy.position.set(pts[i][0], 0, pts[i][1]);
        dummy.rotation.set(0, pts[i][3], 0);
        dummy.scale.setScalar(pts[i][2]);
        dummy.updateMatrix();
        rockInst.setMatrixAt(i, dummy.matrix);
      }
      rockInst.instanceMatrix.needsUpdate = true;
      ctx.group.add(rockInst);
    }
  }
}

function mergeStaticMapMeshes(ctx) {
  ctx.group.updateMatrixWorld(true);
  const matIds = new Map();
  let nextMatId = 0;
  const getMatId = (mat) => {
    if (!matIds.has(mat)) matIds.set(mat, nextMatId++);
    return matIds.get(mat);
  };

  const hasNoMergeAncestor = (obj) => {
    let cur = obj;
    while (cur) {
      if (cur.userData?.noMerge) return true;
      cur = cur.parent;
    }
    return false;
  };

  const veryCompactMap = (ctx.mapDef.size || 96) <= 52;
  const compactMap = (ctx.mapDef.size || 96) <= 72;
  const unifyCompactLow = veryCompactMap && ctx.propDensity === 'low';
  const buckets = new Map();
  const toRemove = [];
  ctx.group.traverse((o) => {
    if (!o.isMesh || !o.geometry || o.isPoints || o.isInstancedMesh) return;
    if (hasNoMergeAncestor(o)) return;
    if (o.material?.transparent && (o.material.opacity ?? 1) < 0.99) return;
    const mat = o.material;
    const isDetail = Boolean(o.userData?.isDetailProp) && !unifyCompactLow;
    const wp = new THREE.Vector3();
    wp.setFromMatrixPosition(o.matrixWorld);
    const key = isDetail
      ? veryCompactMap
        ? `D|${getMatId(mat)}|0`
        : compactMap
          ? `D|${getMatId(mat)}|${wp.z >= 0 ? 1 : 0}`
          : `D|${getMatId(mat)}|${wp.x >= 0 ? 1 : 0}_${wp.z >= 0 ? 1 : 0}`
      : `S|${getMatId(mat)}|${o.castShadow ? 1 : 0}`;

    let bucket = buckets.get(key);
    if (!bucket) {
      bucket = { mat, castShadow: Boolean(o.castShadow && !isDetail), receiveShadow: ctx.castShadows, isDetail, geos: [] };
      buckets.set(key, bucket);
    }

    const g = o.geometry.index ? o.geometry.toNonIndexed() : o.geometry.clone();
    g.applyMatrix4(o.matrixWorld);
    if (!g.attributes.normal) g.computeVertexNormals();
    if (!g.attributes.uv) {
      const count = g.attributes.position.count;
      g.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(count * 2), 2));
    }
    for (const attr of Object.keys(g.attributes)) {
      if (attr !== 'position' && attr !== 'normal' && attr !== 'uv') {
        g.deleteAttribute(attr);
      }
    }
    bucket.geos.push(g);
    toRemove.push(o);
  });

  // Remove unmerged meshes & empty prop wrapper groups safely (preserve noMerge animated props!)
  for (const m of toRemove) {
    if (m.parent) m.parent.remove(m);
    if (!m.geometry?.userData?.sharedAsset) m.geometry.dispose();
  }
  const keptProps = [];
  for (const prop of ctx.props) {
    if (prop.userData?.noMerge || prop.children.length > 0) {
      keptProps.push(prop);
    } else if (prop.parent) {
      prop.parent.remove(prop);
    }
  }
  ctx.props = keptProps;

  const newDetailProps = [];
  for (const bucket of buckets.values()) {
    if (!bucket.geos.length) continue;
    const merged = mergeGeometries(bucket.geos, false);
    for (const g of bucket.geos) g.dispose();
    if (!merged) continue;
    const mesh = new THREE.Mesh(merged, bucket.mat);
    mesh.castShadow = bucket.castShadow;
    mesh.receiveShadow = bucket.receiveShadow;
    if (bucket.isDetail) {
      merged.computeBoundingBox();
      const center = new THREE.Vector3();
      merged.boundingBox.getCenter(center);
      merged.translate(-center.x, -center.y, -center.z);
      mesh.position.copy(center);
      mesh.userData.isDetailProp = true;
      newDetailProps.push(mesh);
    }
    ctx.group.add(mesh);
  }
  ctx.detailProps = newDetailProps;
}

function buildDustAmbientParticles(ctx, colorHex = '#f4e2bc') {
  if (!ctx.particlesEnabled || typeof document === 'undefined') return;
  const count = ctx.propDensity === 'low' ? 70 : ctx.propDensity === 'high' ? 160 : 110;
  const positions = new Float32Array(count * 3);
  const phases = new Float32Array(count);
  const speeds = new Float32Array(count);
  const half = (ctx.mapDef.size || 96) * 0.48;
  const rand = (n) => {
    const x = Math.sin(n * 127.1 + 311.7) * 43758.5453123;
    return x - Math.floor(x);
  };
  for (let i = 0; i < count; i++) {
    positions[i * 3] = (rand(i * 3 + 1) * 2 - 1) * half;
    positions[i * 3 + 1] = 0.6 + rand(i * 3 + 2) * 8.5;
    positions[i * 3 + 2] = (rand(i * 3 + 3) * 2 - 1) * half;
    phases[i] = rand(i * 7 + 5) * Math.PI * 2;
    speeds[i] = 0.45 + rand(i * 11 + 9) * 0.9;
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  geo.setAttribute('aPhase', new THREE.BufferAttribute(phases, 1));
  geo.setAttribute('aSpeed', new THREE.BufferAttribute(speeds, 1));

  const mat = new THREE.ShaderMaterial({
    uniforms: {
      uTime: { value: 0 },
      uColor: { value: new THREE.Color(colorHex) },
      uSpan: { value: half * 2 },
    },
    vertexShader: `
      attribute float aPhase;
      attribute float aSpeed;
      uniform float uTime;
      uniform float uSpan;
      varying float vAlpha;
      void main() {
        vec3 p = position;
        float halfSpan = uSpan * 0.5;
        p.x = mod(p.x + uTime * aSpeed * 1.15 + halfSpan, uSpan) - halfSpan;
        p.y += sin(uTime * 0.55 + aPhase) * 0.42;
        p.z = mod(p.z + sin(uTime * 0.25 + aPhase) * 1.8 + halfSpan, uSpan) - halfSpan;
        vec4 mv = modelViewMatrix * vec4(p, 1.0);
        gl_PointSize = clamp(24.0 / max(1.5, -mv.z), 1.6, 5.2);
        vAlpha = smoothstep(56.0, 12.0, -mv.z) * (0.28 + 0.16 * sin(uTime + aPhase));
        gl_Position = projectionMatrix * mv;
      }
    `,
    fragmentShader: `
      uniform vec3 uColor;
      varying float vAlpha;
      void main() {
        float d = length(gl_PointCoord - vec2(0.5));
        if (d > 0.5) discard;
        float soft = smoothstep(0.5, 0.08, d);
        gl_FragColor = vec4(uColor, soft * vAlpha);
      }
    `,
    transparent: true,
    depthWrite: false,
  });
  const pts = new THREE.Points(geo, mat);
  pts.name = 'ambient_dust_motes';
  pts.frustumCulled = false;
  ctx.group.add(pts);
  ctx.dustParticles = pts;
}

export function buildMap(mapId, options = {}) {
  const mapDef = MAP_BY_ID[mapId] || MAP_BY_ID.dust_arena;
  const ctx = new MapBuilderCtx(mapDef, options);

  switch (mapDef.id) {
    case 'dust_arena': buildDustArena(ctx); break;
    case 'nuketown_2099': buildNuketown2099(ctx); break;
    case 'shipment_yard': buildShipmentYard(ctx); break;
    case 'rust_foundry': buildRustFoundry(ctx); break;
    case 'mirage_kasbah': buildMirageKasbah(ctx); break;
    case 'blackout_island': buildBlackoutIsland(ctx); break;
    default: buildDustArena(ctx); break;
  }

  return {
    id: mapDef.id,
    def: mapDef,
    group: ctx.group,
    detailProps: ctx.detailProps,
    animatedObjects: ctx.animatedObjects,
    dustParticles: ctx.dustParticles,
    colliders: ctx.colliders,
    ramps: ctx.ramps,
    waypoints: ctx.waypoints,
    teamSpawns: ctx.teamSpawns,
    ffaSpawns: ctx.ffaSpawns,
    dominationZones: ctx.dominationZones,
    ctfFlags: ctx.ctfFlags,
    lootSpots: ctx.lootSpots,
    zombieStations: ctx.zombieStations,
    supplyStations: ctx.supplyStations,
    explosiveBarrels: ctx.explosiveBarrels,
    explosiveBarrelBodyInst: ctx.explosiveBarrelBodyInst,
    explosiveBarrelBandInst: ctx.explosiveBarrelBandInst,
    halfSize: mapDef.size / 2,
  };
}

export function sampleGroundHeight(mapData, x, z, currentY = 0) {
  let height = 0;
  // Walkable ramp interpolation
  for (const r of mapData.ramps) {
    if (x >= r.minX && x <= r.maxX && z >= r.minZ && z <= r.maxZ) {
      const t = r.axis === 'x'
        ? (x - r.minX) / Math.max(0.001, r.maxX - r.minX)
        : (z - r.minZ) / Math.max(0.001, r.maxZ - r.minZ);
      const ry = r.yStart + (r.yEnd - r.yStart) * Math.max(0, Math.min(1, t));
      if (ry <= currentY + 1.35 && ry > height) height = ry;
    }
  }
  // Top surface of boxes we are above or stepping onto
  for (const c of mapData.colliders) {
    if (x >= c.minX - 0.32 && x <= c.maxX + 0.32 && z >= c.minZ - 0.32 && z <= c.maxZ + 0.32) {
      if (c.maxY <= currentY + 0.65 && c.maxY > height) {
        height = c.maxY;
      }
    }
  }
  return height;
}
