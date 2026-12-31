// Orquestador principal SPA de Arch Strike Version 1
import {
  loadStateAsync, getState, getActiveLoadout, saveState, applyGraphicsPreset, resetState, HUD_THEMES, GAME_MODES, GRAPHICS_PRESETS,
} from './state/gameState.js';
import { MAP_BY_ID } from './maps/mapCatalog.js';
import { ArmoryScene } from './engine/armoryScene.js';
import { FpsEngine } from './engine/fpsEngine.js';
import { probeHardware } from './engine/hardwareProbe.js';
import { renderLobby } from './ui/lobbyUI.js';
import { renderArmory } from './ui/armoryUI.js';
import { renderGunsmith } from './ui/gunsmithUI.js';
import { renderHud, renderScoreboard, renderWeaponWheel } from './ui/hudUI.js';
import { renderSettings } from './ui/settingsUI.js';
import { audio } from './audio/audioEngine.js';
import { escapeHtml } from './utils/dispose3d.js';
import { assetManager } from './assets/assetManager.js';
import { invalidateAllWeaponThumbnails, releaseThumbnailerContext } from './weapons/weaponThumbnailer.js';

let currentView = 'lobby';
let activeGunsmithWeaponId = 'm4a1';
let armoryScene = null;
let fpsEngine = null;
let lastHudData = null;
let lastBenchmarkReport = null;

function exportBenchmarkReport(report) {
  if (!report) return;
  const blob = new Blob([JSON.stringify(report, null, 2)], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  const preset = report.settings?.graphicsPreset || 'custom';
  const mapId = report.scenario?.mapId || 'map';
  a.href = url;
  a.download = `arch-strike-bench-${preset}-${mapId}.json`;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1500);
}

function showBenchmarkModal(report) {
  if (!report) return;
  const endEl = document.getElementById('end-overlay');
  if (!endEl) return;
  const m = report.metrics;
  const mem = report.memory;
  const hw = report.hardware;
  if (fpsEngine) {
    fpsEngine.paused = true;
    fpsEngine.firing = false;
    if (document.pointerLockElement) {
      try { document.exitPointerLock(); } catch (_e) { /* ignore */ }
    }
  }
  endEl.innerHTML = `
    <div class="modal-box" style="width:min(560px, 94vw);">
      <div class="modal-title" style="color:var(--accent);font-size:21px;">REPORTE DE BENCHMARK (${escapeHtml((report.settings?.graphicsPreset || 'custom').toUpperCase())})</div>
      <div style="font-size:11px;color:var(--muted);">${escapeHtml(report.scenario?.mapId || '')} • ${escapeHtml((report.scenario?.modeId || '').toUpperCase())} • ${report.scenario?.botsCount ?? 0} bots • ${escapeHtml(report.scenario?.viewport || '')}</div>
      <div class="modal-stats">
        <div class="ms-card"><div class="ms-val">${m.fpsAvg}</div><div class="ms-lbl">FPS PROM.</div></div>
        <div class="ms-card"><div class="ms-val" style="color:var(--amber);">${m.fpsP95Low}</div><div class="ms-lbl">P95 LOW FPS</div></div>
        <div class="ms-card"><div class="ms-val" style="color:#f87171;">${m.fps1Low}</div><div class="ms-lbl">1% LOW FPS</div></div>
      </div>
      <div class="bench-grid">
        <div class="bench-kv"><span>Frame Time avg / p95</span><strong>${m.frameTimeAvgMs} / ${m.frameTimeP95Ms} ms</strong></div>
        <div class="bench-kv"><span>Draw Calls reales/frame</span><strong>${m.drawCallsAvg}</strong></div>
        <div class="bench-kv"><span>Triángulos reales/frame</span><strong>${m.trianglesAvg}</strong></div>
        <div class="bench-kv"><span>Geometrías / Texturas</span><strong>${mem.geometries} / ${mem.textures}</strong></div>
        <div class="bench-kv"><span>JS Heap</span><strong>${mem.jsHeapMB !== null ? `${mem.jsHeapMB} MB` : 'N/D'}</strong></div>
        <div class="bench-kv"><span>VRAM est.*</span><strong>${mem.estVramMB} MB</strong></div>
        <div class="bench-kv"><span>Desglose VRAM (G/T/RT)</span><strong>${mem.estVramBreakdownMB?.geometriesMB ?? 0}/${mem.estVramBreakdownMB?.texturesMB ?? 0}/${mem.estVramBreakdownMB?.renderTargetsMB ?? 0}</strong></div>
        <div class="bench-kv"><span>Sombras / Composer</span><strong>${report.scenario?.shadowMapSize || 0}px / ${report.scenario?.composerActive ? 'Sí' : 'No'}</strong></div>
      </div>
      <div style="font-size:10px;color:var(--muted);">${escapeHtml(hw?.summaryLabel || '')} • *Estimación explícita (buffers + mipmaps + framebuffers)</div>
      <div style="display:flex;gap:8px;justify-content:center;flex-wrap:wrap;">
        <button class="btn-primary-sm" id="bm-export">Exportar JSON</button>
        <button class="btn-secondary" id="bm-copy">Copiar JSON</button>
        <button class="btn-secondary" id="bm-close">Cerrar y Volver</button>
      </div>
    </div>
  `;
  endEl.classList.remove('hidden');
  endEl.querySelector('#bm-export').onclick = () => exportBenchmarkReport(report);
  endEl.querySelector('#bm-copy').onclick = (e) => {
    navigator.clipboard?.writeText(JSON.stringify(report, null, 2)).then(() => {
      e.target.textContent = '¡Copiado!';
    }).catch(() => {});
  };
  endEl.querySelector('#bm-close').onclick = () => {
    endEl.classList.add('hidden');
    showView('settings');
  };
}

