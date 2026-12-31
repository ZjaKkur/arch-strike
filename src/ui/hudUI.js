// Motor HUD multi-tema optimizado (DOM persistente sin recrear Canvas 2D cada tick):
// Call of Duty, GTA IV (radar circular + anillos verde/azul), GTA V (radar rectangular + 3 barras + rueda),
// Krunker Pro + banderas CTF, números de daño flotantes, indicador direccional de daño y retículas Gunsmith.
import { getState } from '../state/gameState.js';
import { escapeHtml } from '../utils/dispose3d.js';

function formatTime(sec) {
  const s = Math.max(0, Math.floor(sec));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
}

export function buildCrosshairHtml(ch, scoped = false, dynamicOffset = 0) {
  if (scoped) return '';
  const col = ch.color || '#22c55e';
  const sz = ch.size || 8;
  const th = ch.thickness || 2;
  const baseGap = ch.gap ?? 5;
  const gap = ch.style === 'dynamic' ? Math.round(baseGap + dynamicOffset) : baseGap;
  const cls = `crosshair ${ch.outline ? 'ch-outline' : ''}`;
  let parts = '';
  if (ch.style === 'dot') {
    parts = `<div class="ch-dot" style="width:${th * 2 + 2}px;height:${th * 2 + 2}px;border-radius:50%;background:${col};"></div>`;
  } else if (ch.style === 'circle') {
    parts = `<div style="width:${gap * 2 + sz}px;height:${gap * 2 + sz}px;border:${th}px solid ${col};border-radius:50%;"></div>`;
  } else {
    if (ch.style !== 't_shape') {
      parts += `<div class="ch-arm" style="--ch-col:${col};width:${th}px;height:${sz}px;left:${-th / 2}px;top:${-(gap + sz)}px;"></div>`;
    }
    parts += `<div class="ch-arm" style="--ch-col:${col};width:${th}px;height:${sz}px;left:${-th / 2}px;top:${gap}px;"></div>`;
    parts += `<div class="ch-arm" style="--ch-col:${col};width:${sz}px;height:${th}px;left:${-(gap + sz)}px;top:${-th / 2}px;"></div>`;
    parts += `<div class="ch-arm" style="--ch-col:${col};width:${sz}px;height:${th}px;left:${gap}px;top:${-th / 2}px;"></div>`;
    if (ch.dot) {
      parts += `<div class="ch-dot" style="position:absolute;width:${th + 1}px;height:${th + 1}px;left:${-(th + 1) / 2}px;top:${-(th + 1) / 2}px;border-radius:50%;background:${col};"></div>`;
    }
  }
  return `<div class="${cls}">${parts}</div>`;
}

function buildScopeReticleSvg(reticle = 'cross', color = '#ef4444') {
  const c = escapeHtml(color || '#ef4444');
  let inner = '';
  if (reticle === 'dot') {
    inner = `<line x1="0" y1="100" x2="200" y2="100" stroke="rgba(0,0,0,0.75)" stroke-width="1.2"/><line x1="100" y1="0" x2="100" y2="200" stroke="rgba(0,0,0,0.75)" stroke-width="1.2"/><circle cx="100" cy="100" r="3.5" fill="${c}"/>`;
  } else if (reticle === 'chevron') {
    inner = `<path d="M90 108 L100 96 L110 108" fill="none" stroke="${c}" stroke-width="2.6" stroke-linecap="round"/><line x1="100" y1="114" x2="100" y2="165" stroke="rgba(0,0,0,0.8)" stroke-width="1.4"/>`;
  } else if (reticle === 'circle_dot') {
    inner = `<circle cx="100" cy="100" r="18" fill="none" stroke="${c}" stroke-width="2"/><circle cx="100" cy="100" r="2.8" fill="${c}"/>`;
  } else if (reticle === 't_shape') {
    inner = `<line x1="40" y1="100" x2="92" y2="100" stroke="${c}" stroke-width="2"/><line x1="108" y1="100" x2="160" y2="100" stroke="${c}" stroke-width="2"/><line x1="100" y1="106" x2="100" y2="162" stroke="${c}" stroke-width="2"/>`;
  } else if (reticle === 'x_mark') {
    inner = `<line x1="86" y1="86" x2="114" y2="114" stroke="${c}" stroke-width="2"/><line x1="114" y1="86" x2="86" y2="114" stroke="${c}" stroke-width="2"/>`;
  } else {
    inner = `<line x1="25" y1="100" x2="175" y2="100" stroke="${c}" stroke-width="1.6"/><line x1="100" y1="25" x2="100" y2="175" stroke="${c}" stroke-width="1.6"/><circle cx="100" cy="100" r="2.4" fill="${c}"/>`;
  }
  return `<svg class="scope-reticle-svg" viewBox="0 0 200 200">${inner}</svg>`;
}

