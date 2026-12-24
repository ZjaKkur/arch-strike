// Gestor de los 7 modos de juego + 3 Rachas de bajas (UAV, Dron Mortero, AC-130)
import * as THREE from 'three';
import { audio } from '../audio/audioEngine.js';
import { WEAPON_CATALOG } from '../weapons/weaponCatalog.js';
import { disposeObject3D } from '../utils/dispose3d.js';

export class ModeManager {
  constructor(modeId, mapData, scene, options = {}) {
    this.modeId = modeId;
    this.mapData = mapData;
    this.scene = scene;
    this.zombieBotsCount = options.zombieBots ?? 2;

    this.scores = { blue: 0, red: 0 };
    this.playerKills = 0;
    this.playerDeaths = 0;
    this.playerScore = 0;
    this.playerPoints = 500; // Zombies / Cash display
    this.streak = 0;
    this.streakReady = { uav: false, mortar_drone: false, ac130: false };
    this.uavActiveTimer = 0;
    this.scheduledStrikes = [];
    this.matchTimeLeft = options.timeLimit || 480;
    this.matchEnded = false;
    this.winner = null; // 'blue' | 'red' | 'player' | 'defeat'

    // Domination state
    this.zones = [];
    // CTF state
    this.flags = { blue: null, red: null };
    // Kill Confirmed dogtags
    this.dogtags = [];
    // Battle Royale state
    this.storm = null;
    this.lootBoxes = [];
    this.brAliveCount = 16;
    // Zombies state
    this.zombieWave = 1;
    this.zombiesToSpawn = 0;
    this.zombieSpawnTimer = 0;
    this.zombieStationMeshes = [];
    this.powerups = [];
    this.playerPerks = new Set();
    this.instaKillTimer = 0;
    this.doublePointsTimer = 0;
    this.interactPrompt = null;

    this.initModeWorld();
  }

