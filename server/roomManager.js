import crypto from 'crypto';

import { MSG, safeJsonParse } from '../shared/netProtocol.js';
import { VS_MAPS } from '../shared/vs_maps.js';
import { VS_LOADOUTS } from '../shared/vs_loadouts.js';
import { normalizeMatchSettings, MATCH_SETTINGS } from '../shared/constants.js';
import { send, coerceInt } from './utils.js';
import { Room, pickLoadout, pickMap } from './roomManager/room.js';

function genCode() {
  const alphabet = process.env.ROOM_CODE_ALPHABET || 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  const len = Math.max(3, Math.min(10, parseInt(process.env.ROOM_CODE_LEN || '4', 10) || 4));
  const bytes = crypto.randomBytes(len);
  let code = '';
  for (let i = 0; i < len; i++) {
    code += alphabet[bytes[i] % alphabet.length];
  }
  return code;
}


export class RoomManager {
  constructor() {
    this.nextClientId = 1;
    this.clients = new Map(); // ws -> Client
    this.clientsByKey = new Map(); // playerKey -> Client
    this.rooms = new Map();   // code -> Room
  }

  attachClient(ws, req) {
    const now = Date.now();

    const url = (() => {
      try {
        // req.url is a path like "/ws?x=1"; give it a base.
        return new URL(req?.url || '/ws', 'http://localhost');
      } catch {
        return null;
      }
    })();
    const playerKeyRaw = url?.searchParams?.get('k') || null;
    const playerKey = playerKeyRaw ? String(playerKeyRaw).trim() : null;

    let client = null;
    let resumed = false;

    if (playerKey && this.clientsByKey.has(playerKey)) {
      client = this.clientsByKey.get(playerKey);
      resumed = true;

      // If the same playerKey connects twice (duplicate tab), prefer the newest.
      const prevWs = client.ws;
      if (prevWs && prevWs !== ws) {
        this.clients.delete(prevWs);
        try { prevWs.close(); } catch { }
      }

      client.ws = ws;
      client.lastSeen = now;

      if (client._disconnectTimer) {
        clearTimeout(client._disconnectTimer);
        client._disconnectTimer = null;
      }
    } else {
      client = {
        id: `c${this.nextClientId++}`,
        name: `Player ${this.nextClientId - 1}`,
        ws,
        playerKey: playerKey || null,
        roomCode: null,
        role: null,
        loadoutId: 'classic',
        input: null,
        lastSeen: now,
        reconnectUntil: null,
        _disconnectTimer: null,
      };

      if (playerKey) this.clientsByKey.set(playerKey, client);
    }

    this.clients.set(ws, client);

    // If the client was in a room and is reconnecting, mark them as back.
    const resumeRoom = this.getRoom(client.roomCode);
    if (resumeRoom && resumed) {
      resumeRoom.onSocketReconnected(client);
    }

    send(ws, {
      t: MSG.WELCOME,
      clientId: client.id,
      serverTime: now,
      resume: (resumeRoom && resumed) ? { roomCode: resumeRoom.code, role: client.role } : null,
      vs: {
        maps: VS_MAPS.map(m => ({ id: m.id, name: m.name })),
        loadouts: VS_LOADOUTS.map(l => ({
          id: l.id,
          name: l.name,
          description: l.description,
          keywords: l.keywords,
          icon: l.icon,
          accentColor: l.accentColor,
          perkText: l.perkText,
        })),
      }
    });

    // If we successfully resumed a room, immediately send a join payload so the
    // client lobby UI can render without waiting for a broadcast tick.
    if (resumeRoom && resumed) {
      send(ws, {
        t: MSG.ROOM_JOINED,
        room: resumeRoom.summary,
        youAre: client.role,
        resumed: true,
      });
    }

    ws.on('message', (data) => {
      const liveClient = this.clients.get(ws);
      if (!liveClient) return;
      liveClient.lastSeen = Date.now();
      const parsed = safeJsonParse(data.toString('utf8'));
      if (!parsed.ok) return;
      const msg = parsed.value;
      if (!msg || typeof msg !== 'object') return;
      this.handle(liveClient, msg);
    });

    ws.on('close', () => {
      this.onSocketClosed(ws);
    });

    ws.on('error', () => {
      this.onSocketClosed(ws);
    });
  }