function drawMinimap(canvas, data, circular = false) {
  if (!canvas || !data.mapDef) return;
  const ctx = canvas.getContext('2d');
  const w = canvas.width;
  const h = canvas.height;
  ctx.clearRect(0, 0, w, h);

  ctx.save();
  if (circular) {
    ctx.beginPath();
    ctx.arc(w / 2, h / 2, w / 2 - 1, 0, Math.PI * 2);
    ctx.clip();
  }
  ctx.fillStyle = data.mapDef.minimapBg || '#1f2937';
  ctx.fillRect(0, 0, w, h);

  // Subtle grid
  ctx.strokeStyle = 'rgba(0,0,0,0.22)';
  ctx.lineWidth = 1;
  for (let i = 0; i < w; i += 24) {
    ctx.beginPath(); ctx.moveTo(i, 0); ctx.lineTo(i, h); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(0, i); ctx.lineTo(w, i); ctx.stroke();
  }

  const scale = Math.min(w, h) / (data.mapDef.size * 1.05);
  const cx = w / 2;
  const cy = h / 2;
  const toMap = (wx, wz) => [cx + wx * scale, cy + wz * scale];

  // Storm circle for BR
  if (data.stormCenter && data.stormRadius > 0) {
    const [sx, sy] = toMap(data.stormCenter.x, data.stormCenter.z);
    ctx.strokeStyle = '#22c55e';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.arc(sx, sy, data.stormRadius * scale, 0, Math.PI * 2);
    ctx.stroke();
  }

  // Domination zones
  if (data.zones?.length) {
    for (const z of data.zones) {
      const [zx, zy] = toMap(z.x, z.z);
      ctx.fillStyle = z.owner === 'blue' ? '#38bdf8' : z.owner === 'red' ? '#ef4444' : '#e2e8f0';
      ctx.font = 'bold 11px sans-serif';
      ctx.fillText(z.id, zx - 4, zy + 4);
    }
  }

  // CTF flags
  if (data.flags) {
    for (const [team, fl] of [['blue', data.flags.blue], ['red', data.flags.red]]) {
      if (!fl) continue;
      const [fx, fy] = toMap(fl.x, fl.z);
      ctx.fillStyle = team === 'blue' ? '#38bdf8' : '#ef4444';
      ctx.strokeStyle = '#ffffff';
      ctx.lineWidth = 1.4;
      ctx.beginPath();
      ctx.rect(fx - 4, fy - 4, 8, 8);
      ctx.fill();
      if (fl.carrier || !fl.atHome) ctx.stroke();
    }
  }

  // Supply stations (all modes)
  if (data.supplyStations?.length) {
    ctx.fillStyle = '#10b981';
    for (const st of data.supplyStations) {
      const [sx, sy] = toMap(st.x, st.z);
      ctx.fillRect(sx - 2.5, sy - 2.5, 5, 5);
    }
  }

  // Bots
  for (const b of data.bots || []) {
    const [bx, by] = toMap(b.x, b.z);
    const isAlly = b.team === 'blue' || b.isSupportBot;
    if (!isAlly && !data.uavActive && Math.hypot(b.x - data.pos.x, b.z - data.pos.z) > 26 && !b.isZombie) continue;
    ctx.fillStyle = isAlly ? '#38bdf8' : b.isZombie ? '#84cc16' : '#ef4444';
    ctx.beginPath();
    ctx.arc(bx, by, isAlly ? 3.2 : 3.5, 0, Math.PI * 2);
    ctx.fill();
  }

  // Player arrow
  const [px, py] = toMap(data.pos.x, data.pos.z);
  ctx.translate(px, py);
  ctx.rotate(-data.yaw);
  ctx.fillStyle = '#fde047';
  ctx.beginPath();
  ctx.moveTo(0, -6);
  ctx.lineTo(4.5, 5);
  ctx.lineTo(-4.5, 5);
  ctx.closePath();
  ctx.fill();

  ctx.restore();
}