  initModeWorld() {
    if (this.modeId === 'domination') {
      this.zones = this.mapData.dominationZones.map((z) => {
        const ring = new THREE.Mesh(
          new THREE.RingGeometry(z.radius - 0.35, z.radius, 28),
          new THREE.MeshBasicMaterial({ color: '#cbd5e1', side: THREE.DoubleSide, transparent: true, opacity: 0.78 })
        );
        ring.rotation.x = -Math.PI / 2;
        ring.position.set(z.x, z.y + 0.08, z.z);
        this.scene.add(ring);

        const beam = new THREE.Mesh(
          new THREE.CylinderGeometry(0.18, 0.18, 12, 8),
          new THREE.MeshBasicMaterial({ color: '#cbd5e1', transparent: true, opacity: 0.42 })
        );
        beam.position.set(z.x, z.y + 6, z.z);
        this.scene.add(beam);

        return { ...z, owner: 'neutral', progress: 0, ring, beam };
      });
    } else if (this.modeId === 'ctf') {
      for (const team of ['blue', 'red']) {
        const home = this.mapData.ctfFlags[team].clone();
        const pole = new THREE.Mesh(
          new THREE.CylinderGeometry(0.08, 0.08, 4.2, 6),
          new THREE.MeshBasicMaterial({ color: '#e2e8f0' })
        );
        const cloth = new THREE.Mesh(
          new THREE.BoxGeometry(1.4, 0.9, 0.1),
          new THREE.MeshBasicMaterial({ color: team === 'blue' ? '#38bdf8' : '#ef4444' })
        );
        cloth.position.set(0.75, 2.8, 0);
        const baseRing = new THREE.Mesh(
          new THREE.RingGeometry(1.6, 2.0, 24),
          new THREE.MeshBasicMaterial({
            color: team === 'blue' ? '#38bdf8' : '#ef4444',
            side: THREE.DoubleSide,
            transparent: true,
            opacity: 0.55,
          })
        );
        baseRing.rotation.x = -Math.PI / 2;
        baseRing.position.set(home.x, home.y + 0.06, home.z);
        this.scene.add(baseRing);

        const g = new THREE.Group();
        pole.position.y = 2.1;
        g.add(pole, cloth);
        g.position.copy(home);
        this.scene.add(g);
        this.flags[team] = {
          team,
          home,
          pos: home.clone(),
          carrier: null, // 'player' | BotEntity | null
          mesh: g,
          baseRing,
          atHome: true,
          returnTimer: 0,
        };
      }
    } else if (this.modeId === 'battle_royale') {
      const startR = this.mapData.halfSize * 0.95;
      const stormGeo = new THREE.CylinderGeometry(startR, startR, 60, 32, 1, true);
      const stormMat = new THREE.MeshBasicMaterial({
        color: '#22c55e', transparent: true, opacity: 0.28, side: THREE.DoubleSide, depthWrite: false,
      });
      const stormMesh = new THREE.Mesh(stormGeo, stormMat);
      stormMesh.position.set(0, 26, 0);
      this.scene.add(stormMesh);
      this.storm = {
        mesh: stormMesh,
        center: new THREE.Vector3((Math.random() - 0.5) * 18, 0, (Math.random() - 0.5) * 18),
        radius: startR,
        minRadius: 10,
        shrinkRate: 1.5,
        damagePerSec: 6,
        tick: 0.5,
      };

      // Spawn loot boxes with rarity colors
      const rarities = ['common', 'rare', 'epic', 'legendary'];
      const cols = { common: '#94a3b8', rare: '#22c55e', epic: '#a855f7', legendary: '#eab308' };
      this.mapData.lootSpots.forEach((pt, idx) => {
        const rarity = rarities[idx % rarities.length];
        const box = new THREE.Mesh(
          new THREE.BoxGeometry(1.15, 0.72, 0.8),
          new THREE.MeshBasicMaterial({ color: cols[rarity] })
        );
        box.position.set(pt[0], (pt[1] || 0) + 0.36, pt[2]);
        this.scene.add(box);
        const wPool = WEAPON_CATALOG.filter((w) => w.slot === 'primary' && w.rarity === rarity);
        const lootWeapon = (wPool.length ? wPool : WEAPON_CATALOG)[idx % Math.max(1, wPool.length || WEAPON_CATALOG.length)];
        this.lootBoxes.push({ mesh: box, pos: new THREE.Vector3(pt[0], pt[1] || 0, pt[2]), rarity, weaponId: lootWeapon.id, collected: false });
      });
    } else if (this.modeId === 'zombies') {
      const zs = this.mapData.zombieStations;
      const addStation = (st, color, size = [1.8, 1.4, 1.1]) => {
        const m = new THREE.Mesh(
          new THREE.BoxGeometry(size[0], size[1], size[2]),
          new THREE.MeshBasicMaterial({ color })
        );
        m.position.set(st.x, st.y + size[1] / 2, st.z);
        this.scene.add(m);
        this.zombieStationMeshes.push({ mesh: m, ...st, color });
      };
      if (zs.mysteryBox) addStation({ ...zs.mysteryBox, type: 'mystery' }, '#eab308', [2.1, 1.1, 1.2]);
      if (zs.packAPunch) addStation({ ...zs.packAPunch, type: 'pap' }, '#a855f7', [1.8, 2.2, 1.4]);
      if (zs.ammoCrate) addStation({ ...zs.ammoCrate, type: 'ammo' }, '#38bdf8', [1.6, 1.0, 1.1]);
      (zs.perks || []).forEach((pk) => addStation({ ...pk, type: 'perk' }, pk.color, [1.2, 2.4, 1.0]));

      this.zombieWave = 1;
      this.zombiesToSpawn = 6;
      this.zombieSpawnTimer = 0.8;
      this.playerPoints = 1000;
      audio.playRoundStart();
    }
  }

