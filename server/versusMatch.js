import { MSG } from '../shared/netProtocol.js';
import { MATCH_SETTINGS } from '../shared/constants.js';
import { VersusSim } from './versusSim.js';
import { send as sendRaw, createPrecisionTicker } from './utils.js';

// Wrapper that enables backpressure checking for match broadcasts.
function send(ws, obj) {
  sendRaw(ws, obj, { checkBackpressure: true });
}

export class VersusMatch {
  constructor({ room, map, players, settings }) {
    this.room = room;
    this.map = map;
    this.players = players;

    this.settings = settings || {};

    this.sim = new VersusSim({ map, players, settings: this.settings });

    this.inputs = new Map(); // clientId -> { keys, aim, shoot, dashQueued }
    for (const p of players) {
      this.inputs.set(p.id, {
        w: false, a: false, s: false, d: false,
        aim: 0,
        shoot: false,
        dashQueued: false,
        seq: 0,
      });
    }

    this.running = false;
    this.tickN = 0;
    this._ticker = null;
    this._lastBroadcast = 0;
  }

  broadcast(obj) {
    for (const p of this.players) send(p.ws, obj);
  }


  sendSnapshotTo(client, reason = 'requested') {
    if (!client || !client.ws || client.ws.readyState !== 1) return;

    const acks = {};
    for (const p of this.players) {
      acks[p.id] = this.inputs.get(p.id)?.seq || 0;
    }

    send(client.ws, {
      t: MSG.MATCH_SNAPSHOT,
      reason,
      roomCode: this.room.code,
      map: { id: this.map.id, name: this.map.name, theme: this.map.theme || null, grid: this.map.grid },
      settings: this.settings,
      players: this.players.map(p => ({ id: p.id, role: p.role, loadoutId: p.loadoutId })),
      score: this.room.score,
      tick: this.tickN,
      serverTime: Date.now(),
      acks,
      state: this.sim.snapshot(),
    });
  }

  start() {
    if (this.running) return;
    this.running = true;

    // Reset room readiness so players can rematch by re-readying later.
    for (const p of this.players) this.room.ready.set(p.id, false);

    const init = this.sim.getInitialSnapshot();

    this.broadcast({
      t: MSG.MATCH_START,
      roomCode: this.room.code,
      map: { id: this.map.id, name: this.map.name, theme: this.map.theme || null, grid: this.map.grid },
      settings: {
        allowSelfKill: !!this.settings.allowSelfKill,
        // Defaults are centralized in MATCH_SETTINGS for client/server parity.
        lives: this.settings.lives ?? MATCH_SETTINGS.lives.def,
        hp: this.settings.hp ?? MATCH_SETTINGS.hp.def,
        speed: this.settings.speed ?? MATCH_SETTINGS.speed.def,
      },
      score: this.room.score,

      players: this.players.map(p => ({
        id: p.id,
        role: p.role,
        loadoutId: p.loadoutId,
      })),
      // Timestamp used by the client to estimate snapshot age for smoother
      // interpolation/extrapolation under jitter.
      serverTime: Date.now(),
      state: init,
    });

    const TICK_HZ = 60;
    const DT = 1 / TICK_HZ;

    // Use precision ticker to avoid drift accumulation over extended matches.
    // Unlike setInterval, this compensates for timing skew to maintain
    // consistent average tick rate.
    this._ticker = createPrecisionTicker(() => {
      try {
        this.step(DT);
      } catch (err) {
        console.error('[VersusMatch] step error', err);
        this.stop('server_error');
      }
    }, 1000 / TICK_HZ);
  }

  stop(reason) {
    if (!this.running) return;
    this.running = false;

    if (this._ticker) {
      this._ticker.stop();
      this._ticker = null;
    }

    this.broadcast({ t: MSG.MATCH_END, reason });
  }

  onInput(client, msg) {
    const st = this.inputs.get(client.id);
    if (!st) return;

    if (typeof msg.seq === 'number') st.seq = msg.seq;

    const keys = msg.keys || {};
    st.w = !!keys.w;
    st.a = !!keys.a;
    st.s = !!keys.s;
    st.d = !!keys.d;

    if (typeof msg.aim === 'number') st.aim = msg.aim;
    st.shoot = !!msg.shoot;

    // dash is edge-triggered; queue it until consumed by sim
    if (msg.dash) st.dashQueued = true;
  }

  step(dt) {
    if (!this.running) return;

    this.tickN++;

    const inps = {};
    for (const p of this.players) {
      const st = this.inputs.get(p.id);
      if (!st) continue;
      inps[p.id] = {
        w: st.w, a: st.a, s: st.s, d: st.d,
        aim: st.aim,
        shoot: st.shoot,
        dash: !!st.dashQueued,
        seq: st.seq,
      };
      st.dashQueued = false;
    }

    const outcome = this.sim.step(dt, inps);

    // Realtime event stream (projectile spawns, impacts, pickups, etc.)
    // This lands faster than waiting for the next STATE snapshot and helps
    // hide snapshot cadence latency.
    const evs = this.sim.consumeEvents?.() || [];
    if (evs.length > 0) {
      this.broadcast({ t: MSG.EVENTS, tick: this.tickN, serverTime: Date.now(), events: evs });
    }


    // Broadcast authoritative STATE snapshots at ~30 Hz (every 2 sim ticks).
    // We keep the separate EVENTS channel for ultra-low-latency moments like
    // projectile spawns/impacts and pickups.
    if ((this.tickN % 2) === 0) {
      const snap = this.sim.snapshot();
      const acks = {};
      for (const p of this.players) {
        const st = this.inputs.get(p.id);
        if (st) acks[p.id] = st.seq || 0;
      }
      this.broadcast({ t: MSG.STATE, tick: this.tickN, serverTime: Date.now(), acks, state: snap });
    }

    if (outcome && outcome.done) {
      const finalSnap = this.sim.snapshot();
      const acks = {};
      for (const p of this.players) {
        const st = this.inputs.get(p.id);
        if (st) acks[p.id] = st.seq || 0;
      }
      this.broadcast({ t: MSG.STATE, tick: this.tickN, serverTime: Date.now(), acks, state: finalSnap });
      // Update room meta for rematches
      this.room.recordResult({ winnerId: outcome.winnerId || null });
      this.room.rotateMapIfNeeded();

      this.broadcast({
        t: MSG.MATCH_END,
        reason: outcome.reason,
        winnerId: outcome.winnerId || null,
        score: this.room.score,
        nextMapId: this.room.settings.mapId,
      });

      this.running = false;
      if (this._ticker) {
        this._ticker.stop();
        this._ticker = null;
      }

      // Keep room open for rematch.
      this.room.match = null;
      this.room.onMatchEnded();
      this.room.broadcast({ t: MSG.ROOM_UPDATE, room: this.room.summary });
    }
  }
}
