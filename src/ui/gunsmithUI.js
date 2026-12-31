// Taller Gunsmith 3D (estilo Call of Duty):
// 7 ranuras de aditamentos funcionales + Pintura 4 zonas RGB + 14 camuflajes + 7 acabados +
// retículas, colgantes, trazadores, blueprints guardados y barras de estadísticas con deltas en vivo.
import {
  ATTACHMENT_SLOTS, getAttachmentsForSlot, getAttachment,
  CAMO_CATALOG, FINISH_CATALOG, RETICLE_CATALOG, CHARM_CATALOG, TRACER_CATALOG,
  TACTICAL_PALETTE, computeWeaponStats, getPerksForWeapon, getPerk,
} from '../weapons/attachmentCatalog.js';
import { getWeaponDef } from '../weapons/weaponCatalog.js';
import {
  getState, getWeaponConfig, setWeaponConfig, setWeaponCustomName, getWeaponDisplayInfo, resetWeaponConfig,
  saveBlueprint, deleteBlueprint,
} from '../state/gameState.js';
import { invalidateWeaponThumbnail } from '../weapons/weaponThumbnailer.js';
import { escapeHtml } from '../utils/dispose3d.js';

let gsTab = 'attachments'; // attachments | perks | paint | extras
let gsSlot = 'optic';
let gsPaintZone = 'receiver';
let lastWeaponId = null;