function ensureHudSkeleton(hudRoot, theme, showMinimap) {
  const sig = `${theme}|${showMinimap ? 1 : 0}`;
  if (hudRoot._hudSig === sig && hudRoot._refs) return hudRoot._refs;

  let themeBody = '';
  if (theme === 'cod') {
    themeBody = `
      ${showMinimap ? `<div class="cod-minimap"><canvas id="hud-minimap-canvas" width="144" height="144"></canvas></div>` : ''}
      <div class="cod-bottom-left">
        <div style="display:flex;justify-content:space-between;font-size:11px;font-weight:900;">
          <span style="color:#4ade80;" data-ref="hpLabel"></span>
          <span style="color:#38bdf8;" data-ref="arLabel"></span>
        </div>
        <div class="hud-bar hp"><span class="hud-bar-trail" data-ref="hpTrail"></span><i data-ref="hpBar"></i></div>
        <div class="hud-bar ar"><span class="hud-bar-trail" data-ref="arTrail"></span><i data-ref="arBar"></i></div>
      </div>
      <div class="cod-bottom-right">
        <div class="cod-weapon-name" data-ref="wName"></div>
        <div data-ref="ammoHtml"></div>
        <div class="cod-low-ammo hidden" data-ref="lowAmmo"></div>
        <div class="cod-gadgets" data-ref="gadgetsRow"></div>
        <div class="cod-gadgets" data-ref="streaksRow"></div>
      </div>
    `;
  } else if (theme === 'gta4') {
    const r = 80;
    themeBody = `
      ${showMinimap ? `
      <div class="gta4-radar-wrap">
        <canvas id="hud-minimap-canvas" class="gta4-radar-canvas" width="144" height="144"></canvas>
        <svg class="gta4-rings" viewBox="0 0 176 176">
          <circle cx="88" cy="88" r="${r}" fill="none" stroke="rgba(0,0,0,0.6)" stroke-width="9"/>
          <circle data-ref="gta4HpArc" cx="88" cy="88" r="${r}" fill="none" stroke="#22c55e" stroke-width="7"
            stroke-dasharray="0 999" transform="rotate(90 88 88)" />
          <circle data-ref="gta4ArArc" cx="88" cy="88" r="${r}" fill="none" stroke="#38bdf8" stroke-width="7"
            stroke-dasharray="0 999" transform="rotate(90 88 88) scale(-1 1) translate(-176 0)" />
        </svg>
      </div>` : '<div class="gta4-radar-wrap" style="display:none;"></div>'}
      <div class="gta4-top-right">
        <div class="gta4-cash" data-ref="cash"></div>
        <div class="gta4-stars" data-ref="stars"></div>
        <div class="gta4-wname" data-ref="wName"></div>
        <div class="gta4-ammo" data-ref="ammoText"></div>
        <div style="font-size:11px;color:#cbd5e1;font-weight:800;" data-ref="gadgetsText"></div>
      </div>
    `;
  } else if (theme === 'gta5') {
    themeBody = `
      <div class="gta5-radar-wrap">
        ${showMinimap ? `<canvas id="hud-minimap-canvas" class="gta5-radar-canvas" width="232" height="132"></canvas>` : ''}
        <div class="gta5-bars">
          <div class="gta5-bar hp"><i data-ref="hpBar"></i></div>
          <div class="gta5-bar ar"><i data-ref="arBar"></i></div>
          <div class="gta5-bar sp"><i data-ref="spBar"></i></div>
        </div>
      </div>
      <div class="gta5-top-right">
        <div class="gta5-cash" data-ref="cash"></div>
        <div class="gta4-stars" data-ref="stars"></div>
        <div class="gta5-ammo" data-ref="ammoHtml"></div>
      </div>
      <div class="gta5-weapon-badge">
        <div style="font-size:12px;color:#facc15;" data-ref="wName"></div>
        <div style="font-size:10px;color:#cbd5e1;" data-ref="gadgetsText"></div>
      </div>
    `;
  } else {
    themeBody = `
      <div class="kr-bottom-center">
        <span class="kr-hp" data-ref="hpText"></span>
        <span class="kr-ammo" data-ref="ammoText"></span>
        <span class="kr-speed" data-ref="speedText"></span>
      </div>
    `;
  }

  hudRoot.innerHTML = `
    <div class="thermal-tint hidden" data-ref="thermal"></div>
    <div class="scope-overlay hidden" data-ref="scope"></div>
    <div data-ref="crosshairWrap"></div>
    <div class="hitmarker hidden" data-ref="hitmarker"></div>
    <div class="damage-dir-arc hidden" data-ref="dmgArc"></div>
    <div class="dmg-numbers-layer" data-ref="dmgNums"></div>
    <div class="flash-overlay hidden" data-ref="flash"></div>
    <div class="damage-vignette hidden" data-ref="vignette"></div>
    <div class="hud-matchbar" data-ref="matchbar"></div>
    <div class="hud-fps hidden" data-ref="fps"></div>
    <div class="hud-bench-badge hidden" data-ref="benchBadge"></div>
    <div class="hud-killfeed" data-ref="killfeed"></div>
    <div class="hud-banner hidden" data-ref="banner"></div>
    <div class="hud-interact hidden" data-ref="interact"></div>
    <div class="respawn-banner hidden" data-ref="respawn"></div>
    ${themeBody}
  `;

  const refs = { mmCanvas: hudRoot.querySelector('#hud-minimap-canvas') };
  hudRoot.querySelectorAll('[data-ref]').forEach((el) => {
    refs[el.dataset.ref] = el;
  });
  hudRoot._hudSig = sig;
  hudRoot._refs = refs;
  hudRoot._cache = {};
  return refs;
}

