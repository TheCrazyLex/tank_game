import { ITEM_DEFS } from '/shared/items.js';
import { TILE } from '../../core/constants.js';
import { p, spawnExplosion, spawnSparks, spawnTankGibs, spawnDashFx, spawnMuzzleFx, recentlyDidLocalFx } from './fx.js';
import { tryAdoptPredictedProjectile } from './prediction.js';
import { upsertProjectileFromServer } from './state.js';

export function handleEvents(scene, events, ageSec = 0) {
  if (!events || events.length === 0) return;

  for (const ev of events) {
    // Countdown SFX (server-sent at integer boundaries). We still render the
    // countdown based on state.roundStartT, but these events help sync audio
    // across clients.
    if (ev.type === 'countdown') {
      const n = Math.max(0, Math.trunc(ev.n ?? 0));
      if (n > 0 && scene._countdownLastN !== n) {
        scene._countdownLastN = n;
        scene.sfx.countdown?.(n);
      }
      continue;
    }
    if (ev.type === 'countdown_go') {
      if (scene._goFlashT <= 0.001) {
        scene._goFlashT = 0.65;
        scene.sfx.go?.();
      }
      continue;
    }

    // Realtime projectile spawn (reduces perceived latency for the opponent).
    if (ev.type === 'proj_spawn' && ev.proj) {
      const pr = ev.proj;
      if (!scene.running) continue;
      if (!tryAdoptPredictedProjectile(scene, pr, ageSec)) {
        upsertProjectileFromServer(scene, pr, scene.tanksById, /*isInitial=*/false, ageSec);
      }
      continue;
    }

    if (ev.type === 'boom') {
      const rad = (ev.r ?? ev.radius ?? 64);
      if (!recentlyDidLocalFx(scene, 'boom', ev.x, ev.y)) {
        spawnExplosion(scene, ev.x, ev.y, rad);
        scene.camera.shake = Math.max(scene.camera.shake, 7);
        scene.sfx.boom();
      }
      continue;
    }

    if (ev.type === 'kill') {
      scene._lastKillAt = performance.now();
      const youId = String(scene.net.clientId);
      const victimId = String(ev.id);
      const attackerId = (ev.meta?.ownerId != null) ? String(ev.meta.ownerId) : null;

      const t = scene.tanksById.get(ev.id);
      if (t) {
        t.alive = false;
        t.hp = 0;
      }
      if (!recentlyDidLocalFx(scene, 'boom', ev.x, ev.y, 320, 30)) {
        spawnExplosion(scene, ev.x, ev.y, 86);
        scene.camera.shake = Math.max(scene.camera.shake, 12);
        scene.sfx.boom();
      }
      spawnTankGibs(scene, t, ev.x, ev.y);

      // Lives banner: show remaining lives briefly after a tank loses a life.
      {
        const livesLeft = (ev.livesLeft != null) ? Number(ev.livesLeft) : NaN;
        if (Number.isFinite(livesLeft)) {
          const ll = Math.max(0, Math.floor(livesLeft));
          // UX: don't announce "0 lives left".
          if (ll > 0) {
            const isYou = (victimId === youId);
            const who = isYou ? 'YOU' : 'ENEMY';
            const word = (ll === 1) ? 'LIFE' : 'LIVES';
            scene._livesBannerText = `${who}: ${ll} ${word} LEFT`;
            scene._livesBannerCol = isYou ? '#ffd2d2' : '#d8fff0';
            scene._livesBannerT = 1.25;
          }
        }
      }

      // Extra feedback for the *local* player (confirm kills).
      if (attackerId && attackerId === youId && victimId !== youId) {
        scene._hitMarkerT = Math.max(scene._hitMarkerT, 0.26);
        scene.sfx.hitThem?.();
      }
      continue;
    }

    if (ev.type === 'hit') {
      const youId = String(scene.net.clientId);
      const victimId = String(ev.id);
      const attackerId = (ev.meta?.ownerId != null) ? String(ev.meta.ownerId) : null;

      if (victimId === youId) {
        scene.sfx.hitMe?.();
        scene.camera.shake = Math.max(scene.camera.shake, 16);
      } else if (attackerId && attackerId === youId) {
        scene.sfx.hitThem?.();
        scene._hitMarkerT = Math.max(scene._hitMarkerT, 0.20);
        scene.camera.shake = Math.max(scene.camera.shake, 8);
      } else {
        scene.sfx.hit();
        scene.camera.shake = Math.max(scene.camera.shake, 6);
      }

      p(scene, 'flash', ev.x, ev.y, 0, 0, 0.10, { size: 28, col: '#fff3c9' });
      spawnSparks(scene, ev.x, ev.y, 7);
      continue;
    }

    if (ev.type === 'respawn') {
      // Quick re-entry cue
      p(scene, 'ring', ev.x, ev.y, 0, 0, 0.34, { size: 58, col: '#b7f0ff' });
      p(scene, 'flash', ev.x, ev.y, 0, 0, 0.12, { size: 48, col: '#d8fff0' });
      spawnSparks(scene, ev.x, ev.y, 6);
      scene.sfx.powerup();
      continue;
    }

    if (ev.type === 'bounce') {
      scene.sfx.bounce();
      spawnSparks(scene, ev.x, ev.y, 7);
      continue;
    }

    if (ev.type === 'spark') {
      spawnSparks(scene, ev.x, ev.y, 6);
      continue;
    }

    if (ev.type === 'destruct_break') {
      // Authoritative immediate tile update (avoid waiting for the next snapshot).
      if (scene.world) {
        const tx = Math.floor((ev.x || 0) / TILE);
        const ty = Math.floor((ev.y || 0) / TILE);
        try {
          scene.world.setTile?.(tx, ty, '.');
          scene.world.destructHP?.delete?.(`${tx},${ty}`);
        } catch {}
      }
      if (!recentlyDidLocalFx(scene, 'destruct', ev.x, ev.y)) {
        spawnExplosion(scene, ev.x, ev.y, 52);
        scene.sfx.bounce();
      }
      continue;
    }

    if (ev.type === 'dash') {
      spawnDashFx(scene, ev.x, ev.y);
      continue;
    }

    if (ev.type === 'item_spawn') {
      const type = ev.item?.type || ev.item || ev.kind || 'repair';
      const def = ITEM_DEFS[type] || null;
      const col = def?.col || '#ffffff';
      const x = ev.item?.x ?? ev.x;
      const y = ev.item?.y ?? ev.y;
      p(scene, 'ring', x, y, 0, 0, 0.38, { size: 54, col });
      spawnSparks(scene, x, y, 6, col);
      scene.sfx.powerup();
      continue;
    }

    if (ev.type === 'item_pickup') {
      const type = ev.item || ev.kind || 'repair';
      const def = ITEM_DEFS[type] || null;
      const col = def?.col || '#ffffff';
      p(scene, 'flash', ev.x, ev.y, 0, 0, 0.12, { size: 44, col });
      p(scene, 'ring', ev.x, ev.y, 0, 0, 0.34, { size: 48, col });
      spawnSparks(scene, ev.x, ev.y, 6, col);

      const isLocal = (String(ev.id) === String(scene.net.clientId));
      if (isLocal) {
        const name = def?.name || 'Item';
        const desc = def?.desc || '';
        const ic = def?.icon ? `${def.icon} ` : '';
        scene.ui.toast(desc ? `Picked up ${ic}${name} — ${desc}` : `Picked up ${ic}${name}`);

        // Apply the pickup immediately to the local predicted tank so the item
        // feels responsive (authoritative snapshots will confirm/correct).
        const t = scene.tanksById.get(scene.net.clientId);
        if (t && t.alive) {
          const dur = (typeof def?.duration === 'number') ? def.duration : 0;
          switch (type) {
            case 'repair':
              if (typeof t.maxHp === 'number') t.hp = t.maxHp;
              break;
            case 'shield':
              t.shield = 1;
              t.shieldT = dur || 12.0;
              break;
            case 'overclock':
              t.overclockT = dur || 6.0;
              break;
            case 'dash':
              t.dashBoostT = dur || 10.0;
              t.dashCd = 0;
              break;
            case 'speed':
              t.speedBoostT = dur || 8.0;
              break;
            default:
              break;
          }
        }
      }
      scene.sfx.powerup();
      continue;
    }

    if (ev.type === 'shield_break') {
      const col = '#8ad2ff';
      p(scene, 'flash', ev.x, ev.y, 0, 0, 0.10, { size: 46, col });
      spawnSparks(scene, ev.x, ev.y, 8, col);
      scene.sfx.shieldBreak();
      continue;
    }

    if (ev.type === 'shoot') {
      // Avoid double-spawning muzzle FX for the local player (we already do a local-only
      // immediate flash for responsiveness). Still show authoritative FX for the opponent.
      const isLocal = (ev.id != null) && (String(ev.id) === String(scene.net.clientId));
      if (isLocal && scene._lastLocalShootFxAt && (performance.now() - scene._lastLocalShootFxAt) < 140) {
        continue;
      }
      spawnMuzzleFx(scene, ev.x, ev.y);
      continue;
    }
  }
}
