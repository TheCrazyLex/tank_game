import { TILE, clamp, angleDiff } from '../../shared/constants.js';
import { PROJECTILE_DEFS } from '../../shared/projectileDefs.js';
import { circleVsAabb } from '../../shared/physics.js';

export function spawnProjectile(sim, ownerId, kind, x, y, ang, spawnSeq = 0, opts = null) {
  const def = PROJECTILE_DEFS[kind] || PROJECTILE_DEFS.bullet;
  const o = opts || {};
  const silent = !!o.silent;

  // Speed can be overridden (for versus dynamic speed binding).
  // Store the actual speed so split children can inherit proportionally.
  const speed = (typeof o.speed === 'number') ? o.speed : def.speed;

  const projId = String(sim._nextProjId++);
  const p = {
    id: projId,
    ownerId,
    kind,
    x,
    y,
    speed,  // Store for inheritance by split children
    vx: Math.cos(ang) * speed,
    vy: Math.sin(ang) * speed,
    r: def.radius,
    ttl: def.ttl,
    age: 0,
    bounces: def.bounces,
    homing: def.homing,
    explode: def.explode,
    trail: def.trail || 0,
    destructDmg: (typeof def.destructDmg === 'number') ? def.destructDmg : 1,
    splashDamagesTanks: (def.splashDamagesTanks !== false),
    splitAfter: (typeof def.splitAfter === 'number') ? def.splitAfter : 0,
    splitCount: (typeof def.splitCount === 'number') ? def.splitCount : 0,
    splitAngle: (typeof def.splitAngle === 'number') ? def.splitAngle : 0,
    splitKind: (typeof def.splitKind === 'string') ? def.splitKind : null,
    piercesProjectiles: !!def.piercesProjectiles,
    noHitOwner: 0.11,
    spawnSeq: (typeof spawnSeq === 'number') ? spawnSeq : 0,
  };

  sim.projectiles.push(p);

  // Lightweight realtime events so clients can spawn projectiles ASAP (reduces perceived latency).
  if (!silent) {
    sim.events.push({ type: 'shoot', id: ownerId, x, y, projId, seq: p.spawnSeq });
  }
  sim.events.push({
    type: 'proj_spawn',
    proj: {
      id: p.id,
      ownerId: p.ownerId,
      kind: p.kind,
      x: p.x,
      y: p.y,
      vx: p.vx,
      vy: p.vy,
      r: p.r,
      bounces: p.bounces,
      spawnSeq: p.spawnSeq,
    }
  });
}

function projectileTargets(sim, ownerId) {
  // Rockets home on the *other* alive tank.
  const alive = [...sim.tanks.values()].filter(t => t.alive);
  const owner = sim.tanks.get(ownerId);
  if (!owner) return null;

  let best = null;
  let bestD = Infinity;
  for (const t of alive) {
    if (t.id === ownerId) continue;
    const d = Math.hypot(t.x - owner.x, t.y - owner.y);
    if (d < bestD) { bestD = d; best = t; }
  }
  return best;
}

function explodeAt(sim, x, y, radius, ownerId, opts = null) {
  const o = opts || {};
  const damageTanks = (o.damageTanks !== false);
  const damageDestruct = (typeof o.damageDestruct === 'number')
    ? Math.max(0, Math.trunc(o.damageDestruct))
    : 0;

  // Always show boom FX (even if it doesn't deal damage).
  sim.events.push({ type: 'boom', x, y, radius });

  // Premium feel: explosive projectiles can also chip/destroy destructible cover.
  // This makes rockets/shells more "arcade readable" and reduces stalemates.
  if (damageDestruct > 0) {
    const minTx = Math.floor((x - radius) / TILE);
    const maxTx = Math.floor((x + radius) / TILE);
    const minTy = Math.floor((y - radius) / TILE);
    const maxTy = Math.floor((y + radius) / TILE);

    for (let ty = minTy; ty <= maxTy; ty++) {
      for (let tx = minTx; tx <= maxTx; tx++) {
        if (sim.tileAt(tx, ty) !== 'D') continue;
        const ax = tx * TILE;
        const ay = ty * TILE;
        if (circleVsAabb(x, y, radius, ax, ay, TILE, TILE)) {
          sim.damageDestructible(tx, ty, damageDestruct);
        }
      }
    }
  }

  if (!damageTanks) return;

  for (const t of sim.tanks.values()) {
    if (!t.alive) continue;
    if (t.invul > 0) continue;
    if (!sim.allowSelfKill && ownerId && t.id === ownerId) continue;
    const d = Math.hypot(t.x - x, t.y - y);
    if (d <= radius + t.r * 0.35) {
      sim._damageTank(t.id, 1, { by: 'explosion', ownerId });
    }
  }
}

