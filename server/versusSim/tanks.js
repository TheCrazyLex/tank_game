import { TILE, clamp, norm, angleDiff } from '../../shared/constants.js';
import { VS_LOADOUTS } from '../../shared/vs_loadouts.js';

function spawnPointIsClear(sim, x, y, r, { ignoreTankId = null } = {}) {
  // World tiles + dynamic blockers.
  if (sim.circleCollidesWithWorld(x, y, r, true).hit) return false;

  // Avoid spawning overlapping an alive tank.
  for (const t of sim.tanks.values()) {
    if (!t || !t.alive) continue;
    if (ignoreTankId && String(t.id) === String(ignoreTankId)) continue;
    const rr = (r + (t.r || 0) + 6);
    if (Math.hypot(t.x - x, t.y - y) <= rr) return false;
  }

  // Avoid spawning directly on an item.
  for (const it of (sim.items || [])) {
    if (!it) continue;
    const rr = (r + 18 + 6);
    if (Math.hypot(it.x - x, it.y - y) <= rr) return false;
  }

  return true;
}

function pickFairRespawn(sim, tankId) {
  const t = sim.tanks.get(tankId);
  if (!t) {
    const sp = sim.map?.spawns?.p1 || { x: 0, y: 0 };
    return { x: (sp.x + 0.5) * TILE, y: (sp.y + 0.5) * TILE };
  }

  const opp = [...sim.tanks.values()].find(o => o && o.alive && String(o.id) !== String(t.id)) || null;
  const bases = [sim.map.spawns.p1, sim.map.spawns.p2].filter(Boolean);

  // Candidate tiles around each spawn anchor (including the anchor itself).
  const offsets = [-2, -1, 0, 1, 2];
  const candidates = [];
  for (const sp of bases) {
    for (const ox of offsets) {
      for (const oy of offsets) {
        const tx = sp.x + ox;
        const ty = sp.y + oy;
        const x = (tx + 0.5) * TILE;
        const y = (ty + 0.5) * TILE;
        candidates.push({ x, y });
      }
    }
  }

  let best = null;
  let bestScore = -Infinity;

  for (const c of candidates) {
    if (!spawnPointIsClear(sim, c.x, c.y, t.r, { ignoreTankId: t.id })) continue;
    // Prefer being far from the opponent; if there's no opponent alive,
    // just take the first clear spot.
    const score = opp ? Math.hypot(c.x - opp.x, c.y - opp.y) : 1;
    if (score > bestScore) {
      bestScore = score;
      best = c;
    }
  }

  // Fallback to original spawn point, with a tiny local search around it.
  if (!best) {
    const base = { x: t.spawnX, y: t.spawnY };
    if (spawnPointIsClear(sim, base.x, base.y, t.r, { ignoreTankId: t.id })) return base;

    const nudge = [
      { dx: 0, dy: 0 },
      { dx: TILE, dy: 0 },
      { dx: -TILE, dy: 0 },
      { dx: 0, dy: TILE },
      { dx: 0, dy: -TILE },
      { dx: TILE, dy: TILE },
      { dx: TILE, dy: -TILE },
      { dx: -TILE, dy: TILE },
      { dx: -TILE, dy: -TILE },
    ];
    for (const d of nudge) {
      const x = base.x + d.dx;
      const y = base.y + d.dy;
      if (spawnPointIsClear(sim, x, y, t.r, { ignoreTankId: t.id })) return { x, y };
    }

    return base;
  }

  return best;
}

export function spawnTanks(sim) {
  for (const p of sim.players) {
    const spawn = sim.map.spawns[p.role];
    const loadout = VS_LOADOUTS.find(l => l.id === p.loadoutId) || VS_LOADOUTS[0];
    const x = (spawn.x + 0.5) * TILE;
    const y = (spawn.y + 0.5) * TILE;

    sim.tanks.set(p.id, {
      id: p.id,
      role: p.role,
      loadoutId: loadout.id,
      x,
      y,
      vx: 0,
      vy: 0,
      r: 18,
      bodyAng: p.role === 'p1' ? 0 : Math.PI,
      turretAng: p.role === 'p1' ? 0 : Math.PI,

      dashT: 0,
      dashCd: 0,
      invul: 0,
      fireCd: 0,

      // Item buffs (server-authoritative)
      shield: 0,
      shieldT: 0,
      overclockT: 0,
      dashBoostT: 0,
      speedBoostT: 0,

      // Stock / health
      maxHp: sim.maxHpPerLife,
      hp: sim.maxHpPerLife,
      lives: sim.livesPerPlayer,
      respawnT: 0,

      spawnX: x,
      spawnY: y,

      alive: true,
    });
  }
}

