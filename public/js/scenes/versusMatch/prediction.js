import { PROJECTILE_DEFS } from '/shared/projectileDefs.js';
import { VS_LOADOUTS } from '/shared/vs_loadouts.js';
import { MATCH_SETTINGS } from '/shared/constants.js';
import { clamp } from '../../core/math.js';
import { predictLocalTank, timeCompensateProjectile } from './helpers.js';

export function spawnPredictedProjectile(scene, me, kind, x, y, ang, shotSeq = 0, opts = null) {
  // Local-only projectile for instant responsiveness.
  // The server is still authoritative for hits; this is purely visual and
  // will be "adopted" by the server projectile once it arrives.
  if (!me || !kind) return null;

  const def = PROJECTILE_DEFS[kind] || PROJECTILE_DEFS.bullet;
  const pid = `pred-${scene._localShotSeq++}`;

  const loadout = (opts && opts.loadout)
    ? opts.loadout
    : (VS_LOADOUTS.find(l => l.id === me.loadoutId) || VS_LOADOUTS[0]);
  const baseSpeed = (opts && Number.isFinite(opts.baseSpeed))
    ? opts.baseSpeed
    : (scene.matchStart?.settings?.speed ?? MATCH_SETTINGS.speed.def);
  let projSpeed = baseSpeed * (loadout.speedMult || 1.35);
  if (!Number.isFinite(projSpeed)) projSpeed = def.speed;

  const p = {
    id: pid,
    predicted: true,
    predAge: 0,
    shotSeq: shotSeq || 0,

    ownerId: me.id,
    kind,
    x,
    y,
    vx: Math.cos(ang) * projSpeed,
    vy: Math.sin(ang) * projSpeed,
    r: def.radius,
    bounces: def.bounces,
    destructDmg: (typeof def.destructDmg === 'number') ? def.destructDmg : 1,

    owner: me,
    errX: 0,
    errY: 0,
    _stuck: false,
    _stuckT: 0,
  };

  scene.projsById.set(pid, p);
  return p;
}

export function tryAdoptPredictedProjectile(scene, serverProj, ageSec = 0) {
  // When the local player fires, we spawn a predicted projectile immediately.
  // Once the authoritative server projectile arrives, we "adopt" the predicted
  // one by re-keying it to the server id. This keeps shots instant *and*
  // convergent (no long-lived divergence).
  const youId = scene.net?.clientId;
  if (!youId || !serverProj) return null;
  if (serverProj.ownerId == null) return null;
  if (String(serverProj.ownerId) !== String(youId)) return null;
  if (serverProj.id == null) return null;

  const pid = String(serverProj.id);
  if (scene.projsById.has(pid)) return pid; // already present

  // Compute an age-compensated point for better matching under RTT.
  let xAuth = serverProj.x;
  let yAuth = serverProj.y;
  let svx = (typeof serverProj.vx === 'number') ? serverProj.vx : 0;
  let svy = (typeof serverProj.vy === 'number') ? serverProj.vy : 0;
  let bAuth = (typeof serverProj.bounces === 'number') ? serverProj.bounces : 0;

  if (ageSec > 0 && scene.world) {
    const tmp = timeCompensateProjectile(scene.world, { x: xAuth, y: yAuth, vx: svx, vy: svy, r: serverProj.r, bounces: bAuth }, ageSec);
    xAuth = tmp.x; yAuth = tmp.y;
    svx = tmp.vx; svy = tmp.vy;
    bAuth = (typeof tmp.bounces === 'number') ? tmp.bounces : bAuth;
  }

  // Prefer exact matching by input sequence (eliminates the rare case where
  // two predicted shots are close together and we adopt the wrong one).
  const targetSeq = (typeof serverProj.spawnSeq === 'number') ? serverProj.spawnSeq : 0;

  let bestId = null;
  let best = null;
  let bestD = Infinity;

  if (targetSeq > 0) {
    for (const [id, p] of scene.projsById.entries()) {
      if (!p || !p.predicted) continue;
      if (p.ownerId == null || String(p.ownerId) !== String(youId)) continue;
      if (p.kind !== serverProj.kind) continue;
      if ((p.shotSeq || 0) !== targetSeq) continue;
      bestId = id;
      best = p;
      bestD = Math.hypot((p.x - xAuth), (p.y - yAuth));
      break;
    }
  }

  // Fallback: distance match when sequence ids aren't available.
  if (!best) {
    for (const [id, p] of scene.projsById.entries()) {
      if (!p || !p.predicted) continue;
      if (p.ownerId == null || String(p.ownerId) !== String(youId)) continue;
      if (p.kind !== serverProj.kind) continue;

      const d = Math.hypot((p.x - xAuth), (p.y - yAuth));
      if (d < bestD) { bestD = d; bestId = id; best = p; }
    }
  }

  const extra = Math.min(140, (scene.net?.rttMs || 0) * 0.35 + (scene.net?.jitterMs || 0) * 1.10);
  const maxDist = 72 + extra;

  if (!best || bestD > maxDist) return null;
  if ((best.predAge || 0) > (scene._predProjMaxAge || 0.9)) return null;

  // Re-key the predicted projectile to the authoritative id.
  scene.projsById.delete(bestId);

  best.id = pid;
  best.predicted = false;
  best.predAge = 0;
  best.ownerId = serverProj.ownerId;
  best.kind = serverProj.kind;
  best.r = serverProj.r;
  best.bounces = bAuth;
  best.vx = svx;
  best.vy = svy;

  // Smoothly pull toward authoritative to avoid visible pop.
  best.errX = xAuth - best.x;
  best.errY = yAuth - best.y;
  best._stuck = false;
  best._stuckT = 0;
  best._adoptedAt = performance.now();

  scene.projsById.set(pid, best);
  return pid;
}

