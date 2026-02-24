import { polyfillRoundRect } from './core/polyfills.js';
import { nowMs } from './core/time.js';
import { createCanvas } from './core/canvas.js';
import { createUI } from './core/ui.js';
import { AudioManager } from './core/audio.js';
import { InputManager } from './core/input.js';
import { SettingsStore } from './core/storage.js';
import { SceneManager } from './core/sceneManager.js';

import { Renderer } from './render/renderer.js';

import { VersusLobbyScene } from './scenes/versusLobbyScene.js';
import { VersusMatchScene } from './scenes/versusMatchScene.js';

import { NetClient } from './versus/netClient.js';

polyfillRoundRect();

const { canvas, ctx, resize } = createCanvas();
const ui = createUI();
const audio = new AudioManager();
const settingsStore = new SettingsStore();
const net = new NetClient();

// Apply persisted audio settings immediately (before user gesture resumes AudioContext).
audio.setSfxVolumePct?.(settingsStore.data.sfxVolumePct);

const input = new InputManager(canvas, {
  onUserGesture: () => {
    audio.ensure();
  },
});

const renderer = new Renderer(canvas, ctx);

const sceneManager = new SceneManager();
sceneManager
  .add('versusLobby', new VersusLobbyScene({ ui, audio, settingsStore, net, sceneManager }))
  .add('versusMatch', new VersusMatchScene({ renderer, ui, audio, input, net, sceneManager }));

// Default to Versus on load. If a ?join=CODE is present, auto-join that room.
let _autoJoin = null;
try {
  const params = new URLSearchParams(location.search);
  const joinCode = params.get('join');
  if (joinCode) _autoJoin = joinCode;
} catch {}

sceneManager.go('versusLobby', _autoJoin ? { autoJoinCode: _autoJoin } : undefined);

// -----------------------------------------------------------------------------
// Hardening: prevent a single exception from permanently freezing the game loop.
// If something goes wrong, show a toast and try to recover back to the Versus
// lobby (never silently fail).
// -----------------------------------------------------------------------------

let _lastLoopErrAt = 0;
let _loopErrBurst = 0;

function onLoopError(err) {
  const now = performance.now();
  if (now - _lastLoopErrAt < 1200) _loopErrBurst++;
  else _loopErrBurst = 1;
  _lastLoopErrAt = now;

  console.error('[loop error]', err);

  const msg = (err && typeof err.message === 'string') ? err.message : String(err || 'Unknown error');
  ui.toast(`Error: ${msg}`, 2.6);

  // If we crash inside the match scene, prefer returning to the lobby so the
  // player can recover/rejoin rather than getting stuck.
  if (sceneManager.currentName === 'versusMatch') {
    try { sceneManager.go('versusLobby'); } catch {}
  }

  // If errors keep happening, drop to lobby anyway.
  if (_loopErrBurst >= 3) {
    try { sceneManager.go('versusLobby'); } catch {}
  }
}

window.addEventListener('error', (e) => {
  onLoopError(e?.error || e?.message || e);
});

window.addEventListener('unhandledrejection', (e) => {
  onLoopError(e?.reason || e);
});

// Warn before leaving during active gameplay
window.addEventListener('beforeunload', (e) => {
  const scene = sceneManager.currentName;
  if (scene === 'versusMatch') {
    e.preventDefault();
    e.returnValue = '';
    return '';
  }
});

// Main loop (fixed update, variable render)
const FIXED = 1 / 120;
let last = nowMs();
let acc = 0;

function frame() {
  const t = nowMs();
  let dt = (t - last) / 1000;
  last = t;
  dt = Math.min(0.1, Math.max(0, dt));

  acc += dt;
  while (acc >= FIXED) {
    try {
      sceneManager.update(FIXED);
      ui.update(FIXED);
    } catch (err) {
      onLoopError(err);
    } finally {
      // Ensure "pressed" inputs don't persist through multiple fixed steps when a scene doesn't consume them.
      input.endFixedUpdate();
    }
    acc -= FIXED;
  }

  try {
    sceneManager.render();
  } catch (err) {
    onLoopError(err);
  }
  requestAnimationFrame(frame);
}

requestAnimationFrame(frame);

// Expose a tiny debug handle (optional)
window.TANK_GAME_APP = { sceneManager, ui, audio, input, settingsStore, net, resize };
// Convenience alias for tooling.
window.RR_APP = window.TANK_GAME_APP;
