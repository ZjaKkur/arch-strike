// Vista Armería inspirada en las capturas de referencia de Combat Arena
// Columna izquierda: Primario + Personalizar, Secundario + Personalizar, Cuerpo a cuerpo, Letal, Táctico, 3 Rachas.
// Derecha: categorías, interruptor Armería Libre y grilla de tarjetas 3D con bordes por rareza.
import {
  WEAPON_CATALOG, WEAPON_CATEGORIES, MELEE_CATALOG, EQUIPMENT_CATALOG,
  KILLSTREAK_CATALOG, WEAPON_BY_ID, MELEE_BY_ID, EQUIPMENT_BY_ID,
} from '../weapons/weaponCatalog.js';
import { computeWeaponStats } from '../weapons/attachmentCatalog.js';
import { renderWeaponThumbnail } from '../weapons/weaponThumbnailer.js';
import {
  getState, getActiveLoadout, getWeaponConfig, getWeaponDisplayInfo, isWeaponUnlocked, unlockWeapon, saveState,
} from '../state/gameState.js';
import { escapeHtml } from '../utils/dispose3d.js';

let activeSlot = 'primary'; // primary | secondary | melee | lethal | tactical
let activeCategory = 'all';

function streakSvg(icon) {
  if (icon === 'radar') {
    return `<svg viewBox="0 0 24 24"><path d="M5 17a7 7 0 0 1 10-10"/><path d="M8 14a3 3 0 0 1 4-4"/><path d="M3 20h10"/><path d="M12 12l5-5"/><circle cx="17" cy="7" r="1.5"/></svg>`;
  }
  if (icon === 'drone') {
    return `<svg viewBox="0 0 24 24"><circle cx="5" cy="5" r="2.5"/><circle cx="19" cy="5" r="2.5"/><circle cx="5" cy="19" r="2.5"/><circle cx="19" cy="19" r="2.5"/><path d="M7 7l10 10M17 7L7 17"/><rect x="9.5" y="9.5" width="5" height="5" rx="1"/></svg>`;
  }
  return `<svg viewBox="0 0 24 24"><path d="M2 14l8-2 6-7 2 1-3 7 6 2-1 2-6-1-4 5-2-.5 2-5-7-1z"/></svg>`;
}

