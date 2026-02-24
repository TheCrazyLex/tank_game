import { MSG } from '../../shared/netProtocol.js';
import { VS_MAPS } from '../../shared/vs_maps.js';
import { VS_LOADOUTS } from '../../shared/vs_loadouts.js';
import { normalizeMatchSettings } from '../../shared/constants.js';
import { VersusMatch } from '../versusMatch.js';
import { send } from '../utils.js';

export function pickMap(mapId) {
  return VS_MAPS.find(m => m.id === mapId) || VS_MAPS[0];
}

export function pickLoadout(loadoutId) {
  return VS_LOADOUTS.find(l => l.id === loadoutId) || VS_LOADOUTS[0];
}

export class Room {
  constructor(code, hostClient, settings) {
    this.code = code;
    this.createdAt = Date.now();
    const normalized = normalizeMatchSettings(settings);
    this.settings = {
      mapId: settings.mapId,
      rotation: settings.rotation || 'off', // 'off' | 'cycle' | 'random'
      allowSelfKill: !!settings.allowSelfKill,

      // When set, the host has forced a specific loadout for all players.
      // This is a lobby UX tool (not a gameplay mechanic).
      forcedLoadoutId: (settings.forcedLoadoutId == null) ? null : settings.forcedLoadoutId,

      // Versus rules (must be shared for both players)
      lives: normalized.lives,
      hp: normalized.hp,
      speed: normalized.speed,
    };

    this.score = { p1: 0, p2: 0, draws: 0 };

    this.players = []; // array of Client
    this.ready = new Map(); // clientId -> bool

    // Disconnect grace:
    // When a player's socket drops, we keep their seat reserved for a short
    // window so they can reconnect and retain role/seat.
    this.disconnectGraceMs = 30_000;

    this.match = null;

    // Post-match state: used to coordinate automatic rematches.
    // When active, the room can advertise a `postMatch.autoStartAt` timestamp
    // (epoch ms) and start a match when the countdown hits zero.
    this.postMatch = null; // { autoStartAt: number|null }
    this._autoStartTimer = null;

    this.addPlayer(hostClient);
  }

  get summary() {
    const map = pickMap(this.settings.mapId);
    return {
      code: this.code,
      // Keep wire shape simple & stable for clients.
      mapId: map.id,
      mapName: map.name,
      rotation: this.settings.rotation,
      allowSelfKill: this.settings.allowSelfKill,
      lives: this.settings.lives,
      hp: this.settings.hp,
      speed: this.settings.speed,
      forcedLoadoutId: this.settings.forcedLoadoutId,
      score: this.score,
      players: this.players.map(p => ({
        id: p.id,
        name: p.name,
        role: p.role,
        loadoutId: p.loadoutId,
        ready: !!this.ready.get(p.id),
        connected: !!p.ws,
        reconnectUntil: (typeof p.reconnectUntil === 'number') ? p.reconnectUntil : null,
      })),
      canStart: this.canStart,
      inMatch: !!this.match,

      // Present only after the first match in this room has ended.
      postMatch: this.postMatch
        ? { autoStartAt: this.postMatch.autoStartAt }
        : null,
    };
  }

  get canStart() {
    if (this.players.length !== 2) return false;
    return this.players.every(p => !!this.ready.get(p.id));
  }

  broadcast(obj) {
    for (const p of this.players) send(p.ws, obj);
  }

  onSocketDisconnected(client) {
    // Mark disconnected but keep the seat reserved.
    if (!this.players.includes(client)) return;

    // Prevent accidental match start while someone is offline.
    this.setReady(client.id, false);

    // Any disconnect cancels auto-rematch countdown.
    this.cancelAutoStart();

    client.reconnectUntil = Date.now() + this.disconnectGraceMs;

    // If a match is running, abort back to lobby.
    if (this.match) {
      this.match.stop('disconnect');
      this.match = null;
      this.unreadyAll();
    }

    this.broadcast({ t: MSG.ROOM_UPDATE, room: this.summary });
  }

  onSocketReconnected(client) {
    if (!this.players.includes(client)) return;
    client.reconnectUntil = null;
    this.broadcast({ t: MSG.ROOM_UPDATE, room: this.summary });
  }

  expireDisconnectedPlayer(client) {
    // Called when a disconnected player's grace window expires.
    if (!this.players.includes(client)) return false;
    if (client.ws) return false;
    const until = typeof client.reconnectUntil === 'number' ? client.reconnectUntil : 0;
    if (until && until > Date.now()) return false;

    this.removePlayer(client);
    return true;
  }

  _clearAutoStartTimer() {
    if (this._autoStartTimer) {
      clearTimeout(this._autoStartTimer);
      this._autoStartTimer = null;
    }
  }

  cancelAutoStart() {
    if (!this.postMatch || !this.postMatch.autoStartAt) {
      this._clearAutoStartTimer();
      return false;
    }
    this.postMatch.autoStartAt = null;
    this._clearAutoStartTimer();
    return true;
  }

  armAutoStart(delayMs = 8000) {
    const reset = false;
    return this._armAutoStart(delayMs, { reset });
  }

  resetAutoStart(delayMs = 3000) {
    return this._armAutoStart(delayMs, { reset: true });
  }