  onKill({ killerIsPlayer, killerBot = null, victimBot, victimIsPlayer, victimPos = null }) {
    if (this.matchEnded) return;

    if (killerIsPlayer && victimBot) {
      this.playerKills += 1;
      this.streak += 1;
      if (this.streak >= 3) this.streakReady.uav = true;
      if (this.streak >= 5) this.streakReady.mortar_drone = true;
      if (this.streak >= 8) this.streakReady.ac130 = true;
      const mult = this.doublePointsTimer > 0 ? 2 : 1;
      this.playerScore += 100 * mult;
      this.playerPoints += (this.modeId === 'zombies' ? victimBot.pointsValue : 150) * mult;

      if (this.modeId === 'tdm') {
        this.scores.blue += 1;
        if (this.scores.blue >= 50) this.endMatch('blue');
      } else if (this.modeId === 'ffa') {
        if (this.playerKills >= 25) this.endMatch('player');
      } else if (this.modeId === 'kill_confirmed') {
        this.spawnDogtag(victimBot.pos, 'enemy');
      } else if (this.modeId === 'zombies' && Math.random() < 0.14) {
        this.spawnPowerup(victimBot.pos);
      }
    } else if (victimBot && !killerIsPlayer) {
      if (this.modeId === 'tdm') {
        if (victimBot.team === 'red') this.scores.blue += 1;
        else if (victimBot.team === 'blue') this.scores.red += 1;
        if (this.scores.blue >= 50) this.endMatch('blue');
        if (this.scores.red >= 50) this.endMatch('red');
      } else if (this.modeId === 'ffa') {
        if (killerBot && killerBot.kills >= 25) this.endMatch('defeat');
      } else if (this.modeId === 'kill_confirmed') {
        this.spawnDogtag(victimBot.pos, victimBot.team === 'red' ? 'enemy' : 'ally');
      }
    } else if (victimIsPlayer) {
      this.playerDeaths += 1;
      this.streak = 0;
      if (this.modeId === 'tdm') {
        this.scores.red += 1;
        if (this.scores.red >= 50) this.endMatch('red');
      } else if (this.modeId === 'ffa') {
        if (killerBot && killerBot.kills >= 25) this.endMatch('defeat');
      } else if (this.modeId === 'kill_confirmed') {
        this.spawnDogtag(victimPos || victimBot?.pos || new THREE.Vector3(), 'ally');
      } else if (this.modeId === 'battle_royale') {
        this.endMatch('defeat');
      } else if (this.modeId === 'zombies') {
        this.endMatch('defeat');
      }
    }
  }

  spawnDogtag(pos, kind) {
    const color = kind === 'enemy' ? '#ef4444' : '#38bdf8';
    const mesh = new THREE.Mesh(
      new THREE.OctahedronGeometry(0.42, 0),
      new THREE.MeshBasicMaterial({ color })
    );
    mesh.position.set(pos.x, pos.y + 0.9, pos.z);
    this.scene.add(mesh);
    this.dogtags.push({ mesh, pos: pos.clone(), kind, life: 22 });
  }

  spawnPowerup(pos) {
    const types = [
      { id: 'max_ammo', label: 'MUNICIÓN MÁXIMA', color: '#38bdf8' },
      { id: 'insta_kill', label: 'MUERTE INSTANTÁNEA', color: '#ef4444' },
      { id: 'double_points', label: 'PUNTOS DOBLES', color: '#facc15' },
      { id: 'nuke', label: 'BOMBA NUCLEAR', color: '#a855f7' },
    ];
    const t = types[Math.floor(Math.random() * types.length)];
    const mesh = new THREE.Mesh(
      new THREE.OctahedronGeometry(0.55, 0),
      new THREE.MeshBasicMaterial({ color: t.color })
    );
    mesh.position.set(pos.x, pos.y + 1.0, pos.z);
    this.scene.add(mesh);
    this.powerups.push({ ...t, mesh, pos: pos.clone(), life: 20 });
  }

  activateStreak(streakId, { bots, onKillBot, onNotify }) {
    if (!this.streakReady[streakId] || this.matchEnded) return false;
    this.streakReady[streakId] = false;
    if (streakId === 'uav') {
      this.uavActiveTimer = 18;
      audio.playUav();
      onNotify('RADAR PERSONAL (UAV) ACTIVO — 18s');
    } else if (streakId === 'mortar_drone') {
      onNotify('DRON DE MORTERO EN CAMINO');
      const enemies = bots.filter((b) => b.alive && (b.team === 'red' || b.isZombie || b.ffaEnemy));
      const target = (enemies[0]?.pos || new THREE.Vector3(0, 0, 0)).clone();
      for (let i = 0; i < 5; i++) {
        this.scheduledStrikes.push({
          delay: i * 0.38,
          kind: 'mortar',
          center: target,
          onKillBot,
        });
      }
    } else if (streakId === 'ac130') {
      onNotify('AC-130 EN EL AIRE — FUEGO A DISCRECIÓN');
      const enemies = bots.filter((b) => b.alive && (b.team === 'red' || b.isZombie || b.ffaEnemy));
      enemies.slice(0, 8).forEach((b, idx) => {
        this.scheduledStrikes.push({
          delay: idx * 0.42,
          kind: 'ac130',
          targetBot: b,
          onKillBot,
        });
      });
    }
    return true;
  }