function refreshHeader() {
  const st = getState();
  const hudObj = HUD_THEMES.find((h) => h.id === st.settings.hudTheme) || HUD_THEMES[0];
  document.getElementById('nav-hud-badge').textContent = `HUD: ${hudObj.name}`;
  document.getElementById('nav-level').textContent = `NV ${st.profile.level}`;
  document.getElementById('nav-credits').textContent = st.profile.credits.toLocaleString('es-ES');
  document.querySelectorAll('.nav-btn').forEach((b) => b.classList.toggle('active', b.dataset.view === currentView));
}

function showView(viewId) {
  currentView = viewId;
  document.body.classList.toggle('in-game', viewId === 'game');
  document.querySelectorAll('.view').forEach((v) => v.classList.toggle('active', v.id === `view-${viewId}`));
  refreshHeader();

  if (viewId !== 'gunsmith' && armoryScene) {
    armoryScene.dispose();
    armoryScene = null;
    const gsWrap = document.getElementById('gunsmith-canvas-wrap');
    if (gsWrap) gsWrap.innerHTML = '';
  }
  if (viewId !== 'game' && fpsEngine) {
    fpsEngine.dispose();
    fpsEngine = null;
    const fWrap = document.getElementById('fps-canvas-wrap');
    if (fWrap) fWrap.innerHTML = '';
    const hRoot = document.getElementById('hud-root');
    if (hRoot) { hRoot.innerHTML = ''; hRoot._hudSig = ''; hRoot._refs = null; }
  }

  const actions = buildActions();
  if (viewId === 'lobby') {
    renderLobby(document.getElementById('view-lobby'), actions);
  } else if (viewId === 'armory') {
    renderArmory(document.getElementById('view-armory'), actions);
  } else if (viewId === 'gunsmith') {
    releaseThumbnailerContext();
    const gsWrap = document.getElementById('gunsmith-canvas-wrap');
    if (armoryScene && !armoryScene.isHealthy()) {
      armoryScene.dispose();
      armoryScene = null;
    }
    if (!armoryScene) {
      if (gsWrap) gsWrap.innerHTML = '';
      armoryScene = new ArmoryScene(gsWrap);
    }
    armoryScene.focusSlot('overview', true);
    armoryScene.start();
    renderGunsmith(document.getElementById('gunsmith-ui'), armoryScene, activeGunsmithWeaponId, actions);
  } else if (viewId === 'settings') {
    renderSettings(document.getElementById('view-settings'), actions);
  }
}

