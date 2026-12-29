// Menú Configuración con 5 pestañas: HUD (selector tema + diseñador de mira), Gráficos (5 perfiles + control granular + benchmark),
// Controles, Audio y Juego (bots, sandbox, importar/exportar JSON, reinicio).
import {
  getState, saveState, resetState, HUD_THEMES, GRAPHICS_PRESETS,
  applyGraphicsPreset, updateCustomGraphicsSetting, exportStateJson, importStateJson,
} from '../state/gameState.js';
import { probeHardware } from '../engine/hardwareProbe.js';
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

const AA_LABELS = [
  ['off', 'Desactivado'],
  ['msaa', 'MSAA Nativo'],
  ['fxaa', 'FXAA'],
];

const SHADOW_LABELS = [
  ['off', 'Sin sombras'],
  ['blob', 'Blob ligera'],
  ['low', 'Bajas (1K)'],
  ['medium', 'Medias (2K)'],
  ['high', 'Altas (2K+)'],
];

const IBL_LABELS = [
  ['off', 'Off'],
  ['low', 'Baja'],
  ['high', 'Alta'],
];

const DENSITY_LABELS = [
  ['low', 'Baja'],
  ['medium', 'Media'],
  ['high', 'Alta'],
];

const POST_LABELS = [
  ['off', 'Off'],
  ['light', 'Ligero'],
  ['ultra', 'Ultra (Bloom)'],
];