  getRoom(code) {
    if (!code) return null;
    return this.rooms.get(String(code).toUpperCase()) || null;
  }

  handle(client, msg) {
    const type = msg.t;

    // Application-level ping/pong used by the browser client to estimate
    // RTT + clock offset. This enables better client-side smoothing under
    // varying latency/jitter.
    if (type === MSG.PING) {
      const c = (msg.c != null) ? msg.c : (msg.clientTime != null ? msg.clientTime : null);
      send(client.ws, { t: MSG.PONG, c, s: Date.now() });
      return;
    }

    if (type === MSG.ROOM_CREATE) {
      const mapId = typeof msg.mapId === 'string' ? msg.mapId : VS_MAPS[0].id;
      const loadoutId = typeof msg.loadoutId === 'string' ? msg.loadoutId : 'classic';

      const allowSelfKill = !!msg.allowSelfKill;
      const rotation = (typeof msg.rotation === 'string')
        ? (['off', 'cycle', 'random'].includes(msg.rotation) ? msg.rotation : 'off')
        : (msg.rotateMaps ? 'cycle' : 'off');

      const normalized = normalizeMatchSettings(msg);
      const { lives, hp, speed } = normalized;

      // Ensure client is not in another room
      this.leaveRoom(client);

      let code = genCode();
      // rare collision; regenerate
      for (let i = 0; i < 8 && this.rooms.has(code); i++) code = genCode();

      client.loadoutId = pickLoadout(loadoutId).id;

      const room = new Room(code, client, { mapId, rotation, allowSelfKill, lives, hp, speed });
      this.rooms.set(code, room);

      send(client.ws, {
        t: MSG.ROOM_CREATED,
        room: room.summary,
        youAre: client.role,
      });

      room.broadcast({ t: MSG.ROOM_UPDATE, room: room.summary });
      return;
    }

    if (type === MSG.ROOM_JOIN) {
      const code = typeof msg.code === 'string' ? msg.code.toUpperCase() : '';
      const loadoutId = typeof msg.loadoutId === 'string' ? msg.loadoutId : 'classic';

      // If a client is already in this room (common after session resumption),
      // treat ROOM_JOIN as a harmless resync request.
      if (client.roomCode && client.roomCode === code) {
        const existing = this.getRoom(code);
        if (existing && existing.players.some(p => p.id === client.id)) {
          send(client.ws, {
            t: MSG.ROOM_JOINED,
            room: existing.summary,
            youAre: client.role,
            resumed: true,
          });
          return;
        }
      }

      this.leaveRoom(client);

      const room = this.getRoom(code);
      if (!room) {
        send(client.ws, { t: MSG.ERROR, message: 'Room not found.' });
        return;
      }
      if (room.players.length >= 2) {
        send(client.ws, { t: MSG.ERROR, message: 'Room is full.' });
        return;
      }

      // IMPORTANT: Don't allow joining a room that has an active match.
      // The match tracks players by clientId - a new client joining mid-match
      // would cause desync since the match wouldn't know about them.
      if (room.match) {
        send(client.ws, { t: MSG.ERROR, message: 'Match in progress. Please wait for it to end.' });
        return;
      }

      client.loadoutId = pickLoadout(loadoutId).id;
      room.addPlayer(client);

      // If host has forced a loadout, apply it immediately.
      if (room.settings.forcedLoadoutId) {
        client.loadoutId = pickLoadout(room.settings.forcedLoadoutId).id;
      }

      send(client.ws, {
        t: MSG.ROOM_JOINED,
        room: room.summary,
        youAre: client.role,
      });

      room.broadcast({ t: MSG.ROOM_UPDATE, room: room.summary });
      return;
    }

    if (type === MSG.ROOM_READY) {
      const room = this.getRoom(client.roomCode);
      if (!room) return;

      // Readying in the middle of a match causes confusing edge cases.
      if (room.match) {
        send(client.ws, { t: MSG.ERROR, message: 'Match in progress — ready up after it ends.' });
        return;
      }

      room.setReady(client.id, !!msg.ready);
      room.broadcast({ t: MSG.ROOM_UPDATE, room: room.summary });

      // Auto-start when both ready.
      //
      // - First match in a room: start immediately (snappy).
      // - Rematches (postMatch mode):
      //     * After a match ends, players are auto-readied and we run a 12s
      //       countdown (handled by Room.onMatchEnded()).
      //     * If players manually ready up (e.g., after changing loadouts), we
      //       use a short 3s countdown instead.
      if (room.canStart) {
        if (room.postMatch) {
          if (room.armAutoStart(3000)) {
            room.broadcast({ t: MSG.ROOM_UPDATE, room: room.summary });
          }
        } else {
          room.startMatch();
        }
      }
      return;
    }

    if (type === MSG.ROOM_SET_LOADOUT) {
      const room = this.getRoom(client.roomCode);
      if (!room) return;

      if (room.match) {
        send(client.ws, { t: MSG.ERROR, message: 'Can\'t change loadout during an active match.' });
        return;
      }

      // Host can force a single loadout for all players.
      if (room.settings.forcedLoadoutId) {
        send(client.ws, { t: MSG.ERROR, message: 'Loadout is locked by the host.' });
        return;
      }

      const loadoutId = typeof msg.loadoutId === 'string' ? msg.loadoutId : 'classic';
      const next = pickLoadout(loadoutId).id;

      if (client.loadoutId !== next) {
        client.loadoutId = next;

        // Premium lobby UX: changing loadout should NOT unready.
        // If a rematch countdown is active, reset it to a short 3s window.
        if (room.postMatch?.autoStartAt) {
          room.resetAutoStart(3000);
        }
      }

      room.broadcast({ t: MSG.ROOM_UPDATE, room: room.summary });
      return;
    }

    if (type === MSG.ROOM_SET_FORCED_LOADOUT) {
      const room = this.getRoom(client.roomCode);
      if (!room) return;

      if (room.match) {
        send(client.ws, { t: MSG.ERROR, message: 'Can\'t change loadout lock during an active match.' });
        return;
      }

      // Only host (p1) can lock/force loadouts.
      if (client.role !== 'p1') return;

      const raw = (msg.forcedLoadoutId != null) ? String(msg.forcedLoadoutId) : '';
      const next = raw ? pickLoadout(raw).id : null;
      room.settings.forcedLoadoutId = next;

      // Apply immediately in the lobby.
      if (next) {
        for (const p of room.players) {
          p.loadoutId = next;
        }
      }

      // If a rematch countdown is active, reset it to 3s (keeps ready state).
      if (room.postMatch?.autoStartAt) {
        room.resetAutoStart(3000);
      }

      room.broadcast({ t: MSG.ROOM_UPDATE, room: room.summary });
      return;
    }

    if (type === MSG.ROOM_SET_SETTINGS) {
      const room = this.getRoom(client.roomCode);
      if (!room) return;

      if (room.match) {
        send(client.ws, { t: MSG.ERROR, message: 'Can\'t change room settings during an active match.' });
        return;
      }

      // Only host (p1) can change room settings.
      if (client.role !== 'p1') return;

      const nextMapId = (typeof msg.mapId === 'string') ? pickMap(msg.mapId).id : room.settings.mapId;
      const nextRotation = (typeof msg.rotation === 'string' && ['off', 'cycle', 'random'].includes(msg.rotation))
        ? msg.rotation
        : room.settings.rotation;

      const nextAllowSelfKill = (msg.allowSelfKill != null) ? !!msg.allowSelfKill : room.settings.allowSelfKill;

      const nextLives = (msg.lives != null)
        ? coerceInt(msg.lives, { ...MATCH_SETTINGS.lives, def: room.settings.lives })
        : room.settings.lives;

      const nextHp = (msg.hp != null)
        ? coerceInt(msg.hp, { ...MATCH_SETTINGS.hp, def: room.settings.hp })
        : room.settings.hp;

      const nextSpeed = (msg.speed != null)
        ? coerceInt(msg.speed, { ...MATCH_SETTINGS.speed, def: room.settings.speed })
        : room.settings.speed;

      room.settings.mapId = nextMapId;
      room.settings.rotation = nextRotation;
      room.settings.allowSelfKill = nextAllowSelfKill;
      room.settings.lives = nextLives;
      room.settings.hp = nextHp;
      room.settings.speed = nextSpeed;

      // Premium lobby UX: changing host settings should *not* kick players out
      // of ready state. (This is important for smooth rematches / map tweaks.)
      //
      // NOTE: Players can always cancel an active rematch countdown by unreadying.

      room.broadcast({ t: MSG.ROOM_UPDATE, room: room.summary });
      return;
    }

    if (type === MSG.ROOM_ABORT_MATCH) {
      const room = this.getRoom(client.roomCode);
      if (!room || !room.match) return;

      // Only host can abort.
      if (client.role !== 'p1') return;

      room.match.stop('aborted');
      room.match = null;

      // Back to lobby state.
      room.unreadyAll();
      room.broadcast({ t: MSG.ROOM_UPDATE, room: room.summary });
      return;
    }


    if (type === MSG.MATCH_SNAPSHOT_REQ) {
      const room = this.getRoom(client.roomCode);
      if (room && room.match) {
        room.match.sendSnapshotTo(client, 'requested');
      }
      return;
    }

    if (type === MSG.INPUT) {
      // Versus input during match.
      const room = this.getRoom(client.roomCode);
      if (!room || !room.match) return;

      room.match.onInput(client, msg);
      return;
    }

    if (type === MSG.ROOM_LEAVE) {
      this.leaveRoom(client);
      return;
    }
  }

