// Menú Configuración con 5 pestañas: HUD (selector tema + diseñador de mira), Gráficos (perfiles ThinkPad T420),
// Controles, Audio y Juego (bots, sandbox, importar/exportar JSON, reinicio).
import {
  getState, saveState, resetState, HUD_THEMES, GRAPHICS_PRESETS,
  applyGraphicsPreset, exportStateJson, importStateJson,
} from '../state/gameState.js';
import { buildCrosshairHtml } from './hudUI.js';
import { audio } from '../audio/audioEngine.js';
import { escapeHtml } from '../utils/dispose3d.js';

let setTab = 'hud';
let importStatusMsg = '';

const CH_STYLE_LABELS = [
  ['cross', 'Cruz'],
  ['dot', 'Punto'],
  ['t_shape', 'Forma T'],
  ['circle', 'Círculo'],
  ['dynamic', 'Dinámica'],
];

export function renderSettings(container, actions) {
  const st = getState();
  const s = st.settings;
  const ch = s.crosshair;

  let bodyHtml = '';
  if (setTab === 'hud') {
    bodyHtml = `
      <div class="panel-title"><span>Selector de Estilo de HUD</span></div>
      <div class="hud-theme-cards">
        ${HUD_THEMES.map((t) => `
          <button class="hud-theme-card ${s.hudTheme === t.id ? 'active' : ''}" data-hud-theme="${t.id}">
            <strong style="font-size:14px;color:${s.hudTheme === t.id ? 'var(--accent)' : 'var(--text)'};">${t.name}</strong>
            <span style="font-size:11px;color:var(--muted);line-height:1.35;">${t.desc}</span>
          </button>
        `).join('')}
      </div>
      <div class="panel-title"><span>Diseñador de Mira (Crosshair)</span></div>
      <div class="set-grid">
        <div class="set-field">
          <label>Estilo</label>
          <div class="chip-group">
            ${CH_STYLE_LABELS.map(([id, lbl]) => `<button class="chip-btn ${ch.style === id ? 'active' : ''}" data-ch-style="${id}">${lbl}</button>`).join('')}
          </div>
        </div>
        <div class="set-field">
          <label>Color <span>${escapeHtml(ch.color)}</span></label>
          <input type="color" id="set-ch-color" value="${escapeHtml(ch.color)}" style="width:100%;height:30px;border:none;background:none;" />
        </div>
        <div class="set-field">
          <label>Tamaño <span>${ch.size}px</span></label>
          <input type="range" id="set-ch-size" min="3" max="18" value="${ch.size}" />
        </div>
        <div class="set-field">
          <label>Apertura (Gap) <span>${ch.gap}px</span></label>
          <input type="range" id="set-ch-gap" min="0" max="16" value="${ch.gap}" />
        </div>
        <div class="set-field">
          <label>Grosor y Punto <span>${ch.thickness || 2}px</span></label>
          <input type="range" id="set-ch-thick" min="1" max="5" value="${ch.thickness || 2}" />
          <div class="chip-group" style="margin-top:4px;">
            <button class="chip-btn ${ch.dot ? 'active' : ''}" id="tog-ch-dot">Punto Central</button>
            <button class="chip-btn ${ch.outline ? 'active' : ''}" id="tog-ch-out">Contorno</button>
          </div>
        </div>
        <div class="set-field">
          <label>Opacidad HUD <span>${Math.round(s.hudOpacity * 100)}%</span></label>
          <input type="range" id="set-hud-op" min="40" max="100" value="${Math.round(s.hudOpacity * 100)}" />
        </div>
        <div class="set-field">
          <label>Opciones HUD</label>
          <div class="chip-group">
            <button class="chip-btn ${s.showMinimap ? 'active' : ''}" id="tog-minimap">Minimapa</button>
            <button class="chip-btn ${s.showKillfeed ? 'active' : ''}" id="tog-kf">Killfeed</button>
            <button class="chip-btn ${s.showDamageNumbers ? 'active' : ''}" id="tog-dmg">Daño</button>
            <button class="chip-btn ${s.showFps ? 'active' : ''}" id="tog-fps">FPS</button>
          </div>
        </div>
      </div>
      <div class="ch-preview-box">${buildCrosshairHtml(ch, false, ch.style === 'dynamic' ? 4 : 0)}</div>
    `;
  } else if (setTab === 'graphics') {
    bodyHtml = `
      <div class="panel-title"><span>Perfiles de Rendimiento (Optimizado ThinkPad T420 / Intel HD 3000)</span></div>
      <div class="hud-theme-cards">
        ${Object.entries(GRAPHICS_PRESETS).map(([id, p]) => `
          <button class="hud-theme-card ${s.graphicsPreset === id ? 'active' : ''}" data-preset="${id}">
            <strong style="font-size:13px;">${p.label}</strong>
            <span style="font-size:10px;color:var(--muted);">Escala ${Math.round(p.renderScale * 100)}% • ${p.maxFps ? `${p.maxFps} FPS` : 'Sin límite'} • ${p.performanceMode ? 'Lambert rápido' : 'PBR'}</span>
          </button>
        `).join('')}
      </div>
      <div class="set-grid">
        <div class="set-field">
          <label>Escala de Render 3D <span>${Math.round(s.renderScale * 100)}%</span></label>
          <input type="range" id="set-scale" min="50" max="100" step="5" value="${Math.round(s.renderScale * 100)}" />
        </div>
        <div class="set-field">
          <label>Campo de Visión (FOV) <span>${s.fov}°</span></label>
          <input type="range" id="set-fov" min="65" max="115" value="${s.fov}" />
        </div>
        <div class="set-field">
          <label>Distancia de Visión <span>${s.viewDistance}m</span></label>
          <input type="range" id="set-vdist" min="90" max="280" step="10" value="${s.viewDistance}" />
        </div>
        <div class="set-field">
          <label>Ventana Arch Linux</label>
          <div class="chip-group">
            <button class="btn-secondary" id="btn-arch-fs">Pantalla Completa (F11)</button>
            <button class="btn-secondary" id="btn-arch-t420">1366×768</button>
          </div>
        </div>
      </div>
    `;
  } else if (setTab === 'controls') {
    bodyHtml = `
      <div class="panel-title"><span>Controles y Sensibilidad</span></div>
      <div class="set-grid">
        <div class="set-field">
          <label>Sensibilidad de Ratón <span>${s.sensitivity.toFixed(2)}</span></label>
          <input type="range" id="set-sens" min="0.2" max="3.0" step="0.05" value="${s.sensitivity}" />
        </div>
        <div class="set-field">
          <label>Multiplicador ADS <span>${s.adsSensMult.toFixed(2)}</span></label>
          <input type="range" id="set-ads-sens" min="0.2" max="1.2" step="0.05" value="${s.adsSensMult}" />
        </div>
        <div class="set-field">
          <label>Opciones</label>
          <div class="chip-group">
            <button class="chip-btn ${s.invertY ? 'active' : ''}" id="tog-invy">Invertir Eje Y</button>
            <button class="chip-btn ${s.toggleAds ? 'active' : ''}" id="tog-ads">ADS con Clic</button>
          </div>
        </div>
      </div>
    `;
  } else if (setTab === 'audio') {
    bodyHtml = `
      <div class="panel-title"><span>Audio Procedural Web Audio API</span></div>
      <div class="set-grid">
        <div class="set-field">
          <label>Volumen General <span>${Math.round(s.audioMaster * 100)}%</span></label>
          <input type="range" id="set-aud-master" min="0" max="100" value="${Math.round(s.audioMaster * 100)}" />
        </div>
        <div class="set-field">
          <label>Efectos (SFX) <span>${Math.round(s.audioSfx * 100)}%</span></label>
          <input type="range" id="set-aud-sfx" min="0" max="100" value="${Math.round(s.audioSfx * 100)}" />
        </div>
        <div class="set-field">
          <label>Silenciar</label>
          <button class="chip-btn ${s.audioMuted ? 'active' : ''}" id="tog-mute">${s.audioMuted ? 'AUDIO SILENCIADO' : 'Silenciar Audio'}</button>
        </div>
      </div>
    `;
  } else {
    bodyHtml = `
      <div class="panel-title"><span>Partida, Bots y Datos</span></div>
      <div class="set-grid">
        <div class="set-field">
          <label>Nombre de Operador</label>
          <input id="set-pname" maxlength="24" value="${escapeHtml(st.profile.name)}" style="padding:6px 8px;border-radius:5px;background:var(--bg-3);border:1px solid var(--line);" />
        </div>
        <div class="set-field">
          <label>Total de Bots (TDM/DOM/CTF/FFA) <span>${s.botCount}</span></label>
          <input type="range" id="set-bots" min="4" max="18" step="2" value="${s.botCount}" />
        </div>
        <div class="set-field">
          <label>Dificultad IA</label>
          <div class="chip-group">
            ${['easy', 'normal', 'hard'].map((d) => `<button class="chip-btn ${s.botDifficulty === d ? 'active' : ''}" data-diff="${d}">${d === 'easy' ? 'Fácil' : d === 'hard' ? 'Veterano' : 'Normal'}</button>`).join('')}
          </div>
        </div>
        <div class="set-field">
          <label>Sandbox y Créditos</label>
          <div class="chip-group">
            <button class="btn-secondary" id="btn-add-credits">+50,000 Créditos</button>
            <button class="btn-secondary" id="btn-reset-all" style="color:#f87171;">Reiniciar Todo</button>
          </div>
        </div>
        <div class="set-field">
          <label>Respaldo JSON</label>
          <div class="chip-group">
            <button class="btn-secondary" id="btn-export-json">Exportar</button>
            <button class="btn-secondary" id="btn-import-json">Importar</button>
          </div>
          ${importStatusMsg ? `<span style="font-size:11px;color:var(--accent);">${escapeHtml(importStatusMsg)}</span>` : ''}
        </div>
      </div>
    `;
  }

  container.innerHTML = `
    <div class="settings-wrap">
      <div class="set-nav">
        ${[
          ['hud', 'HUD y Mira'],
          ['graphics', 'Gráficos y T420'],
          ['controls', 'Controles'],
          ['audio', 'Audio'],
          ['game', 'Juego y Datos'],
        ].map(([id, lbl]) => `<button class="set-nav-btn ${setTab === id ? 'active' : ''}" data-stab="${id}">${lbl}</button>`).join('')}
      </div>
      <div class="set-body">${bodyHtml}</div>
    </div>
  `;

  container.querySelectorAll('[data-stab]').forEach((b) => {
    b.onclick = () => { setTab = b.dataset.stab; renderSettings(container, actions); };
  });
  container.querySelectorAll('[data-hud-theme]').forEach((b) => {
    b.onclick = () => {
      s.hudTheme = b.dataset.hudTheme;
      saveState();
      actions.refreshHeader?.();
      renderSettings(container, actions);
    };
  });
  container.querySelectorAll('[data-ch-style]').forEach((b) => {
    b.onclick = () => { ch.style = b.dataset.chStyle; saveState(); renderSettings(container, actions); };
  });
  const bindRange = (id, cb) => {
    const el = container.querySelector(id);
    if (el) {
      el.oninput = () => {
        cb(Number(el.value));
        saveState();
        const span = el.previousElementSibling?.querySelector('span');
        if (span) {
          if (id === '#set-hud-op' || id === '#set-scale' || id === '#set-aud-master' || id === '#set-aud-sfx') span.textContent = `${el.value}%`;
          else if (id === '#set-fov') span.textContent = `${el.value}°`;
          else if (id === '#set-vdist') span.textContent = `${el.value}m`;
          else if (id === '#set-sens' || id === '#set-ads-sens') span.textContent = Number(el.value).toFixed(2);
          else if (id === '#set-bots') span.textContent = `${el.value}`;
        }
      };
    }
  };
  const chCol = container.querySelector('#set-ch-color');
  if (chCol) chCol.oninput = () => { ch.color = chCol.value; saveState(); renderSettings(container, actions); };
  bindRange('#set-ch-size', (v) => { ch.size = v; renderSettings(container, actions); });
  bindRange('#set-ch-gap', (v) => { ch.gap = v; renderSettings(container, actions); });
  bindRange('#set-ch-thick', (v) => { ch.thickness = v; renderSettings(container, actions); });
  bindRange('#set-hud-op', (v) => { s.hudOpacity = v / 100; });
  bindRange('#set-scale', (v) => { s.renderScale = v / 100; });
  bindRange('#set-fov', (v) => { s.fov = v; });
  bindRange('#set-vdist', (v) => { s.viewDistance = v; });
  bindRange('#set-sens', (v) => { s.sensitivity = v; });
  bindRange('#set-ads-sens', (v) => { s.adsSensMult = v; });
  bindRange('#set-aud-master', (v) => { s.audioMaster = v / 100; audio.setVolumes({ master: s.audioMaster }); });
  bindRange('#set-aud-sfx', (v) => { s.audioSfx = v / 100; audio.setVolumes({ sfx: s.audioSfx }); });
  bindRange('#set-bots', (v) => { s.botCount = v; });

  const tog = (id, fn) => { const el = container.querySelector(id); if (el) el.onclick = () => { fn(); saveState(); renderSettings(container, actions); }; };
  tog('#tog-ch-dot', () => { ch.dot = !ch.dot; });
  tog('#tog-ch-out', () => { ch.outline = !ch.outline; });
  tog('#tog-minimap', () => { s.showMinimap = !s.showMinimap; });
  tog('#tog-kf', () => { s.showKillfeed = !s.showKillfeed; });
  tog('#tog-dmg', () => { s.showDamageNumbers = !s.showDamageNumbers; });
  tog('#tog-fps', () => { s.showFps = !s.showFps; });
  tog('#tog-invy', () => { s.invertY = !s.invertY; });
  tog('#tog-ads', () => { s.toggleAds = !s.toggleAds; });
  tog('#tog-mute', () => { s.audioMuted = !s.audioMuted; audio.setVolumes({ muted: s.audioMuted }); });

  container.querySelectorAll('[data-preset]').forEach((b) => {
    b.onclick = () => { applyGraphicsPreset(b.dataset.preset); renderSettings(container, actions); };
  });
  container.querySelectorAll('[data-diff]').forEach((b) => {
    b.onclick = () => { s.botDifficulty = b.dataset.diff; saveState(); renderSettings(container, actions); };
  });
  const fsBtn = container.querySelector('#btn-arch-fs');
  if (fsBtn) {
    fsBtn.onclick = () => {
      if (window.webkit?.messageHandlers?.archWindow) {
        window.webkit.messageHandlers.archWindow.postMessage({ type: 'toggleFullscreen' });
      } else if (document.fullscreenElement) {
        document.exitFullscreen?.().catch(() => {});
      } else {
        document.documentElement.requestFullscreen?.().catch(() => {});
      }
    };
  }
  const t420Btn = container.querySelector('#btn-arch-t420');
  if (t420Btn) t420Btn.onclick = () => window.webkit?.messageHandlers?.archWindow?.postMessage({ type: 'setWindowSize', width: 1366, height: 768 });

  const pname = container.querySelector('#set-pname');
  if (pname) pname.onchange = () => { st.profile.name = pname.value.trim().slice(0, 24) || 'Operador'; saveState(); };
  const addC = container.querySelector('#btn-add-credits');
  if (addC) addC.onclick = () => { st.profile.credits += 50000; saveState(); actions.refreshHeader?.(); };
  const rst = container.querySelector('#btn-reset-all');
  if (rst) rst.onclick = () => { resetState(); importStatusMsg = 'Datos reiniciados.'; actions.refreshHeader?.(); renderSettings(container, actions); };
  const exp = container.querySelector('#btn-export-json');
  if (exp) {
    exp.onclick = () => {
      const blob = new Blob([exportStateJson()], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = 'arch-strike-save.json';
      a.click();
      setTimeout(() => URL.revokeObjectURL(url), 1500);
    };
  }
  const imp = container.querySelector('#btn-import-json');
  if (imp) {
    imp.onclick = () => {
      const inp = document.createElement('input');
      inp.type = 'file';
      inp.accept = '.json';
      inp.onchange = async () => {
        if (!inp.files?.[0]) return;
        try {
          importStateJson(await inp.files[0].text());
          importStatusMsg = '✓ Respaldo importado con éxito.';
          actions.refreshHeader?.();
        } catch (_err) {
          importStatusMsg = '✕ Error: archivo JSON no válido.';
        }
        renderSettings(container, actions);
      };
      inp.click();
    };
  }
}
