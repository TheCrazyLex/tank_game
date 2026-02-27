import { circleVsAabb } from '/shared/physics.js';
import { VS_LOADOUTS } from '/shared/vs_loadouts.js';
import { PROJECTILE_DEFS } from '/shared/projectileDefs.js';
import { MATCH_SETTINGS, cooldownDurationScale } from '/shared/constants.js';
import { TILE } from '../../core/constants.js';
import { angleDiff, clamp, norm, TAU } from '../../core/math.js';

export function wrapAngle(a) {
  a = ((a % TAU) + TAU) % TAU;
  if (a > Math.PI) a -= TAU;
  return a;
}

export function smoothK(dt, rate) {
  return 1 - Math.exp(-dt * rate);
}

function circleCollidesWithWorld(world, x, y, r, blockFences) {
  return world.circleCollidesWithGrid(x, y, r, blockFences);
}

function moveTank(world, t, dt) {
  const dx = t.vx * dt;
  const dy = t.vy * dt;

  t.x += dx;
  let c = circleCollidesWithWorld(world, t.x, t.y, t.r, true);
  if (c.hit) {
    t.x -= dx;
    t.vx = 0;
  }

  t.y += dy;
  c = circleCollidesWithWorld(world, t.x, t.y, t.r, true);
  if (c.hit) {
    t.y -= dy;
    t.vy = 0;
  }

  t.x = clamp(t.x, t.r, world.w - t.r);
  t.y = clamp(t.y, t.r, world.h - t.r);

  const spd = Math.hypot(t.vx, t.vy);
  if (spd > 8) {
    const target = Math.atan2(t.vy, t.vx);
    const d = angleDiff(target, t.bodyAng);
    t.bodyAng = wrapAngle(t.bodyAng + d * (1 - Math.exp(-dt * 14)));
  }
}

export function stepProjectile(world, p, dt, opts = null) {
  const out = { dead: false, impact: null, broke: [] };
  if (!world || !p) return out;
  if (p._dead) {
    out.dead = true;
    return out;
  }

  const o = opts || {};
  const canDamageDestruct = !!o.damageDestructible;

  const vx = (typeof p.vx === 'number') ? p.vx : 0;
  const vy = (typeof p.vy === 'number') ? p.vy : 0;

  const spd = Math.hypot(vx, vy);
  const maxStep = 10;
  const steps = Math.max(1, Math.ceil((spd * dt) / maxStep));
  const sdt = dt / steps;

  for (let i = 0; i < steps; i++) {
    let bouncedThisSlice = false;
    const dx = (p.vx || 0) * sdt;
    const dy = (p.vy || 0) * sdt;

    p.x += dx;
    let col = circleCollidesWithWorld(world, p.x, p.y, p.r, false);
    if (col.hit) {
      if (canDamageDestruct && col.tile === 'D') {
        const destroyed = world.damageDestructible?.(col.tx, col.ty, (typeof p.destructDmg === 'number') ? p.destructDmg : ((PROJECTILE_DEFS[p.kind]?.destructDmg) ?? 1));
        if (destroyed) {
          out.broke.push({ tx: col.tx, ty: col.ty, x: (col.tx + 0.5) * TILE, y: (col.ty + 0.5) * TILE });
          col = { hit: false };
        }
      }

      if (col.hit) {
        p.x -= dx;
        if ((p.bounces || 0) > 0 || bouncedThisSlice) {
          p.vx = -(p.vx || 0);
          if (!bouncedThisSlice) {
            p.bounces--;
            bouncedThisSlice = true;
          }
          p._bounced = true;
        } else {
          p._dead = true;
          p.vx = 0;
          p.vy = 0;
          out.dead = true;
          out.impact = { x: p.x, y: p.y, axis: 'x' };
          return out;
        }
      }
    }

    p.y += dy;
    col = circleCollidesWithWorld(world, p.x, p.y, p.r, false);
    if (col.hit) {
      if (canDamageDestruct && col.tile === 'D') {
        const destroyed = world.damageDestructible?.(col.tx, col.ty, (typeof p.destructDmg === 'number') ? p.destructDmg : ((PROJECTILE_DEFS[p.kind]?.destructDmg) ?? 1));
        if (destroyed) {
          out.broke.push({ tx: col.tx, ty: col.ty, x: (col.tx + 0.5) * TILE, y: (col.ty + 0.5) * TILE });
          col = { hit: false };
        }
      }

      if (col.hit) {
        p.y -= dy;
        if ((p.bounces || 0) > 0 || bouncedThisSlice) {
          p.vy = -(p.vy || 0);
          if (!bouncedThisSlice) {
            p.bounces--;
            bouncedThisSlice = true;
          }
          p._bounced = true;
        } else {
          p._dead = true;
          p.vx = 0;
          p.vy = 0;
          out.dead = true;
          out.impact = { x: p.x, y: p.y, axis: 'y' };
          return out;
        }
      }
    }
  }

  return out;
}