export function renderGunsmith(container, armoryScene, weaponId, actions) {
  const def = getWeaponDef(weaponId) || getWeaponDef('m4a1');
  const st = getState();
  const cfg = JSON.parse(JSON.stringify(getWeaponConfig(def.id)));
  const dn = getWeaponDisplayInfo(def, cfg);
  const isMelee = def.slot === 'melee';
  if (lastWeaponId !== def.id) {
    lastWeaponId = def.id;
    gsTab = isMelee ? 'paint' : 'attachments';
    gsSlot = 'optic';
  } else if (isMelee && gsTab === 'attachments') {
    gsTab = 'paint';
  }
  cfg.perk = getPerk(cfg.perk, def).id;

  const stats = computeWeaponStats(def, cfg);
  armoryScene.setWeapon(def, cfg, st.settings.performanceMode);

  const commit = (focus = null) => {
    setWeaponConfig(def.id, cfg);
    invalidateWeaponThumbnail(def.id);
    if (focus) armoryScene.focusSlot(focus, false);
    renderGunsmith(container, armoryScene, def.id, actions);
  };

  let tabBody = '';
  if (gsTab === 'attachments' && !isMelee) {
    const hasIntSil = cfg.attachments?.barrel === 'integrated_silencer';
    const slotButtons = ATTACHMENT_SLOTS.map((sl) => {
      const cur = sl.id === 'muzzle' && hasIntSil
        ? { name: 'Integrado (Cañón)' }
        : getAttachment(sl.id, cfg.attachments?.[sl.id]);
      return `
        <button class="gs-slot-btn ${gsSlot === sl.id ? 'active' : ''}" data-gs-slot="${sl.id}">
          <span>${sl.short}</span>
          <strong>${cur?.name || 'Estándar'}</strong>
        </button>
      `;
    }).join('');
    const intNotice = gsSlot === 'muzzle' && hasIntSil
      ? `<div style="padding:7px 9px;border-radius:6px;background:rgba(234,179,8,0.14);border:1px solid rgba(234,179,8,0.4);font-size:11px;color:var(--amber);">El Cañón Integrado Silenciado ya incluye supresor y omite aditamentos de boca extra.</div>`
      : '';
    const opts = getAttachmentsForSlot(gsSlot, def.category).map((a) => {
      const active = (cfg.attachments?.[gsSlot] || '') === a.id;
      return `
        <button class="att-opt ${active ? 'active' : ''}" data-att-id="${a.id}">
          <div class="att-name">${a.name}</div>
          <div class="att-tags">
            ${(a.pros || []).map((p) => `<span class="tag-pro">+ ${p}</span>`).join('')}
            ${(a.cons || []).map((c) => `<span class="tag-con">− ${c}</span>`).join('')}
          </div>
        </button>
      `;
    }).join('');
    tabBody = `
      <div class="slot-selector">${slotButtons}</div>
      ${intNotice}
      <div class="gs-scroll">${opts}</div>
    `;
  } else if (gsTab === 'perks') {
    const perks = getPerksForWeapon(def);
    const opts = perks.map((p) => {
      const active = (cfg.perk || 'none') === p.id;
      return `
        <button class="att-opt ${active ? 'active' : ''}" data-perk-id="${p.id}">
          <div class="att-head">
            <div class="att-name">${escapeHtml(p.name)}</div>
            <span class="perk-badge">${escapeHtml(p.badge)}</span>
          </div>
          <div class="perk-desc">${escapeHtml(p.desc)}</div>
          <div class="att-tags">
            ${(p.pros || []).map((pr) => `<span class="tag-pro">+ ${escapeHtml(pr)}</span>`).join('')}
            ${(p.cons || []).map((cn) => `<span class="tag-con">− ${escapeHtml(cn)}</span>`).join('')}
          </div>
        </button>
      `;
    }).join('');
    tabBody = `
      <div style="padding:7px 9px;border-radius:6px;background:rgba(56,189,248,0.08);border:1px solid rgba(56,189,248,0.28);font-size:11px;color:var(--muted);">
        Selecciona 1 habilidad táctica compatible con <strong style="color:var(--text);">${escapeHtml(def.name)}</strong>. Se guarda automáticamente.
      </div>
      <div class="gs-scroll">${opts}</div>
    `;
  } else if (gsTab === 'paint') {
    const zones = [
      { id: 'receiver', label: isMelee ? 'Hoja' : 'Receptor' },
      { id: 'barrel', label: isMelee ? 'Filo' : 'Cañón/Riel' },
      { id: 'stock', label: isMelee ? 'Empuñadura' : 'Culata/Agarre' },
      { id: 'mag', label: isMelee ? 'Guarda' : 'Cargador' },
    ];
    const zoneCol = cfg.zones?.[gsPaintZone] || '#32363d';
    tabBody = `
      <div class="gs-scroll">
        <div style="font-size:10px;font-weight:800;color:var(--muted);letter-spacing:1px;">ZONA DE PINTURA</div>
        <div class="chip-group">
          ${zones.map((z) => `<button class="chip-btn ${gsPaintZone === z.id ? 'active' : ''}" data-zone="${z.id}">${z.label}</button>`).join('')}
        </div>
        <div style="display:flex;align-items:center;justify-content:space-between;font-size:11px;margin-top:4px;">
          <span>Color libre RGB:</span>
          <input type="color" id="gs-color-picker" value="${zoneCol}" style="width:46px;height:24px;border:none;background:none;cursor:pointer;" />
        </div>
        <div class="palette-grid">
          ${TACTICAL_PALETTE.map((hex) => `<div class="swatch ${zoneCol.toLowerCase() === hex.toLowerCase() ? 'active' : ''}" style="background:${hex};" data-hex="${hex}"></div>`).join('')}
        </div>
        <div style="font-size:10px;font-weight:800;color:var(--muted);letter-spacing:1px;margin-top:6px;">ACABADO DEL MATERIAL</div>
        <div class="chip-group">
          ${FINISH_CATALOG.map((f) => `<button class="chip-btn ${cfg.finish === f.id ? 'active' : ''}" data-finish="${f.id}">${f.name}</button>`).join('')}
        </div>
        <div style="font-size:10px;font-weight:800;color:var(--muted);letter-spacing:1px;margin-top:6px;">CAMUFLAJES (${CAMO_CATALOG.length})</div>
        <div class="camo-grid">
          ${CAMO_CATALOG.map((c) => `
            <button class="camo-btn ${cfg.camo === c.id ? 'active' : ''}" data-camo="${c.id}">
              <span class="camo-chip" style="background:${c.swatch};"></span>
              <span>${c.name}</span>
            </button>
          `).join('')}
        </div>
      </div>
    `;
  } else {
    const bps = st.blueprints[def.id] || [];
    tabBody = `
      <div class="gs-scroll">
        <div style="font-size:10px;font-weight:800;color:var(--muted);letter-spacing:1px;">RETÍCULA DE MIRA</div>
        <div class="chip-group">
          ${RETICLE_CATALOG.map((r) => `<button class="chip-btn ${cfg.reticle === r.id ? 'active' : ''}" data-ret="${r.id}">${r.name}</button>`).join('')}
        </div>
        <div style="display:flex;align-items:center;justify-content:space-between;font-size:11px;margin-top:4px;">
          <span>Color retícula:</span>
          <input type="color" id="gs-ret-color" value="${cfg.reticleColor || '#ef4444'}" style="width:44px;height:22px;border:none;background:none;" />
        </div>
        <div style="font-size:10px;font-weight:800;color:var(--muted);letter-spacing:1px;margin-top:8px;">COLGANTE 3D</div>
        <div class="chip-group">
          ${CHARM_CATALOG.map((c) => `<button class="chip-btn ${cfg.charm === c.id ? 'active' : ''}" data-charm="${c.id}">${c.name}</button>`).join('')}
        </div>
        <div style="font-size:10px;font-weight:800;color:var(--muted);letter-spacing:1px;margin-top:8px;">COLOR DE TRAZADOR</div>
        <div class="chip-group">
          ${TRACER_CATALOG.map((t) => `<button class="chip-btn ${cfg.tracer === t.id ? 'active' : ''}" data-tracer="${t.id}" style="border-bottom:2px solid ${t.color};">${t.name}</button>`).join('')}
        </div>
        <div style="font-size:10px;font-weight:800;color:var(--muted);letter-spacing:1px;margin-top:10px;">BLUEPRINTS GUARDADOS</div>
        <div style="display:flex;gap:5px;">
          <input id="gs-bp-name" maxlength="24" placeholder="Nombre blueprint..." style="flex:1;padding:6px 8px;border-radius:5px;background:var(--bg-2);border:1px solid var(--line);font-size:11px;" />
          <button class="btn-primary-sm" id="gs-bp-save">Guardar</button>
        </div>
        <div style="display:flex;flex-direction:column;gap:4px;">
          ${bps.length ? bps.map((b) => `
            <div style="display:flex;justify-content:space-between;align-items:center;padding:5px 8px;background:var(--bg-2);border-radius:5px;border:1px solid var(--line);font-size:11px;">
              <span>${escapeHtml(b.name)}</span>
              <div style="display:flex;gap:4px;">
                <button class="chip-btn" data-bp-load="${escapeHtml(b.name)}">Cargar</button>
                <button class="chip-btn" data-bp-del="${escapeHtml(b.name)}" style="color:#f87171;">✕</button>
              </div>
            </div>
          `).join('') : '<div style="font-size:11px;color:var(--muted);">Sin blueprints guardados aún.</div>'}
        </div>
      </div>
    `;
  }

  const statDefs = [
    { k: 'damage', lbl: 'Daño' },
    { k: 'fireRate', lbl: 'Cadencia' },
    { k: 'range', lbl: 'Alcance' },
    { k: 'accuracy', lbl: 'Precisión' },
    { k: 'control', lbl: 'Control' },
    { k: 'mobility', lbl: 'Movilidad' },
  ];

  const pills = [];
  if (stats.isAkimbo) pills.push('AKIMBO 2×');
  if (stats.hasSelectFire) pills.push('SELECTOR [X]');
  if (stats.perkId === 'sleight_of_hand') pills.push('PRESTIDIGITACIÓN');
  if (stats.perkId === 'full_ammo') pills.push('MUNICIÓN MÁX');
  if (stats.perkId === 'kill_reload') pills.push('RECARGA AL MATAR');
  if (stats.perkId === 'fast_draw') pills.push('DISPARO RÁPIDO');
  if (stats.perkId === 'light_blade') pills.push('HOJA LIGERA');
  if (stats.isSuppressed) pills.push('SILENCIADA');
  if (stats.isThermal) pills.push('TÉRMICA FLIR');
  if (stats.isIncendiary) pills.push('INCENDIARIA');
  if (stats.hasFMJ) pills.push('FMJ PERFORANTE');
  if (stats.hasLaser) pills.push('LÁSER');
  if (stats.hasFlashlight) pills.push('LINTERNA');
  if (stats.hasBipod) pills.push('BÍPODE');

  container.innerHTML = `
    <div class="gs-panel">
      <div class="gs-header">
        <div style="min-width:0;">
          <div style="font-size:10px;color:var(--accent);font-weight:900;letter-spacing:1.2px;">GUNSMITH 3D • ${def.category ? def.category.toUpperCase() : 'CUERPO A CUERPO'}</div>
          <div class="gs-title">${escapeHtml(dn.primary)}</div>
          ${dn.hasCustom ? `<div class="gs-official-sub">Modelo base: ${escapeHtml(dn.official)}</div>` : ''}
        </div>
        <button class="btn-secondary" id="gs-back">← Armería</button>
      </div>
      <div class="gs-rename-row">
        <input id="gs-custom-name" maxlength="24" placeholder="Alias personalizado (${escapeHtml(dn.official)})..." value="${escapeHtml(cfg.customName || '')}" />
        <button class="btn-primary-sm" id="gs-rename-save" title="Guardar nombre">✓</button>
        <button class="btn-secondary" id="gs-rename-clear" title="Restaurar nombre oficial" ${dn.hasCustom ? '' : 'disabled'}>↺</button>
      </div>
      <div class="gs-tabs">
        ${!isMelee ? `<button class="gs-tab ${gsTab === 'attachments' ? 'active' : ''}" data-gs-tab="attachments">Aditamentos</button>` : ''}
        <button class="gs-tab ${gsTab === 'perks' ? 'active' : ''}" data-gs-tab="perks">Ventajas</button>
        <button class="gs-tab ${gsTab === 'paint' ? 'active' : ''}" data-gs-tab="paint">Pintura</button>
        <button class="gs-tab ${gsTab === 'extras' ? 'active' : ''}" data-gs-tab="extras">Extras</button>
      </div>
      ${tabBody}
    </div>

    <div class="gs-center-hint">Arrastra para rotar 360° • Rueda para Zoom • Cambios aplicados en vivo</div>

    <div class="gs-panel">
      <div style="font-size:12px;font-weight:900;letter-spacing:1.2px;color:var(--accent);">ESTADÍSTICAS EN VIVO</div>
      ${statDefs.map((s) => {
        const val = stats.bars[s.k];
        const d = stats.deltas[s.k];
        const dStr = d > 0 ? `<span class="delta-pos">+${d}</span>` : d < 0 ? `<span class="delta-neg">${d}</span>` : '';
        return `
          <div class="stat-row">
            <div class="stat-meta"><span>${s.lbl}</span><span>${val} ${dStr}</span></div>
            <div class="stat-track"><div class="stat-fill" style="width:${val}%;"></div></div>
          </div>
        `;
      }).join('')}
      ${!isMelee ? `
        <div style="display:grid;grid-template-columns:1fr 1fr;gap:6px;margin-top:4px;font-size:11px;">
          <div class="ms-card"><div class="ms-val">${stats.magSize}</div><div class="ms-lbl">CARGADOR</div></div>
          <div class="ms-card"><div class="ms-val">${stats.reloadTime.toFixed(2)}s</div><div class="ms-lbl">RECARGA</div></div>
        </div>
      ` : ''}
      ${pills.length ? `<div class="feature-pills">${pills.map((p) => `<span class="fpill">${p}</span>`).join('')}</div>` : ''}
      <div style="margin-top:auto;display:flex;flex-direction:column;gap:6px;">
        <button class="btn-secondary" id="gs-reset">Restaurar de Fábrica</button>
        <button class="btn-deploy" style="font-size:14px;padding:12px;" id="gs-test-fire">PROBAR EN CAMPO</button>
      </div>
    </div>
  `;

  container.querySelector('#gs-back').onclick = () => actions.goTo('armory');
  const nameInput = container.querySelector('#gs-custom-name');
  const saveRename = () => {
    const clean = setWeaponCustomName(def.id, nameInput?.value || '');
    cfg.customName = clean;
    renderGunsmith(container, armoryScene, def.id, actions);
  };
  const renameSaveBtn = container.querySelector('#gs-rename-save');
  if (renameSaveBtn) renameSaveBtn.onclick = saveRename;
  if (nameInput) {
    nameInput.onkeydown = (e) => {
      if (e.key === 'Enter') {
        e.preventDefault();
        saveRename();
      }
    };
  }
  const renameClearBtn = container.querySelector('#gs-rename-clear');
  if (renameClearBtn) {
    renameClearBtn.onclick = () => {
      setWeaponCustomName(def.id, '');
      cfg.customName = '';
      renderGunsmith(container, armoryScene, def.id, actions);
    };
  }
  container.querySelector('#gs-reset').onclick = () => {
    resetWeaponConfig(def.id);
    invalidateWeaponThumbnail(def.id);
    armoryScene.focusSlot('overview', true);
    renderGunsmith(container, armoryScene, def.id, actions);
  };
  container.querySelector('#gs-test-fire').onclick = () => actions.testWeapon(def);

  container.querySelectorAll('[data-gs-tab]').forEach((b) => {
    b.onclick = () => {
      gsTab = b.dataset.gsTab;
      if (gsTab === 'paint' || gsTab === 'extras' || gsTab === 'perks') armoryScene.focusSlot('overview', false);
      renderGunsmith(container, armoryScene, def.id, actions);
    };
  });
  container.querySelectorAll('[data-gs-slot]').forEach((b) => {
    b.onclick = () => {
      gsSlot = b.dataset.gsSlot;
      armoryScene.focusSlot(gsSlot, false);
      renderGunsmith(container, armoryScene, def.id, actions);
    };
  });
  container.querySelectorAll('[data-att-id]').forEach((b) => {
    b.onclick = () => {
      cfg.attachments[gsSlot] = b.dataset.attId;
      commit(gsSlot);
    };
  });
  container.querySelectorAll('[data-perk-id]').forEach((b) => {
    b.onclick = () => {
      cfg.perk = b.dataset.perkId;
      commit('overview');
    };
  });
  container.querySelectorAll('[data-zone]').forEach((b) => {
    b.onclick = () => {
      gsPaintZone = b.dataset.zone;
      renderGunsmith(container, armoryScene, def.id, actions);
    };
  });
  const cp = container.querySelector('#gs-color-picker');
  if (cp) {
    cp.oninput = () => {
      cfg.zones[gsPaintZone] = cp.value;
      setWeaponConfig(def.id, cfg);
      invalidateWeaponThumbnail(def.id);
      armoryScene.setWeapon(def, cfg, st.settings.performanceMode);
    };
  }
  container.querySelectorAll('[data-hex]').forEach((sw) => {
    sw.onclick = () => {
      cfg.zones[gsPaintZone] = sw.dataset.hex;
      commit();
    };
  });
  container.querySelectorAll('[data-finish]').forEach((b) => {
    b.onclick = () => { cfg.finish = b.dataset.finish; commit(); };
  });
  container.querySelectorAll('[data-camo]').forEach((b) => {
    b.onclick = () => { cfg.camo = b.dataset.camo; commit(); };
  });
  container.querySelectorAll('[data-ret]').forEach((b) => {
    b.onclick = () => { cfg.reticle = b.dataset.ret; commit('optic'); };
  });
  const rc = container.querySelector('#gs-ret-color');
  if (rc) rc.oninput = () => { cfg.reticleColor = rc.value; setWeaponConfig(def.id, cfg); armoryScene.setWeapon(def, cfg, st.settings.performanceMode); };
  container.querySelectorAll('[data-charm]').forEach((b) => {
    b.onclick = () => { cfg.charm = b.dataset.charm; commit(); };
  });
  container.querySelectorAll('[data-tracer]').forEach((b) => {
    b.onclick = () => { cfg.tracer = b.dataset.tracer; commit(); };
  });
  const bpSave = container.querySelector('#gs-bp-save');
  if (bpSave) {
    bpSave.onclick = () => {
      const name = container.querySelector('#gs-bp-name').value || `Custom ${def.name}`;
      saveBlueprint(def.id, name, cfg);
      renderGunsmith(container, armoryScene, def.id, actions);
    };
  }
  container.querySelectorAll('[data-bp-load]').forEach((b) => {
    b.onclick = () => {
      const found = (st.blueprints[def.id] || []).find((x) => x.name === b.dataset.bpLoad);
      if (found) {
        setWeaponConfig(def.id, found.config);
        invalidateWeaponThumbnail(def.id);
        renderGunsmith(container, armoryScene, def.id, actions);
      }
    };
  });
  container.querySelectorAll('[data-bp-del]').forEach((b) => {
    b.onclick = () => {
      deleteBlueprint(def.id, b.dataset.bpDel);
      renderGunsmith(container, armoryScene, def.id, actions);
    };
  });
}
