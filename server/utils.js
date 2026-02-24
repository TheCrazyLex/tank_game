// server/utils.js
//
// Shared server utilities used across room management and match handling.

import { MSG } from '../shared/netProtocol.js';

/**
 * High-precision tick loop that compensates for drift.
 *
 * Unlike setInterval, this tracks expected vs actual tick time and adjusts
 * the next timeout to maintain consistent average tick rate over time.
 *
 * @param {Function} callback - Function to call each tick
 * @param {number} intervalMs - Target interval in milliseconds
 * @returns {{ stop: () => void }} Control object with stop method
 */
export function createPrecisionTicker(callback, intervalMs) {
  let running = true;
  let expectedTime = performance.now() + intervalMs;
  let timeoutId = null;
  // Limit catch-up rate after a stall: repaying drift with 1ms timeouts can
  // burst CPU and fast-forward simulations. Cap to ~2x the target tick rate.
  const minDelayMs = Math.max(1, intervalMs * 0.5);

  const tick = () => {
    if (!running) return;

    try {
      callback();
    } catch (err) {
      console.error('[PrecisionTicker] callback error:', err);
    }

    if (!running) return;

    // Sample time *after* the callback so drift includes callback duration.
    const now = performance.now();

    // Calculate drift and compensate
    const drift = now - expectedTime;
    expectedTime += intervalMs;

    // If we've drifted too far (> 1 second), reset to avoid spiral-of-death
    if (drift > 1000) {
      expectedTime = now + intervalMs;
    }

    // Schedule next tick, compensating for drift but capping catch-up.
    const nextDelay = Math.max(minDelayMs, expectedTime - now);
    timeoutId = setTimeout(tick, nextDelay);
  };

  // Start the loop
  timeoutId = setTimeout(tick, intervalMs);

  return {
    stop() {
      running = false;
      if (timeoutId !== null) {
        clearTimeout(timeoutId);
        timeoutId = null;
      }
    }
  };
}

/**
 * Safely send a JSON message to a WebSocket client.
 * Includes optional backpressure protection for high-frequency messages.
 *
 * @param {WebSocket} ws - The WebSocket connection
 * @param {object} obj - The message object to send
 * @param {object} [opts] - Options
 * @param {boolean} [opts.checkBackpressure=false] - Skip STATE messages if buffer is bloated
 */
export function send(ws, obj, opts = {}) {
  // ws (from the `ws` package) uses numeric readyState.
  // Avoid relying on instance constants across versions.
  if (!ws || ws.readyState !== 1) return;

  // Avoid runaway TCP buffer bloat: if a client can't keep up (mobile tab in
  // the background, flaky connection, etc.) we skip non-critical STATE frames
  // rather than queueing seconds of stale snapshots.
  if (opts.checkBackpressure) {
    try {
      if (obj?.t === MSG.STATE && typeof ws.bufferedAmount === 'number' && ws.bufferedAmount > 512 * 1024) {
        return;
      }
    } catch {}
  }

  try {
    ws.send(JSON.stringify(obj));
  } catch (err) {
    console.error('[send] WebSocket send failed:', err.message);
  }
}

/**
 * Coerce a value to an integer within a range, with a default fallback.
 *
 * @param {*} v - The value to coerce
 * @param {object} [options]
 * @param {number} [options.min=1] - Minimum allowed value
 * @param {number} [options.max=99] - Maximum allowed value
 * @param {number} [options.def=1] - Default if value is not a finite number
 * @returns {number} The coerced integer
 */
export function coerceInt(v, { min = 1, max = 99, def = 1 } = {}) {
  const n = Number(v);
  if (!Number.isFinite(n)) return def;
  const i = Math.trunc(n);
  if (i < min) return min;
  if (i > max) return max;
  return i;
}
