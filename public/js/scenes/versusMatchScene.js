import { enter, exit } from './versusMatch/lifecycle.js';
import { ingestSnapshot } from './versusMatch/snapshot.js';
import { handleEvents } from './versusMatch/events.js';
import { update as updateScene } from './versusMatch/update.js';
import { render as renderScene } from './versusMatch/render.js';

// --- Networking / smoothing notes -------------------------------------------------
// Server runs authoritative sim at 60Hz and sends STATE snapshots at ~60Hz.
// If we render snapshot positions directly, motion will look choppy and "laggy".
//
// This scene uses a hybrid approach:
// - Local player: lightweight client-side prediction for immediate input response.
// - Remote tank + projectiles: dead-reckoning (integrate velocity) + smooth correction
//   toward authoritative snapshots.
//
// This keeps visuals smooth while staying server-authoritative.

export class VersusMatchScene {
  constructor({ renderer, ui, audio, input, net, sceneManager }) {
    this.renderer = renderer;
    this.ui = ui;
    this.sfx = audio.sfx;
    this.input = input;
    this.net = net;
    this.sceneManager = sceneManager;

    this.world = null;
    this.camera = { x: 0, y: 0, shake: 0 };

    // Render-state entities (smooth/predicted)
    this.tanksById = new Map();
    this.projsById = new Map();
    this.itemsById = new Map();

    this.particles = [];
    this._unsubs = [];

    // Client-side prediction + reconciliation
    // - We simulate the local player at a fixed 60Hz step (matching the server)
    // - We send one input per simulation step with a monotonically increasing seq
    // - The server echoes back the latest processed seq (acks) so we can rewind & replay
    this._fixedDt = 1 / 60;
    this._accum = 0;
    this.seq = 1;
    this._pendingInputs = []; // [{seq, keys, aim, shoot, dash}]
    this._lastAckSeq = 0;
    this._dashQueued = false;

    // Drop out-of-order STATE snapshots (can happen under packet reordering/jitter).
    this._lastStateTick = 0;

    this.running = false;
    this.matchStart = null;

    // Round intro countdown (3-2-1) + small "GO" stinger.
    this.roundStartT = 0;
    this._countdownLastN = null;
    this._goFlashT = 0;

    // Hit feedback (multiplayer):
    // - getting hit: loud "hurt" + camera shake
    // - scoring a hit: center hit-marker
    this._hitMarkerT = 0;

    // Life-loss banner (briefly shows remaining lives after a kill)
    this._livesBannerT = 0;
    this._livesBannerText = '';
    this._livesBannerCol = '#ffffff';

    // Last local-fire time (used to suppress double FX when the server event arrives)
    this._lastLocalShootFxAt = 0;

    // Predicted projectiles (local-only) so shots feel instant even on high RTT.
    // These are visual only and get "adopted" by authoritative server projectiles
    // once they arrive.
    this._localShotSeq = 1;
    this._predProjMaxAge = 0.90; // seconds before an unmatched predicted projectile is culled

    // Tuning
    this._tankCorrRate = 20;   // position correction rate (per second)
    this._tankAngCorrRate = 18;
    this._projCorrRate = 28;
    this._snapPosThresh = 120; // if error bigger than this, snap instead of smoothing

    // Match UX
    this.pauseOpen = false;
    this._sentNeutralOnPause = false;

    // Convenience ids
    this.p1Id = null;
    this.p2Id = null;
  }

  enter(opts = {}) {
    return enter(this, opts);
  }

  exit() {
    return exit(this);
  }

  _ingestSnapshot(state, isInitial, meta = null) {
    return ingestSnapshot(this, state, isInitial, meta);
  }

  _handleEvents(events, ageSec = 0) {
    return handleEvents(this, events, ageSec);
  }

  update(dt) {
    return updateScene(this, dt);
  }

  render() {
    return renderScene(this);
  }
}