export function renderArmory(container, actions) {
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

  // Determine items to display on right grid
  let items = [];
  let showCats = false;
  if (activeSlot === 'primary') {
    showCats = true;
    const pool = WEAPON_CATALOG.filter((w) => w.slot === 'primary');
    items = activeCategory === 'all' ? pool : pool.filter((w) => w.category === activeCategory);
  } else if (activeSlot === 'secondary') {
    items = WEAPON_CATALOG.filter((w) => w.slot === 'secondary');
  } else if (activeSlot === 'melee') {
    items = MELEE_CATALOG;
  } else if (activeSlot === 'lethal') {
    items = EQUIPMENT_CATALOG.filter((e) => e.type === 'lethal');
  } else if (activeSlot === 'tactical') {
    items = EQUIPMENT_CATALOG.filter((e) => e.type === 'tactical');
  }

  const equippedId = lo[activeSlot];

  const catTabsHtml = showCats ? WEAPON_CATEGORIES.filter((c) => c.id !== 'pistol').map((c) => `
    <button class="cat-btn ${activeCategory === c.id ? 'active' : ''}" data-cat="${c.id}">${c.label}</button>
  `).join('') : `<span style="font-size:12px;font-weight:800;color:var(--accent);letter-spacing:1px;">
    ${activeSlot === 'secondary' ? 'ARMAS SECUNDARIAS / PISTOLAS' : activeSlot === 'melee' ? 'CUERPO A CUERPO / TERCIARIAS' : activeSlot === 'lethal' ? 'EQUIPAMIENTO LETAL' : 'EQUIPAMIENTO TÁCTICO'} (${items.length})
  </span>`;

  const cardsHtml = items.map((item) => {
    const isEquip = equippedId === item.id;
    const isEq = activeSlot === 'lethal' || activeSlot === 'tactical';
    const unlocked = isEq ? true : isWeaponUnlocked(item.id);
    const wCfg = isEq ? null : getWeaponConfig(item.id);
    const dn = isEq ? { primary: item.name, official: item.name, hasCustom: false } : getWeaponDisplayInfo(item, wCfg);
    const thumb = isEq ? '' : (renderWeaponThumbnail(item, wCfg) || '');
    const stats = isEq ? null : computeWeaponStats(item, wCfg);
    return `
      <div class="w-card rarity-${item.rarity || 'common'} ${isEquip ? 'equipped' : ''}" data-pick="${item.id}">
        ${isEquip ? '<div class="w-card-check">✓</div>' : ''}
        ${isEq ? `<div style="height:68px;display:grid;place-items:center;"><div style="width:42px;height:42px;border-radius:10px;background:${item.color};box-shadow:0 0 18px ${item.color}66;"></div></div>`
          : (thumb ? `<img class="w-card-img" src="${thumb}" alt="${escapeHtml(dn.primary)}" />` : '<div style="height:78px;"></div>')}
        <div class="w-card-foot">
          ${!unlocked ? `<span class="w-card-price">🔒 ◈ ${(item.price / 1000).toFixed(item.price % 1000 === 0 ? 0 : 1)}K</span>` : ''}
          <div class="w-card-name">${escapeHtml(dn.primary)}${dn.hasCustom ? `<span class="w-card-official"> · ${escapeHtml(dn.official)}</span>` : ''}</div>
          ${stats ? `
            <div class="w-card-bars">
              <div class="w-mini-bar" title="Daño"><i style="width:${stats.bars.damage}%"></i></div>
              <div class="w-mini-bar" title="Cadencia"><i style="width:${stats.bars.fireRate}%"></i></div>
              <div class="w-mini-bar" title="Alcance"><i style="width:${stats.bars.range}%"></i></div>
              <div class="w-mini-bar" title="Movilidad"><i style="width:${stats.bars.mobility}%"></i></div>
            </div>
          ` : `<div style="font-size:10px;color:var(--muted);line-height:1.2;">${item.desc.slice(0, 48)}</div>`}
        </div>
      </div>
    `;
  }).join('');

  container.innerHTML = `
    <div class="armory-layout">
      <div class="armory-left">
        <div class="loadout-tabs">
          ${st.loadouts.map((l, idx) => `
            <button class="lo-tab ${st.activeLoadout === idx ? 'active' : ''}" data-lo="${idx}">${idx + 1}. ${l.name.split(' ')[0]}</button>
          `).join('')}
        </div>

        <div class="slot-box ${activeSlot === 'primary' ? 'active' : ''}" data-slot="primary">
          <div class="slot-box-kicker">PRIMARIO</div>
          <div class="slot-box-name">${escapeHtml(pDn.primary)}${pDn.hasCustom ? `<span class="w-official-tag">${escapeHtml(pDn.official)}</span>` : ''}</div>
          ${pThumb ? `<img class="slot-box-img" src="${pThumb}" alt="${escapeHtml(pDn.primary)}" />` : ''}
          <div class="slot-box-actions">
            <button class="btn-primary-sm" data-customize="${pDef.id}">⚙ PERSONALIZAR</button>
          </div>
        </div>

        <div class="slot-box ${activeSlot === 'secondary' ? 'active' : ''}" data-slot="secondary">
          <div class="slot-box-kicker">SECUNDARIO</div>
          <div class="slot-box-name">${escapeHtml(sDn.primary)}${sDn.hasCustom ? `<span class="w-official-tag">${escapeHtml(sDn.official)}</span>` : ''}</div>
          ${sThumb ? `<img class="slot-box-img" src="${sThumb}" alt="${escapeHtml(sDn.primary)}" />` : ''}
          <div class="slot-box-actions">
            <button class="btn-primary-sm" data-customize="${sDef.id}">⚙ PERSONALIZAR</button>
          </div>
        </div>

        <div class="slot-box ${activeSlot === 'melee' ? 'active' : ''}" data-slot="melee">
          <div class="slot-box-kicker">CUERPO A CUERPO</div>
          <div class="slot-box-name">${escapeHtml(mDn.primary)}${mDn.hasCustom ? `<span class="w-official-tag">${escapeHtml(mDn.official)}</span>` : ''}</div>
          ${mThumb ? `<img class="slot-box-img" src="${mThumb}" alt="${escapeHtml(mDn.primary)}" />` : ''}
          <div class="slot-box-actions">
            <button class="btn-primary-sm" data-customize="${mDef.id}">⚙ PINTURA</button>
          </div>
        </div>

        <div class="slot-box ${activeSlot === 'lethal' ? 'active' : ''}" data-slot="lethal" style="min-height:60px;">
          <div class="slot-box-kicker">LETAL (Tecla G)</div>
          <div class="slot-box-name" style="font-size:15px;">${lDef.name}</div>
        </div>

        <div class="slot-box ${activeSlot === 'tactical' ? 'active' : ''}" data-slot="tactical" style="min-height:60px;">
          <div class="slot-box-kicker">TÁCTICO (Tecla F)</div>
          <div class="slot-box-name" style="font-size:15px;">${tDef.name}</div>
        </div>

        <div class="streaks-row">
          ${KILLSTREAK_CATALOG.map((k) => `
            <div class="streak-tile" title="${k.desc}">
              ${streakSvg(k.icon)}
              <div class="streak-name">${k.name}</div>
              <div class="streak-req">${k.kills} bajas • [${k.key}]</div>
            </div>
          `).join('')}
        </div>
      </div>

      <div class="armory-right">
        <div class="armory-toolbar">
          <div class="cat-tabs">${catTabsHtml}</div>
          <div style="display:flex;gap:8px;align-items:center;">
            <button class="sandbox-toggle" id="btn-sandbox-toggle">
              ${st.sandboxUnlockAll ? '✓ ARMERÍA LIBRE (TODO DESBLOQUEADO)' : 'MODO PROGRESIÓN (USAR CRÉDITOS)'}
            </button>
            <button class="btn-primary-sm" id="armory-deploy">DESPLEGAR</button>
          </div>
        </div>
        <div class="weapons-grid">${cardsHtml}</div>
      </div>
    </div>
  `;

  container.querySelectorAll('.lo-tab').forEach((btn) => {
    btn.onclick = () => {
      st.activeLoadout = Number(btn.dataset.lo);
      saveState();
      renderArmory(container, actions);
    };
  });
  container.querySelectorAll('.slot-box').forEach((box) => {
    box.onclick = (e) => {
      if (e.target.closest('[data-customize]')) return;
      activeSlot = box.dataset.slot;
      activeCategory = 'all';
      renderArmory(container, actions);
    };
  });
  container.querySelectorAll('[data-customize]').forEach((btn) => {
    btn.onclick = (e) => {
      e.stopPropagation();
      actions.openGunsmith(btn.dataset.customize);
    };
  });
  container.querySelectorAll('.cat-btn').forEach((btn) => {
    btn.onclick = () => {
      activeCategory = btn.dataset.cat;
      renderArmory(container, actions);
    };
  });
  container.querySelectorAll('.w-card').forEach((card) => {
    card.onclick = () => {
      const id = card.dataset.pick;
      const isEq = activeSlot === 'lethal' || activeSlot === 'tactical';
      if (!isEq && !isWeaponUnlocked(id)) {
        const ok = unlockWeapon(id);
        if (!ok) {
          card.style.borderColor = '#ef4444';
          return;
        }
        actions.refreshHeader?.();
      }
      lo[activeSlot] = id;
      saveState();
      renderArmory(container, actions);
    };
  });
  container.querySelector('#btn-sandbox-toggle').onclick = () => {
    st.sandboxUnlockAll = !st.sandboxUnlockAll;
    saveState();
    renderArmory(container, actions);
  };
  container.querySelector('#armory-deploy').onclick = () => actions.deploy();
}