export function applyLocalAuthoritative(scene, s, isInitial, ackSeq) {
  const youId = scene.net?.clientId;
  if (youId == null || !s) return;

  const svx = (typeof s.vx === 'number') ? s.vx : 0;
  const svy = (typeof s.vy === 'number') ? s.vy : 0;

  let me = scene.tanksById.get(youId);
  if (!me) {
    me = {
      id: youId,
      role: s.role || (scene.playersById?.get(youId)?.role) || null,
      isPlayer: true,
      kind: 'player',
      def: null,

      x: s.x,
      y: s.y,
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

      // Presentation-only smoothing for server reconciliation corrections.
      // We keep simulation state (x/y) responsive, and apply a decaying offset
      // during rendering to hide tiny "snap back" adjustments.
      renderOffX: 0,
      renderOffY: 0,

      errX: 0,
      errY: 0,
      errVx: 0,
      errVy: 0,
      errBody: 0,
      errTurret: 0,
    };
    scene.tanksById.set(youId, me);
  }

  // Preserve visual continuity across server reconciliation (prevents tiny
  // back/forth "shake" when snapshots arrive).
  const prevSimX = me.x;
  const prevSimY = me.y;
  const prevOffX = me.renderOffX || 0;
  const prevOffY = me.renderOffY || 0;
  const prevRenderX = prevSimX + prevOffX;
  const prevRenderY = prevSimY + prevOffY;

  const preserveRender = () => {
    const max = 220;
    me.renderOffX = clamp(prevRenderX - me.x, -max, max);
    me.renderOffY = clamp(prevRenderY - me.y, -max, max);
  };

  // Apply authoritative snapshot state for local player.
  me.role = s.role || me.role;
  me.loadoutId = s.loadoutId;
  me.r = s.r;
  me.alive = s.alive !== false;
  if (s.hp != null) me.hp = s.hp;
  if (s.maxHp != null) me.maxHp = s.maxHp;
  if (s.lives != null) me.lives = s.lives;
  if (s.respawnT != null) me.respawnT = Math.max(0, s.respawnT);

  me.x = s.x;
  me.y = s.y;
  me.vx = svx;
  me.vy = svy;
  me.bodyAng = s.bodyAng;
  me.turretAng = s.turretAng;

  me.invul = Math.max(0, s.invul || 0);
  me._dashT = Math.max(0, s.dashT || 0);
  me.dashCd = Math.max(0, s.dashCd || 0);
  me.fireCd = Math.max(0, s.fireCd || 0);
  me.shield = s.shield || 0;
  me.shieldT = Math.max(0, s.shieldT || 0);
  me.overclockT = Math.max(0, s.overclockT || 0);
  me.dashBoostT = Math.max(0, s.dashBoostT || 0);
  me.speedBoostT = Math.max(0, s.speedBoostT || 0);

  // Clear smoothing errors; local player uses reconciliation instead.
  me.errX = me.errY = me.errVx = me.errVy = 0;
  me.errBody = me.errTurret = 0;

  if (isInitial) {
    scene._pendingInputs = [];
    scene._lastAckSeq = (typeof ackSeq === 'number') ? ackSeq : 0;
    me.renderOffX = 0;
    me.renderOffY = 0;
    return;
  }

  if (typeof ackSeq !== 'number') {
    preserveRender();
    return;
  }
  // Ignore out-of-order acks.
  if (ackSeq < scene._lastAckSeq) {
    preserveRender();
    return;
  }
  scene._lastAckSeq = ackSeq;

  // Drop acked inputs.
  while (scene._pendingInputs.length && scene._pendingInputs[0].seq <= ackSeq) {
    scene._pendingInputs.shift();
  }

  // If dead, don't replay movement inputs.
  if (!me.alive) {
    scene._pendingInputs = [];
    preserveRender();
    return;
  }

  if (!scene.world) {
    preserveRender();
    return;
  }

  // Replay remaining inputs to get back to the locally-predicted present.
  const lo = VS_LOADOUTS.find(l => l.id === me.loadoutId) || VS_LOADOUTS[0];
  const baseSpeed = scene.matchStart?.settings?.speed ?? MATCH_SETTINGS.speed.def;
  for (const inp of scene._pendingInputs) {
    predictLocalTank(scene.world, me, scene._fixedDt, inp.keys, inp.aim, inp.dash, inp.shoot, lo, null, baseSpeed);
  }

  preserveRender();
}
