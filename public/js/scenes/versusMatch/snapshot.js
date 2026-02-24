import { estimateSnapshotAgeSec } from './net.js';
import { handleEvents } from './events.js';
import { powerHudForTank } from './ui.js';
import { upsertTankFromServer, upsertProjectileFromServer } from './state.js';
import { tryAdoptPredictedProjectile, applyLocalAuthoritative } from './prediction.js';

/**
 * Validate critical numeric fields in a tank snapshot.
 * Returns true if the tank data is valid, false if corrupted.
 */
function validateTankData(t) {
  if (!t || typeof t !== 'object') return false;
  // Position and velocity must be finite numbers
  if (!Number.isFinite(t.x) || !Number.isFinite(t.y)) return false;
  if (t.vx !== undefined && !Number.isFinite(t.vx)) return false;
  if (t.vy !== undefined && !Number.isFinite(t.vy)) return false;
  // Radius must be positive
  if (t.r !== undefined && (!Number.isFinite(t.r) || t.r <= 0)) return false;
  // Angles must be finite
  if (t.bodyAng !== undefined && !Number.isFinite(t.bodyAng)) return false;
  if (t.turretAng !== undefined && !Number.isFinite(t.turretAng)) return false;
  return true;
}

/**
 * Validate critical numeric fields in a projectile snapshot.
 * Returns true if the projectile data is valid, false if corrupted.
 */
function validateProjectileData(p) {
  if (!p || typeof p !== 'object') return false;
  // Position and velocity must be finite numbers
  if (!Number.isFinite(p.x) || !Number.isFinite(p.y)) return false;
  if (p.vx !== undefined && !Number.isFinite(p.vx)) return false;
  if (p.vy !== undefined && !Number.isFinite(p.vy)) return false;
  // Radius must be positive
  if (p.r !== undefined && (!Number.isFinite(p.r) || p.r <= 0)) return false;
  return true;
}

