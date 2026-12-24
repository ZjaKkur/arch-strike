// Orquestador principal SPA de Arch Strike Version 1
import {
  loadState, getState, getActiveLoadout, saveState, applyGraphicsPreset, resetState, HUD_THEMES, GAME_MODES, GRAPHICS_PRESETS,
} from './state/gameState.js';
import { MAP_BY_ID } from './maps/mapCatalog.js';
import { ArmoryScene } from './engine/armoryScene.js';
import { FpsEngine } from './engine/fpsEngine.js';
import { renderLobby } from './ui/lobbyUI.js';
import { renderArmory } from './ui/armoryUI.js';
import { renderGunsmith } from './ui/gunsmithUI.js';
import { renderHud, renderScoreboard, renderWeaponWheel } from './ui/hudUI.js';
import { renderSettings } from './ui/settingsUI.js';
import { audio } from './audio/audioEngine.js';

let currentView = 'lobby';
let activeGunsmithWeaponId = 'm4a1';
let armoryScene = null;
let fpsEngine = null;
let lastHudData = null;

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

  if (viewId !== 'gunsmith' && armoryScene) armoryScene.stop();
  if (viewId !== 'game' && fpsEngine) {
    fpsEngine.dispose();
    fpsEngine = null;
  }

  const actions = buildActions();
  if (viewId === 'lobby') {
    renderLobby(document.getElementById('view-lobby'), actions);
  } else if (viewId === 'armory') {
    renderArmory(document.getElementById('view-armory'), actions);
  } else if (viewId === 'gunsmith') {
    if (!armoryScene) {
      armoryScene = new ArmoryScene(document.getElementById('gunsmith-canvas-wrap'));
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
  };
}

function applyArchQueryParams() {
  const params = new URLSearchParams(window.location.search);
  const st = getState();
  if (params.get('reset') === '1') resetState();
  const perfParam = params.get('perf');
  if (perfParam && GRAPHICS_PRESETS[perfParam]) applyGraphicsPreset(perfParam);
  const modeParam = params.get('mode');
  if (modeParam && GAME_MODES.some((m) => m.id === modeParam)) st.selectedMode = modeParam;
  const mapParam = params.get('map');
  if (mapParam && MAP_BY_ID[mapParam]) st.selectedMap = mapParam;
  const hudParam = params.get('hud');
  if (hudParam && HUD_THEMES.some((h) => h.id === hudParam)) st.settings.hudTheme = hudParam;
  if (params.get('zbots') !== null) {
    const zb = Number(params.get('zbots'));
    st.zombieBots = Number.isFinite(zb) ? Math.max(0, Math.min(3, Math.round(zb))) : 0;
  }
  if (params.get('mute') === '1') {
    st.settings.audioMuted = true;
    audio.setVolumes({ muted: true });
  }
  saveState();
  return params.get('quickplay') === '1';
}

function boot() {
  loadState();
  const quickPlay = applyArchQueryParams();
  document.body.classList.toggle('perf-no-blur', !getState().settings.blurUI);

  document.querySelectorAll('.nav-btn').forEach((btn) => {
    btn.onclick = () => {
      audio.playUiClick();
      showView(btn.dataset.view);
    };
  });

  if (quickPlay) startMatch();
  else showView('lobby');
}

// Expose tiny debug hook for automated E2E inspection (read-only state info)
window.__ARCH_STRIKE__ = {
  getView: () => currentView,
  getHudData: () => lastHudData,
  getState,
  showView,
  startMatch,
};

boot();