function startMatch() {
  const st = getState();
  releaseThumbnailerContext();
  if (armoryScene) {
    armoryScene.dispose();
    armoryScene = null;
    const gsWrap = document.getElementById('gunsmith-canvas-wrap');
    if (gsWrap) gsWrap.innerHTML = '';
  }
  if (fpsEngine) {
    fpsEngine.dispose();
    fpsEngine = null;
  }
  const wrap = document.getElementById('fps-canvas-wrap');
  if (wrap) wrap.innerHTML = '';
  showView('game');
  const pauseEl = document.getElementById('pause-overlay');
  const endEl = document.getElementById('end-overlay');
  const sbEl = document.getElementById('scoreboard-overlay');
  const whEl = document.getElementById('weapon-wheel-overlay');
  pauseEl.classList.add('hidden');
  endEl.classList.add('hidden');
  sbEl.classList.add('hidden');
  whEl.classList.add('hidden');

  const hudRoot = document.getElementById('hud-root');
  fpsEngine = new FpsEngine(document.getElementById('fps-canvas-wrap'), {
    onHudUpdate: (data) => {
      lastHudData = data;
      renderHud(hudRoot, data);
      if (!sbEl.classList.contains('hidden')) renderScoreboard(sbEl, data);
    },
    onBenchmarkComplete: (report) => {
      if (!report) return;
      lastBenchmarkReport = report;
      showBenchmarkModal(report);
    },
    onPauseChange: (paused) => {
      if (paused) {
        pauseEl.innerHTML = `
          <div class="modal-box">
            <div class="modal-title">PAUSA</div>
            <button class="btn-deploy" id="pm-resume" style="font-size:15px;padding:12px;">CONTINUAR</button>
            <button class="btn-secondary" id="pm-switch-hud">Cambiar Estilo de HUD (${st.settings.hudTheme.toUpperCase()})</button>
            <button class="btn-secondary" id="pm-restart">Reiniciar Partida</button>
            <button class="btn-secondary" id="pm-armory">Ir a la Armería</button>
            <button class="btn-secondary" id="pm-lobby">Salir al Menú</button>
          </div>
        `;
        pauseEl.classList.remove('hidden');
        pauseEl.querySelector('#pm-resume').onclick = () => fpsEngine?.togglePause(false);
        pauseEl.querySelector('#pm-switch-hud').onclick = () => {
          const order = HUD_THEMES.map((t) => t.id);
          const next = order[(order.indexOf(st.settings.hudTheme) + 1) % order.length];
          st.settings.hudTheme = next;
          saveState();
          refreshHeader();
          pauseEl.querySelector('#pm-switch-hud').textContent = `Cambiar Estilo de HUD (${next.toUpperCase()})`;
          if (lastHudData) renderHud(hudRoot, lastHudData);
        };
        pauseEl.querySelector('#pm-restart').onclick = () => startMatch();
        pauseEl.querySelector('#pm-armory').onclick = () => showView('armory');
        pauseEl.querySelector('#pm-lobby').onclick = () => showView('lobby');
      } else {
        pauseEl.classList.add('hidden');
      }
    },
    onScoreboard: (show) => {
      if (show && lastHudData) {
        renderScoreboard(sbEl, lastHudData);
        sbEl.classList.remove('hidden');
      } else {
        sbEl.classList.add('hidden');
      }
    },
    onWeaponWheel: (show, hoverIdx) => {
      if (show && lastHudData) {
        renderWeaponWheel(whEl, lastHudData.slots, lastHudData.weaponIdx, (idx) => {
          fpsEngine?.equipSlot(idx);
          whEl.classList.add('hidden');
        }, hoverIdx ?? lastHudData.weaponIdx);
        whEl.classList.remove('hidden');
      } else {
        whEl.classList.add('hidden');
      }
    },
    onMatchEnd: (res) => {
      refreshHeader();
      let subtitle = '';
      if (res.modeId === 'zombies') {
        subtitle = `<div style="font-size:13px;color:var(--amber);font-weight:800;">SOBREVIVISTE HASTA LA RONDA ${res.zombieWave}</div>`;
      } else if (res.modeId === 'battle_royale') {
        subtitle = `<div style="font-size:13px;color:var(--accent);font-weight:800;">PUESTO FINAL: #${res.brPlacement || (res.won ? 1 : 2)}</div>`;
      } else if (res.scores && (res.scores.blue || res.scores.red)) {
        subtitle = `<div style="font-size:13px;color:var(--muted);font-weight:800;">AZUL ${Math.floor(res.scores.blue)} — ${Math.floor(res.scores.red)} ROJO</div>`;
      }
      const titleText = res.modeId === 'zombies' ? 'FIN DE SUPERVIVENCIA' : (res.won ? '¡VICTORIA!' : 'DERROTA');
      const titleCol = res.modeId === 'zombies' ? '#eab308' : (res.won ? '#4ade80' : '#f87171');
      endEl.innerHTML = `
        <div class="modal-box">
          <div class="modal-title" style="color:${titleCol};">${titleText}</div>
          ${subtitle}
          <div class="modal-stats">
            <div class="ms-card"><div class="ms-val">${res.kills}</div><div class="ms-lbl">BAJAS</div></div>
            <div class="ms-card"><div class="ms-val">${res.deaths}</div><div class="ms-lbl">MUERTES</div></div>
            <div class="ms-card"><div class="ms-val" style="color:var(--amber);">+${res.rewardCredits}</div><div class="ms-lbl">CRÉDITOS</div></div>
          </div>
          <button class="btn-deploy" id="end-replay" style="font-size:15px;padding:12px;">JUGAR DE NUEVO</button>
          <button class="btn-secondary" id="end-lobby">Volver al Menú</button>
        </div>
      `;
      endEl.classList.remove('hidden');
      endEl.querySelector('#end-replay').onclick = () => startMatch();
      endEl.querySelector('#end-lobby').onclick = () => showView('lobby');
    },
  });

  fpsEngine.startMatch({
    modeId: st.selectedMode,
    mapId: st.selectedMap,
    zombieBots: st.zombieBots,
  });
}