export function ingestSnapshot(scene, state, isInitial, meta = null) {
  if (!state) return;

  // Ignore out-of-order snapshots (rare, but shows up on real networks).
  if (!isInitial && meta && typeof meta.tick === 'number') {
    const t = meta.tick;
    if (t <= scene._lastStateTick) return;
    scene._lastStateTick = t;
  }

  const acks = meta?.acks || null;
  const youId = scene.net?.clientId;

  // Validate that our clientId is present in the tank list.
  // If not, we're receiving state for a match we're not part of (stale data).
  if (youId) {
    const tanks = (state.tanks || state.players || []);
    const meInState = tanks.some(t => String(t.id) === String(youId));
    if (!meInState && tanks.length > 0) {
      // We're getting state updates but we're not in the match - abort.
      console.warn('[ingestSnapshot] clientId not in tank list, ignoring snapshot');
      if (!scene._desyncDetected) {
        scene._desyncDetected = true;
        scene.running = false;
        scene.ui.toast('Match desync detected - returning to lobby', 1.8);
        scene.sceneManager.go('versusLobby');
      }
      return;
    }
  }
  const ackSeq = (acks && youId != null) ? (acks[youId] || 0) : null;

  const ageSec = (!isInitial) ? estimateSnapshotAgeSec(scene, meta?.serverTime) : 0;

  // Round start countdown (server-authoritative). We locally tick it down for
  // smooth visuals, but never let it increase again (prevents jittery 3-2-1).
  if (typeof state.roundStartT === 'number') {
    const t = Math.max(0, state.roundStartT - ageSec);
    if (isInitial) {
      scene.roundStartT = t;
      scene._countdownLastN = null;
      scene._goFlashT = 0;
    } else {
      // Monotonic non-increasing.
      if (scene.roundStartT == null) scene.roundStartT = t;
      else scene.roundStartT = Math.min(scene.roundStartT, t);
    }
  }

  // Destructibles: apply immediately (tile-world is authoritative)
  if (scene.world) scene.world.applyDestructList(state.destruct || []);

  // Tanks
  const tanks = (state.tanks || state.players || []);
  let authMe = null;
  for (const s of tanks) {
    // Skip invalid tank data to prevent NaN propagation
    if (!validateTankData(s)) {
      console.warn('[ingestSnapshot] Invalid tank data, skipping:', s);
      continue;
    }
    if (youId != null && String(s.id) === String(youId)) {
      authMe = s;
    } else {
      upsertTankFromServer(scene, s, isInitial);
    }
  }
  if (authMe) {
    applyLocalAuthoritative(scene, authMe, isInitial, ackSeq);
  }

  // Projectiles (server-authoritative)
  const seen = new Set();
  let skipProjectileCleanup = false;
  for (const pr of (state.projectiles || [])) {
    const pid = (pr && pr.id != null) ? String(pr.id) : null;

    // Skip invalid projectile data to prevent NaN propagation
    if (!validateProjectileData(pr)) {
      console.warn('[ingestSnapshot] Invalid projectile data, skipping:', pr);
      // Treat invalid entries as "seen" so transient corruption doesn't delete
      // an existing authoritative projectile; we keep last-known-good state.
      if (pid != null) seen.add(pid);
      else skipProjectileCleanup = true;
      continue;
    }
    if (!isInitial) tryAdoptPredictedProjectile(scene, pr, ageSec);
    const id = upsertProjectileFromServer(scene, pr, scene.tanksById, isInitial, ageSec);
    if (id) seen.add(id);
  }
  // Remove missing projectiles (authoritative)
  if (!skipProjectileCleanup) {
    for (const [id, p] of scene.projsById.entries()) {
      // Keep local-only predicted projectiles until they either get adopted or expire.
      if (p && p.predicted) continue;
      if (!seen.has(id)) scene.projsById.delete(id);
    }
  }

  // Items (rare pickups)
  const seenItems = new Set();
  for (const s of (state.items || [])) {
    const id = String(s.id);
    let it = scene.itemsById.get(id);
    if (!it) {
      it = {
        id,
        type: s.type,
        x: s.x,
        y: s.y,
        _spawnAt: performance.now(),
      };
      scene.itemsById.set(id, it);
    } else {
      it.type = s.type;
      it.x = s.x;
      it.y = s.y;
    }
    seenItems.add(id);
  }
  for (const [id] of scene.itemsById.entries()) {
    if (!seenItems.has(id)) scene.itemsById.delete(id);
  }

  // Events -> particles / shake / sfx
  handleEvents(scene, state.events || [], ageSec);

  // HUD dash from authoritative local tank
  const me = scene.tanksById.get(scene.net.clientId);
  if (me) {
    const dashTxt = me.dashCd > 0 ? `${me.dashCd.toFixed(1)}s` : 'Ready';
    scene.ui.setHud({ dash: dashTxt, power: powerHudForTank(scene, me) });
  }

  // HUD: shared lives & hp (always visible)
  const p1 = scene.p1Id ? scene.tanksById.get(scene.p1Id) : null;
  const p2 = scene.p2Id ? scene.tanksById.get(scene.p2Id) : null;
  if (p1 && p2) {
    const livesText = `P1: ${p1.lives ?? '?'} · P2: ${p2.lives ?? '?'}`;

    const fmtHp = (t) => {
      const max = (typeof t.maxHp === 'number') ? t.maxHp : 1;
      const cur = (typeof t.hp === 'number') ? t.hp : max;
      if (t.alive) return `${cur}/${max}`;
      const rt = (typeof t.respawnT === 'number' && t.respawnT > 0) ? ` (${t.respawnT.toFixed(1)}s)` : '';
      return `0/${max}${rt}`;
    };
    const hpText = `P1: ${fmtHp(p1)} · P2: ${fmtHp(p2)}`;
    scene.ui.setHud({ lives: livesText, hp: hpText });
  }
}