export function moveTank(sim, t, dt) {
  const dx = t.vx * dt;
  const dy = t.vy * dt;

  t.x += dx;
  let c = sim.circleCollidesWithWorld(t.x, t.y, t.r, true);
  if (c.hit) {
    t.x -= dx;
    t.vx = 0;
  }

  t.y += dy;
  c = sim.circleCollidesWithWorld(t.x, t.y, t.r, true);
  if (c.hit) {
    t.y -= dy;
    t.vy = 0;
  }

  t.x = clamp(t.x, t.r, sim.w - t.r);
  t.y = clamp(t.y, t.r, sim.h - t.r);

  // Cosmetic body angle follows velocity
  const spd = Math.hypot(t.vx, t.vy);
  if (spd > 8) {
    const target = Math.atan2(t.vy, t.vx);
    const d = angleDiff(target, t.bodyAng);
    t.bodyAng += d * (1 - Math.exp(-dt * 14));
  }
}

export function damageTank(sim, tankId, dmg, meta) {
  const t = sim.tanks.get(tankId);
  if (!t || !t.alive) return;
  if (t.invul > 0) return;
  if (meta?.ownerId && !sim.allowSelfKill && meta.ownerId === t.id) return;

  // Shield blocks a single hit, then shatters.
  if ((t.shield || 0) > 0 && (t.shieldT || 0) > 0) {
    t.shield = 0;
    t.shieldT = 0;
    // Tiny grace to avoid multi-hit same-frame oddities.
    t.invul = Math.max(t.invul, 0.08);
    sim.events.push({ type: 'shield_break', id: t.id, x: t.x, y: t.y, meta });
    return;
  }

  const amount = Math.max(1, Math.trunc(dmg || 1));
  t.hp = Math.max(0, (t.hp ?? 1) - amount);

  // Lightweight feedback event; client turns this into a small spark.
  sim.events.push({ type: 'hit', id: t.id, x: t.x, y: t.y, hp: t.hp, maxHp: t.maxHp, meta });

  if (t.hp <= 0) {
    killTank(sim, tankId, meta);
  }
}

export function killTank(sim, tankId, meta) {
  const t = sim.tanks.get(tankId);
  if (!t || !t.alive) return;
  t.alive = false;
  t.hp = 0;
  t.vx = 0;
  t.vy = 0;

  // Decrement stock.
  t.lives = Math.max(0, (t.lives ?? 1) - 1);
  t.respawnT = (t.lives > 0) ? sim.respawnDelay : 0;
  t.invul = 0;
  t.dashT = 0;

  // Clear buffs on death.
  t.shield = 0;
  t.shieldT = 0;
  t.overclockT = 0;
  t.dashBoostT = 0;
  t.speedBoostT = 0;

  // Clear stray shots so the respawn moment doesn't instantly explode.
  sim.projectiles.length = 0;

  sim.events.push({ type: 'kill', id: t.id, x: t.x, y: t.y, livesLeft: t.lives, meta });

  checkMatchEnd(sim);
}

export function checkMatchEnd(sim) {
  if (sim._pendingOutcome) return;
  const tanks = [...sim.tanks.values()];
  if (tanks.length === 0) return;

  const out = tanks.filter(t => !t.alive && (t.lives ?? 0) <= 0);
  if (out.length === 0) return;

  if (out.length >= 2) {
    sim._pendingOutcome = { reason: 'draw', winnerId: null };
    sim._endT = sim.endDelay;
    return;
  }

  const loser = out[0];
  const winner = tanks.find(t => t.id !== loser.id);
  sim._pendingOutcome = { reason: 'killed', winnerId: winner ? winner.id : null };
  sim._endT = sim.endDelay;
}

