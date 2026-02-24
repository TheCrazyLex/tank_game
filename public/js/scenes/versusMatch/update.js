import { PROJECTILE_DEFS } from '/shared/projectileDefs.js';
import { VS_LOADOUTS } from '/shared/vs_loadouts.js';
import { MATCH_SETTINGS } from '/shared/constants.js';
import { clamp, lerp } from '../../core/math.js';
import { updatePooledParticles } from '../../core/particlePool.js';
import { smoothK, wrapAngle, stepProjectile, damageDestructiblesInRadius, predictLocalTank } from './helpers.js';
import { spawnExplosion, spawnSparks, spawnMuzzleFx, markLocalFx } from './fx.js';
import { spawnPredictedProjectile } from './prediction.js';
import { sendNeutralInput } from './net.js';
import { openPauseMenu, closePauseMenu, powerHudForTank } from './ui.js';

export function update(scene, dt) {
  // Escape toggles an in-match pause menu (doesn't kick you to the lobby).
  if (scene.input.wasPressed('escape') && !scene.outcome) {
    scene.sfx.click();
    if (scene.pauseOpen) closePauseMenu(scene);
    else openPauseMenu(scene);
  }

  // Particle update - uses pooled update for better GC performance
  updatePooledParticles(scene.particles, dt);

  // Timers / overlays
  if (scene.roundStartT > 0) {
    const prev = scene.roundStartT;
    scene.roundStartT = Math.max(0, scene.roundStartT - dt);

    const n = Math.ceil(scene.roundStartT);
    if (n > 0 && n !== scene._countdownLastN) {
      scene._countdownLastN = n;
      // First tick ("3") is client-side; later ticks are also optionally
      // server-sent via events to keep both clients in sync.
      scene.sfx.countdown?.(n);
    }

    if (prev > 0 && scene.roundStartT <= 0 && scene._goFlashT <= 0.001) {
      scene._goFlashT = 0.65;
      scene.sfx.go?.();
    }
  }
  if (scene._goFlashT > 0) scene._goFlashT = Math.max(0, scene._goFlashT - dt);
  if (scene._hitMarkerT > 0) scene._hitMarkerT = Math.max(0, scene._hitMarkerT - dt);
  if (scene._livesBannerT > 0) scene._livesBannerT = Math.max(0, scene._livesBannerT - dt);

  const isPaused = scene.pauseOpen || !scene.running;
  const isLocked = isPaused || (scene.roundStartT > 0.001) || !!scene.outcome;

  // Gather inputs (locked while paused/countdown)
  const keys = isLocked ? { w: false, a: false, s: false, d: false } : {
    w: scene.input.isDown('w') || scene.input.isDown('arrowup'),
    a: scene.input.isDown('a') || scene.input.isDown('arrowleft'),
    s: scene.input.isDown('s') || scene.input.isDown('arrowdown'),
    d: scene.input.isDown('d') || scene.input.isDown('arrowright'),
  };

  const youId = scene.net.clientId;
  const me = scene.tanksById.get(youId) || null;

  // Compute aim based on predicted local tank position (if available)
  let aim = 0;
  if (me) {
    const view = scene.renderer.getView(scene.camera);
    const mx = scene.input.mouseX - view.offX;
    const my = scene.input.mouseY - view.offY;
    const rx = me.x + (me.renderOffX || 0);
    const ry = me.y + (me.renderOffY || 0);
    aim = Math.atan2(my - ry, mx - rx);
  }

  // Queue dash edge so we can consume it precisely on the next fixed-step.
  if (!isLocked && scene.running) {
    if (scene.input.wasPressed('shift')) {
      scene._dashQueued = true;
    }
  }

  // --- Local prediction (fixed 60Hz) + input send ---
  // This keeps local controls snappy while still converging to server authority.
  if (scene.running && !scene.pauseOpen) {
    scene._accum += dt;
    // Avoid spiral-of-death if the tab stutters.
    scene._accum = Math.min(scene._accum, 0.25);

    while (scene._accum >= scene._fixedDt) {
      scene._accum -= scene._fixedDt;

      const dash = !!scene._dashQueued;
      scene._dashQueued = false;

      const shoot = !isLocked && (!!scene.input.mouseLeft || scene.input.isDown(' '));

      // Send input for this sim step.
      const pkt = {
        seq: scene.seq++,
        keys,
        aim,
        shoot,
        dash,
      };

      // Predict local tank at the same tick-rate as the server.
      // This includes fire-cooldown simulation so we don't spawn client-only shots that
      // the server will reject.
      if (!isPaused && me && scene.world && me.alive) {
        const loadout = VS_LOADOUTS.find(l => l.id === me.loadoutId) || VS_LOADOUTS[0];
        const baseSpeed = scene.matchStart?.settings?.speed ?? MATCH_SETTINGS.speed.def;
        predictLocalTank(scene.world, me, scene._fixedDt, keys, aim, dash, shoot, loadout, (t, lo) => {
          // Local-only immediate muzzle FX + predicted projectile so shooting feels instant.
          const rx = t.x + (t.renderOffX || 0);
          const ry = t.y + (t.renderOffY || 0);
          const muzzleX = rx + Math.cos(t.turretAng) * 22;
          const muzzleY = ry + Math.sin(t.turretAng) * 22;
          spawnMuzzleFx(scene, muzzleX, muzzleY);
          spawnPredictedProjectile(scene, t, lo.projectile, muzzleX, muzzleY, t.turretAng, pkt.seq, {
            baseSpeed,
            loadout: lo,
          });
          scene.sfx.shoot?.();
          scene._lastLocalShootFxAt = performance.now();
        }, baseSpeed);
      } else if (me && !isPaused) {
        me.turretAng = aim;
      }
      scene.net.sendInput(pkt);
      scene._pendingInputs.push(pkt);
      // Cap history so a stalled connection can't build unbounded memory.
      if (scene._pendingInputs.length > 240) scene._pendingInputs.splice(0, scene._pendingInputs.length - 240);
    }
  } else if (scene.running && scene.pauseOpen && !scene._sentNeutralOnPause) {
    // Ensure we don't keep moving/shooting due to stale last-input on the server.
    sendNeutralInput(scene);
  }

  // Smoothly advance remote tanks (server-authoritative)
  const tankK = smoothK(dt, scene._tankCorrRate);
  const angK = smoothK(dt, scene._tankAngCorrRate);
  for (const t of scene.tanksById.values()) {
    if (t.isPlayer) continue;
    if (!t.alive) continue;

    // For non-local tanks, simple dead-reckoning using last known velocity
    if (!t.isPlayer) {
      t.x += t.vx * dt;
      t.y += t.vy * dt;
    }

    // Apply reconciliation corrections
    t.x += t.errX * tankK;
    t.y += t.errY * tankK;
    t.errX *= (1 - tankK);
    t.errY *= (1 - tankK);

    t.bodyAng = wrapAngle(t.bodyAng + t.errBody * angK);
    t.errBody *= (1 - angK);

    if (!t.isPlayer) {
      t.turretAng = wrapAngle(t.turretAng + t.errTurret * angK);
      t.errTurret *= (1 - angK);
    }

    // Keep inside bounds to avoid any weirdness if a correction overshoots.
    if (scene.world) {
      t.x = clamp(t.x, t.r, scene.world.w - t.r);
      t.y = clamp(t.y, t.r, scene.world.h - t.r);
    }
  }

  // Advance projectiles with collision-aware stepping.
  const baseProjRate = scene._projCorrRate;
  const nowProjMs = performance.now();

  for (const [id, p] of Array.from(scene.projsById.entries())) {
    if (!p) continue;

    // Cull predicted-only projectiles if the server never confirms them
    // (e.g. packet loss or the shot got rejected server-side by cooldown).
    if (p.predicted) {
      p.predAge = (p.predAge || 0) + dt;
      if (p.predAge > (scene._predProjMaxAge || 0.9)) {
        scene.projsById.delete(id);
        continue;
      }
    }

    if (scene.world) {
      const canDamageDestruct = (p.ownerId != null) && (String(p.ownerId) === String(scene.net.clientId));
      const out = stepProjectile(scene.world, p, dt, { damageDestructible: canDamageDestruct });

      // Predicted-only shots: locally detonate on tank impact too, so you
      // don't see bullets "ghost" through an enemy while waiting on the
      // authoritative server event.
      if (!out.dead && p.predicted) {
        for (const t of scene.tanksById.values()) {
          if (!t || !t.alive) continue;
          if (p.ownerId != null && String(t.id) === String(p.ownerId)) continue;
          const dx = (p.x - t.x);
          const dy = (p.y - t.y);
          const rr = (p.r + (t.r || 0));
          if ((dx * dx + dy * dy) <= (rr * rr)) {
            out.dead = true;
            break;
          }
        }
      }

      if (out.broke && out.broke.length) {
        for (const b of out.broke) {
          // Immediate local feedback + let movement pass through right away.
          markLocalFx(scene, 'destruct', b.x, b.y);
          spawnExplosion(scene, b.x, b.y, 52);
          scene.sfx.bounce();
        }
      }

      if (out.dead) {
        // Avoid the "stuck to wall" look by ending immediately. Only spawn
        // predicted FX for locally predicted shots (server will broadcast FX).
        if (p.predicted) {
          const def = PROJECTILE_DEFS[p.kind] || PROJECTILE_DEFS.bullet;
          if ((def.explode || 0) > 0) {
            // Premium feel: explosives can also chip/destroy nearby destructible cover.
            // Do it locally for predicted shots so the arena reacts immediately.
            const dd = (typeof p.destructDmg === 'number') ? p.destructDmg : ((def.destructDmg ?? 1));
            const broke = damageDestructiblesInRadius(scene.world, p.x, p.y, def.explode, dd);
            if (broke && broke.length) {
              for (const b of broke) {
                markLocalFx(scene, 'destruct', b.x, b.y);
                spawnExplosion(scene, b.x, b.y, 52);
              }
            }

            markLocalFx(scene, 'boom', p.x, p.y);
            spawnExplosion(scene, p.x, p.y, def.explode);
            scene.camera.shake = Math.max(scene.camera.shake, 7);
            scene.sfx.boom();
          } else {
            spawnSparks(scene, p.x, p.y, 6);
            scene.sfx.bounce();
          }
        }

        scene.projsById.delete(id);
        continue;
      }
    } else {
      p.x += (p.vx || 0) * dt;
      p.y += (p.vy || 0) * dt;
    }

    // Smooth small network corrections.
    // Important: never let correction cancel forward motion so hard that a fast
    // projectile appears to "pause" when the authoritative snapshot arrives.
    const recentlyAdopted = !!(p._adoptedAt && (nowProjMs - p._adoptedAt) < 320);
    const corrRate = recentlyAdopted ? (baseProjRate * 0.55) : baseProjRate;
    const k = smoothK(dt, corrRate);

    const ex = (p.errX || 0);
    const ey = (p.errY || 0);

    let corrX = ex * k;
    let corrY = ey * k;

    const sp = Math.hypot((p.vx || 0), (p.vy || 0));
    if (sp > 1e-3) {
      const ux = (p.vx || 0) / sp;
      const uy = (p.vy || 0) / sp;

      const par = corrX * ux + corrY * uy;

      const isLocalShot = (p.ownerId != null) && (String(p.ownerId) === String(scene.net.clientId));
      const minForward = isLocalShot && recentlyAdopted ? 0.72 : (recentlyAdopted ? 0.60 : 0.30);
      const maxNeg = -sp * dt * (1 - minForward);

      if (par < maxNeg) {
        // Reduce backwards correction along the flight direction.
        const add = maxNeg - par;
        corrX += ux * add;
        corrY += uy * add;
      }
    }

    p.x += corrX;
    p.y += corrY;
    p.errX = ex - corrX;
    p.errY = ey - corrY;
  }

  // Decay local render correction offsets (presentation only).
  if (me) {
    const decay = Math.exp(-dt * 18);
    me.renderOffX = (me.renderOffX || 0) * decay;
    me.renderOffY = (me.renderOffY || 0) * decay;

    // Snap tiny values to zero so we don't accumulate floating noise.
    if (Math.abs(me.renderOffX) < 0.01) me.renderOffX = 0;
    if (Math.abs(me.renderOffY) < 0.01) me.renderOffY = 0;

    // Camera follow local player (use visually-smoothed position)
    const rx = me.x + (me.renderOffX || 0);
    const ry = me.y + (me.renderOffY || 0);
    scene.camera.x = lerp(scene.camera.x, rx, 0.18);
    scene.camera.y = lerp(scene.camera.y, ry, 0.18);
  }
  scene.camera.shake = Math.max(0, scene.camera.shake - dt * 25);

  // Keep item/power HUD responsive (uses locally-predicted timers).
  const meHud = scene.tanksById.get(scene.net.clientId);
  if (meHud) {
    const rtt = (scene.net?.rttMs || 0);
    const jit = (scene.net?.jitterMs || 0);
    const pingTxt = rtt > 0
      ? `Ping: ${Math.round(rtt)}ms${jit > 1 ? ` (±${Math.round(jit)}ms)` : ''}`
      : '';
    scene.ui.setHud({ power: powerHudForTank(scene, meHud), timer: pingTxt });
  }

  scene.input.endFixedUpdate();
}