function triggerBenchmarkFlow(opts = {}) {
  const st = getState();
  if (opts.preset && GRAPHICS_PRESETS[opts.preset]) {
    applyGraphicsPreset(opts.preset);
  }
  if (opts.modeId && GAME_MODES.some((m) => m.id === opts.modeId)) st.selectedMode = opts.modeId;
  if (opts.mapId && MAP_BY_ID[opts.mapId]) st.selectedMap = opts.mapId;
  if (!fpsEngine || !fpsEngine.running || opts.restart) {
    startMatch();
  } else if (fpsEngine.paused) {
    fpsEngine.togglePause(false);
  }
  return fpsEngine.runBenchmark({
    warmupSec: opts.warmupSec ?? 1.5,
    sampleSec: opts.sampleSec ?? 3.5,
    label: opts.label || 'manual',
  });
}

function buildActions() {
  return {
    goTo: (v) => showView(v),
    openGunsmith: (weaponId) => {
      activeGunsmithWeaponId = weaponId;
      showView('gunsmith');
    },
    testWeapon: (def) => {
      const lo = getActiveLoadout();
      if (def.slot === 'primary' || def.slot === 'secondary' || def.slot === 'melee') {
        lo[def.slot] = def.id;
        saveState();
      }
      startMatch();
    },
    deploy: () => startMatch(),
    refreshHeader,
    onGraphicsChanged: () => {
      document.body.classList.toggle('perf-no-blur', !getState().settings.blurUI);
      if (fpsEngine) fpsEngine.applyLiveSettings();
      if (armoryScene) armoryScene.syncLightingFromSettings();
    },
    onBenchmarkRequest: () => triggerBenchmarkFlow({ restart: true, mapId: 'dust_arena', modeId: 'tdm' }),
    onExportBenchmark: () => exportBenchmarkReport(lastBenchmarkReport),
    getLastBenchmark: () => lastBenchmarkReport,
  };
}

