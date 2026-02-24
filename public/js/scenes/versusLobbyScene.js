import { MSG } from '/shared/netProtocol.js';
import { renderLobbyHome, renderRoom } from './versusLobbyView.js';
import { wireFullscreenButton } from '../core/fullscreen.js';

export class VersusLobbyScene {
  constructor({ ui, audio, net, sceneManager }) {
    this.ui = ui;
    this.sfx = audio.sfx;
    this.net = net;
    this.sceneManager = sceneManager;

    this.room = null;
    this.you = null;

    this._unsubs = [];

    this._pendingAutoJoinCode = null;
    this._autoReady = false;

    this._autoStartUiTimer = null;
    this._reconnectUiTimer = null;
  }

  async enter(params = {}) {
    // Versus lobby benefits from extra horizontal room (loadout cards + settings).
    this.ui.setPanelWide(true);

    this.room = null;
    this.you = null;

    this._stopAutoStartUiTimer();
    this._stopReconnectUiTimer();

    // Optional: auto-join flow (e.g. /?join=ABCD)
    this._pendingAutoJoinCode = (params.autoJoinCode || null);
    this._autoReady = !!params.autoReady;

    this.ui.showPanel(`
      <div class="vs-home-shell">
        <section class="vs-home-hero">
          <div class="vs-home-hero-main">
            <h1 class="vs-home-title">Tank Game</h1>
            <p class="vs-home-subtitle">Versus mode for fast 1v1 ricochet battles.</p>
          </div>
          <div class="vs-home-hero-actions">
            <button id="btnVsFullscreen">Fullscreen</button>
          </div>
        </section>

        <div class="card vs-home-card">
          <div class="card-title">Preparing online lobby</div>
          <div class="card-sub">Syncing with server and checking room state…</div>
        </div>
      </div>
    `);

    wireFullscreenButton(document.getElementById('btnVsFullscreen'), { ui: this.ui, sfx: this.sfx });

    try {
      await this.net.connect();
    } catch {
      // We'll still show UI; errors will appear via events.
    }

    this._bindNetHandlers();

    // If we're already in a room (e.g. returning from a match), render it
    // immediately using cached state from NetClient.
    if (this.net.room) {
      this.room = this.net.room;
      this.you = { clientId: this.net.clientId, role: this.net.role };
      this.renderRoom();
      this._maybeAutoReady();
    } else {
      this.renderLobbyHome();
    }

    if (this._pendingAutoJoinCode) {
      // Try a best-effort auto-join. Loadout defaults to classic.
      const code = String(this._pendingAutoJoinCode).trim().toUpperCase();
      this._pendingAutoJoinCode = null;
      if (code.length >= 3) {
        this.ui.toast(`Joining room ${code}...`, 1.2);
        this.net.joinRoom({ code, loadoutId: 'classic' });
      }
    }
  }

  exit() {
    for (const u of this._unsubs) try { u(); } catch {}
    this._unsubs.length = 0;

    this._stopAutoStartUiTimer();
    this._stopReconnectUiTimer();

    this.ui.setPanelWide(false);
  }

  _stopAutoStartUiTimer() {
    if (this._autoStartUiTimer) {
      clearInterval(this._autoStartUiTimer);
      this._autoStartUiTimer = null;
    }
  }

  _stopReconnectUiTimer() {
    if (this._reconnectUiTimer) {
      clearInterval(this._reconnectUiTimer);
      this._reconnectUiTimer = null;
    }
  }