export function damageDestructiblesInRadius(world, x, y, radius, dmg) {
  if (!world) return [];
  const r = Number(radius) || 0;
  const d = Math.max(0, Math.trunc(dmg || 0));
  if (r <= 0 || d <= 0) return [];

  const broke = [];
  const minTx = Math.floor((x - r) / TILE);
  const maxTx = Math.floor((x + r) / TILE);
  const minTy = Math.floor((y - r) / TILE);
  const maxTy = Math.floor((y + r) / TILE);

  for (let ty = minTy; ty <= maxTy; ty++) {
    for (let tx = minTx; tx <= maxTx; tx++) {
      if (world.tileAt(tx, ty) !== 'D') continue;
      const ax = tx * TILE;
      const ay = ty * TILE;
      if (!circleVsAabb(x, y, r, ax, ay, TILE, TILE)) continue;

      const destroyed = world.damageDestructible?.(tx, ty, d);
      if (destroyed) {
        broke.push({ tx, ty, x: (tx + 0.5) * TILE, y: (ty + 0.5) * TILE });
      }
    }
  }
  return broke;
}

export function timeCompensateProjectile(world, s, dt) {
  const tmp = {
    x: s.x,
    y: s.y,
    vx: (typeof s.vx === 'number') ? s.vx : 0,
    vy: (typeof s.vy === 'number') ? s.vy : 0,
    r: s.r,
    bounces: (typeof s.bounces === 'number') ? s.bounces : 0,
    _stuck: false,
  };
  stepProjectile(world, tmp, dt, { damageDestructible: false });
  return tmp;
}

export function predictLocalTank(world, t, dt, keys, aim, dashPressed, shootPressed, loadout, onFire, baseSpeed = MATCH_SETTINGS.speed.def) {
  const DASH_T_BASE = 0.16;
  const DASH_T_BOOST = 0.18;
  const DASH_CD_BASE = 1.05;
  const DASH_CD_BOOST = 0.40;
  const DASH_SPEED_BASE = 560;
  const DASH_SPEED_BOOST = 640;
  const INVUL_T_BASE = 0.18;
  const INVUL_T_BOOST = 0.24;
  const cooldownScale = cooldownDurationScale(baseSpeed);

  t.invul = Math.max(0, (t.invul || 0) - dt);
  t.fireCd = Math.max(0, (t.fireCd || 0) - dt);
  t.dashCd = Math.max(0, (t.dashCd || 0) - dt);
  t.dashBoostT = Math.max(0, (t.dashBoostT || 0) - dt);
  t.speedBoostT = Math.max(0, (t.speedBoostT || 0) - dt);
  t.overclockT = Math.max(0, (t.overclockT || 0) - dt);
  t.shieldT = Math.max(0, (t.shieldT || 0) - dt);
  if (t.shieldT <= 0) t.shield = 0;

  t.turretAng = aim;

  if (dashPressed && t.dashCd <= 0 && t._dashT <= 0) {
    const dx = (keys.d ? 1 : 0) - (keys.a ? 1 : 0);
    const dy = (keys.s ? 1 : 0) - (keys.w ? 1 : 0);
    let dir = norm(dx, dy);
    if (dir.x === 0 && dir.y === 0) dir = { x: Math.cos(aim), y: Math.sin(aim) };

    const boosted = (t.dashBoostT > 0);
    t._dashT = boosted ? DASH_T_BOOST : DASH_T_BASE;
    t.dashCd = (boosted ? DASH_CD_BOOST : DASH_CD_BASE) * cooldownScale;
    t.invul = Math.max(t.invul, boosted ? INVUL_T_BOOST : INVUL_T_BASE);
    const spd = boosted ? DASH_SPEED_BOOST : DASH_SPEED_BASE;
    t.vx = dir.x * spd;
    t.vy = dir.y * spd;
  }

  if (shootPressed && (t.fireCd || 0) <= 0) {
    const lo = loadout || VS_LOADOUTS[0];
    const mult = (t.overclockT > 0) ? 0.65 : 1.0;
    t.fireCd = (lo.fireEvery || 0.35) * mult * cooldownScale;
    if (typeof onFire === 'function') {
      try { onFire(t, lo); } catch {}
    }
  }

  const dirX = (keys.d ? 1 : 0) - (keys.a ? 1 : 0);
  const dirY = (keys.s ? 1 : 0) - (keys.w ? 1 : 0);
  const m = norm(dirX, dirY);

  if (t._dashT > 0) {
    t._dashT -= dt;
    if (t._dashT <= 0) {
      t._dashT = 0;
      t.vx *= 0.45;
      t.vy *= 0.45;
    }
  } else {
    const ice = world.tileFrictionAt(t.x, t.y);
    const accel = 1220 * (ice < 1 ? 0.92 : 1.0);
    t.vx += m.x * accel * dt;
    t.vy += m.y * accel * dt;

    const conveyor = world.getConveyorForce(t.x, t.y);
    if (conveyor) {
      t.vx += conveyor.fx * dt;
      t.vy += conveyor.fy * dt;
    }

    const fric = 10.0 * ice;
    t.vx *= Math.exp(-dt * fric);
    t.vy *= Math.exp(-dt * fric);

    const tileSpeed = world.tileSpeedMultAt(t.x, t.y);
    const speedMult = ((t.speedBoostT > 0) ? 1.3 : 1.0) * tileSpeed;
    const maxSpd = baseSpeed * speedMult;
    const spd = Math.hypot(t.vx, t.vy);
    if (spd > maxSpd) {
      const s = maxSpd / spd;
      t.vx *= s;
      t.vy *= s;
    }
  }

  moveTank(world, t, dt);
}