  leaveRoom(client) {
    const room = this.getRoom(client.roomCode);
    if (!room) {
      client.roomCode = null;
      client.role = null;
      return;
    }

    if (client._disconnectTimer) {
      clearTimeout(client._disconnectTimer);
      client._disconnectTimer = null;
    }
    client.reconnectUntil = null;

    room.removePlayer(client);

    client.roomCode = null;
    client.role = null;

    if (room.players.length === 0) {
      this.rooms.delete(room.code);
    } else {
      room.broadcast({ t: MSG.ROOM_UPDATE, room: room.summary });
    }

    send(client.ws, { t: MSG.ROOM_CLOSED, reason: 'left' });
  }

  onSocketClosed(ws) {
    const client = this.clients.get(ws);
    if (!client) return;

    this.clients.delete(ws);

    const wasActive = (client.ws === ws);

    // If the socket that closed was the active one, mark offline.
    if (wasActive) client.ws = null;

    // Ignore closes from old sockets (e.g. duplicate-tab takeover).
    if (!wasActive) return;

    const room = this.getRoom(client.roomCode);
    if (!room) return;

    room.onSocketDisconnected(client);

    // Reserve seat for a short grace window.
    if (client._disconnectTimer) clearTimeout(client._disconnectTimer);
    const graceMs = room.disconnectGraceMs || 30_000;
    const until = (typeof client.reconnectUntil === 'number') ? client.reconnectUntil : (Date.now() + graceMs);
    const delay = Math.max(0, until - Date.now()) + 25;
    client._disconnectTimer = setTimeout(() => {
      client._disconnectTimer = null;
      this._expireDisconnectedClient(client);
    }, delay);
  }

  _expireDisconnectedClient(client) {
    if (!client || client.ws) return;

    const room = this.getRoom(client.roomCode);
    if (!room) {
      client.roomCode = null;
      client.role = null;
      client.reconnectUntil = null;
      return;
    }

    const removed = room.expireDisconnectedPlayer(client);
    if (!removed) return;

    client.roomCode = null;
    client.role = null;
    client.reconnectUntil = null;

    if (room.players.length === 0) {
      this.rooms.delete(room.code);
    } else {
      room.broadcast({ t: MSG.ROOM_UPDATE, room: room.summary });
    }
  }
}
