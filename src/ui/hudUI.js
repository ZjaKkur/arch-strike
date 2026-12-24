// Motor HUD multi-tema en vivo: Call of Duty, GTA IV (radar circular + anillos verde/azul),
// GTA V (radar rectangular + 3 barras + rueda rápida), Krunker Pro + minimapa Canvas 2D.
import { getState } from '../state/gameState.js';

function formatTime(sec) {
  const s = Math.max(0, Math.floor(sec));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
}

export function buildCrosshairHtml(ch, scoped = false) {
  if (scoped) return '';
  const col = ch.color || '#22c55e';
  const sz = ch.size || 8;
  const th = ch.thickness || 2;
  const gap = ch.gap ?? 5;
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

  const scale = w / (data.mapDef.size * 1.05);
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

export function renderHud(hudRoot, data) {
  const st = getState();
  const s = st.settings;
  const theme = s.hudTheme || 'cod';
  hudRoot.className = `hud-root hud-${theme}`;
  hudRoot.style.opacity = String(s.hudOpacity ?? 0.95);

  const hpPct = Math.max(0, Math.min(100, (data.health / Math.max(1, data.maxHealth)) * 100));
  const arPct = Math.max(0, Math.min(100, (data.armor / Math.max(1, data.maxArmor)) * 100));
  const spPct = Math.min(100, (data.streak / 8) * 100);
  const stars = Math.min(5, Math.floor(data.streak / 2));

  // Shared match top bar
  let matchCenter = '';
  if (data.modeId === 'battle_royale') {
    matchCenter = `<span class="mb-blue">VIVOS: ${data.brAlive}</span><span class="mb-timer">TORMENTA: ${Math.round(data.stormRadius)}m</span>`;
  } else if (data.modeId === 'zombies') {
    matchCenter = `<span class="mb-red">RONDA ${data.zombieWave}</span><span class="mb-timer">$${data.points}</span>`;
    if (data.instaKill) matchCenter += `<span style="color:#ef4444;font-size:11px;">INSTA-KILL</span>`;
    if (data.doublePoints) matchCenter += `<span style="color:#facc15;font-size:11px;">2X PTS</span>`;
  } else if (data.modeId === 'domination') {
    matchCenter = `
      <span class="mb-blue">${Math.floor(data.scores.blue)}</span>
      <div class="hud-zones">${data.zones.map((z) => `<span class="zone-pill ${z.owner}">${z.id}</span>`).join('')}</div>
      <span class="mb-red">${Math.floor(data.scores.red)}</span>
      <span class="mb-timer">${formatTime(data.timeLeft)}</span>`;
  } else if (data.modeId === 'ffa') {
    matchCenter = `<span class="mb-blue">BAJAS: ${data.kills}/25</span><span class="mb-timer">${formatTime(data.timeLeft)}</span>`;
  } else {
    matchCenter = `<span class="mb-blue">${Math.floor(data.scores.blue)}</span><span class="mb-timer">${formatTime(data.timeLeft)}</span><span class="mb-red">${Math.floor(data.scores.red)}</span>`;
  }

  const killfeedHtml = s.showKillfeed ? `
    <div class="hud-killfeed">
      ${(data.killfeed || []).map((k) => `<div class="kf-item ${k.team === 'red' ? 'red' : ''}">${k.killer} [${k.weapon}${k.headshot ? ' ⌖' : ''}] ${k.victim}</div>`).join('')}
    </div>
  ` : '';

  const ammoText = data.weaponSlot === 'melee'
    ? `<span class="ammo-big">∞</span>`
    : `<span class="ammo-big">${data.reloading ? '...' : data.mag}</span> <span class="ammo-res">/ ${data.reserve}</span>`;

  let themeHtml = '';
  if (theme === 'cod') {
    themeHtml = `
      ${s.showMinimap ? `<div class="cod-minimap"><canvas id="hud-minimap-canvas" width="144" height="144"></canvas></div>` : ''}
      <div class="cod-bottom-left">
        <div style="display:flex;justify-content:space-between;font-size:11px;font-weight:900;">
          <span style="color:#4ade80;">SALUD ${data.health}</span>
          <span style="color:#38bdf8;">ESC ${data.armor}</span>
        </div>
        <div class="hud-bar hp"><i style="width:${hpPct}%"></i></div>
        <div class="hud-bar ar"><i style="width:${arPct}%"></i></div>
      </div>
      <div class="cod-bottom-right">
        <div class="cod-weapon-name">${data.weaponName}${data.pap ? ' ★PAP' : ''}</div>
        <div>${ammoText}</div>
        <div class="cod-gadgets">
          <span class="gadget-pill">[G] ${data.lethal.name.split(' ')[0]} ×${data.lethal.count}</span>
          <span class="gadget-pill">[F] ${data.tactical.name.split(' ')[0]} ×${data.tactical.count}</span>
        </div>
        <div class="cod-gadgets">
          <span class="gadget-pill ${data.streakReady.uav ? 'ready' : ''}">[5] UAV</span>
          <span class="gadget-pill ${data.streakReady.mortar_drone ? 'ready' : ''}">[6] Mortero</span>
          <span class="gadget-pill ${data.streakReady.ac130 ? 'ready' : ''}">[7] AC-130</span>
        </div>
      </div>
    `;
  } else if (theme === 'gta4') {
    // GTA IV circular radar with segmented green left arc (HP) & blue right arc (Armor)
    const r = 80;
    const halfCirc = Math.PI * r;
    const hpDash = (hpPct / 100) * halfCirc;
    const arDash = (arPct / 100) * halfCirc;
    themeHtml = `
      <div class="gta4-radar-wrap">
        <canvas id="hud-minimap-canvas" class="gta4-radar-canvas" width="144" height="144"></canvas>
        <svg class="gta4-rings" viewBox="0 0 176 176">
          <circle cx="88" cy="88" r="${r}" fill="none" stroke="rgba(0,0,0,0.6)" stroke-width="9"/>
          <circle cx="88" cy="88" r="${r}" fill="none" stroke="#22c55e" stroke-width="7"
            stroke-dasharray="${hpDash} 999" transform="rotate(90 88 88)" />
          <circle cx="88" cy="88" r="${r}" fill="none" stroke="#38bdf8" stroke-width="7"
            stroke-dasharray="${arDash} 999" transform="rotate(90 88 88) scale(-1 1) translate(-176 0)" />
        </svg>
      </div>
      <div class="gta4-top-right">
        <div class="gta4-cash">$${data.points}</div>
        <div class="gta4-stars">${[0, 1, 2, 3, 4].map((i) => `<span class="${i < stars ? '' : 'off'}">★</span>`).join('')}</div>
        <div class="gta4-wname">${data.weaponName}</div>
        <div class="gta4-ammo">${data.weaponSlot === 'melee' ? 'C/C' : `${data.mag}-${data.reserve}`}</div>
        <div style="font-size:11px;color:#cbd5e1;font-weight:800;">[G] ${data.lethal.count} • [F] ${data.tactical.count}</div>
      </div>
    `;
  } else if (theme === 'gta5') {
    themeHtml = `
      <div class="gta5-radar-wrap">
        <canvas id="hud-minimap-canvas" class="gta5-radar-canvas" width="232" height="132"></canvas>
        <div class="gta5-bars">
          <div class="gta5-bar hp"><i style="width:${hpPct}%"></i></div>
          <div class="gta5-bar ar"><i style="width:${arPct}%"></i></div>
          <div class="gta5-bar sp"><i style="width:${spPct}%"></i></div>
        </div>
      </div>
      <div class="gta5-top-right">
        <div class="gta5-cash">$${data.points}</div>
        <div class="gta4-stars">${[0, 1, 2, 3, 4].map((i) => `<span class="${i < stars ? '' : 'off'}">★</span>`).join('')}</div>
        <div class="gta5-ammo">${data.weaponSlot === 'melee' ? 'C/C' : `${data.mag} <span>${data.reserve}</span>`}</div>
      </div>
      <div class="gta5-weapon-badge">
        <div style="font-size:12px;color:#facc15;">${data.weaponName}</div>
        <div style="font-size:10px;color:#cbd5e1;">Mantén [ALT] Rueda • [G] ${data.lethal.count} • [F] ${data.tactical.count}</div>
      </div>
    `;
  } else {
    // Krunker Pro minimal competitive
    themeHtml = `
      <div class="kr-bottom-center">
        <span class="kr-hp">${data.health}</span>
        <span class="kr-ammo">${data.weaponSlot === 'melee' ? '∞' : `${data.mag}/${data.reserve}`}</span>
        <span class="kr-speed">${data.speed.toFixed(1)} u/s</span>
      </div>
    `;
  }

  hudRoot.innerHTML = `
    ${data.thermal ? '<div class="thermal-tint"></div>' : ''}
    ${data.scoped ? '<div class="scope-overlay"></div>' : ''}
    ${buildCrosshairHtml(s.crosshair, data.scoped)}
    ${data.hitmarker ? `<div class="hitmarker ${data.hitmarkerHead ? 'head' : ''}"></div>` : ''}
    ${data.flashIntensity > 0.02 ? `<div class="flash-overlay" style="opacity:${data.flashIntensity.toFixed(2)}"></div>` : ''}
    ${data.damageFlash > 0.02 ? `<div class="damage-vignette" style="opacity:${data.damageFlash.toFixed(2)}"></div>` : ''}
    <div class="hud-matchbar">${matchCenter}</div>
    ${s.showFps ? `<div class="hud-fps">${data.fps} FPS</div>` : ''}
    ${killfeedHtml}
    ${data.banner ? `<div class="hud-banner">${data.banner}</div>` : ''}
    ${data.interactPrompt ? `<div class="hud-interact">Pulsa [E] — ${data.interactPrompt.label} (${data.interactPrompt.cost} pts)</div>` : ''}
    ${!data.alive && data.modeId !== 'battle_royale' && data.modeId !== 'zombies' ? `<div class="respawn-banner">REAPARECIENDO EN ${data.respawnTimer.toFixed(1)}s</div>` : ''}
    ${themeHtml}
  `;

  const mmCanvas = hudRoot.querySelector('#hud-minimap-canvas');
  if (mmCanvas) drawMinimap(mmCanvas, data, theme === 'gta4');
}

export function renderScoreboard(el, data) {
  const st = getState();
  const rows = [
    { name: `${st.profile.name} (TÚ)`, team: 'blue', kills: data.kills, deaths: data.deaths, me: true },
    ...(data.allBotsScore || []),
  ].sort((a, b) => b.kills - a.kills);
  el.innerHTML = `
    <div class="sb-table">
      <div style="font-weight:900;font-size:14px;color:var(--accent);margin-bottom:8px;">MARCADOR — ${data.mapDef?.name || ''}</div>
      <table>
        <thead><tr><th>Jugador</th><th>Equipo</th><th>Bajas</th><th>Muertes</th></tr></thead>
        <tbody>
          ${rows.slice(0, 14).map((r) => `
            <tr class="${r.me ? 'me' : ''}">
              <td>${r.name}</td>
              <td style="color:${r.team === 'blue' ? '#38bdf8' : r.isZombie ? '#84cc16' : '#f87171'};">${r.team.toUpperCase()}</td>
              <td>${r.kills}</td>
              <td>${r.deaths}</td>
            </tr>
          `).join('')}
        </tbody>
      </table>
    </div>
  `;
}

export function renderWeaponWheel(el, slots, activeIdx, onSelect) {
  const positions = [
    { left: '101px', top: '18px' },
    { left: '188px', top: '140px' },
    { left: '14px', top: '140px' },
  ];
  el.innerHTML = `
    <div class="wheel-ring">
      <div style="font-weight:900;font-size:12px;color:var(--muted);">RUEDA DE ARMAS</div>
      ${slots.map((sl, i) => `
        <button class="wheel-slot ${i === activeIdx ? 'active' : ''}" data-wheel="${i}" style="left:${positions[i].left};top:${positions[i].top};">
          <div style="font-size:9px;color:var(--amber);">${sl.slot.toUpperCase()}</div>
          <div>${sl.name}</div>
        </button>
      `).join('')}
    </div>
  `;
  el.querySelectorAll('[data-wheel]').forEach((b) => {
    b.onclick = () => onSelect(Number(b.dataset.wheel));
  });
}