  getModeGoalForBot(bot) {
    if (this.modeId === 'domination' && this.zones.length) {
      const target = this.zones.find((z) => z.owner !== bot.team) || this.zones[bot.id % this.zones.length];
      return { x: target.x + (Math.random() - 0.5) * 3, z: target.z + (Math.random() - 0.5) * 3 };
    }
    if (this.modeId === 'ctf' && this.flags.blue && this.flags.red) {
      const myTeam = bot.team === 'blue' ? 'blue' : 'red';
      const enemyTeam = myTeam === 'blue' ? 'red' : 'blue';
      const myFlag = this.flags[myTeam];
      const enemyFlag = this.flags[enemyTeam];
      if (bot.carryingFlag) {
        return { x: myFlag.home.x, z: myFlag.home.z };
      }
      if (!myFlag.atHome && !myFlag.carrier) {
        return { x: myFlag.pos.x, z: myFlag.pos.z };
      }
      if (!enemyFlag.carrier) {
        return { x: enemyFlag.pos.x, z: enemyFlag.pos.z };
      }
      return { x: myFlag.home.x, z: myFlag.home.z };
    }
    if (this.modeId === 'kill_confirmed' && this.dogtags.length) {
      const tag = this.dogtags[0];
      return { x: tag.pos.x, z: tag.pos.z };
    }
    if (this.modeId === 'battle_royale' && this.storm) {
      const d = Math.hypot(bot.pos.x - this.storm.center.x, bot.pos.z - this.storm.center.z);
      if (d > this.storm.radius * 0.72) return { x: this.storm.center.x, z: this.storm.center.z };
    }
    return null;
  }