export function renderHud(hudRoot, data) {
  const st = getState();
  const s = st.settings;
  const theme = s.hudTheme || 'cod';
  hudRoot.className = `hud-root hud-${theme}`;
  hudRoot.style.opacity = String(s.hudOpacity ?? 0.95);
  hudRoot.style.transform = s.hudScale && s.hudScale !== 1 ? `scale(${s.hudScale})` : '';

  const refs = ensureHudSkeleton(hudRoot, theme, Boolean(s.showMinimap));
  const cache = hudRoot._cache;

  const hpPct = Math.max(0, Math.min(100, (data.health / Math.max(1, data.maxHealth)) * 100));
  const arPct = Math.max(0, Math.min(100, (data.armor / Math.max(1, data.maxArmor)) * 100));
  const spPct = Math.min(100, (data.streak / 8) * 100);
  const stars = Math.min(5, Math.floor(data.streak / 2));

  // Overlays & FX
  refs.thermal.classList.toggle('hidden', !data.thermal);
  refs.scope.classList.toggle('hidden', !data.scoped);
  if (data.scoped) {
    const scopeSig = `${data.reticle}|${data.reticleColor}`;
    if (cache.scopeSig !== scopeSig) {
      cache.scopeSig = scopeSig;
      refs.scope.innerHTML = buildScopeReticleSvg(data.reticle, data.reticleColor);
    }
  }

  // Crosshair (hide when ADS > 0.65 so 3D iron/reflex/holo sight aligns cleanly, or when scoped)
  const hideCh = data.scoped || (data.adsBlend > 0.68 && data.opticType !== 'iron');
  const dynOffset = (data.speed || 0) * 0.65 + (data.firing ? 5 : 0) - (data.crouching ? 2 : 0);
  const chHtml = hideCh ? '' : buildCrosshairHtml(s.crosshair, false, Math.max(0, dynOffset));
  if (cache.chHtml !== chHtml) {
    cache.chHtml = chHtml;
    refs.crosshairWrap.innerHTML = chHtml;
  }

  refs.hitmarker.className = `hitmarker ${data.hitmarker ? '' : 'hidden'} ${data.hitmarkerHead ? 'head' : ''} ${data.hitmarkerKill ? 'kill' : ''}`;

  if (data.flashIntensity > 0.02) {
    refs.flash.classList.remove('hidden');
    refs.flash.style.opacity = data.flashIntensity.toFixed(2);
  } else {
    refs.flash.classList.add('hidden');
  }

  if (data.damageFlash > 0.02) {
    refs.vignette.classList.remove('hidden');
    refs.vignette.style.opacity = data.damageFlash.toFixed(2);
    if (typeof data.damageDir === 'number') {
      refs.dmgArc.classList.remove('hidden');
      refs.dmgArc.style.opacity = Math.min(1, data.damageFlash * 1.1).toFixed(2);
      refs.dmgArc.style.transform = `translate(-50%, -50%) rotate(${(-data.damageDir * 180 / Math.PI + 180).toFixed(1)}deg)`;
    } else {
      refs.dmgArc.classList.add('hidden');
    }
  } else {
    refs.vignette.classList.add('hidden');
    refs.dmgArc.classList.add('hidden');
  }

  // Floating damage numbers
  if (s.showDamageNumbers && data.damageNumbers?.length) {
    refs.dmgNums.innerHTML = data.damageNumbers.map((dn) => {
      const p = 1 - dn.life / (dn.maxLife || 0.52);
      const y = -22 - p * 34;
      const op = Math.max(0, Math.min(1, dn.life * 2.4)).toFixed(2);
      return `<span class="dmg-num ${dn.head ? 'head' : ''}" style="transform:translate(${(dn.ox || 0).toFixed(0)}px, ${y.toFixed(0)}px);opacity:${op};">${dn.dmg}</span>`;
    }).join('');
  } else if (refs.dmgNums.innerHTML) {
    refs.dmgNums.innerHTML = '';
  }

  // Match top bar
  let matchCenter = '';
  if (data.modeId === 'battle_royale') {
    const phTxt = data.stormState === 'shrinking' ? `F${data.stormPhase || 1}↓` : `F${data.stormPhase || 1}`;
    matchCenter = `<span class="mb-blue">VIVOS: ${data.brAlive}</span><span class="mb-timer">TORMENTA ${phTxt}: ${Math.round(data.stormRadius)}m</span>`;
  } else if (data.modeId === 'zombies') {
    matchCenter = `<span class="mb-red">RONDA ${data.zombieWave}</span><span class="mb-timer">$${data.points}</span>`;
    if (data.instaKill) matchCenter += `<span style="color:#ef4444;font-size:11px;">INSTA-KILL</span>`;
    if (data.doublePoints) matchCenter += `<span style="color:#facc15;font-size:11px;">2X PTS</span>`;
    if (data.perks?.length) {
      matchCenter += `<span style="color:#4ade80;font-size:11px;">PERKS: ${data.perks.length}</span>`;
    }
  } else if (data.modeId === 'domination') {
    matchCenter = `
      <span class="mb-blue">${Math.floor(data.scores.blue)}</span>
      <div class="hud-zones">${data.zones.map((z) => `<span class="zone-pill ${z.owner}">${escapeHtml(z.id)}</span>`).join('')}</div>
      <span class="mb-red">${Math.floor(data.scores.red)}</span>
      <span class="mb-timer">${formatTime(data.timeLeft)}</span>`;
  } else if (data.modeId === 'ctf' && data.flags) {
    const bSt = data.flags.blue.carrier ? `⚑ ${escapeHtml(data.flags.blue.carrier)}` : data.flags.blue.atHome ? '⚑ BASE' : '⚑ SUELTA';
    const rSt = data.flags.red.carrier ? `⚑ ${escapeHtml(data.flags.red.carrier)}` : data.flags.red.atHome ? '⚑ BASE' : '⚑ SUELTA';
    matchCenter = `
      <span class="mb-blue">${Math.floor(data.scores.blue)} <small style="font-size:10px;">(${bSt})</small></span>
      <span class="mb-timer">${formatTime(data.timeLeft)}</span>
      <span class="mb-red"><small style="font-size:10px;">(${rSt})</small> ${Math.floor(data.scores.red)}</span>`;
  } else if (data.modeId === 'ffa') {
    matchCenter = `<span class="mb-blue">BAJAS: ${data.kills}/25</span><span class="mb-timer">${formatTime(data.timeLeft)}</span>`;
  } else {
    matchCenter = `<span class="mb-blue">${Math.floor(data.scores.blue)}</span><span class="mb-timer">${formatTime(data.timeLeft)}</span><span class="mb-red">${Math.floor(data.scores.red)}</span>`;
  }
  if (cache.matchCenter !== matchCenter) {
    cache.matchCenter = matchCenter;
    refs.matchbar.innerHTML = matchCenter;
  }

  // FPS badge (real uncapped FPS + optional dynamic scale %)
  if (s.showFps) {
    refs.fps.classList.remove('hidden');
    const fpsVal = Number(data.fps) || 0;
    const scaleSuffix = (s.dynamicScaling && data.activeRenderScalePct && data.activeRenderScalePct < Math.round((s.renderScale || 1) * 100))
      ? ` • ${data.activeRenderScalePct}%`
      : '';
    refs.fps.textContent = `${fpsVal >= 10 ? Math.round(fpsVal) : fpsVal.toFixed(1)} FPS${scaleSuffix}`;
    refs.fps.style.color = fpsVal >= 45 ? '#4ade80' : fpsVal >= 22 ? '#facc15' : '#f87171';
  } else {
    refs.fps.classList.add('hidden');
  }

  // Benchmark progress badge
  if (data.benchStatus?.active && refs.benchBadge) {
    refs.benchBadge.classList.remove('hidden');
    const phaseLabel = data.benchStatus.phase === 'warmup' ? 'CALENTAMIENTO' : 'MUESTREO';
    refs.benchBadge.textContent = `BENCHMARK ${phaseLabel} ${Math.min(100, Math.round(data.benchStatus.progress * 100))}%`;
  } else if (refs.benchBadge) {
    refs.benchBadge.classList.add('hidden');
  }

  // Killfeed
  const kfHtml = s.showKillfeed
    ? (data.killfeed || []).map((k) => `<div class="kf-item ${k.team === 'red' ? 'red' : ''}">${escapeHtml(k.killer)} [${escapeHtml(k.weapon)}${k.headshot ? ' ⌖' : ''}] ${escapeHtml(k.victim)}</div>`).join('')
    : '';
  if (cache.kfHtml !== kfHtml) {
    cache.kfHtml = kfHtml;
    refs.killfeed.innerHTML = kfHtml;
  }

  // Banner & Interact & Respawn
  if (data.banner) {
    refs.banner.classList.remove('hidden');
    refs.banner.textContent = data.banner;
  } else {
    refs.banner.classList.add('hidden');
  }

  if (data.interactPrompt) {
    refs.interact.classList.remove('hidden');
    refs.interact.textContent = data.interactPrompt.text || `Pulsa [E] — ${data.interactPrompt.label} (${data.interactPrompt.cost} pts)`;
  } else {
    refs.interact.classList.add('hidden');
  }

  if (!data.alive && data.modeId !== 'battle_royale' && data.modeId !== 'zombies') {
    refs.respawn.classList.remove('hidden');
    refs.respawn.textContent = `REAPARECIENDO EN ${data.respawnTimer.toFixed(1)}s`;
  } else {
    refs.respawn.classList.add('hidden');
  }

  // Theme-specific fast DOM updates
  const safeOfficial = data.weaponOfficialName ? ` <span class="hud-weapon-official">· ${escapeHtml(data.weaponOfficialName)}</span>` : '';
  const safeWeapon = escapeHtml(data.weaponName) + safeOfficial + (data.pap ? ' ★PAP' : '');
  if (theme === 'cod') {
    refs.hpLabel.textContent = `SALUD ${data.health}`;
    refs.arLabel.textContent = `ESC ${data.armor}`;
    refs.hpBar.style.width = `${hpPct}%`;
    refs.arBar.style.width = `${arPct}%`;
    if (refs.hpTrail) {
      const prevHpT = cache.hpTrail ?? hpPct;
      const nextHpT = hpPct < prevHpT ? Math.max(hpPct, prevHpT - Math.max(0.8, (prevHpT - hpPct) * 0.14)) : hpPct;
      cache.hpTrail = nextHpT;
      refs.hpTrail.style.width = `${nextHpT.toFixed(1)}%`;
    }
    if (refs.arTrail) {
      const prevArT = cache.arTrail ?? arPct;
      const nextArT = arPct < prevArT ? Math.max(arPct, prevArT - Math.max(0.8, (prevArT - arPct) * 0.14)) : arPct;
      cache.arTrail = nextArT;
      refs.arTrail.style.width = `${nextArT.toFixed(1)}%`;
    }
    refs.wName.innerHTML = safeWeapon;
    const isLowAmmo = data.weaponSlot !== 'melee' && !data.reloading && data.magSize > 0
      && data.mag <= Math.max(3, Math.ceil(data.magSize * 0.25));
    const fmLabel = data.fireMode || '';
    const fmHtml = data.weaponSlot !== 'melee'
      ? `<span class="gadget-pill ${data.hasSelectFire ? 'ready' : ''}" data-ref-fm="1">${data.hasSelectFire ? '[X] ' : ''}${escapeHtml(fmLabel)}</span>`
      : '';
    const akHtml = data.isAkimbo ? '<span class="gadget-pill ready">AKIMBO 2×</span>' : '';
    const ammoHtml = data.weaponSlot === 'melee'
      ? '<span class="ammo-big">∞</span>'
      : `<span class="ammo-big ${isLowAmmo ? 'low-ammo' : ''}">${data.reloading ? '...' : data.mag}</span> <span class="ammo-res">/ ${data.reserve}</span>`;
    if (cache.ammoHtml !== ammoHtml) {
      cache.ammoHtml = ammoHtml;
      refs.ammoHtml.innerHTML = ammoHtml;
    }
    if (refs.lowAmmo) {
      refs.lowAmmo.classList.toggle('hidden', !isLowAmmo);
      if (isLowAmmo) {
        refs.lowAmmo.textContent = data.mag === 0 ? '[R] SIN MUNICIÓN' : '[R] MUNICIÓN BAJA';
      }
    }
    const gHtml = `
      ${fmHtml}${akHtml}
      <span class="gadget-pill">[G] ${escapeHtml(data.lethal.name.split(' ')[0])} ×${data.lethal.count}</span>
      <span class="gadget-pill">[L] ${escapeHtml(data.tactical.name.split(' ')[0])} ×${data.tactical.count}</span>
      <span class="gadget-pill ${data.flashlightOn ? 'ready' : ''}">[F] Luz</span>
      <span class="gadget-pill">[Q] Últ.</span>`;
    if (cache.gHtml !== gHtml) {
      cache.gHtml = gHtml;
      refs.gadgetsRow.innerHTML = gHtml;
    }
    const sHtml = `
      <span class="gadget-pill ${data.streakReady.uav ? 'ready' : ''}">[5] UAV</span>
      <span class="gadget-pill ${data.streakReady.mortar_drone ? 'ready' : ''}">[6] Mortero</span>
      <span class="gadget-pill ${data.streakReady.ac130 ? 'ready' : ''}">[7] AC-130</span>`;
    if (cache.sHtml !== sHtml) {
      cache.sHtml = sHtml;
      refs.streaksRow.innerHTML = sHtml;
    }
  } else if (theme === 'gta4') {
    const halfCirc = Math.PI * 80;
    if (refs.gta4HpArc) refs.gta4HpArc.setAttribute('stroke-dasharray', `${(hpPct / 100) * halfCirc} 999`);
    if (refs.gta4ArArc) refs.gta4ArArc.setAttribute('stroke-dasharray', `${(arPct / 100) * halfCirc} 999`);
    refs.cash.textContent = `$${data.points}`;
    const starsHtml = [0, 1, 2, 3, 4].map((i) => `<span class="${i < stars ? '' : 'off'}">★</span>`).join('');
    if (cache.starsHtml !== starsHtml) {
      cache.starsHtml = starsHtml;
      refs.stars.innerHTML = starsHtml;
    }
    refs.wName.innerHTML = safeWeapon;
    const fmSuffix = data.weaponSlot !== 'melee' && data.hasSelectFire ? ` • [X] ${data.fireMode}` : '';
    const akSuffix = data.isAkimbo ? ' • AKIMBO' : '';
    refs.ammoText.textContent = data.weaponSlot === 'melee' ? 'C/C' : `${data.reloading ? '...' : data.mag}-${data.reserve}`;
    refs.gadgetsText.textContent = `[G] ${data.lethal.count} • [L] ${data.tactical.count} • [F] Luz${data.flashlightOn ? ' ON' : ''}${fmSuffix}${akSuffix}`;
  } else if (theme === 'gta5') {
    refs.hpBar.style.width = `${hpPct}%`;
    refs.arBar.style.width = `${arPct}%`;
    refs.spBar.style.width = `${spPct}%`;
    refs.cash.textContent = `$${data.points}`;
    const starsHtml = [0, 1, 2, 3, 4].map((i) => `<span class="${i < stars ? '' : 'off'}">★</span>`).join('');
    if (cache.starsHtml !== starsHtml) {
      cache.starsHtml = starsHtml;
      refs.stars.innerHTML = starsHtml;
    }
    const ammoHtml = data.weaponSlot === 'melee' ? 'C/C' : `${data.reloading ? '...' : data.mag} <span>${data.reserve}</span>`;
    if (cache.ammoHtml !== ammoHtml) {
      cache.ammoHtml = ammoHtml;
      refs.ammoHtml.innerHTML = ammoHtml;
    }
    const fmSuffix5 = data.weaponSlot !== 'melee' && data.hasSelectFire ? ` • [X] ${data.fireMode}` : '';
    const akSuffix5 = data.isAkimbo ? ' • AKIMBO' : '';
    refs.wName.innerHTML = safeWeapon;
    refs.gadgetsText.textContent = `Rueda [ALT/B] • [G] ${data.lethal.count} • [L] ${data.tactical.count} • [F] Luz${data.flashlightOn ? ' ON' : ''} • [Q]${fmSuffix5}${akSuffix5}`;
  } else {
    const fmSuffixKr = data.weaponSlot !== 'melee' && data.hasSelectFire ? ` [${data.fireMode}]` : '';
    refs.hpText.textContent = String(data.health);
    refs.ammoText.textContent = data.weaponSlot === 'melee' ? '∞' : `${data.reloading ? '...' : data.mag}/${data.reserve}${fmSuffixKr}`;
    refs.speedText.textContent = `${data.speed.toFixed(1)} u/s`;
  }

  if (refs.mmCanvas && s.showMinimap) {
    drawMinimap(refs.mmCanvas, data, theme === 'gta4');
  }
}

