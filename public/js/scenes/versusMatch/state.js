import { PROJECTILE_DEFS } from '/shared/projectileDefs.js';
import { angleDiff } from '../../core/math.js';
import { TILE } from '../../core/constants.js';
import { timeCompensateProjectile } from './helpers.js';

function nudgeTankToClearTile(scene, x, y, r) {
  const w = scene.world;
  if (!w) return { x, y };

  const clampToBounds = (px, py) => ({
    x: Math.max(r, Math.min(w.w - r, px)),
    y: Math.max(r, Math.min(w.h - r, py)),
  });

  const base = clampToBounds(x, y);
  if (!w.circleCollidesWithGrid(base.x, base.y, r, true).hit) return base;

  // Best-effort visual correction to avoid rendering a tank inside a wall
  // when a snapshot arrives late/out-of-order.
  const maxRad = TILE * 2;
  for (let rad = 6; rad <= maxRad; rad += 6) {
    const steps = Math.max(8, Math.floor((Math.PI * 2 * rad) / 24));
    for (let i = 0; i < steps; i++) {
      const a = (i / steps) * Math.PI * 2;
      const px = base.x + Math.cos(a) * rad;
      const py = base.y + Math.sin(a) * rad;
      const c = clampToBounds(px, py);
      if (!w.circleCollidesWithGrid(c.x, c.y, r, true).hit) return c;
    }
  }

  return base;
}

export function upsertTankFromServer(scene, s, isInitial) {
  const youId = scene.net.clientId;
  const isYou = s.id === youId;

  // Use raw authoritative snapshot values (no extrapolation).
  // We rely on smoothing + interpolation, and keep local responsiveness via
  // client-side prediction + server reconciliation.
  const svx = (typeof s.vx === 'number') ? s.vx : 0;
  const svy = (typeof s.vy === 'number') ? s.vy : 0;
  const xAuth = s.x;
  const yAuth = s.y;

  let t = scene.tanksById.get(s.id);
  if (!t) {
    const init = nudgeTankToClearTile(scene, xAuth, yAuth, s.r);
    t = {
      id: s.id,
      role: s.role || (scene.playersById?.get(s.id)?.role) || null,
      isPlayer: isYou,
      kind: isYou ? 'player' : 'rival',
      def: isYou ? null : { body: '#d85a5a', turret: '#ffd0d0' },

      x: init.x,
      y: init.y,
      vx: svx,
      vy: svy,
      r: s.r,
      bodyAng: s.bodyAng,
      turretAng: s.turretAng,
      invul: s.invul || 0,
      _dashT: s.dashT || 0,
      dashCd: s.dashCd || 0,
      fireCd: s.fireCd || 0,
      shield: s.shield || 0,
      shieldT: s.shieldT || 0,
      overclockT: s.overclockT || 0,
      dashBoostT: s.dashBoostT || 0,
      speedBoostT: s.speedBoostT || 0,
      alive: s.alive !== false,
      hp: (s.hp != null) ? s.hp : 1,
      maxHp: (s.maxHp != null) ? s.maxHp : ((s.hp != null) ? s.hp : 1),
      lives: (s.lives != null) ? s.lives : 1,
      respawnT: (s.respawnT != null) ? s.respawnT : 0,
      loadoutId: s.loadoutId,

      // prediction/smoothing
      errX: 0,
      errY: 0,
      errVx: 0,
      errVy: 0,
      errBody: 0,
      errTurret: 0,
    };
    scene.tanksById.set(s.id, t);
    return;
  }

  // Authoritative metadata
  t.r = s.r;
  t.alive = s.alive !== false;
  t.role = s.role || t.role;
  if (s.hp != null) t.hp = s.hp;
  if (s.maxHp != null) t.maxHp = s.maxHp;
  if (s.lives != null) t.lives = s.lives;
  if (s.respawnT != null) t.respawnT = Math.max(0, s.respawnT);

  // Timers are authoritative.
  t._dashT = (s.dashT != null) ? Math.max(0, s.dashT) : (t._dashT || 0);
  t.dashCd = Math.max(0, (s.dashCd || 0));
  t.fireCd = Math.max(0, (s.fireCd || 0));
  t.invul = Math.max(0, (s.invul || 0));
  t.shield = s.shield || 0;
  t.shieldT = Math.max(0, (s.shieldT || 0));
  t.overclockT = Math.max(0, (s.overclockT || 0));
  t.dashBoostT = Math.max(0, (s.dashBoostT || 0));
  t.speedBoostT = Math.max(0, (s.speedBoostT || 0));
  t.loadoutId = s.loadoutId;

  if (isInitial) {
    const init = nudgeTankToClearTile(scene, xAuth, yAuth, t.r);
    t.x = init.x; t.y = init.y;
    t.vx = svx; t.vy = svy;
    t.bodyAng = s.bodyAng;
    t.turretAng = s.turretAng;
    t.errX = t.errY = t.errVx = t.errVy = 0;
    t.errBody = t.errTurret = 0;
    return;
  }

  // Reconciliation toward authoritative snapshot
  const dx = xAuth - t.x;
  const dy = yAuth - t.y;
  const d = Math.hypot(dx, dy);

  // Under high RTT/jitter we allow larger correction without hard-snapping.
  const snapThresh = scene._snapPosThresh + Math.min(180, (scene.net?.rttMs || 0) * 0.22 + (scene.net?.jitterMs || 0) * 1.10);

  if (d > snapThresh) {
    // Big correction (dash/collision edge): snap.
    if (!t.isPlayer) {
      const snap = nudgeTankToClearTile(scene, xAuth, yAuth, t.r);
      t.x = snap.x;
      t.y = snap.y;
    } else {
      t.x = xAuth;
      t.y = yAuth;
    }
    t.errX = 0;
    t.errY = 0;
  } else if (!t.isPlayer) {
    // Remote tanks: smooth small corrections.
    t.errX = dx;
    t.errY = dy;
  } else {
    // Local tank: don't constantly pull position toward the server (feels like input lag).
    // We rely on prediction for responsiveness and only snap on large disagreements.
    t.errX = 0;
    t.errY = 0;
  }

  // Velocity correction: remote tanks can take server vel directly.
  // For the local tank we avoid velocity "rubber-banding" (feels like input lag).
  if (!t.isPlayer) {
    t.vx = svx;
    t.vy = svy;
    t.errVx = 0;
    t.errVy = 0;
  } else {
    // If we had to hard-snap position, also snap velocity so we don't immediately drift back.
    if (d > snapThresh) {
      t.vx = svx;
      t.vy = svy;
    }
    t.errVx = 0;
    t.errVy = 0;
  }

  // Angles
  t.errBody = angleDiff(s.bodyAng, t.bodyAng);
  if (!t.isPlayer) {
    t.errTurret = angleDiff(s.turretAng, t.turretAng);
  }
}

