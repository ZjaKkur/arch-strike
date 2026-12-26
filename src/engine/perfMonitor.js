// Telemetría real de rendimiento (wallDt sin acotar, draw calls multipasada reales, VRAM estimada y benchmark)
const MAX_SAMPLES = 240;

function percentile(sorted, p) {
  if (!sorted.length) return 0;
  const idx = Math.min(sorted.length - 1, Math.max(0, Math.round((p / 100) * (sorted.length - 1))));
  return sorted[idx];
}

function bytesPerTexel(tex) {
  // Approximate texel storage in GPU memory (RGBA8=4, HalfFloat=8, Float=16)
  const type = tex?.type;
  if (type === 1015) return 16; // FloatType
  if (type === 1016) return 8; // HalfFloatType
  return 4; // UnsignedByteType & default
}

function textureDimensions(tex) {
  if (!tex) return { w: 0, h: 0, layers: 1 };
  const img = tex.image;
  if (!img) return { w: 0, h: 0, layers: 1 };
  if (Array.isArray(img) && img.length) {
    // CubeTexture / PMREM faces
    const f = img[0];
    return { w: Number(f?.width) || 0, h: Number(f?.height) || 0, layers: img.length };
  }
  const w = Number(img.width ?? img.videoWidth ?? tex.source?.data?.width) || 0;
  const h = Number(img.height ?? img.videoHeight ?? tex.source?.data?.height) || 0;
  const layers = Number(img.depth) || 1;
  return { w, h, layers };
}

function addTextureBytes(tex, seen, acc) {
  if (!tex) return;
  const key = tex.source?.uuid || tex.uuid;
  if (!key || seen.has(key)) return;
  seen.add(key);
  const { w, h, layers } = textureDimensions(tex);
  if (w <= 0 || h <= 0) return;
  const mipMult = tex.generateMipmaps === false ? 1.0 : 1.3333;
  acc.bytes += w * h * layers * bytesPerTexel(tex) * mipMult;
}

export function estimateSceneVram({ renderer, scene, vmScene, composer = null, msaaActive = false, shadowMapSize = 0 }) {
  const seenGeos = new Set();
  const seenTex = new Set();
  let geoBytes = 0;
  const texAcc = { bytes: 0 };

  const scanScene = (sc) => {
    if (!sc) return;
    if (sc.environment) addTextureBytes(sc.environment, seenTex, texAcc);
    if (sc.background && sc.background.isTexture) addTextureBytes(sc.background, seenTex, texAcc);
    sc.traverse((obj) => {
      const g = obj.geometry;
      if (g && g.uuid && !seenGeos.has(g.uuid)) {
        seenGeos.add(g.uuid);
        if (g.index?.array?.byteLength) geoBytes += g.index.array.byteLength;
        const attrs = g.attributes || {};
        for (const k of Object.keys(attrs)) {
          if (attrs[k]?.array?.byteLength) geoBytes += attrs[k].array.byteLength;
        }
      }
      if (obj.isInstancedMesh) {
        if (obj.instanceMatrix?.array?.byteLength) geoBytes += obj.instanceMatrix.array.byteLength;
        if (obj.instanceColor?.array?.byteLength) geoBytes += obj.instanceColor.array.byteLength;
      }
      const mats = obj.material ? (Array.isArray(obj.material) ? obj.material : [obj.material]) : [];
      for (const m of mats) {
        if (!m) continue;
        addTextureBytes(m.map, seenTex, texAcc);
        addTextureBytes(m.emissiveMap, seenTex, texAcc);
        addTextureBytes(m.normalMap, seenTex, texAcc);
        addTextureBytes(m.roughnessMap, seenTex, texAcc);
        addTextureBytes(m.metalnessMap, seenTex, texAcc);
        addTextureBytes(m.aoMap, seenTex, texAcc);
        addTextureBytes(m.envMap, seenTex, texAcc);
        addTextureBytes(m.alphaMap, seenTex, texAcc);
        addTextureBytes(m.bumpMap, seenTex, texAcc);
      }
    });
  };

  scanScene(scene);
  scanScene(vmScene);

  // Backbuffer + composer ping-pong render targets + shadow map depth estimate
  const gl = renderer?.getContext?.();
  const bufW = gl?.drawingBufferWidth || renderer?.domElement?.width || 0;
  const bufH = gl?.drawingBufferHeight || renderer?.domElement?.height || 0;
  // Color RGBA8 (4B) + Depth24/Stencil8 (4B) = 8B/px; MSAA 4x scales framebuffer storage
  let rtBytes = bufW * bufH * 8 * (msaaActive ? 4 : 1);
  if (composer) {
    // EffectComposer keeps two HalfFloat RGBA ping-pong render targets + optional bloom mips
    const rtW = composer.renderTarget1?.width || bufW;
    const rtH = composer.renderTarget1?.height || bufH;
    rtBytes += rtW * rtH * 8 * 2;
    if (Array.isArray(composer.passes)) {
      for (const p of composer.passes) {
        if (Array.isArray(p.renderTargetsHorizontal)) {
          for (const brt of p.renderTargetsHorizontal) {
            rtBytes += (brt?.width || 0) * (brt?.height || 0) * 8 * 2;
          }
        }
      }
    }
  }
  if (shadowMapSize > 0 && renderer?.shadowMap?.enabled) {
    // Depth buffer (4B) when not already counted via shadow.map.texture
    rtBytes += shadowMapSize * shadowMapSize * 4;
  }

  const geometriesMB = +(geoBytes / 1048576).toFixed(3);
  const texturesMB = +(texAcc.bytes / 1048576).toFixed(3);
  const renderTargetsMB = +(rtBytes / 1048576).toFixed(3);
  const totalMB = +(geometriesMB + texturesMB + renderTargetsMB).toFixed(2);

  return {
    estVramMB: totalMB,
    estVramBreakdownMB: { geometriesMB, texturesMB, renderTargetsMB },
    estVramIsEstimate: true,
    estVramNote: 'Estimación explícita (buffers + texturas con mipmaps + framebuffers)',
  };
}