  update(dt, { player, bots, combat, onNotify, onEquipLoot, onPowerup, onSpawnZombie }) {
    if (this.matchEnded) return;

    this.uavActiveTimer = Math.max(0, this.uavActiveTimer - dt);
    this.instaKillTimer = Math.max(0, this.instaKillTimer - dt);
    this.doublePointsTimer = Math.max(0, this.doublePointsTimer - dt);

    // Pause-aware scheduled killstreak strikes
    for (let i = this.scheduledStrikes.length - 1; i >= 0; i--) {
      const st = this.scheduledStrikes[i];
      st.delay -= dt;
      if (st.delay <= 0) {
        this.scheduledStrikes.splice(i, 1);
        if (st.kind === 'mortar') {
          const p = st.center.clone().add(new THREE.Vector3((Math.random() - 0.5) * 14, 0.3, (Math.random() - 0.5) * 14));
          combat.spawnExplosionFx(p, 8, '#f97316');
          for (const b of bots) {
            if (!b.alive || (b.team === 'blue' && !b.isZombie && !b.ffaEnemy)) continue;
            if (b.pos.distanceTo(p) < 10) st.onKillBot(b, 140, false, 'Dron de Mortero');
          }
        } else if (st.kind === 'ac130' && st.targetBot?.alive) {
          combat.spawnExplosionFx(st.targetBot.pos.clone().add(new THREE.Vector3(0, 0.5, 0)), 9, '#facc15');
          st.onKillBot(st.targetBot, 260, false, 'AC-130');
        }
      }
    }
    if (this.matchEnded) return;

    if (this.modeId !== 'zombies' && this.modeId !== 'battle_royale') {
      this.matchTimeLeft = Math.max(0, this.matchTimeLeft - dt);
      if (this.matchTimeLeft <= 0) {
        if (this.modeId === 'ffa') {
          const topBotKills = bots.reduce((mx, b) => Math.max(mx, b.kills || 0), 0);
          this.endMatch(this.playerKills >= topBotKills ? 'player' : 'defeat');
        } else {
          this.endMatch(this.scores.blue >= this.scores.red ? 'blue' : 'red');
        }
        return;
      }
    }

    // Domination tick
    if (this.modeId === 'domination') {
      for (const z of this.zones) {
        let blueC = 0, redC = 0;
        if (player.alive && Math.hypot(player.pos.x - z.x, player.pos.z - z.z) <= z.radius) blueC += 1;
        for (const b of bots) {
          if (!b.alive) continue;
          if (Math.hypot(b.pos.x - z.x, b.pos.z - z.z) <= z.radius) {
            if (b.team === 'blue') blueC += 1;
            else redC += 1;
          }
        }
        if (blueC > redC) z.progress = Math.min(1, z.progress + dt * 0.4);
        else if (redC > blueC) z.progress = Math.max(-1, z.progress - dt * 0.4);
        if (z.progress >= 1 && z.owner !== 'blue') { z.owner = 'blue'; onNotify(`ZONA ${z.id} CAPTURADA`); }
        if (z.progress <= -1 && z.owner !== 'red') { z.owner = 'red'; onNotify(`ENEMIGO TOMÓ ZONA ${z.id}`); }
        const col = z.owner === 'blue' ? '#38bdf8' : z.owner === 'red' ? '#ef4444' : '#cbd5e1';
        z.ring.material.color.set(col);
        z.beam.material.color.set(col);
        if (z.owner === 'blue') this.scores.blue += dt * 1.4;
        if (z.owner === 'red') this.scores.red += dt * 1.4;
      }
      if (this.scores.blue >= 200) this.endMatch('blue');
      if (this.scores.red >= 200) this.endMatch('red');
    }

    // CTF tick (full player + bot steal, drop, return, and capture!)
    if (this.modeId === 'ctf' && this.flags.blue && this.flags.red) {
      const fB = this.flags.blue;
      const fR = this.flags.red;

      // 1) Handle carrier deaths (drop flag on ground where carrier died)
      if (fR.carrier === 'player' && !player.alive) {
        fR.carrier = null;
        fR.pos.set(player.pos.x, player.pos.y, player.pos.z);
        fR.returnTimer = 18;
        onNotify('SOLTASTE LA BANDERA ENEMIGA');
      }
      for (const fl of [fB, fR]) {
        if (fl.carrier && fl.carrier !== 'player' && !fl.carrier.alive) {
          const deadBot = fl.carrier;
          deadBot.carryingFlag = null;
          fl.carrier = null;
          fl.pos.set(deadBot.pos.x, deadBot.pos.y, deadBot.pos.z);
          fl.returnTimer = 18;
          onNotify(fl.team === 'blue' ? 'BANDERA ALIADA SUELTA' : 'BANDERA ENEMIGA SUELTA');
        }
      }

      // 2) Auto-return timer for dropped flags & touch-return by teammates
      for (const fl of [fB, fR]) {
        if (!fl.atHome && !fl.carrier) {
          fl.returnTimer -= dt;
          let returned = fl.returnTimer <= 0;
          if (!returned && fl.team === 'blue' && player.alive && player.pos.distanceTo(fl.pos) < 2.6) {
            returned = true;
            this.playerScore += 50;
          }
          if (!returned) {
            for (const b of bots) {
              if (b.alive && b.team === fl.team && b.pos.distanceTo(fl.pos) < 2.4) {
                returned = true;
                break;
              }
            }
          }
          if (returned) {
            fl.pos.copy(fl.home);
            fl.atHome = true;
            fl.returnTimer = 0;
            audio.playPickup();
            onNotify(fl.team === 'blue' ? '¡BANDERA ALIADA RECUPERADA!' : 'BANDERA ENEMIGA REGRESÓ A SU BASE');
          }
        }
      }

      // 3) Pickups (player & bots)
      if (player.alive && !fR.carrier && player.pos.distanceTo(fR.pos) < 2.6) {
        fR.carrier = 'player';
        fR.atHome = false;
        audio.playPickup();
        onNotify('¡TIENES LA BANDERA ENEMIGA! Llévala a tu base.');
      }
      for (const b of bots) {
        if (!b.alive || b.carryingFlag) continue;
        const targetFlag = b.team === 'blue' ? fR : fB;
        if (!targetFlag.carrier && b.pos.distanceTo(targetFlag.pos) < 2.4) {
          targetFlag.carrier = b;
          targetFlag.atHome = false;
          b.carryingFlag = targetFlag.team;
          onNotify(b.team === 'blue' ? `${b.name} TOMÓ LA BANDERA ENEMIGA` : `¡ALERTA! ${b.name} ROBÓ NUESTRA BANDERA`);
        }
      }

      // 4) Follow carriers & check captures at home base
      if (fR.carrier === 'player' && player.alive) {
        fR.pos.set(player.pos.x, player.pos.y + 1.4, player.pos.z);
        if (player.pos.distanceTo(fB.home) < 3.4) {
          this.scores.blue += 1;
          this.playerScore += 250;
          fR.carrier = null;
          fR.atHome = true;
          fR.pos.copy(fR.home);
          audio.playPickup();
          onNotify('¡BANDERA CAPTURADA! (+1 AZUL)');
          if (this.scores.blue >= 3) this.endMatch('blue');
        }
      } else if (fR.carrier && fR.carrier !== 'player' && fR.carrier.alive) {
        const cb = fR.carrier;
        fR.pos.set(cb.pos.x, cb.pos.y + 1.4, cb.pos.z);
        if (cb.pos.distanceTo(fB.home) < 3.2) {
          this.scores.blue += 1;
          cb.carryingFlag = null;
          fR.carrier = null;
          fR.atHome = true;
          fR.pos.copy(fR.home);
          audio.playPickup();
          onNotify(`${cb.name} CAPTURÓ LA BANDERA (+1 AZUL)`);
          if (this.scores.blue >= 3) this.endMatch('blue');
        }
      }

      if (fB.carrier && fB.carrier !== 'player' && fB.carrier.alive) {
        const cb = fB.carrier;
        fB.pos.set(cb.pos.x, cb.pos.y + 1.4, cb.pos.z);
        if (cb.pos.distanceTo(fR.home) < 3.2) {
          this.scores.red += 1;
          cb.carryingFlag = null;
          fB.carrier = null;
          fB.atHome = true;
          fB.pos.copy(fB.home);
          audio.playDamageTaken();
          onNotify(`¡EL ENEMIGO CAPTURÓ NUESTRA BANDERA! (+1 ROJO)`);
          if (this.scores.red >= 3) this.endMatch('red');
        }
      }

      fB.mesh.position.copy(fB.pos);
      fR.mesh.position.copy(fR.pos);
    }

    // Kill Confirmed dogtags
    if (this.modeId === 'kill_confirmed') {
      for (let i = this.dogtags.length - 1; i >= 0; i--) {
        const tag = this.dogtags[i];
        tag.life -= dt;
        tag.mesh.rotation.y += dt * 2.8;
        const picked = player.alive && player.pos.distanceTo(tag.pos) < 2.5;
        let botPicked = null;
        for (const b of bots) {
          if (b.alive && b.pos.distanceTo(tag.pos) < 2.0) { botPicked = b; break; }
        }
        if (picked) {
          if (tag.kind === 'enemy') {
            this.scores.blue += 1;
            this.playerScore += 50;
            onNotify('BAJA CONFIRMADA (+50)');
          } else {
            this.playerScore += 25;
            onNotify('BAJA DENEGADA (+25)');
          }
          audio.playPickup();
          tag.life = -1;
        } else if (botPicked) {
          if (botPicked.team === 'red' && tag.kind === 'ally') this.scores.red += 1;
          if (botPicked.team === 'blue' && tag.kind === 'enemy') this.scores.blue += 1;
          tag.life = -1;
        }
        if (tag.life <= 0) {
          this.scene.remove(tag.mesh);
          disposeObject3D(tag.mesh);
          this.dogtags.splice(i, 1);
        }
      }
      if (this.scores.blue >= 40) this.endMatch('blue');
      if (this.scores.red >= 40) this.endMatch('red');
    }

    // Battle Royale storm & loot
    if (this.modeId === 'battle_royale' && this.storm) {
      this.storm.radius = Math.max(this.storm.minRadius, this.storm.radius - this.storm.shrinkRate * dt);
      const scale = this.storm.radius / (this.mapData.halfSize * 0.95);
      this.storm.mesh.scale.set(scale, 1, scale);
      this.storm.mesh.position.set(this.storm.center.x, 26, this.storm.center.z);

      this.storm.tick -= dt;
      if (this.storm.tick <= 0) {
        this.storm.tick = 0.8;
        const pd = Math.hypot(player.pos.x - this.storm.center.x, player.pos.z - this.storm.center.z);
        if (player.alive && pd > this.storm.radius) {
          if (player.takeDamage(this.storm.damagePerSec, null, 1.0)) {
            this.onKill({ victimIsPlayer: true, victimPos: player.pos });
          }
        }
        for (const b of bots) {
          if (!b.alive) continue;
          const bd = Math.hypot(b.pos.x - this.storm.center.x, b.pos.z - this.storm.center.z);
          if (bd > this.storm.radius) b.takeDamage(this.storm.damagePerSec * 1.4, 1.0);
        }
      }

      // Loot boxes
      for (const lb of this.lootBoxes) {
        if (lb.collected) continue;
        lb.mesh.rotation.y += dt * 1.1;
        if (player.alive && player.pos.distanceTo(lb.pos) < 2.6) {
          lb.collected = true;
          lb.mesh.visible = false;
          audio.playPickup();
          onEquipLoot(lb);
        }
      }

      const aliveBots = bots.filter((b) => b.alive).length;
      this.brAliveCount = aliveBots + (player.alive ? 1 : 0);
      if (player.alive && aliveBots === 0) {
        this.endMatch('player');
      }
    }

    // Zombies waves, powerups & station proximity
    if (this.modeId === 'zombies') {
      const aliveZombies = bots.filter((b) => b.isZombie && b.alive).length;
      if (this.zombiesToSpawn > 0) {
        this.zombieSpawnTimer -= dt;
        if (this.zombieSpawnTimer <= 0 && aliveZombies < 18) {
          this.zombieSpawnTimer = Math.max(0.5, 1.8 - this.zombieWave * 0.08);
          this.zombiesToSpawn -= 1;
          onSpawnZombie(this.zombieWave);
        }
      } else if (aliveZombies === 0) {
        this.zombieWave += 1;
        this.zombiesToSpawn = 5 + this.zombieWave * 3;
        this.zombieSpawnTimer = 2.6;
        audio.playRoundStart();
        onNotify(`¡RONDA ${this.zombieWave}!`);
      }

      // Powerups
      for (let i = this.powerups.length - 1; i >= 0; i--) {
        const pw = this.powerups[i];
        pw.life -= dt;
        pw.mesh.rotation.y += dt * 2.5;
        if (player.alive && player.pos.distanceTo(pw.pos) < 2.6) {
          audio.playPickup();
          onPowerup(pw);
          pw.life = -1;
        }
        if (pw.life <= 0) {
          this.scene.remove(pw.mesh);
          disposeObject3D(pw.mesh);
          this.powerups.splice(i, 1);
        }
      }

      // Station interaction prompt
      this.interactPrompt = null;
      for (const st of this.zombieStationMeshes) {
        const d = Math.hypot(player.pos.x - st.x, player.pos.z - st.z);
        if (d < 3.4) {
          this.interactPrompt = st;
          break;
        }
      }
    }
  }

