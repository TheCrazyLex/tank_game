// shared/netProtocol.js
// Message type constants used by both client and server.

/**
 * Network protocol message types for client-server communication.
 *
 * ## Connection Flow
 * 1. Client connects via WebSocket to `/ws`
 * 2. Server sends WELCOME with clientId and available maps/loadouts
 * 3. Client can create/join rooms and play matches
 *
 * ## Message Payloads
 *
 * ### WELCOME (server → client)
 * Sent immediately after connection.
 * May include a `resume` payload when the server re-attaches this connection to a
 * previously known player identity (used for disconnect grace).
 * @example { t: 'welcome', clientId: string, resume?: { roomCode: string, role: 'p1'|'p2' }|null, vs: { maps: MapDef[], loadouts: LoadoutDef[] } }
 *
 * ### ERROR (server → client)
 * Sent when an operation fails.
 * @example { t: 'error', message: string }
 *
 * ### ROOM_CREATE (client → server)
 * Request to create a new room.
 * @example { t: 'room_create', mapId: string, loadoutId: string, lives?: number, hp?: number, speed?: number }
 *
 * ### ROOM_CREATED (server → client)
 * Confirms room creation.
 * @example { t: 'room_created', room: RoomState, youAre: 'host'|'p1'|'p2' }
 *
 * ### ROOM_JOIN (client → server)
 * Request to join an existing room by code.
 * @example { t: 'room_join', code: string, loadoutId: string }
 *
 * ### ROOM_JOINED (server → client)
 * Confirms successful room join.
 * May include `resumed: true` when the join is the result of a reconnect.
 * @example { t: 'room_joined', room: RoomState, youAre: 'host'|'p1'|'p2', resumed?: boolean }
 *
 * ### ROOM_UPDATE (server → client)
 * Broadcast when room state changes (player ready, settings, etc).
 * @example { t: 'room_update', room: RoomState }
 *
 * ### ROOM_READY (client → server)
 * Toggle ready state for match start.
 * @example { t: 'room_ready', ready: boolean }
 *
 * ### ROOM_SET_SETTINGS (client → server)
 * Host updates room settings.
 * @example { t: 'room_set_settings', lives?: number, hp?: number, speed?: number, allowSelfKill?: boolean }
 *
 * ### ROOM_SET_LOADOUT (client → server)
 * Player changes their loadout selection.
 * @example { t: 'room_set_loadout', loadoutId: string }
 *
 * ### ROOM_SET_FORCED_LOADOUT (client → server)
 * Host forces all players to use a specific loadout.
 * @example { t: 'room_set_forced_loadout', forcedLoadoutId: string|null }
 *
 * ### ROOM_ABORT_MATCH (client → server)
 * Host requests to abort the current match.
 * @example { t: 'room_abort_match' }
 *
 * ### ROOM_LEAVE (client → server)
 * Player leaves the current room.
 * @example { t: 'room_leave' }
 *
 * ### ROOM_CLOSED (server → client)
 * Broadcast when a room is closed (host left, etc).
 * @example { t: 'room_closed' }
 *
 * ### MATCH_START (server → client)
 * Broadcast when a match begins.
 * @example { t: 'match_start', roomCode: string, map: MapDef, settings: MatchSettings, score: Score, players: PlayerInfo[], state: GameState, serverTime: number }
 *
 * ### MATCH_END (server → client)
 * Broadcast when a match concludes.
 * @example { t: 'match_end', winner: 'p1'|'p2'|null, reason: string }
 *
 * ### MATCH_SNAPSHOT_REQ (client → server)
 * Request a full state snapshot (for resync after reconnect).
 * @example { t: 'match_snapshot_req' }
 *
 * ### MATCH_SNAPSHOT (server → client)
 * Full authoritative game state snapshot.
 * @example { t: 'match_snapshot', state: GameState, tick: number, serverTime: number, settings: MatchSettings, ... }
 *
 * ### EVENTS (server → client)
 * Lightweight realtime events for immediate feedback (projectile spawns, impacts, etc).
 * @example { t: 'events', events: GameEvent[], serverTime: number }
 *
 * ### INPUT (client → server)
 * Player input for the current tick.
 * @example { t: 'input', seq: number, keys: { w: boolean, a: boolean, s: boolean, d: boolean }, aim: number, shoot: boolean, dash: boolean }
 *
 * ### STATE (server → client)
 * Periodic authoritative state update.
 * @example { t: 'state', state: GameState, tick: number, serverTime: number, events?: GameEvent[], acks?: { [clientId]: number } }
 *
 * ### PING (client → server)
 * App-level ping for RTT/clock sync measurement.
 * @example { t: 'ping', c: number } // c = client timestamp (ms)
 *
 * ### PONG (server → client)
 * Response to PING with server timestamp.
 * @example { t: 'pong', c: number, s: number } // c = echoed client timestamp, s = server timestamp (ms)
 */
export const MSG = {
  WELCOME: 'welcome',
  ERROR: 'error',

  ROOM_CREATE: 'room_create',
  ROOM_CREATED: 'room_created',
  ROOM_JOIN: 'room_join',
  ROOM_JOINED: 'room_joined',
  ROOM_UPDATE: 'room_update',
  ROOM_READY: 'room_ready',
  ROOM_SET_SETTINGS: 'room_set_settings',
  ROOM_SET_LOADOUT: 'room_set_loadout',
  ROOM_SET_FORCED_LOADOUT: 'room_set_forced_loadout',
  ROOM_ABORT_MATCH: 'room_abort_match',
  ROOM_CLOSED: 'room_closed',

  ROOM_LEAVE: 'room_leave',

  MATCH_START: 'match_start',
  MATCH_END: 'match_end',
  MATCH_SNAPSHOT_REQ: 'match_snapshot_req',
  MATCH_SNAPSHOT: 'match_snapshot',

  // Lightweight realtime events channel (projectile spawns, impacts, etc.)
  // Sent in addition to STATE snapshots to reduce perceived latency.
  EVENTS: 'events',

  INPUT: 'input',
  STATE: 'state',
  PING: 'ping',
  PONG: 'pong'
};

/**
 * Safely parse a JSON string.
 * @param {string} str - The JSON string to parse
 * @returns {{ ok: true, value: any } | { ok: false, error: string }}
 */
export function safeJsonParse(str) {
  try {
    return { ok: true, value: JSON.parse(str) };
  } catch (err) {
    return { ok: false, error: String(err) };
  }
}