export class PerfMonitor {
  constructor() {
    this.wallSamples = [];
    this.callsSamples = [];
    this.trisSamples = [];

    this.fpsAccumWall = 0;
    this.fpsAccumFrames = 0;
    this.fps = 0;
    this.lastCalls = 0;
    this.lastTriangles = 0;

    this.lastVramCheckMs = 0;
    this.cachedVram = {
      estVramMB: 0,
      estVramBreakdownMB: { geometriesMB: 0, texturesMB: 0, renderTargetsMB: 0 },
      estVramIsEstimate: true,
      estVramNote: 'Estimación explícita (buffers + texturas con mipmaps + framebuffers)',
    };

    // Benchmark state
    this.bench = null;
  }

  reset() {
    this.wallSamples.length = 0;
    this.callsSamples.length = 0;
    this.trisSamples.length = 0;
    this.fpsAccumWall = 0;
    this.fpsAccumFrames = 0;
    this.lastCalls = 0;
    this.lastTriangles = 0;
    this.lastVramCheckMs = 0;
  }

  recordFrame(wallDtSec, calls, triangles) {
    if (!Number.isFinite(wallDtSec) || wallDtSec <= 0) return;
    const wallMs = wallDtSec * 1000;
    this.lastCalls = calls || 0;
    this.lastTriangles = triangles || 0;

    // Real FPS over 0.4s wall-clock window (accurately reports < 20 FPS!)
    this.fpsAccumWall += wallDtSec;
    this.fpsAccumFrames += 1;
    if (this.fpsAccumWall >= 0.4) {
      this.fps = Math.max(0, Math.round((this.fpsAccumFrames / this.fpsAccumWall) * 10) / 10);
      this.fpsAccumWall = 0;
      this.fpsAccumFrames = 0;
    }

    this.wallSamples.push(wallMs);
    this.callsSamples.push(this.lastCalls);
    this.trisSamples.push(this.lastTriangles);
    if (this.wallSamples.length > MAX_SAMPLES) {
      this.wallSamples.shift();
      this.callsSamples.shift();
      this.trisSamples.shift();
    }

    // Active benchmark accumulation
    if (this.bench) {
      this.bench.elapsedSec += wallDtSec;
      if (this.bench.phase === 'warmup') {
        if (this.bench.elapsedSec >= this.bench.warmupSec) {
          this.bench.phase = 'sampling';
          this.bench.phaseElapsedSec = 0;
        }
      } else if (this.bench.phase === 'sampling') {
        this.bench.phaseElapsedSec += wallDtSec;
        this.bench.wallSamples.push(wallMs);
        this.bench.callsSamples.push(this.lastCalls);
        this.bench.trisSamples.push(this.lastTriangles);
      }
    }
  }