export function stepTanks(sim, dt, inputsById) {
  const cooldownScale = sim.cooldownScale || 1;

  // Respawns (stock)
  for (const t of sim.tanks.values()) {
    if (t.alive) continue;
    if (t.lives <= 0) continue;
    if (t.respawnT > 0) {
      t.respawnT = Math.max(0, t.respawnT - dt);
      if (t.respawnT <= 0) {
        // Respawn at a clear point far from the opponent.
        const sp = pickFairRespawn(sim, t.id);
        t.alive = true;
        t.hp = t.maxHp;
        t.x = sp.x;
        t.y = sp.y;
        t.vx = 0;
        t.vy = 0;
        t.dashT = 0;
        t.dashCd = 0;
        t.fireCd = 0.20 * cooldownScale;
        // Clear any carried buffs so respawns are clean / predictable.
        t.shield = 0;
        t.shieldT = 0;
        t.overclockT = 0;
        t.dashBoostT = 0;
        t.speedBoostT = 0;
        // Respawn protection: a visible, invincible shield for a few seconds
        // so spawn-camping feels fair.
        t.invul = Math.max(t.invul, 6.0);
        sim.events.push({ type: 'respawn', id: t.id, x: t.x, y: t.y });
      }
    }
  }

  // Update tanks
  for (const [id, t] of sim.tanks.entries()) {
    if (!t.alive) continue;

    const inp = inputsById[id] || {};

    t.invul = Math.max(0, t.invul - dt);
    t.fireCd = Math.max(0, t.fireCd - dt);
    t.dashCd = Math.max(0, t.dashCd - dt);

    // Item buffs tick down.
    t.shieldT = Math.max(0, (t.shieldT || 0) - dt);
    if (t.shieldT <= 0) t.shield = 0;
    t.overclockT = Math.max(0, (t.overclockT || 0) - dt);
    t.dashBoostT = Math.max(0, (t.dashBoostT || 0) - dt);
    t.speedBoostT = Math.max(0, (t.speedBoostT || 0) - dt);

    // turret aim: directly authoritative from input
    if (Number.isFinite(inp.aim)) {
      t.turretAng = inp.aim;
    }

    // dash
    if (inp.dash && t.dashCd <= 0 && t.dashT <= 0) {
      const dx = (inp.d ? 1 : 0) - (inp.a ? 1 : 0);
      const dy = (inp.s ? 1 : 0) - (inp.w ? 1 : 0);
      let dir = norm(dx, dy);
      if (dir.x === 0 && dir.y === 0) dir = { x: Math.cos(t.turretAng), y: Math.sin(t.turretAng) };

      const boosted = (t.dashBoostT > 0);
      t.dashT = boosted ? 0.18 : 0.16;
      // Dash Capacitor is meant to feel *very* noticeable: faster recharge and
      // a slightly stronger dash (distance + i-frames).
      t.dashCd = (boosted ? 0.40 : 1.05) * cooldownScale;
      t.invul = Math.max(t.invul, boosted ? 0.24 : 0.18);
      const spd = boosted ? 640 : 560;
      t.vx = dir.x * spd;
      t.vy = dir.y * spd;

      sim.events.push({ type: 'dash', id: t.id, x: t.x, y: t.y });
    }

    // shoot
    if (inp.shoot && t.fireCd <= 0) {
      const loadout = VS_LOADOUTS.find(l => l.id === t.loadoutId) || VS_LOADOUTS[0];
      const muzzleX = t.x + Math.cos(t.turretAng) * 22;
      const muzzleY = t.y + Math.sin(t.turretAng) * 22;

      // Dynamic speed binding: projectile speed = tank base speed * loadout multiplier
      const projSpeed = sim.baseSpeed * (loadout.speedMult || 1.35);

      sim._spawnProjectile(t.id, loadout.projectile, muzzleX, muzzleY, t.turretAng, inp.seq, { speed: projSpeed });
      // Overclock buff speeds up reload.
      const mult = (t.overclockT > 0) ? 0.65 : 1.0;
      t.fireCd = loadout.fireEvery * mult * cooldownScale;
    }

    // movement physics
    const dirX = (inp.d ? 1 : 0) - (inp.a ? 1 : 0);
    const dirY = (inp.s ? 1 : 0) - (inp.w ? 1 : 0);
    const m = norm(dirX, dirY);

    if (t.dashT > 0) {
      t.dashT -= dt;
      if (t.dashT <= 0) {
        t.vx *= 0.45;
        t.vy *= 0.45;
      }
    } else {
      const friction = sim.tileFrictionAt(t.x, t.y);
      const tileSpeed = sim.tileSpeedMultAt(t.x, t.y);
      const accel = 1220 * (friction < 1 ? 0.92 : 1.0);
      t.vx += m.x * accel * dt;
      t.vy += m.y * accel * dt;

      // Apply conveyor belt push force
      const conveyor = sim.getConveyorForce(t.x, t.y);
      if (conveyor) {
        t.vx += conveyor.fx * dt;
        t.vy += conveyor.fy * dt;
      }

      const fric = 10.0 * friction;
      t.vx *= Math.exp(-dt * fric);
      t.vy *= Math.exp(-dt * fric);

      // Speed multipliers: Nitro Boost (30%) and water tile (60%)
      const speedMult = ((t.speedBoostT > 0) ? 1.3 : 1.0) * tileSpeed;
      const maxSpd = sim.baseSpeed * speedMult;
      const spd = Math.hypot(t.vx, t.vy);
      if (spd > maxSpd) {
        const s = maxSpd / spd;
        t.vx *= s;
        t.vy *= s;
      }
    }

    moveTank(sim, t, dt);
  }
}