export function upsertProjectileFromServer(scene, s, tanksById, isInitial, ageSec = 0) {
  // Require an id for stable smoothing; fallback to a deterministic key when missing.
  const pid = (s.id != null) ? String(s.id) : `${s.ownerId}|${s.kind}|${Math.round(s.x)}|${Math.round(s.y)}`;

  const def = PROJECTILE_DEFS[s.kind] || PROJECTILE_DEFS.bullet;

  // Snapshot values; optionally advance a little to compensate for network delay.
  let svx = (typeof s.vx === 'number') ? s.vx : 0;
  let svy = (typeof s.vy === 'number') ? s.vy : 0;
  let xAuth = s.x;
  let yAuth = s.y;
  let bAuth = (typeof s.bounces === 'number') ? s.bounces : 0;

  if (!isInitial && ageSec > 0 && scene.world) {
    // Collision-aware time compensation prevents the "fly through wall then bounce" artifact.
    const tmp = timeCompensateProjectile(scene.world, { x: xAuth, y: yAuth, vx: svx, vy: svy, r: s.r, bounces: bAuth }, ageSec);
    // If the projectile would have already impacted during the compensation window,
    // hide it rather than rendering a stuck/teleporting projectile.
    if (tmp._dead) {
      scene.projsById.delete(pid);
      return null;
    }
    xAuth = tmp.x; yAuth = tmp.y;
    svx = tmp.vx; svy = tmp.vy;
    bAuth = (typeof tmp.bounces === 'number') ? tmp.bounces : bAuth;
  }

  let p = scene.projsById.get(pid);
  if (!p) {
    p = {
      id: pid,
      ownerId: s.ownerId,
      kind: s.kind,
      x: xAuth,
      y: yAuth,
      vx: svx,
      vy: svy,
      r: s.r,
      bounces: bAuth,
      destructDmg: (typeof def.destructDmg === 'number') ? def.destructDmg : 1,
      spawnSeq: (typeof s.spawnSeq === 'number') ? s.spawnSeq : 0,
      owner: tanksById.get(s.ownerId) || null,
      errX: 0,
      errY: 0,
      _stuck: false,
      _stuckT: 0,
    };
    scene.projsById.set(pid, p);
    return pid;
  }

  p.ownerId = s.ownerId;
  p.kind = s.kind;
  {
    const d = PROJECTILE_DEFS[p.kind] || PROJECTILE_DEFS.bullet;
    p.destructDmg = (typeof d.destructDmg === 'number') ? d.destructDmg : 1;
  }
  p.r = s.r;
  p.bounces = bAuth;
  p.spawnSeq = (typeof s.spawnSeq === 'number') ? s.spawnSeq : (p.spawnSeq || 0);
  p.owner = tanksById.get(s.ownerId) || null;

  if (isInitial) {
    p.x = xAuth; p.y = yAuth;
    p.vx = svx; p.vy = svy;
    p.errX = 0; p.errY = 0;
    p._stuck = false;
    p._stuckT = 0;
    return pid;
  }

  // Smooth correction toward authoritative
  const dx = xAuth - p.x;
  const dy = yAuth - p.y;
  const d = Math.hypot(dx, dy);
  let snapThresh = (scene._snapPosThresh + Math.min(180, (scene.net?.rttMs || 0) * 0.22 + (scene.net?.jitterMs || 0) * 1.10)) * 1.5;

  // If we just adopted a predicted projectile, avoid snapping it backward.
  if (p._adoptedAt && (performance.now() - p._adoptedAt) < 250) {
    snapThresh *= 2;
  }

  if (d > snapThresh) {
    p.x = xAuth;
    p.y = yAuth;
    p.errX = 0;
    p.errY = 0;
  } else {
    p.errX = dx;
    p.errY = dy;
  }

  // Authoritative velocity
  p.vx = svx;
  p.vy = svy;

  // If the server says it's still flying, unstick it.
  p._stuck = false;
  return pid;
}
