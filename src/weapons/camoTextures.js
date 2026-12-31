// Generador procedural de texturas de camuflaje y materiales Three.js (100% offline, cacheado)
import * as THREE from 'three';
import { CAMO_CATALOG, FINISH_CATALOG } from './attachmentCatalog.js';

const textureCache = new Map();

function seededRand(seed) {
  let s = seed % 2147483647;
  if (s <= 0) s += 2147483646;
  return () => {
    s = (s * 16807) % 2147483647;
    return (s - 1) / 2147483646;
  };
}

function hexToRgb(hex) {
  const clean = (hex || '#334155').replace('#', '');
  const full = clean.length === 3 ? clean.split('').map((c) => c + c).join('') : clean.padEnd(6, '0');
  const num = parseInt(full, 16) || 0;
  return { r: (num >> 16) & 255, g: (num >> 8) & 255, b: num & 255 };
}

function mixHex(a, b, t) {
  const ca = hexToRgb(a);
  const cb = hexToRgb(b);
  const r = Math.round(ca.r + (cb.r - ca.r) * t);
  const g = Math.round(ca.g + (cb.g - ca.g) * t);
  const bl = Math.round(ca.b + (cb.b - ca.b) * t);
  return `rgb(${r},${g},${bl})`;
}

export function getCamoTexture(camoId, tintHex = '#383d44', texSize = 256, anisotropy = 1) {
  if (!camoId || camoId === 'solid') return null;
  const size = [256, 512, 1024].includes(Number(texSize)) ? Number(texSize) : 256;
  const key = `${camoId}|${tintHex}|${size}`;
  if (textureCache.has(key)) {
    const cached = textureCache.get(key);
    if (cached.anisotropy !== anisotropy) {
      cached.anisotropy = Math.max(1, anisotropy || 1);
      cached.needsUpdate = true;
    }
    return cached;
  }

  const camo = CAMO_CATALOG.find((c) => c.id === camoId);
  if (!camo) return null;

  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  const sc = size / 256;
  const rand = seededRand(camoId.split('').reduce((a, c) => a + c.charCodeAt(0) * 17, 101));

  if (camo.type === 'digi') {
    const cols = camo.colors;
    ctx.fillStyle = cols[0];
    ctx.fillRect(0, 0, size, size);
    const cell = 16 * sc;
    for (let y = 0; y < size; y += cell) {
      for (let x = 0; x < size; x += cell) {
        const pick = cols[Math.floor(rand() * cols.length)];
        ctx.fillStyle = rand() < 0.25 ? mixHex(pick, tintHex, 0.35) : pick;
        ctx.fillRect(x, y, cell, cell);
      }
    }
  } else if (camo.type === 'tiger') {
    const [bg, mid, hi] = camo.colors;
    ctx.fillStyle = bg;
    ctx.fillRect(0, 0, size, size);
    for (let i = 0; i < 24; i++) {
      ctx.beginPath();
      const y0 = rand() * size;
      ctx.moveTo(0, y0);
      for (let x = 0; x <= size; x += 24 * sc) {
        ctx.lineTo(x, y0 + Math.sin(x / sc * 0.05 + i) * 14 * sc + (rand() - 0.5) * 10 * sc);
      }
      ctx.strokeStyle = i % 3 === 0 ? hi : mid;
      ctx.lineWidth = (4 + rand() * 8) * sc;
      ctx.stroke();
    }
  } else if (camo.type === 'hex') {
    const [bg, line, fill] = camo.colors;
    ctx.fillStyle = bg;
    ctx.fillRect(0, 0, size, size);
    const r = 18 * sc;
    const dx = r * 1.5;
    const dy = r * Math.sqrt(3);
    for (let row = -1; row < size / dy + 2; row++) {
      for (let col = -1; col < size / dx + 2; col++) {
        const cx = col * dx;
        const cy = row * dy + (col % 2 ? dy / 2 : 0);
        ctx.beginPath();
        for (let k = 0; k < 6; k++) {
          const ang = (Math.PI / 3) * k;
          const px = cx + Math.cos(ang) * (r - 1.5 * sc);
          const py = cy + Math.sin(ang) * (r - 1.5 * sc);
          if (k === 0) ctx.moveTo(px, py); else ctx.lineTo(px, py);
        }
        ctx.closePath();
        ctx.fillStyle = rand() < 0.35 ? mixHex(fill, tintHex, 0.3) : bg;
        ctx.fill();
        ctx.strokeStyle = line;
        ctx.lineWidth = 1.6 * sc;
        ctx.stroke();
      }
    }
  } else if (camo.type === 'carbon') {
    const [c0, c1, c2] = camo.colors;
    ctx.fillStyle = c0;
    ctx.fillRect(0, 0, size, size);
    const step = 12 * sc;
    for (let y = 0; y < size; y += step) {
      for (let x = 0; x < size; x += step) {
        const even = (Math.round((x + y) / step)) % 2 === 0;
        ctx.fillStyle = even ? c1 : c2;
        ctx.fillRect(x, y, step - sc, step / 2);
        ctx.fillStyle = even ? c0 : c1;
        ctx.fillRect(x, y + step / 2, step - sc, step / 2 - sc);
      }
    }
  } else if (camo.type === 'metal') {
    const [c0, c1, c2] = camo.colors;
    const grad = ctx.createLinearGradient(0, 0, size, size);
    grad.addColorStop(0, c2);
    grad.addColorStop(0.45, c1);
    grad.addColorStop(0.75, c0);
    grad.addColorStop(1, c2);
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, size, size);
    ctx.strokeStyle = 'rgba(255,255,255,0.16)';
    for (let y = 0; y < size; y += 3 * sc) {
      ctx.beginPath();
      ctx.moveTo(0, y);
      ctx.lineTo(size, y);
      ctx.stroke();
    }
  } else if (camo.type === 'diamond') {
    ctx.fillStyle = '#d4e9f7';
    ctx.fillRect(0, 0, size, size);
    const s = 18 * sc;
    for (let y = 0; y < size; y += s) {
      for (let x = 0; x < size; x += s) {
        const shade = rand();
        ctx.fillStyle = shade > 0.65 ? '#ffffff' : shade > 0.35 ? '#bae6fd' : '#e2e8f0';
        ctx.beginPath();
        ctx.moveTo(x + s / 2, y);
        ctx.lineTo(x + s, y + s / 2);
        ctx.lineTo(x + s / 2, y + s);
        ctx.lineTo(x, y + s / 2);
        ctx.closePath();
        ctx.fill();
        ctx.strokeStyle = 'rgba(56,189,248,0.45)';
        ctx.lineWidth = sc;
        ctx.stroke();
      }
    }
  } else if (camo.type === 'nebula' || camo.type === 'ice' || camo.type === 'neon') {
    const cols = camo.colors;
    const grad = ctx.createLinearGradient(0, 0, size, size);
    cols.forEach((col, i) => grad.addColorStop(i / Math.max(1, cols.length - 1), col));
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, size, size);
    for (let i = 0; i < 42; i++) {
      const gx = rand() * size;
      const gy = rand() * size;
      const gr = (12 + rand() * 34) * sc;
      const rg = ctx.createRadialGradient(gx, gy, 2 * sc, gx, gy, gr);
      rg.addColorStop(0, cols[Math.floor(rand() * cols.length)]);
      rg.addColorStop(1, 'rgba(0,0,0,0)');
      ctx.globalAlpha = 0.55;
      ctx.fillStyle = rg;
      ctx.beginPath();
      ctx.arc(gx, gy, gr, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.globalAlpha = 1;
    if (camo.type === 'ice') {
      ctx.strokeStyle = 'rgba(255,255,255,0.48)';
      ctx.lineWidth = 2 * sc;
      for (let i = 0; i < 16; i++) {
        ctx.beginPath();
        ctx.moveTo(rand() * size, rand() * size);
        ctx.lineTo(rand() * size, rand() * size);
        ctx.stroke();
      }
    }
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = Math.max(1, anisotropy || 1);
  tex.userData = { sharedAsset: true };
  tex.needsUpdate = true;
  textureCache.set(key, tex);
  return tex;
}

export function getWeaponMicroBumpTexture(finish = 'matte', texSize = 256, anisotropy = 1) {
  if (typeof document === 'undefined') return null;
  const size = Math.min(512, [256, 512, 1024].includes(Number(texSize)) ? Number(texSize) : 256);
  const kind = finish === 'carbon' ? 'carbon' : (finish === 'metallic' || finish === 'anodized' || finish === 'gold' || finish === 'damascus') ? 'brushed' : 'polymer';
  const key = `bump|${kind}|${size}`;
  if (textureCache.has(key)) {
    const cached = textureCache.get(key);
    if (cached.anisotropy !== anisotropy) {
      cached.anisotropy = Math.max(1, anisotropy || 1);
      cached.needsUpdate = true;
    }
    return cached;
  }

  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  const rand = seededRand(kind.split('').reduce((a, c) => a + c.charCodeAt(0) * 31, 419));
  ctx.fillStyle = '#808080';
  ctx.fillRect(0, 0, size, size);

  if (kind === 'brushed') {
    for (let y = 0; y < size; y++) {
      const v = Math.round(112 + rand() * 34);
      ctx.fillStyle = `rgb(${v},${v},${v})`;
      ctx.fillRect(0, y, size, 1);
    }
    for (let i = 0; i < Math.round(size * 0.7); i++) {
      const v = rand() > 0.5 ? 168 : 96;
      ctx.fillStyle = `rgba(${v},${v},${v},0.16)`;
      ctx.fillRect(rand() * size, rand() * size, 18 + rand() * 44, 1);
    }
  } else if (kind === 'carbon') {
    const step = Math.max(6, Math.round(size / 24));
    for (let y = 0; y < size; y += step) {
      for (let x = 0; x < size; x += step) {
        const even = Math.round((x + y) / step) % 2 === 0;
        ctx.fillStyle = even ? '#a8a8a8' : '#646464';
        ctx.fillRect(x, y, step - 1, step / 2);
        ctx.fillStyle = even ? '#5e5e5e' : '#a0a0a0';
        ctx.fillRect(x, y + step / 2, step - 1, step / 2 - 1);
      }
    }
  } else {
    // Tactile matte polymer / bead-blasted machined steel micro-grain
    const dots = size >= 512 ? 5200 : 2200;
    for (let i = 0; i < dots; i++) {
      const v = Math.round(96 + rand() * 68);
      ctx.fillStyle = `rgb(${v},${v},${v})`;
      ctx.fillRect(rand() * size, rand() * size, 2, 2);
    }
    // Subtle machined seam panels so light guns like Vector .45 catch directional relief
    ctx.strokeStyle = 'rgba(40,40,40,0.22)';
    ctx.lineWidth = Math.max(1, size / 256);
    for (let i = 0; i < size; i += size / 4) {
      ctx.beginPath();
      ctx.moveTo(0, i);
      ctx.lineTo(size, i);
      ctx.stroke();
    }
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(2, 2);
  tex.anisotropy = Math.max(1, anisotropy || 1);
  tex.userData = { sharedAsset: true };
  tex.needsUpdate = true;
  textureCache.set(key, tex);
  return tex;
}

export function createWeaponMaterial({
  color,
  camo = 'solid',
  finish = 'matte',
  performanceMode = false,
  emissive = null,
  emissiveIntensity = 0.0,
  textureQuality = 256,
  anisotropy = 1,
}) {
  const finishDef = FINISH_CATALOG.find((f) => f.id === finish) || FINISH_CATALOG[0];
  const map = camo && camo !== 'solid' ? getCamoTexture(camo, color, textureQuality, anisotropy) : null;
  const col = map ? '#ffffff' : (color || '#383d44');

  const isNeon = finish === 'neon' || camo === 'dark_matter' || camo === 'neon_gradient';
  const emColor = emissive || (isNeon ? (camo === 'dark_matter' ? '#9333ea' : camo === 'neon_gradient' ? '#06b6d4' : color) : '#000000');
  const emInt = emissiveIntensity || (finish === 'neon' ? 0.45 : isNeon ? 0.25 : 0);

  if (performanceMode) {
    return new THREE.MeshLambertMaterial({
      color: new THREE.Color(col),
      map,
      emissive: new THREE.Color(emColor),
      emissiveIntensity: emInt,
    });
  }

  const bumpMap = getWeaponMicroBumpTexture(camo === 'carbon_fiber' ? 'carbon' : finish, textureQuality, anisotropy);
  return new THREE.MeshStandardMaterial({
    color: new THREE.Color(col),
    map,
    bumpMap: bumpMap || undefined,
    bumpScale: bumpMap ? (finish === 'carbon' || camo === 'carbon_fiber' ? 0.008 : 0.0045) : 0,
    roughness: camo === 'gold' ? 0.16 : camo === 'platinum' ? 0.22 : camo === 'diamond' ? 0.14 : finishDef.roughness,
    metalness: camo === 'gold' ? 0.96 : camo === 'platinum' ? 0.92 : camo === 'diamond' ? 0.85 : finishDef.metalness,
    emissive: new THREE.Color(emColor),
    emissiveIntensity: emInt,
  });
}

export function clearCamoCache() {
  for (const tex of textureCache.values()) tex.dispose();
  textureCache.clear();
}