  endMatch(winner) {
    if (this.matchEnded) return;
    this.matchEnded = true;
    this.winner = winner;
    this.scheduledStrikes.length = 0;
  }

  dispose() {
    this.scheduledStrikes.length = 0;
    for (const z of this.zones) {
      this.scene.remove(z.ring);
      this.scene.remove(z.beam);
      disposeObject3D(z.ring);
      disposeObject3D(z.beam);
    }
    for (const fl of [this.flags.blue, this.flags.red]) {
      if (!fl) continue;
      this.scene.remove(fl.mesh);
      disposeObject3D(fl.mesh);
      if (fl.baseRing) {
        this.scene.remove(fl.baseRing);
        disposeObject3D(fl.baseRing);
      }
    }
    for (const t of this.dogtags) {
      this.scene.remove(t.mesh);
      disposeObject3D(t.mesh);
    }
    if (this.storm) {
      this.scene.remove(this.storm.mesh);
      disposeObject3D(this.storm.mesh);
    }
    for (const lb of this.lootBoxes) {
      this.scene.remove(lb.mesh);
      disposeObject3D(lb.mesh);
    }
    for (const st of this.zombieStationMeshes) {
      this.scene.remove(st.mesh);
      disposeObject3D(st.mesh);
    }
    for (const pw of this.powerups) {
      this.scene.remove(pw.mesh);
      disposeObject3D(pw.mesh);
    }
  }
}
