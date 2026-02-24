import { MSG } from '/shared/netProtocol.js';

export class NetClient {
  constructor() {
    this.ws = null;
    this.clientId = null;

    // Stable identity used to resume the same server-side player slot after
    // transient disconnects. Stored in localStorage.
    this.playerKey = NetClient._getOrCreatePlayerKey();

    // Network quality / clock sync (app-level ping/pong)
    this.rttMs = 0;
    this.jitterMs = 0;
    // serverTime ≈ clientTime + clockOffsetMs
    this.clockOffsetMs = 0;
    this._lastRttMs = null;
    this._pingTimer = null;
    this._lastPongAtMs = 0;

    // Outlier rejection for clock sync: keep recent samples for statistical filtering
    this._rttSamples = [];
    this._rttSampleMax = 16; // Keep last N samples for outlier detection
    // Cached server-provided data/state so scenes can render immediately when switching.
    this.maps = null;
    this.loadouts = null;
    this.room = null;
    this.role = null;

    this.match = null;
    this.lastState = null;
    this.lastTick = 0;
    this.lastServerTime = 0;
    this._lastSnapshotReqAt = 0;
    this._handlers = new Map();

    // Auto-reconnect + auto-rejoin
    this.autoReconnect = true;
    this._manualClose = false;
    this._reconnectAttempts = 0;
    this._reconnectTimer = null;
    this._lastUrl = null;

    // If we were in a room when the socket dropped, try to rejoin automatically.
    this._wantsRoom = false;
    this._stickyRoomCode = null;
    this._stickyLoadoutId = 'classic';

    this._everConnected = false;
  }

  static _getOrCreatePlayerKey() {
    // NOTE: localStorage is shared across tabs; sessionStorage is per-tab.
    // To support playing as two players in two tabs, we use:
    // - a stable per-browser `baseKey` in localStorage
    // - a per-tab `tabKey` in sessionStorage
    const baseStorageKey = 'tank_game_player_base_key_v1';
    const tabStorageKey = 'tank_game_player_tab_key_v1';

    let baseKey = null;
    try {
      baseKey = localStorage.getItem(baseStorageKey);
    } catch {}

    let tabKey = null;
    try {
      tabKey = sessionStorage.getItem(tabStorageKey);
    } catch {}

    if (baseKey && tabKey && typeof baseKey === 'string' && typeof tabKey === 'string') {
      if (baseKey.length >= 16 && tabKey.length >= 8) return `${baseKey}.${tabKey}`;
    }

    let key = null;
    try {
      // Prefer UUID when available (secure context).
      if (globalThis.crypto?.randomUUID) {
        key = globalThis.crypto.randomUUID();
      }
    } catch {}

    if (!key) {
      // Fallback: 128-bit random, base64url encoded.
      const bytes = new Uint8Array(16);
      try {
        globalThis.crypto?.getRandomValues?.(bytes);
      } catch {
        // Last resort (shouldn't happen on modern browsers): mix Math.random.
        for (let i = 0; i < bytes.length; i++) bytes[i] = Math.floor(Math.random() * 256);
      }

      let bin = '';
      for (let i = 0; i < bytes.length; i++) bin += String.fromCharCode(bytes[i]);
      key = btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '');
    }

