import { MSG } from '/shared/netProtocol.js';
import { VS_MAPS } from '/shared/vs_maps.js';
import { clamp } from '../../core/math.js';

export function estimateSnapshotAgeSec(scene, serverTimeMs) {
  // Estimate how "old" an authoritative snapshot is when we receive it.
  // We use app-level ping/pong to estimate RTT + clock offset.
  const nowClient = (performance.timeOrigin || 0) + performance.now();

  let ageMs = 0;

  if (typeof serverTimeMs === 'number' && Number.isFinite(serverTimeMs)) {
    // Estimate server time *now* in server epoch ms.
    const serverNow = nowClient + (scene.net?.clockOffsetMs || 0);
    ageMs = serverNow - serverTimeMs;
  } else if (scene.net?.rttMs) {
    ageMs = scene.net.rttMs * 0.5;
  } else {
    ageMs = 60; // conservative default
  }

  // Clamp to avoid wild extrapolation if the connection stalls.
  ageMs = clamp(ageMs, 0, 260);
  return ageMs / 1000;
}

export function bindNetHandlers(scene) {
  for (const u of scene._unsubs) try { u(); } catch {}
  scene._unsubs.length = 0;

  // Handle WebSocket reconnection while in a match.
  // After reconnect, we have a new clientId and are no longer part of the match.
  scene._unsubs.push(scene.net.on('reconnected', () => {
    if (!scene.running) return;
    console.warn('[VersusMatchScene] WebSocket reconnected during match - returning to lobby');
    scene.running = false;
    scene.ui.toast('Connection lost - match ended', 1.8);
    scene.sceneManager.go('versusLobby');
  }));

  scene._unsubs.push(scene.net.on(MSG.STATE, (msg) => {
    if (!scene.running) return;
    scene._ingestSnapshot(msg.state, /*isInitial=*/false, { acks: msg.acks || null, serverTime: msg.serverTime, tick: msg.tick });
  }));

  // Realtime event stream (projectile spawns, impacts, pickups) to reduce
  // perceived latency vs waiting for the next snapshot.
  scene._unsubs.push(scene.net.on(MSG.EVENTS, (msg) => {
    if (!msg) return;
    const serverTime = msg.serverTime;
    let ageSec = 0;
    if (typeof serverTime === 'number') {
      const ageMs = scene.net.serverNowMs() - serverTime;
      ageSec = clamp(ageMs / 1000, 0, 0.25);
    }
    scene._handleEvents(msg.events || [], ageSec);
  }));

  scene._unsubs.push(scene.net.on(MSG.MATCH_END, (msg) => {
    // Only handle once.
    if (scene.outcome) return;

    scene.running = false;
    scene.outcome = msg;

    const youId = scene.net.clientId;
    const hasWinner = (msg.winnerId != null);
    const isWinner = hasWinner && msg.winnerId === youId;
    const title = (msg.reason === 'draw')
      ? 'Draw'
      : (hasWinner ? (isWinner ? 'Victory' : 'Defeat') : 'Match Ended');

    const score = msg.score || null;
    const nextMapId = msg.nextMapId || null;
    const nextMapName = nextMapId
      ? ((VS_MAPS.find(m => m.id === nextMapId)?.name) || nextMapId)
      : '';

    const show = () => {
      scene._matchEndTimeout = null;
      scene.sfx.win();

      // No manual rematch button: the server schedules an automatic rematch
      // countdown. We return players to the lobby so they can see the timer
      // and hit Unready to cancel if they want to change settings/loadout.
      const toast = score
        ? `${title} — ${score.p1}–${score.p2} (draws: ${score.draws})`
        : title;
      scene.ui.toast(toast, 2.0);

      if (nextMapId) {
        scene.ui.toast(`Next map: ${String(nextMapName)}`, 1.6);
      }

      scene.sceneManager.go('versusLobby');
    };

    // Delay match-end UI so players can enjoy the explosion impact.
    const now = performance.now();
    const minMs = 900;
    const delay = Math.max(0, (scene._lastKillAt ? (scene._lastKillAt + minMs - now) : 0));

    if (scene._matchEndTimeout) clearTimeout(scene._matchEndTimeout);
    scene._matchEndTimeout = setTimeout(show, delay);
  }));

  scene._unsubs.push(scene.net.on(MSG.ROOM_CLOSED, () => {
    scene.running = false;
    scene.ui.toast('Disconnected / room closed', 1.8);
    scene.sceneManager.go('versusLobby');
  }));
}

export function sendNeutralInput(scene) {
  if (scene._sentNeutralOnPause) return;
  scene._sentNeutralOnPause = true;
  if (!scene.net || !scene.net.sendInput) return;
  scene.net.sendInput({
    t: MSG.INPUT,
    seq: scene.seq++,
    keys: { w: false, a: false, s: false, d: false },
    aim: 0,
    shoot: false,
    dash: false,
  });
}