export function renderScoreboard(el, data) {
  const st = getState();
  const rows = [
    { name: `${st.profile.name} (TÚ)`, team: 'blue', kills: data.kills, deaths: data.deaths, me: true },
    ...(data.allBotsScore || []),
  ].sort((a, b) => b.kills - a.kills);
  el.innerHTML = `
    <div class="sb-table">
      <div style="font-weight:900;font-size:14px;color:var(--accent);margin-bottom:8px;">MARCADOR — ${escapeHtml(data.mapDef?.name || '')}</div>
      <table>
        <thead><tr><th>Jugador</th><th>Equipo</th><th>Bajas</th><th>Muertes</th></tr></thead>
        <tbody>
          ${rows.slice(0, 14).map((r) => `
            <tr class="${r.me ? 'me' : ''}">
              <td>${escapeHtml(r.name)}</td>
              <td style="color:${r.team === 'blue' ? '#38bdf8' : r.isZombie ? '#84cc16' : '#f87171'};">${escapeHtml(r.team.toUpperCase())}</td>
              <td>${r.kills}</td>
              <td>${r.deaths}</td>
            </tr>
          `).join('')}
        </tbody>
      </table>
    </div>
  `;
}

export function renderWeaponWheel(el, slots, activeIdx, onSelect, hoverIdx = activeIdx) {
  const positions = [
    { left: '101px', top: '18px' },
    { left: '188px', top: '140px' },
    { left: '14px', top: '140px' },
  ];
  el.innerHTML = `
    <div class="wheel-ring">
      <div style="text-align:center;">
        <div style="font-weight:900;font-size:12px;color:var(--accent);">RUEDA DE ARMAS</div>
        <div style="font-size:10px;color:var(--muted);margin-top:2px;">Mueve el ratón o pulsa 1/2/3</div>
      </div>
      ${slots.map((sl, i) => `
        <button class="wheel-slot ${i === hoverIdx ? 'active' : ''}" data-wheel="${i}" style="left:${positions[i].left};top:${positions[i].top};">
          <div style="font-size:9px;color:var(--amber);">[${i + 1}] ${escapeHtml(sl.slot.toUpperCase())}</div>
          <div>${escapeHtml(sl.name)}${sl.officialName ? `<span class="w-card-official"> · ${escapeHtml(sl.officialName)}</span>` : ''}</div>
        </button>
      `).join('')}
    </div>
  `;
  el.querySelectorAll('[data-wheel]').forEach((b) => {
    b.onclick = () => onSelect(Number(b.dataset.wheel));
  });
}