    const makeShort = () => {
      // 64-bit-ish tab id is fine; keep it short for URLs.
      const bytes = new Uint8Array(8);
      try {
        globalThis.crypto?.getRandomValues?.(bytes);
      } catch {
        for (let i = 0; i < bytes.length; i++) bytes[i] = Math.floor(Math.random() * 256);
      }
      let bin = '';
      for (let i = 0; i < bytes.length; i++) bin += String.fromCharCode(bytes[i]);
      return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '');
    };

    // Split key into base + tab parts.
    baseKey = baseKey || key;
    tabKey = tabKey || makeShort();

    try { localStorage.setItem(baseStorageKey, baseKey); } catch {}
    try { sessionStorage.setItem(tabStorageKey, tabKey); } catch {}

    return `${baseKey}.${tabKey}`;
  }

  nowEpochMs() {
    // High-resolution epoch time for stable latency calculations.
    return (performance.timeOrigin || 0) + performance.now();
  }

  serverNowMs() {
    return this.nowEpochMs() + (this.clockOffsetMs || 0);
  }

  _startPingLoop() {
    if (this._pingTimer) return;
    const pingEveryMs = 1000;
    const sendPing = () => {
      if (!this.ws || this.ws.readyState !== WebSocket.OPEN) return;
      const c = this.nowEpochMs();
      this.send({ t: MSG.PING, c });
    };
    // Fire one immediately so we get RTT/offset quickly.
    sendPing();
    this._pingTimer = setInterval(sendPing, pingEveryMs);
  }

  _stopPingLoop() {
    if (this._pingTimer) {
      clearInterval(this._pingTimer);
      this._pingTimer = null;
    }
  }

  _clearReconnectTimer() {
    if (this._reconnectTimer) {
      clearTimeout(this._reconnectTimer);
      this._reconnectTimer = null;
    }
  }

  _scheduleReconnect() {
    if (!this.autoReconnect) return;
    if (this._manualClose) return;
    if (this._reconnectTimer) return;
    if (!this._lastUrl) return;

    const attempt = this._reconnectAttempts++;
    // Fast first retry, then exponential backoff with a modest cap.
    const base = 120; // ms
    const cap = 2500; // ms
    const delay = Math.min(cap, base * Math.pow(2, attempt)) + Math.random() * 60;

    this._emit('reconnect_attempt', { attempt: attempt + 1, delayMs: delay });
    this._reconnectTimer = setTimeout(() => {
      this._reconnectTimer = null;
      // Fire and forget; scenes that care can listen to 'open'/'welcome'.
      this.connect().catch(() => {
        // If it fails, schedule again.
        this._scheduleReconnect();
      });
    }, delay);
  }

  close() {
    // Manual close: stop auto-reconnect.
    this._manualClose = true;
    this._clearReconnectTimer();
    this._stopPingLoop();
    try { this.ws?.close(); } catch {}
  }

  _resolveWsUrl() {
    // By default, connect back to the same origin that served the page.
    // Optional override: ?server=<origin> (e.g. https://game.example.com or ws://1.2.3.4:3000)
    let origin = null;
    try {
      const params = new URLSearchParams(location.search);
      origin = params.get('server') || window.TANK_GAME_SERVER_ORIGIN || window.RR_SERVER_ORIGIN || null;
    } catch {
      origin = null;
    }

    origin = origin || location.origin;
    origin = String(origin).trim();

    // If user passed a bare host (example.com:3000), add a scheme.
    if (!/^([a-z]+):\/\//i.test(origin)) {
      const isHttps = location.protocol === 'https:';
      origin = `${isHttps ? 'https' : 'http'}://${origin}`;
    }

    // Turn http(s) into ws(s) unless origin is already ws(s)
    if (origin.startsWith('ws://') || origin.startsWith('wss://')) {
      return `${origin.replace(/\/$/, '')}/ws`;
    }
    if (origin.startsWith('https://')) {
      return `wss://${origin.slice('https://'.length).replace(/\/$/, '')}/ws`;
    }
    if (origin.startsWith('http://')) {
      return `ws://${origin.slice('http://'.length).replace(/\/$/, '')}/ws`;
    }

    // Fallback
    const proto = location.protocol === 'https:' ? 'wss' : 'ws';
    return `${proto}://${location.host}/ws`;
  }

  on(type, fn) {
    if (!this._handlers.has(type)) this._handlers.set(type, new Set());
    this._handlers.get(type).add(fn);
    return () => this._handlers.get(type)?.delete(fn);
  }

  _emit(type, data) {
    const hs = this._handlers.get(type);
    if (!hs) return;
    for (const fn of hs) {
      try {
        fn(data);
      } catch (err) {
        console.error('[NetClient] event handler error for', type, err);
      }
    }
  }

  connect() {
    // Any explicit connect call re-enables auto-reconnect.
    this._manualClose = false;
    this._clearReconnectTimer();

    if (this.ws && (this.ws.readyState === WebSocket.OPEN || this.ws.readyState === WebSocket.CONNECTING)) {
      return Promise.resolve();
    }

    const url = (() => {
      const raw = this._resolveWsUrl();
      try {
        const u = new URL(raw);
        if (this.playerKey) u.searchParams.set('k', this.playerKey);
        return u.toString();
      } catch {
        // Worst-case fallback (shouldn't happen; raw is an absolute ws/wss URL).
        const sep = raw.includes('?') ? '&' : '?';
        return this.playerKey ? `${raw}${sep}k=${encodeURIComponent(this.playerKey)}` : raw;
      }
    })();
    this._lastUrl = url;
    this.ws = new WebSocket(url);
    const localWs = this.ws;

    return new Promise((resolve, reject) => {
      const onOpen = () => {
        if (this.ws !== localWs) return;
        this._emit('open');
        // Note: Auto-rejoin moved to WELCOME handler to ensure we have a valid clientId first.
      };
      const onError = (e) => {
        if (this.ws !== localWs) return;
        this._emit('error', e);
      };
      const onClose = () => {
        if (this.ws !== localWs) return;
        this._stopPingLoop();

        // Reset latency metrics so UI doesn't display stale values while disconnected.
        this.rttMs = 0;
        this.jitterMs = 0;
        this._lastRttMs = null;
        this.clockOffsetMs = 0;
        this._lastPongAtMs = 0;
        this._rttSamples = []; // Clear sample buffer for fresh start on reconnect

        // Clear per-connection identity. We'll get a new one on WELCOME.
        this.clientId = null;
        this.ws = null;
        this._emit('close');
        this._scheduleReconnect();
      };

      this.ws.addEventListener('open', onOpen);
      this.ws.addEventListener('error', onError);
      this.ws.addEventListener('close', onClose);

      this.ws.addEventListener('message', (ev) => {
        if (this.ws !== localWs) return;
        let msg = null;
        try { msg = JSON.parse(ev.data); } catch { return; }
        if (!msg || typeof msg !== 'object') return;

        // App-level latency sampling (browser can't read ws ping frames).
        if (msg.t === MSG.PONG) {
          const now = this.nowEpochMs();
          const t0 = Number(msg.c);
          const ts = Number(msg.s);
          if (Number.isFinite(t0) && Number.isFinite(ts)) {
            const rtt = Math.max(0, now - t0);

            // Outlier rejection: only update estimates if sample is not anomalous.
            // This prevents GC pauses or network spikes from skewing our clock sync.
            let isOutlier = false;
            if (this._rttSamples.length >= 4) {
              // Calculate mean and standard deviation of recent samples
              const sum = this._rttSamples.reduce((a, b) => a + b, 0);
              const mean = sum / this._rttSamples.length;
              const sqDiffs = this._rttSamples.map(s => (s - mean) ** 2);
              const variance = sqDiffs.reduce((a, b) => a + b, 0) / this._rttSamples.length;
              const stdDev = Math.sqrt(variance);

              // Reject samples > 2σ from mean (unless stdDev is very small)
              const threshold = Math.max(stdDev * 2, 50); // min 50ms threshold
              if (Math.abs(rtt - mean) > threshold) {
                isOutlier = true;
              }
            }

            // Always add to sample buffer (even outliers, for adaptive baseline)
            this._rttSamples.push(rtt);
            if (this._rttSamples.length > this._rttSampleMax) {
              this._rttSamples.shift();
            }

            // Only update EWMA estimates (and jitter) if not an outlier.
            // This keeps rejected samples from inflating smoothing thresholds.
            if (!isOutlier) {
              // RFC3550-ish jitter estimator (accepted samples only).
              if (this._lastRttMs != null) {
                const d = Math.abs(rtt - this._lastRttMs);
                this.jitterMs = this.jitterMs + (d - this.jitterMs) / 16;
              }
              this._lastRttMs = rtt;

              this.rttMs = (this.rttMs > 0) ? (this.rttMs * 0.90 + rtt * 0.10) : rtt;

              // Offset estimation: serverTimeAtClientReceive ≈ ts + rtt/2
              const off = (ts + rtt * 0.5) - now;
              this.clockOffsetMs = (this.clockOffsetMs ? (this.clockOffsetMs * 0.95 + off * 0.05) : off);
            }

            this._lastPongAtMs = now;
          }
          this._emit(MSG.PONG, msg);
          return;
        }

        if (msg.t === MSG.WELCOME) {
          this.clientId = msg.clientId;
          const isReconnect = this._everConnected;
          this._everConnected = true;
          this._reconnectAttempts = 0;
          if (msg.vs) {
            this.maps = Array.isArray(msg.vs.maps) ? msg.vs.maps : null;
            this.loadouts = Array.isArray(msg.vs.loadouts) ? msg.vs.loadouts : null;
          }

          // CRITICAL: On reconnect, we have a NEW clientId. All cached state from
          // the old connection is now invalid and dangerous to use.
          if (isReconnect) {
            // Clear stale match state - the old match had our OLD clientId.
            // Keeping it would cause desync (e.g. both players think they're red).
            this.match = null;
            this.lastState = null;
            this.lastTick = 0;
            this.lastServerTime = 0;

            // Clear stale room/role - we need fresh assignment from server.
            this.room = null;
            this.role = null;
          }

          // Start app-level ping loop once connected.
          this._startPingLoop();

          this._emit(MSG.WELCOME, msg);
          if (isReconnect) this._emit('reconnected', msg);

          // Auto-rejoin room after reconnect (now that we have a valid clientId).
          // NOTE: We cleared stale state above, so scenes will need to wait for
          // fresh ROOM_JOINED/ROOM_UPDATE to know the actual state.
          const resumedRoom = msg.resume && msg.resume.roomCode ? String(msg.resume.roomCode) : null;
          if (isReconnect && resumedRoom) {
            // Server-side session resumption: the server kept our seat.
            this._wantsRoom = true;
            this._stickyRoomCode = resumedRoom;
          } else if (isReconnect && this._wantsRoom && this._stickyRoomCode) {
            // Fallback when resume data is missing.
            this.joinRoom({ code: this._stickyRoomCode, loadoutId: this._stickyLoadoutId });
          }

          resolve();
          return;
        }

        // Handle errors - especially important after reconnect attempts.
        if (msg.t === MSG.ERROR) {
          // If we got certain room errors after trying to auto-rejoin, clear sticky state.
          // This prevents repeatedly trying to rejoin a deleted/full/busy room.
          const errMsg = String(msg.message || '').toLowerCase();
          if (errMsg.includes('room not found') ||
              errMsg.includes('room is full') ||
              errMsg.includes('match in progress')) {
            this._wantsRoom = false;
            this._stickyRoomCode = null;
            this.room = null;
            this.role = null;
            this.match = null;
          }
        }

        // Cache stateful messages so a scene that mounts later can still render
        // correct room state without relying on having been subscribed at the
        // exact moment the message arrived.
        if (msg.t === MSG.ROOM_CREATED || msg.t === MSG.ROOM_JOINED || msg.t === MSG.ROOM_UPDATE) {
          if (msg.room) {
            this.room = msg.room;
            if (msg.room.code) this._stickyRoomCode = msg.room.code;
            this._wantsRoom = true;

            // Best effort: keep the currently selected loadout sticky.
            if (this.clientId && Array.isArray(msg.room.players)) {
              const me = msg.room.players.find(p => p.id === this.clientId);
              if (me && me.loadoutId) this._stickyLoadoutId = me.loadoutId;
            }
          }
          if (msg.youAre) this.role = msg.youAre;
        }
        if (msg.t === MSG.ROOM_CLOSED) {
          this.room = null;
          this.role = null;
          this.match = null;
          this._wantsRoom = false;
          this._stickyRoomCode = null;
        }
        if (msg.t === MSG.MATCH_START) {
          // Validate that our clientId is actually in this match.
          // This prevents using stale match data from a previous connection.
          const players = Array.isArray(msg.players) ? msg.players : [];
          const meInMatch = players.some(p => p.id === this.clientId);
          if (meInMatch) {
            this.match = msg;
            this.lastState = msg.state || null;
            this.lastTick = 0;
            if (typeof msg.serverTime === 'number') this.lastServerTime = msg.serverTime;
          } else {
            // We received a MATCH_START but we're not in it - this is invalid state.
            console.warn('[NetClient] MATCH_START received but our clientId not in players, ignoring');
            this.match = null;
            this.lastState = null;
          }
        }
        if (msg.t === MSG.MATCH_SNAPSHOT) {
          // Full authoritative snapshot (used for resync / late-join / missed MATCH_START).
          // Validate that our clientId is actually in this match.
          const players = Array.isArray(msg.players) ? msg.players : [];
          const meInMatch = players.some(p => p.id === this.clientId);
          if (meInMatch) {
            this.match = msg;
            this.lastState = msg.state || null;
            if (typeof msg.tick === 'number') this.lastTick = msg.tick;
            if (typeof msg.serverTime === 'number') this.lastServerTime = msg.serverTime;
          } else {
            console.warn('[NetClient] MATCH_SNAPSHOT received but our clientId not in players, ignoring');
            this.match = null;
            this.lastState = null;
          }
        }
        if (msg.t === MSG.MATCH_END) {
          this.match = null;
          this.lastState = null;
          this.lastTick = 0;
        }
        if (msg.t === MSG.STATE) {
          if (msg.state) this.lastState = msg.state;
          if (typeof msg.tick === 'number') this.lastTick = msg.tick;
          if (typeof msg.serverTime === 'number') this.lastServerTime = msg.serverTime;
        }

        this._emit(msg.t, msg);
      });

      // If we never get WELCOME, this promise won't resolve. That's OK: caller can also rely on events.
      setTimeout(() => {
        if (!this.clientId) {
          // still allow continuing; this is just a soft timeout
        }
      }, 1500);

      // If websocket fails immediately
      setTimeout(() => {
        if (this.ws && this.ws.readyState === WebSocket.CLOSED && !this.clientId) {
          reject(new Error('WebSocket closed'));
        }
      }, 2500);
    });
  }

  send(obj) {
    if (!this.ws || this.ws.readyState !== WebSocket.OPEN) return;
    try { this.ws.send(JSON.stringify(obj)); } catch {}
  }

  createRoom({ mapId, loadoutId, settings = null }) {
    this._wantsRoom = true;
    if (loadoutId) this._stickyLoadoutId = loadoutId;
    const payload = { t: MSG.ROOM_CREATE, mapId, loadoutId };
    if (settings) Object.assign(payload, settings);
    this.send(payload);
  }

  joinRoom({ code, loadoutId }) {
    this._wantsRoom = true;
    if (code) this._stickyRoomCode = String(code).trim().toUpperCase();
    if (loadoutId) this._stickyLoadoutId = loadoutId;
    this.send({ t: MSG.ROOM_JOIN, code, loadoutId });
  }

  setLoadout(loadoutId) {
    if (loadoutId) this._stickyLoadoutId = loadoutId;
    this.send({ t: MSG.ROOM_SET_LOADOUT, loadoutId });
  }

  setForcedLoadout(forcedLoadoutId) {
    // When host forces a loadout, keep the local selection sticky so reconnects
    // rejoin with the same config.
    if (forcedLoadoutId) this._stickyLoadoutId = forcedLoadoutId;
    this.send({ t: MSG.ROOM_SET_FORCED_LOADOUT, forcedLoadoutId });
  }

  setRoomSettings(settings) {
    this.send({ t: MSG.ROOM_SET_SETTINGS, ...settings });
  }

  abortMatch() {
    this.send({ t: MSG.ROOM_ABORT_MATCH });
  }

  setReady(ready) {
    this.send({ t: MSG.ROOM_READY, ready: !!ready });
  }

  leaveRoom() {
    this._wantsRoom = false;
    this._stickyRoomCode = null;
    this.send({ t: MSG.ROOM_LEAVE });
  }

  requestMatchSnapshot() {
    const now = Date.now();
    if (now - (this._lastSnapshotReqAt || 0) < 750) return;
    this._lastSnapshotReqAt = now;
    this.send({ t: MSG.MATCH_SNAPSHOT_REQ });
  }

  sendInput(input) {
    this.send({ t: MSG.INPUT, ...input });
  }
}