  _bindNetHandlers() {
    // Avoid double-binding.
    for (const u of this._unsubs) try { u(); } catch {}
    this._unsubs.length = 0;

    // Handle reconnection - clear stale UI state and show lobby home.
    this._unsubs.push(this.net.on('reconnected', () => {
      // After reconnect, netClient already cleared stale state.
      // If we were in a room, we'll get ROOM_JOINED from auto-rejoin.
      // If that fails, we'll get ERROR which clears state.
      // For now, show a transitional state.
      this.room = this.net.room || null;
      this.you = this.net.room
        ? { clientId: this.net.clientId, role: this.net.role }
        : null;

      if (this.room) {
        this.renderRoom();
      } else {
        this.renderLobbyHome();
      }
      this.ui.toast('Reconnected', 1.2);
    }));

    this._unsubs.push(this.net.on(MSG.ERROR, (msg) => {
      this.ui.toast(msg.message || 'Network error', 2.0);
      // If room-related error, update UI to show we're not in a room.
      const errMsg = String(msg.message || '').toLowerCase();
      if (errMsg.includes('room not found') ||
          errMsg.includes('room is full') ||
          errMsg.includes('match in progress')) {
        this.room = null;
        this.you = null;
        this.renderLobbyHome();
      }
    }));

    this._unsubs.push(this.net.on(MSG.ROOM_CREATED, (msg) => {
      this.room = msg.room;
      this.you = { clientId: this.net.clientId, role: msg.youAre || null };
      this.renderRoom();
      this._maybeAutoReady();
    }));

    this._unsubs.push(this.net.on(MSG.ROOM_JOINED, (msg) => {
      this.room = msg.room;
      this.you = { clientId: this.net.clientId, role: msg.youAre || null };
      this.renderRoom();
      this._maybeAutoReady();
    }));

    this._unsubs.push(this.net.on(MSG.ROOM_UPDATE, (msg) => {
      this.room = msg.room;
      this.renderRoom();
      this._maybeAutoReady();
    }));

    this._unsubs.push(this.net.on(MSG.ROOM_CLOSED, () => {
      this.room = null;
      this.ui.toast('Room closed', 1.6);
      this.renderLobbyHome();
    }));

    this._unsubs.push(this.net.on(MSG.MATCH_START, (msg) => {
      // Transition to match scene.
      this.sceneManager.go('versusMatch', { matchStart: msg });
    }));

    this._unsubs.push(this.net.on(MSG.MATCH_SNAPSHOT, (msg) => {
      // Full snapshot (resync / late-join / missed MATCH_START)
      this.sceneManager.go('versusMatch', { matchStart: msg, resume: true });
    }));
  }

  _maybeAutoReady() {
    // Used by the match-end "Rematch" button: go back to lobby and ready up
    // without risking missing MATCH_START due to scene subscription timing.
    if (!this._autoReady) return;
    if (!this.room) return;

    const youId = this.net.clientId;
    const players = Array.isArray(this.room.players) ? this.room.players : [];
    const me = players.find(p => p.id === youId);
    if (!me) return;

    // Don't spam ready if the match is already running.
    if (this.room.inMatch) {
      this._autoReady = false;
      return;
    }

    if (me.ready) {
      this._autoReady = false;
      return;
    }

    this._autoReady = false;
    setTimeout(() => {
      this.net.setReady(true);
    }, 0);
  }

  renderLobbyHome() {
    return renderLobbyHome(this);
  }

  renderRoom() {
    return renderRoom(this);
  }

  _wireAutoStartCountdown(autoStartAt) {
    this._stopAutoStartUiTimer();
    if (!autoStartAt) return;

    const el = document.getElementById('vsAutoStartSecs');
    if (!el) return;

    const readAt = () => {
      const v = Number(el.dataset.autostart);
      return Number.isFinite(v) ? v : autoStartAt;
    };

    const update = () => {
      const at = readAt();
      const now = (this.net && typeof this.net.serverNowMs === 'function') ? this.net.serverNowMs() : Date.now();
      let s = Math.ceil((at - now) / 1000);
      if (s < 0) s = 0;
      el.textContent = String(s);

      // Once we hit zero, stop spamming the DOM. The next thing that should
      // happen is a MATCH_START event.
      if (s === 0) this._stopAutoStartUiTimer();
    };

    update();
    this._autoStartUiTimer = setInterval(update, 250);
  }

  _wireReconnectCountdowns() {
    this._stopReconnectUiTimer();

    const els = [...document.querySelectorAll('[data-reconnect-until]')];
    if (!els.length) return;

    const update = () => {
      const now = (this.net && typeof this.net.serverNowMs === 'function') ? this.net.serverNowMs() : Date.now();
      let anyActive = false;
      for (const el of els) {
        const at = Number(el.dataset.reconnectUntil);
        if (!Number.isFinite(at) || at <= 0) continue;
        let s = Math.ceil((at - now) / 1000);
        if (s < 0) s = 0;
        el.textContent = String(s);
        if (s > 0) anyActive = true;
      }

      // Stop ticking once everything hit 0; server should shortly remove/refresh.
      if (!anyActive) this._stopReconnectUiTimer();
    };

    update();
    this._reconnectUiTimer = setInterval(update, 250);
  }

  _inviteLinkFor(code) {
    const url = new URL(location.href);
    url.searchParams.set('join', code);
    // Keep URL clean-ish (don’t carry menu substate)
    return url.toString();
  }

  update(_dt) {}
  render() {}
}