function applyArchQueryParams(forceSave = false) {
  const params = new URLSearchParams(window.location.search);
  const st = getState();
  let modified = false;
  const perfParam = params.get('perf');
  if (perfParam && GRAPHICS_PRESETS[perfParam]) {
    applyGraphicsPreset(perfParam);
    modified = true;
  }
  const modeParam = params.get('mode');
  if (modeParam && GAME_MODES.some((m) => m.id === modeParam)) {
    st.selectedMode = modeParam;
    modified = true;
  }
  const mapParam = params.get('map');
  if (mapParam && MAP_BY_ID[mapParam]) {
    st.selectedMap = mapParam;
    modified = true;
  }
  const hudParam = params.get('hud');
  if (hudParam && HUD_THEMES.some((h) => h.id === hudParam)) {
    st.settings.hudTheme = hudParam;
    modified = true;
  }
  if (params.get('zbots') !== null) {
    const zb = Number(params.get('zbots'));
    st.zombieBots = Number.isFinite(zb) ? Math.max(0, Math.min(3, Math.round(zb))) : 0;
    modified = true;
  }
  if (params.get('mute') === '1') {
    st.settings.audioMuted = true;
    audio.setVolumes({ muted: true });
    modified = true;
  }
  if (modified || forceSave) saveState({ immediate: true });
  const autoBench = params.get('bench') === '1';
  return { quickPlay: params.get('quickplay') === '1' || autoBench, autoBench };
}

let preloadDone = false;
let preloadPromise = null;

async function boot() {
  const params = new URLSearchParams(window.location.search);
  const isReset = params.get('reset') === '1';
  if (isReset) {
    await loadStateAsync({ skipDisk: true });
    resetState();
  } else {
    await loadStateAsync();
  }
  const { quickPlay, autoBench } = applyArchQueryParams(isReset);
  document.body.classList.toggle('perf-no-blur', !getState().settings.blurUI);

  document.querySelectorAll('.nav-btn').forEach((btn) => {
    btn.onclick = () => {
      audio.playUiClick();
      showView(btn.dataset.view);
    };
  });

  preloadPromise = assetManager.preloadVerticalSlice().then((ok) => {
    preloadDone = true;
    if (ok) {
      invalidateAllWeaponThumbnails();
      const actions = buildActions();
      if (currentView === 'gunsmith' && armoryScene) {
        renderGunsmith(document.getElementById('gunsmith-ui'), armoryScene, activeGunsmithWeaponId, actions);
      } else if (currentView === 'lobby') {
        renderLobby(document.getElementById('view-lobby'), actions);
      } else if (currentView === 'armory') {
        renderArmory(document.getElementById('view-armory'), actions);
      }
    }
    return ok;
  });

  if (autoBench) {
    await preloadPromise;
    triggerBenchmarkFlow({ restart: true, label: 'query-bench' });
  } else if (quickPlay) {
    await preloadPromise;
    startMatch();
  } else {
    showView('lobby');
  }
}

// Expose read-only telemetry & E2E hooks
window.__ARCH_STRIKE__ = {
  getView: () => currentView,
  getHudData: () => lastHudData,
  getState,
  getHardwareInfo: () => probeHardware(),
  getAssetStats: () => ({ ...assetManager.getStats(), ready: preloadDone }),
  whenReady: () => preloadPromise || Promise.resolve(true),
  getPerfStats: () => (fpsEngine ? fpsEngine.getPerfStats() : null),
  getEngineDebug: () => (fpsEngine ? fpsEngine.getDebugSnapshot() : null),
  getGunsmithDebug: () => ({
    active: Boolean(armoryScene),
    isHealthy: armoryScene ? armoryScene.isHealthy() : false,
    isContextLost: armoryScene ? armoryScene.isContextLost() : false,
    contextLossCount: armoryScene ? armoryScene.contextLossCount : 0,
    focus: armoryScene ? armoryScene.getFocusDebug() : null,
    hasModel: Boolean(armoryScene?.currentModel),
    canvasCount: document.querySelectorAll('#gunsmith-canvas-wrap canvas').length,
    glCanvasCount: document.querySelectorAll('#gunsmith-canvas-wrap canvas, #fps-canvas-wrap canvas').length,
  }),
  setDebugPose: (opts) => (fpsEngine ? fpsEngine.setDebugPose(opts) : null),
  getLastBenchmark: () => lastBenchmarkReport,
  runBenchmark: (opts) => triggerBenchmarkFlow(opts),
  showView,
  startMatch,
};

boot();
