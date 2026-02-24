import { GridWorld } from '../../game/gridWorld.js';
import { bindNetHandlers } from './net.js';
import { clearPooledParticles } from '../../core/particlePool.js';

export function enter(scene, { matchStart, stateOverride } = {}) {
  scene.ui.hidePanel();
  const ms = matchStart || scene.net.match;
  if (!ms) {
    scene.ui.toast('No active match found', 1.5);
    scene.sceneManager.go('versusLobby');
    return;
  }

  // CRITICAL: Validate that our current clientId is actually in this match.
  // After WebSocket reconnection, we get a new clientId but might have stale
  // match data from the old connection. This causes both players to think
  // they're the same color (desync).
  const players = Array.isArray(ms.players) ? ms.players : [];
  const myClientId = scene.net?.clientId;
  const meInMatch = myClientId && players.some(p => p.id === myClientId);
  if (!meInMatch) {
    console.warn('[VersusMatchScene] clientId not in match players, bailing to lobby');
    scene.ui.toast('Match state invalid - returning to lobby', 1.5);
    // Clear any stale match state in netClient
    if (scene.net) {
      scene.net.match = null;
      scene.net.lastState = null;
    }
    scene.sceneManager.go('versusLobby');
    return;
  }

  scene.matchStart = ms;
  scene.running = true;
  scene.seq = 1;
  scene._accum = 0;
  scene._pendingInputs = [];
  scene._lastAckSeq = 0;
  scene._dashQueued = false;
  scene._lastStateTick = 0;
  scene._lastLocalShootFxAt = 0;
  scene.outcome = null;
  scene._lastKillAt = 0;
  scene.pauseOpen = false;
  scene._sentNeutralOnPause = false;
  scene._desyncDetected = false;
  if (scene._matchEndTimeout) {
    clearTimeout(scene._matchEndTimeout);
    scene._matchEndTimeout = null;
  }

  // Determine role ids
  scene.p1Id = ms.players?.find(p => p.role === 'p1')?.id || null;
  scene.p2Id = ms.players?.find(p => p.role === 'p2')?.id || null;

  const startState = stateOverride || ms.state;

  scene.world = new GridWorld(ms.map.grid);
  // Optional per-map palette (purely visual)
  scene.world.theme = ms.map.theme || null;
  scene.world.applyDestructList(startState.destruct || []);

  scene.tanksById.clear();
  scene.projsById.clear();
  scene.itemsById.clear();
  if (scene.particles) clearPooledParticles(scene.particles);
  scene.particles = [];

  // Seed initial state (authoritative)
  scene._ingestSnapshot(startState, /*isInitial=*/true, { acks: null });

  scene.ui.hidePanel();
  scene.ui.setHudVisible(true);
  scene.ui.setHud({
    lives: '—',
    hp: '—',
    power: [],
    dash: '—',
    hint: `Room ${ms.roomCode} · Esc: Pause`,
    timer: '',
  });

  bindNetHandlers(scene);
}

export function exit(scene) {
  scene.running = false;
  for (const u of scene._unsubs) try { u(); } catch {}
  scene._unsubs.length = 0;

  if (scene._matchEndTimeout) {
    clearTimeout(scene._matchEndTimeout);
    scene._matchEndTimeout = null;
  }

  scene.ui.hidePanel();
}