export function renderSettings(container, actions) {
  const st = getState();
  const s = st.settings;
  const ch = s.crosshair;
  const hw = probeHardware();
  const lastBench = actions.getLastBenchmark?.() || null;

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
    const recPreset = GRAPHICS_PRESETS[hw.recommendedPreset] || GRAPHICS_PRESETS.balanced;
    const isCustom = s.graphicsPreset === 'custom';
    const postLocked = s.graphicsPreset === 'ultra_low' || s.graphicsPreset === 'performance' || s.graphicsPreset === 'balanced';
    const benchSummaryHtml = lastBench
      ? `<div class="bench-summary-line">Último: <strong>${lastBench.metrics.fpsAvg} FPS</strong> avg • p95 low <strong>${lastBench.metrics.fpsP95Low}</strong> • 1% low <strong>${lastBench.metrics.fps1Low}</strong> • ${lastBench.metrics.drawCallsAvg} draws • ${lastBench.metrics.trianglesAvg} tris • VRAM est. ${lastBench.memory.estVramMB} MB</div>`
      : `<div class="bench-summary-line" style="color:var(--muted);">Aún no se ha ejecutado un benchmark en esta sesión.</div>`;

    bodyHtml = `
      <div class="hw-probe-banner">
        <div class="hw-probe-main">
          <div>
            <div class="hw-probe-title">Hardware detectado: <span>${escapeHtml(hw.summaryLabel)}</span></div>
            <div class="hw-probe-meta">
              MAX_TEX ${hw.maxTextureSize} • Aniso máx. ${hw.maxAnisotropy}x • MSAA ${hw.maxSamples}x •
              HalfFloat ${hw.halfFloatColorBuffer ? 'Sí' : 'No'}
              ${hw.isSoftwareRenderer ? ' • <b class="tag-warn">Software</b>' : ''}
              ${hw.isLegacyGpu ? ' • <b class="tag-warn">Legacy</b>' : ''}
            </div>
          </div>
          <button class="btn-primary-sm" id="btn-apply-hw-rec">Aplicar Recomendado (${escapeHtml(recPreset.label.split(' (')[0])})</button>
        </div>
        ${hw.isWebKitMaskedGpu ? `<div class="hw-optimus-warn">WebKit2GTK en Linux detectado: el navegador enmascara la GPU real como "Apple GPU" por privacidad. Se recomienda el perfil <strong>Rendimiento</strong> (ideal para ThinkPad T420; puedes cambiarlo en cualquier momento).</div>` : ''}
        ${hw.isIntegratedOnWindows ? `<div class="hw-optimus-warn">Aviso Windows: se detectó GPU integrada o renderizador por software. Para máximo rendimiento en laptops Optimus (ej. ThinkPad P50 / Quadro M2000M), asigna el navegador/ejecutable a la GPU dedicada en Configuración de Gráficos de Windows.</div>` : ''}
      </div>

      <div class="panel-title">
        <span>Perfiles Gráficos (5 Niveles Escalables)</span>
        <span class="preset-status-badge ${isCustom ? 'custom' : ''}">${isCustom ? 'Estado: Personalizado' : `Activo: ${escapeHtml(GRAPHICS_PRESETS[s.graphicsPreset]?.label.split(' (')[0] || s.graphicsPreset)}`}</span>
      </div>
      <div class="hud-theme-cards five-cols">
        ${Object.entries(GRAPHICS_PRESETS).map(([id, p]) => `
          <button class="hud-theme-card ${s.graphicsPreset === id ? 'active' : ''}" data-preset="${id}">
            <strong style="font-size:12px;">${escapeHtml(p.label)}</strong>
            <span style="font-size:10px;color:var(--muted);line-height:1.3;">
              ${Math.round(p.renderScale * 100)}% • AA ${p.antialiasMode.toUpperCase()} • Sombras ${p.shadows}<br/>
              IBL ${p.iblQuality} • Tex ${p.textureQuality}px • ${p.maxFps ? `${p.maxFps} FPS` : 'Sin límite'}
            </span>
          </button>
        `).join('')}
      </div>

      <div class="panel-title"><span>Ajustes Granulares</span><span style="font-size:10px;color:var(--muted);text-transform:none;letter-spacing:0;">Texturas, sombras, IBL y MSAA se aplican al iniciar/reiniciar partida.</span></div>
      <div class="set-grid">
        <div class="set-field">
          <label>Escala de Render 3D <span>${Math.round(s.renderScale * 100)}%</span></label>
          <input type="range" id="set-scale" min="50" max="100" step="5" value="${Math.round(s.renderScale * 100)}" />
        </div>
        <div class="set-field">
          <label>Antialiasing ${s.postProcessing !== 'off' ? '<small style="color:var(--amber);">FXAA auto</small>' : ''}</label>
          <div class="chip-group">
            ${AA_LABELS.map(([id, lbl]) => {
              const disabled = id === 'msaa' && s.postProcessing !== 'off';
              return `<button class="chip-btn ${s.antialiasMode === id ? 'active' : ''}" data-aa="${id}" ${disabled ? 'disabled title="Con post-procesado activo se usa FXAA para evitar conflicto MSAA."' : ''}>${lbl}</button>`;
            }).join('')}
          </div>
        </div>
        <div class="set-field">
          <label>Calidad de Texturas</label>
          <div class="chip-group">
            ${[256, 512, 1024].map((q) => `<button class="chip-btn ${Number(s.textureQuality) === q ? 'active' : ''}" data-texq="${q}">${q}px</button>`).join('')}
          </div>
        </div>
        <div class="set-field">
          <label>Filtro Anisotrópico</label>
          <div class="chip-group">
            ${[1, 2, 4, 8, 16].map((a) => `<button class="chip-btn ${Number(s.anisotropy) === a ? 'active' : ''}" data-aniso="${a}">${a}x</button>`).join('')}
          </div>
        </div>
        <div class="set-field">
          <label>Sombras</label>
          <div class="chip-group">
            ${SHADOW_LABELS.map(([id, lbl]) => `<button class="chip-btn ${s.shadows === id ? 'active' : ''}" data-shadow="${id}">${lbl}</button>`).join('')}
          </div>
        </div>
        <div class="set-field">
          <label>Distancia de Sombras <span>${s.shadowDistance}m</span></label>
          <input type="range" id="set-shdist" min="0" max="160" step="10" value="${s.shadowDistance}" />
        </div>
        <div class="set-field">
          <label>Iluminación IBL (PMREM)</label>
          <div class="chip-group">
            ${IBL_LABELS.map(([id, lbl]) => `<button class="chip-btn ${s.iblQuality === id ? 'active' : ''}" data-ibl="${id}">${lbl}</button>`).join('')}
          </div>
        </div>
        <div class="set-field">
          <label>Densidad de Props / Detalle</label>
          <div class="chip-group">
            ${DENSITY_LABELS.map(([id, lbl]) => `<button class="chip-btn ${s.propDensity === id ? 'active' : ''}" data-density="${id}">${lbl}</button>`).join('')}
          </div>
        </div>
        <div class="set-field">
          <label>Sesgo LOD <span>${Number(s.lodBias).toFixed(2)}</span></label>
          <input type="range" id="set-lodbias" min="0.6" max="1.8" step="0.1" value="${s.lodBias}" />
        </div>
        <div class="set-field">
          <label>Partículas y Presupuesto <span>${s.particleBudget}</span></label>
          <div class="chip-group">
            <button class="chip-btn ${s.particles ? 'active' : ''}" id="tog-particles">${s.particles ? 'Activas' : 'Off'}</button>
          </div>
          <input type="range" id="set-pbudget" min="0" max="160" step="16" value="${s.particleBudget}" />
        </div>
        <div class="set-field">
          <label>Post-Procesado ${postLocked ? '<small style="color:var(--muted);">Off en preset</small>' : ''}</label>
          <div class="chip-group">
            ${POST_LABELS.map(([id, lbl]) => `<button class="chip-btn ${s.postProcessing === id ? 'active' : ''}" data-post="${id}">${lbl}</button>`).join('')}
          </div>
        </div>
        <div class="set-field">
          <label>Distancia de Visión <span>${s.viewDistance}m</span></label>
          <input type="range" id="set-vdist" min="90" max="320" step="10" value="${s.viewDistance}" />
        </div>
        <div class="set-field">
          <label>Límite de FPS</label>
          <div class="chip-group">
            ${[0, 30, 45, 60, 120, 144].map((f) => `<button class="chip-btn ${Number(s.maxFps) === f ? 'active' : ''}" data-maxfps="${f}">${f === 0 ? 'Sin lím.' : f}</button>`).join('')}
          </div>
        </div>
        <div class="set-field">
          <label>Escalado Dinámico</label>
          <div class="chip-group">
            <button class="chip-btn ${s.dynamicScaling ? 'active' : ''}" id="tog-dynscale">${s.dynamicScaling ? 'Activado' : 'Desactivado'}</button>
            ${[30, 45, 60].map((tf) => `<button class="chip-btn ${Number(s.dynamicTargetFps) === tf ? 'active' : ''}" data-dyntgt="${tf}">${tf} FPS</button>`).join('')}
          </div>
        </div>
        <div class="set-field">
          <label>Campo de Visión (FOV) <span>${s.fov}°</span></label>
          <input type="range" id="set-fov" min="65" max="115" value="${s.fov}" />
        </div>
        <div class="set-field">
          <label>UI y Ventana Arch Linux</label>
          <div class="chip-group">
            <button class="chip-btn ${s.blurUI ? 'active' : ''}" id="tog-blur">Blur UI</button>
            <button class="btn-secondary" id="btn-arch-fs">Pantalla Completa</button>
            <button class="btn-secondary" id="btn-arch-t420">1366×768</button>
          </div>
        </div>
      </div>

      <div class="bench-panel">
        <div>
          <strong style="font-size:13px;color:var(--accent);">Benchmark Reproducible Multi-Equipo</strong>
          ${benchSummaryHtml}
        </div>
        <div class="chip-group">
          <button class="btn-primary-sm" id="btn-run-bench">Ejecutar Benchmark (1.5s + 3.5s)</button>
          <button class="btn-secondary" id="btn-export-bench" ${lastBench ? '' : 'disabled'}>Exportar Último JSON</button>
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
        <div class="set-field" style="grid-column: 1 / -1;">
          <label>Asignación de Teclas Rápidas</label>
          <div style="font-size:11px;color:var(--muted);line-height:1.75;background:var(--bg-3);padding:8px 10px;border-radius:6px;border:1px solid var(--line);">
            <kbd>F</kbd> Linterna táctica (On/Off) • <kbd>L</kbd> Táctico • <kbd>G</kbd> Letal • <kbd>Q</kbd> Última arma • <kbd>E</kbd> Recoger arma / Suministros / Estaciones<br/>
            <kbd>I</kbd> Inspeccionar arma • <kbd>R</kbd> Recargar • <kbd>1/2/3</kbd> Primaria / Secundaria / C/C • <kbd>5/6/7</kbd> Rachas • <kbd>Tab</kbd> Marcador • <kbd>Alt/B</kbd> Rueda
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
          ['graphics', 'Gráficos y Hardware'],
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

  const applyCustom = (key, val, rerender = true) => {
    updateCustomGraphicsSetting(key, val);
    actions.onGraphicsChanged?.(key);
    if (rerender) renderSettings(container, actions);
  };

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
          else if (id === '#set-vdist' || id === '#set-shdist') span.textContent = `${el.value}m`;
          else if (id === '#set-sens' || id === '#set-ads-sens' || id === '#set-lodbias') span.textContent = Number(el.value).toFixed(2);
          else if (id === '#set-bots' || id === '#set-pbudget') span.textContent = `${el.value}`;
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
  bindRange('#set-scale', (v) => { applyCustom('renderScale', v / 100, false); });
  bindRange('#set-shdist', (v) => { applyCustom('shadowDistance', v, false); });
  bindRange('#set-lodbias', (v) => { applyCustom('lodBias', v, false); });
  bindRange('#set-pbudget', (v) => { applyCustom('particleBudget', v, false); });
  bindRange('#set-fov', (v) => { s.fov = v; });
  bindRange('#set-vdist', (v) => { applyCustom('viewDistance', v, false); });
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

  const togParticles = container.querySelector('#tog-particles');
  if (togParticles) togParticles.onclick = () => applyCustom('particles', !s.particles);
  const togDyn = container.querySelector('#tog-dynscale');
  if (togDyn) togDyn.onclick = () => applyCustom('dynamicScaling', !s.dynamicScaling);
  const togBlur = container.querySelector('#tog-blur');
  if (togBlur) togBlur.onclick = () => applyCustom('blurUI', !s.blurUI);

  const recBtn = container.querySelector('#btn-apply-hw-rec');
  if (recBtn) {
    recBtn.onclick = () => {
      applyGraphicsPreset(hw.recommendedPreset);
      actions.onGraphicsChanged?.('preset');
      renderSettings(container, actions);
    };
  }
  container.querySelectorAll('[data-preset]').forEach((b) => {
    b.onclick = () => {
      applyGraphicsPreset(b.dataset.preset);
      actions.onGraphicsChanged?.('preset');
      renderSettings(container, actions);
    };
  });
  container.querySelectorAll('[data-aa]').forEach((b) => {
    b.onclick = () => applyCustom('antialiasMode', b.dataset.aa);
  });
  container.querySelectorAll('[data-texq]').forEach((b) => {
    b.onclick = () => applyCustom('textureQuality', Number(b.dataset.texq));
  });
  container.querySelectorAll('[data-aniso]').forEach((b) => {
    b.onclick = () => applyCustom('anisotropy', Number(b.dataset.aniso));
  });
  container.querySelectorAll('[data-shadow]').forEach((b) => {
    b.onclick = () => applyCustom('shadows', b.dataset.shadow);
  });
  container.querySelectorAll('[data-ibl]').forEach((b) => {
    b.onclick = () => applyCustom('iblQuality', b.dataset.ibl);
  });
  container.querySelectorAll('[data-density]').forEach((b) => {
    b.onclick = () => applyCustom('propDensity', b.dataset.density);
  });
  container.querySelectorAll('[data-post]').forEach((b) => {
    b.onclick = () => applyCustom('postProcessing', b.dataset.post);
  });
  container.querySelectorAll('[data-maxfps]').forEach((b) => {
    b.onclick = () => applyCustom('maxFps', Number(b.dataset.maxfps));
  });
  container.querySelectorAll('[data-dyntgt]').forEach((b) => {
    b.onclick = () => applyCustom('dynamicTargetFps', Number(b.dataset.dyntgt));
  });

  const runBenchBtn = container.querySelector('#btn-run-bench');
  if (runBenchBtn) {
    runBenchBtn.onclick = () => actions.onBenchmarkRequest?.();
  }
  const expBenchBtn = container.querySelector('#btn-export-bench');
  if (expBenchBtn) {
    expBenchBtn.onclick = () => actions.onExportBenchmark?.();
  }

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