  _armAutoStart(delayMs = 8000, { reset = false } = {}) {
    if (this.match) return false;
    if (this.players.length !== 2) return false;

    // Once a room has completed a match, it stays in "postMatch" mode.
    if (!this.postMatch) this.postMatch = { autoStartAt: null };

    // Don't re-arm if already counting down unless we're explicitly resetting.
    if (this.postMatch.autoStartAt && !reset) return false;

    const now = Date.now();
    this.postMatch.autoStartAt = now + delayMs;
    this._clearAutoStartTimer();
    this._autoStartTimer = setTimeout(() => {
      this._autoStartTimer = null;

      try {
        // Countdown may have been canceled.
        if (!this.postMatch || !this.postMatch.autoStartAt) return;

        // Clear the countdown first so clients don't get stuck displaying 0.
        this.postMatch.autoStartAt = null;

        // Start only if both players are still present + ready.
        if (!this.match && this.canStart) {
          this.startMatch();
          return;
        }

        // If we didn't start, at least broadcast the cleared countdown.
        this.broadcast({ t: MSG.ROOM_UPDATE, room: this.summary });
      } catch (err) {
        console.error('[Room] auto-start timer error:', err);
      }
    }, delayMs);

    return true;
  }

  onMatchEnded() {
    // If a match completed and both players are still here, mark both ready
    // and start the auto-rematch countdown.
    if (!this.postMatch) this.postMatch = { autoStartAt: null };

    if (this.players.length !== 2) {
      this.cancelAutoStart();
      return;
    }

    for (const p of this.players) this.ready.set(p.id, true);
    this.armAutoStart(8000);
  }

  addPlayer(client) {
    if (this.players.length >= 2) return false;

    // Ensure client isn't already in this room (shouldn't happen, but defensive).
    if (this.players.some(p => p.id === client.id)) {
      console.warn('[Room] addPlayer: client already in room', client.id);
      return false;
    }

    this.players.push(client);
    client.roomCode = this.code;
    client.role = (this.players.length === 1) ? 'p1' : 'p2';

    // Defensive: ensure roles are unique after adding.
    this._enforceUniqueRoles();

    // host map + loadout already stored; player 2 chooses their loadout.
    this.ready.set(client.id, false);

    return true;
  }

  // Defensive helper to ensure roles are always unique and correctly assigned.
  _enforceUniqueRoles() {
    // Seat 0 is always p1 (host), seat 1 is p2.
    if (this.players.length >= 1) this.players[0].role = 'p1';
    if (this.players.length >= 2) this.players[1].role = 'p2';

    // Verify no duplicates (should never happen, but log if it does).
    const roles = this.players.map(p => p.role);
    const uniqueRoles = new Set(roles);
    if (roles.length !== uniqueRoles.size) {
      console.error('[Room] CRITICAL: Duplicate roles detected!', roles, this.players.map(p => p.id));
    }
  }

  removePlayer(client) {
    this.players = this.players.filter(p => p !== client);
    this.ready.delete(client.id);

    // Leaving cancels any pending auto-rematch countdown.
    this.cancelAutoStart();

    // Keep roles consistent and unique after a disconnect.
    this._enforceUniqueRoles();

    if (this.match) {
      // End the match if a player leaves.
      this.match.stop('player_left');
      this.match = null;
    }
  }

  setReady(clientId, ready) {
    if (!this.ready.has(clientId)) return;
    const v = !!ready;
    this.ready.set(clientId, v);
    if (!v) this.cancelAutoStart();
  }

  unreadyAll() {
    for (const p of this.players) this.ready.set(p.id, false);
    this.cancelAutoStart();
  }

  recordResult({ winnerId } = {}) {
    if (!winnerId) {
      this.score.draws++;
      return;
    }
    const p = this.players.find(pp => pp.id === winnerId);
    if (!p) {
      this.score.draws++;
      return;
    }
    if (p.role === 'p1') this.score.p1++;
    else this.score.p2++;
  }

  rotateMapIfNeeded() {
    const mode = this.settings.rotation || 'off';
    if (mode === 'off') return;

    const maps = VS_MAPS;
    const curIdx = Math.max(0, maps.findIndex(m => m.id === this.settings.mapId));

    if (mode === 'random') {
      if (maps.length <= 1) return;
      let n = curIdx;
      for (let tries = 0; tries < 6 && n === curIdx; tries++) {
        n = Math.floor(Math.random() * maps.length);
      }
      this.settings.mapId = maps[n].id;
      return;
    }

    // cycle
    this.settings.mapId = maps[(curIdx + 1) % maps.length].id;
  }

  startMatch() {
    if (!this.canStart) return;
    if (this.match) return;

    // Starting a match should always clear any active countdown.
    this.cancelAutoStart();

    const map = pickMap(this.settings.mapId);

    // Lock-in loadouts
    const p1 = this.players.find(p => p.role === 'p1');
    const p2 = this.players.find(p => p.role === 'p2');

    // Optional host override: force a single loadout for all players.
    const forced = this.settings.forcedLoadoutId ? pickLoadout(this.settings.forcedLoadoutId).id : null;
    if (forced) {
      if (p1) p1.loadoutId = forced;
      if (p2) p2.loadoutId = forced;
    }

    // Ensure loadouts are valid (can be changed in lobby).
    if (p1) p1.loadoutId = pickLoadout(p1.loadoutId || 'classic').id;
    if (p2) p2.loadoutId = pickLoadout(p2.loadoutId || 'classic').id;

    this.match = new VersusMatch({
      room: this,
      map,
      players: [p1, p2].filter(Boolean),
      settings: {
        allowSelfKill: this.settings.allowSelfKill,
        lives: this.settings.lives,
        hp: this.settings.hp,
        speed: this.settings.speed,
      },
    });

    this.match.start();

    // Immediately broadcast a ROOM_UPDATE reflecting that the room is now
    // in a match and that readiness has been reset. This prevents the lobby UI
    // from getting stuck showing both players as "ready" if a client misses
    // the MATCH_START event for any reason.
    this.broadcast({ t: MSG.ROOM_UPDATE, room: this.summary });
  }
}