export function stepProjectiles(sim, dt) {
  // Update projectiles (mark-and-sweep pattern for safer iteration)
  for (const p of sim.projectiles) {
    if (p._dead) continue;

    p.ttl -= dt;
    p.age += dt;
    p.noHitOwner = Math.max(0, p.noHitOwner - dt);

    if (p.homing > 0) {
      const target = projectileTargets(sim, p.ownerId);
      if (target) {
        const desired = Math.atan2(target.y - p.y, target.x - p.x);
        const cur = Math.atan2(p.vy, p.vx);
        let da = angleDiff(desired, cur);
        const maxTurn = p.homing * dt;
        da = clamp(da, -maxTurn, maxTurn);
        const newAng = cur + da;
        const spd = Math.hypot(p.vx, p.vy);
        p.vx = Math.cos(newAng) * spd;
        p.vy = Math.sin(newAng) * spd;
      }
    }

    // Splitter projectiles: split mid-flight into child projectiles.
    if (!p._split && p.splitAfter > 0 && p.age >= p.splitAfter && p.splitKind) {
      p._split = true;
      const base = Math.atan2(p.vy, p.vx);
      const count = Math.max(1, Math.trunc(p.splitCount || 2));
      const spread = (typeof p.splitAngle === 'number') ? p.splitAngle : 0.35;

      // Child speed inherits proportionally from parent.
      // Default ratio: shard is ~1.29x faster than splitter (620/480 in base defs).
      const childDef = PROJECTILE_DEFS[p.splitKind] || PROJECTILE_DEFS.bullet;
      const parentDef = PROJECTILE_DEFS[p.kind] || PROJECTILE_DEFS.bullet;
      const defRatio = childDef.speed / parentDef.speed;
      const childSpeed = p.speed * defRatio;

      if (count === 1) {
        spawnProjectile(sim, p.ownerId, p.splitKind, p.x, p.y, base, 0, { silent: true, speed: childSpeed });
      } else {
        const mid = (count - 1) / 2;
        const step = spread / mid;
        for (let k = 0; k < count; k++) {
          const off = (k - mid) * step;
          spawnProjectile(sim, p.ownerId, p.splitKind, p.x, p.y, base + off, 0, { silent: true, speed: childSpeed });
        }
      }

      // Small feedback so the split reads.
      sim.events.push({ type: 'spark', x: p.x, y: p.y });
      p._dead = true;
      continue;
    }

    const dx = p.vx * dt;
    const dy = p.vy * dt;
    let bouncedThisSlice = false;

    // X
    p.x += dx;
    let col = sim.circleCollidesWithWorld(p.x, p.y, p.r, false);
    if (col.hit) {
      if (col.tile === 'D') {
        sim.damageDestructible(col.tx, col.ty, p.destructDmg || 1);
      }

      // If the wall still exists, bounce/impact.
      const stillSolid = (sim.tileAt(col.tx, col.ty) !== '.');
      if (stillSolid) {
        p.x -= dx;
        if (p.bounces > 0 || bouncedThisSlice) {
          p.vx = -p.vx;
          if (!bouncedThisSlice) {
            p.bounces--;
            bouncedThisSlice = true;
            sim.events.push({ type: 'bounce', x: p.x, y: p.y });
          }
        } else {
          if (p.explode > 0) explodeAt(sim, p.x, p.y, p.explode, p.ownerId, { damageTanks: p.splashDamagesTanks, damageDestruct: p.destructDmg || 1 });
          p._dead = true;
          continue;
        }
      }
    }

    // Y
    p.y += dy;
    col = sim.circleCollidesWithWorld(p.x, p.y, p.r, false);
    if (col.hit) {
      if (col.tile === 'D') {
        sim.damageDestructible(col.tx, col.ty, p.destructDmg || 1);
      }

      const stillSolid = (sim.tileAt(col.tx, col.ty) !== '.');
      if (stillSolid) {
        p.y -= dy;
        if (p.bounces > 0 || bouncedThisSlice) {
          p.vy = -p.vy;
          if (!bouncedThisSlice) {
            p.bounces--;
            bouncedThisSlice = true;
            sim.events.push({ type: 'bounce', x: p.x, y: p.y });
          }
        } else {
          if (p.explode > 0) explodeAt(sim, p.x, p.y, p.explode, p.ownerId, { damageTanks: p.splashDamagesTanks, damageDestruct: p.destructDmg || 1 });
          p._dead = true;
          continue;
        }
      }
    }

    // Lifetime
    if (p.ttl <= 0) {
      if (p.explode > 0) explodeAt(sim, p.x, p.y, p.explode, p.ownerId, { damageTanks: p.splashDamagesTanks, damageDestruct: p.destructDmg || 1 });
      p._dead = true;
      continue;
    }

    // Projectile vs tanks
    // Note: even if a tank is invulnerable (respawn/dash grace), projectiles
    // should still "detonate" on contact so they can't visually pass through.
    for (const t of sim.tanks.values()) {
      if (!t.alive) continue;
      // Self-kill disabled: ignore the owner completely.
      if (!sim.allowSelfKill && t.id === p.ownerId) continue;
      // Small grace so you don't instantly hit yourself at muzzle.
      if (t.id === p.ownerId && p.noHitOwner > 0) continue;

      const d = Math.hypot(t.x - p.x, t.y - p.y);
      if (d <= t.r + p.r) {
        if (p.explode > 0) {
          if (p.splashDamagesTanks) {
            // Standard explosives: splash does damage.
            explodeAt(sim, p.x, p.y, p.explode, p.ownerId, { damageTanks: true, damageDestruct: p.destructDmg || 1 });
          } else {
            // Direct-hit explosives (Heavy): only the direct collision counts as a hit.
            if (t.invul <= 0) {
              sim._damageTank(t.id, 1, { by: 'projectile', ownerId: p.ownerId, kind: p.kind, directHit: true });
            } else {
              // Feedback only (no damage).
              sim.events.push({ type: 'spark', x: p.x, y: p.y });
            }
            explodeAt(sim, p.x, p.y, p.explode, p.ownerId, { damageTanks: false, damageDestruct: p.destructDmg || 1 });
          }
        } else {
          // Non-explosives: deal damage only if the tank isn't invulnerable.
          if (t.invul <= 0) {
            sim._damageTank(t.id, 1, { by: 'projectile', ownerId: p.ownerId, kind: p.kind });
          } else {
            // Feedback only (no damage).
            sim.events.push({ type: 'spark', x: p.x, y: p.y });
          }
        }
        p._dead = true;
        break;
      }
    }
  }

  // Bullet-bullet collisions (cancel both, unless one pierces projectiles)
  for (const a of sim.projectiles) {
    if (a._dead) continue;
    for (const b of sim.projectiles) {
      if (b._dead || a === b) continue;
      // Projectiles fired by the same owner shouldn't cancel each other.
      // Splitter shards spawn overlapping on the split frame; without this they
      // instantly collide and disappear, making the weapon look broken.
      if (a.ownerId != null && b.ownerId != null && String(a.ownerId) === String(b.ownerId)) continue;
      const d = Math.hypot(a.x - b.x, a.y - b.y);
      if (d <= a.r + b.r) {
        sim.events.push({ type: 'spark', x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 });
        // Projectiles with piercesProjectiles survive and destroy the other.
        if (a.piercesProjectiles && !b.piercesProjectiles) {
          b._dead = true;
        } else if (b.piercesProjectiles && !a.piercesProjectiles) {
          a._dead = true;
        } else {
          // Both pierce (cancel both) or neither pierce (cancel both).
          a._dead = true;
          b._dead = true;
        }
        break;
      }
    }
  }

  // Sweep: remove all dead projectiles
  sim.projectiles = sim.projectiles.filter(p => !p._dead);
}