  computeSummary(wallList, callsList, trisList) {
    if (!wallList.length) {
      return {
        frames: 0,
        fpsAvg: 0,
        fpsP95Low: 0,
        fps1Low: 0,
        frameTimeAvgMs: 0,
        frameTimeP95Ms: 0,
        frameTimeP99Ms: 0,
        drawCallsAvg: 0,
        trianglesAvg: 0,
      };
    }
    const sorted = [...wallList].sort((a, b) => a - b);
    const avgMs = wallList.reduce((a, b) => a + b, 0) / wallList.length;
    const p95Ms = percentile(sorted, 95);
    const p99Ms = percentile(sorted, 99);
    const avgCalls = callsList.reduce((a, b) => a + b, 0) / Math.max(1, callsList.length);
    const avgTris = trisList.reduce((a, b) => a + b, 0) / Math.max(1, trisList.length);
    return {
      frames: wallList.length,
      fpsAvg: avgMs > 0 ? +(1000 / avgMs).toFixed(2) : 0,
      fpsP95Low: p95Ms > 0 ? +(1000 / p95Ms).toFixed(2) : 0,
      fps1Low: p99Ms > 0 ? +(1000 / p99Ms).toFixed(2) : 0,
      frameTimeAvgMs: +avgMs.toFixed(2),
      frameTimeP95Ms: +p95Ms.toFixed(2),
      frameTimeP99Ms: +p99Ms.toFixed(2),
      drawCallsAvg: +avgCalls.toFixed(1),
      trianglesAvg: +avgTris.toFixed(1),
    };
  }

  getStats(vramCtx, forceVram = false) {
    const now = typeof performance !== 'undefined' ? performance.now() : Date.now();
    if (vramCtx && (forceVram || now - this.lastVramCheckMs >= 500)) {
      this.cachedVram = estimateSceneVram(vramCtx);
      this.lastVramCheckMs = now;
    }
    const summary = this.computeSummary(this.wallSamples, this.callsSamples, this.trisSamples);
    const memInfo = vramCtx?.renderer?.info?.memory || { geometries: 0, textures: 0 };
    const jsHeapMB = typeof performance !== 'undefined' && performance.memory?.usedJSHeapSize
      ? +(performance.memory.usedJSHeapSize / 1048576).toFixed(2)
      : null;

    return {
      fps: this.fps || summary.fpsAvg,
      ...summary,
      calls: this.lastCalls,
      triangles: this.lastTriangles,
      geometries: memInfo.geometries || 0,
      textures: memInfo.textures || 0,
      jsHeapMB,
      ...this.cachedVram,
      benchmark: this.bench
        ? {
          active: true,
          phase: this.bench.phase,
          progress: this.bench.phase === 'warmup'
            ? +(this.bench.elapsedSec / this.bench.warmupSec).toFixed(2)
            : +(this.bench.phaseElapsedSec / this.bench.sampleSec).toFixed(2),
        }
        : { active: false, phase: 'idle', progress: 0 },
    };
  }

  startBenchmark({ warmupSec = 1.5, sampleSec = 3.5, scenario = {} } = {}) {
    return new Promise((resolve) => {
      this.bench = {
        phase: 'warmup',
        warmupSec,
        sampleSec,
        elapsedSec: 0,
        phaseElapsedSec: 0,
        wallSamples: [],
        callsSamples: [],
        trisSamples: [],
        scenario,
        resolve,
      };
    });
  }

  isBenchmarkSamplingDone() {
    return Boolean(this.bench && this.bench.phase === 'sampling' && this.bench.phaseElapsedSec >= this.bench.sampleSec);
  }

  getBenchmarkPhase() {
    if (!this.bench) return null;
    return {
      phase: this.bench.phase,
      elapsedSec: this.bench.elapsedSec,
      phaseElapsedSec: this.bench.phaseElapsedSec,
      warmupSec: this.bench.warmupSec,
      sampleSec: this.bench.sampleSec,
    };
  }

  finishBenchmark({ vramCtx, settings, hardware, extra = {} }) {
    if (!this.bench) return null;
    const b = this.bench;
    this.bench = null;
    const vram = vramCtx ? estimateSceneVram(vramCtx) : this.cachedVram;
    const memInfo = vramCtx?.renderer?.info?.memory || { geometries: 0, textures: 0 };
    const jsHeapMB = typeof performance !== 'undefined' && performance.memory?.usedJSHeapSize
      ? +(performance.memory.usedJSHeapSize / 1048576).toFixed(2)
      : null;

    const report = {
      benchmarkVersion: '2.0-stage1',
      timestamp: new Date().toISOString(),
      scenario: {
        ...b.scenario,
        warmupSec: b.warmupSec,
        sampleSec: b.sampleSec,
        viewport: typeof window !== 'undefined' ? `${window.innerWidth}x${window.innerHeight}` : '0x0',
        devicePixelRatio: typeof window !== 'undefined' ? (window.devicePixelRatio || 1) : 1,
        ...extra,
      },
      settings: { ...settings },
      metrics: this.computeSummary(b.wallSamples, b.callsSamples, b.trisSamples),
      memory: {
        jsHeapMB,
        geometries: memInfo.geometries || 0,
        textures: memInfo.textures || 0,
        ...vram,
      },
      hardware,
    };
    b.resolve(report);
    return report;
  }

  cancelBenchmark() {
    if (this.bench) {
      const r = this.bench.resolve;
      this.bench = null;
      r(null);
    }
  }
}
