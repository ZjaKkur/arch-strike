// Vista Lobby: Selector de 7 modos (+ opción Zombies Solo / Bots de apoyo), 6 mapas CS/CoD y resumen de clase activa
import { GAME_MODES, getActiveLoadout, getState, getWeaponConfig, getWeaponDisplayInfo, saveState } from '../state/gameState.js';
import { MAP_CATALOG } from '../maps/mapCatalog.js';
import { WEAPON_BY_ID, MELEE_BY_ID, EQUIPMENT_BY_ID } from '../weapons/weaponCatalog.js';
import { renderWeaponThumbnail } from '../weapons/weaponThumbnailer.js';
import { escapeHtml } from '../utils/dispose3d.js';

export function renderLobby(container, actions) {
  const st = getState();
  const lo = getActiveLoadout();
  const pDef = WEAPON_BY_ID[lo.primary] || WEAPON_BY_ID.m4a1;
  const sDef = WEAPON_BY_ID[lo.secondary] || WEAPON_BY_ID.p320;
  const mDef = MELEE_BY_ID[lo.melee] || MELEE_BY_ID.kabar;
  const lDef = EQUIPMENT_BY_ID[lo.lethal] || EQUIPMENT_BY_ID.f1_frag;
  const tDef = EQUIPMENT_BY_ID[lo.tactical] || EQUIPMENT_BY_ID.flashbang;

  const pCfg = getWeaponConfig(pDef.id);
  const sCfg = getWeaponConfig(sDef.id);
  const mCfg = getWeaponConfig(mDef.id);
  const pDn = getWeaponDisplayInfo(pDef, pCfg);
  const sDn = getWeaponDisplayInfo(sDef, sCfg);
  const mDn = getWeaponDisplayInfo(mDef, mCfg);

  const pThumb = renderWeaponThumbnail(pDef, pCfg) || '';
  const sThumb = renderWeaponThumbnail(sDef, sCfg) || '';
  const mThumb = renderWeaponThumbnail(mDef, mCfg) || '';

  const modesHtml = GAME_MODES.map((m) => `
    <button class="mode-card ${st.selectedMode === m.id ? 'active' : ''}" data-mode="${m.id}">
      <span class="mode-tag">${m.short}</span>
      <span class="mode-name">${m.name}</span>
      <span class="mode-desc">${m.desc}</span>
    </button>
  `).join('');

  const zombieBox = st.selectedMode === 'zombies' ? `
    <div class="zombie-bots-box">
      <div>
        <div style="font-size:12px;font-weight:900;color:#4ade80;">MODO ZOMBIES — ESCUADRÓN</div>
        <div style="font-size:11px;color:var(--muted);">Juega en solitario o con bots de apoyo que te cubren.</div>
      </div>
      <div class="chip-group">
        ${[0, 1, 2, 3].map((n) => `
          <button class="chip-btn ${st.zombieBots === n ? 'active' : ''}" data-zbots="${n}">
            ${n === 0 ? 'Solitario' : `${n} Bot${n > 1 ? 's' : ''}`}
          </button>
        `).join('')}
      </div>
    </div>
  ` : '';

  const mapsHtml = MAP_CATALOG.map((mp) => `
    <button class="map-card ${st.selectedMap === mp.id ? 'active' : ''}" data-map="${mp.id}">
      <div class="map-preview" style="background:linear-gradient(160deg, ${mp.skyColor}, ${mp.minimapBg}); color:#0f172a;">
        <span>${mp.inspiration}</span>
      </div>
      <div class="map-name">${mp.name}</div>
      <div class="map-meta">${mp.sizeLabel} • ${mp.size}m</div>
    </button>
  `).join('');

  const activeModeObj = GAME_MODES.find((m) => m.id === st.selectedMode) || GAME_MODES[0];
  const activeMapObj = MAP_CATALOG.find((m) => m.id === st.selectedMap) || MAP_CATALOG[0];

  container.innerHTML = `
    <div class="lobby-wrap">
      <div style="display:flex;flex-direction:column;gap:14px;">
        <div class="panel">
          <div class="panel-title">
            <span>Modos de Juego (${GAME_MODES.length})</span>
            <span style="color:var(--amber);">${activeModeObj.name}</span>
          </div>
          <div class="modes-grid">${modesHtml}</div>
          ${zombieBox}
        </div>
        <div class="panel">
          <div class="panel-title">
            <span>Mapas Tácticos CS / CoD (${MAP_CATALOG.length})</span>
            <span style="color:var(--muted);">${activeMapObj.desc}</span>
          </div>
          <div class="maps-grid">${mapsHtml}</div>
        </div>
      </div>

      <div class="deploy-col">
        <div class="panel">
          <div class="panel-title">
            <span>Clase Activa — ${lo.name}</span>
            <button class="btn-secondary" id="lobby-open-armory">Cambiar en Armería</button>
          </div>
          <div class="loadout-summary-card">
            <div class="summary-row">
              <div><div class="summary-label">PRIMARIA</div><div class="summary-val">${escapeHtml(pDn.primary)}${pDn.hasCustom ? ` <span class="w-card-official">· ${escapeHtml(pDn.official)}</span>` : ''}</div></div>
              ${pThumb ? `<img class="summary-thumb" src="${pThumb}" alt="${escapeHtml(pDn.primary)}" />` : ''}
            </div>
            <div class="summary-row">
              <div><div class="summary-label">SECUNDARIA</div><div class="summary-val">${escapeHtml(sDn.primary)}${sDn.hasCustom ? ` <span class="w-card-official">· ${escapeHtml(sDn.official)}</span>` : ''}</div></div>
              ${sThumb ? `<img class="summary-thumb" src="${sThumb}" alt="${escapeHtml(sDn.primary)}" />` : ''}
            </div>
            <div class="summary-row">
              <div><div class="summary-label">CUERPO A CUERPO</div><div class="summary-val">${escapeHtml(mDn.primary)}${mDn.hasCustom ? ` <span class="w-card-official">· ${escapeHtml(mDn.official)}</span>` : ''}</div></div>
              ${mThumb ? `<img class="summary-thumb" src="${mThumb}" alt="${escapeHtml(mDn.primary)}" />` : ''}
            </div>
            <div class="summary-row">
              <div><div class="summary-label">LETAL / TÁCTICO</div><div class="summary-val">${lDef.name} • ${tDef.name}</div></div>
              <button class="btn-primary-sm" id="lobby-open-gunsmith">Gunsmith 3D</button>
            </div>
          </div>
          <div style="margin-top:12px;">
            <button class="btn-deploy" id="btn-deploy">DESPLEGAR AHORA</button>
          </div>
        </div>

        <div class="panel">
          <div class="panel-title"><span>Perfil y Controles Rápidos</span></div>
          <div style="display:grid;grid-template-columns:repeat(4,1fr);gap:8px;margin-bottom:10px;text-align:center;">
            <div class="ms-card"><div class="ms-val">${st.profile.kills}</div><div class="ms-lbl">BAJAS</div></div>
            <div class="ms-card"><div class="ms-val">${st.profile.deaths}</div><div class="ms-lbl">MUERTES</div></div>
            <div class="ms-card"><div class="ms-val">${st.profile.wins}</div><div class="ms-lbl">VICTORIAS</div></div>
            <div class="ms-card"><div class="ms-val">R${st.profile.zombiesBestWave}</div><div class="ms-lbl">ZOMBIES</div></div>
          </div>
          <div class="controls-mini">
            <kbd>WASD</kbd> Mover • <kbd>Shift</kbd> Sprint • <kbd>C</kbd>/<kbd>Ctrl</kbd> Agacharse / Slide • <kbd>Espacio</kbd> Salto / Slide-Hop<br/>
            <kbd>Click Izq</kbd> Disparar • <kbd>Click Der</kbd> Apuntar (ADS) • <kbd>R</kbd> Recargar • <kbd>I</kbd> Inspeccionar • <kbd>1/2/3</kbd> Cambiar arma<br/>
            <kbd>G</kbd>/<kbd>Q</kbd> Letal • <kbd>F</kbd> Táctico • <kbd>5/6/7</kbd> Rachas • <kbd>E</kbd> Estaciones Zombies • <kbd>Tab</kbd> Marcador • <kbd>Alt</kbd> Rueda GTA V
          </div>
        </div>
      </div>
    </div>
  `;

  container.querySelectorAll('.mode-card').forEach((btn) => {
    btn.onclick = () => {
      st.selectedMode = btn.dataset.mode;
      saveState();
      renderLobby(container, actions);
    };
  });
  container.querySelectorAll('[data-zbots]').forEach((btn) => {
    btn.onclick = () => {
      st.zombieBots = Number(btn.dataset.zbots);
      saveState();
      renderLobby(container, actions);
    };
  });
  container.querySelectorAll('.map-card').forEach((btn) => {
    btn.onclick = () => {
      st.selectedMap = btn.dataset.map;
      saveState();
      renderLobby(container, actions);
    };
  });
  container.querySelector('#lobby-open-armory').onclick = () => actions.goTo('armory');
  container.querySelector('#lobby-open-gunsmith').onclick = () => actions.openGunsmith(pDef.id);
  container.querySelector('#btn-deploy').onclick = () => actions.deploy();
}
