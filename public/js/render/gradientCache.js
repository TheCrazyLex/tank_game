/**
 * Gradient Cache - Avoids recreating expensive gradients every frame.
 *
 * Canvas gradients are cheap to apply but expensive to create.
 * This module caches gradients keyed by their defining parameters.
 */

// Vignette gradient cache (keyed by viewW:viewH:strength:color)
let _vignetteCache = null;
let _vignetteCacheKey = '';

// Hurt overlay gradient cache (keyed by viewW:viewH)
let _hurtCache = null;
let _hurtCacheKey = '';

// Fireball gradient template (fixed colors, reusable at any position)
// Note: We cache the color stops, not the gradient itself, since position varies
const FIREBALL_STOPS = [
  [0, '#ffffff'],
  [0.15, '#fff8c0'],
  [0.35, '#ffaa40'],
  [0.6, '#ff5500'],
  [1, 'rgba(255,50,0,0)'],
];

const FIRE_STOPS = [
  [0, '#ffee80'],
  [0.4, '#ff8030'],
  [1, 'rgba(255,60,20,0)'],
];

/**
 * Get or create a cached vignette gradient.
 * Only recreates when view dimensions or theme parameters change.
 */
export function getVignetteGradient(ctx, viewW, viewH, strength, vignetteBase) {
  const key = `${viewW}:${viewH}:${strength}:${vignetteBase}`;

  if (_vignetteCacheKey === key && _vignetteCache) {
    return _vignetteCache;
  }

  const cx = viewW / 2;
  const cy = viewH / 2;
  const innerR = Math.min(viewW, viewH) * 0.25;
  const outerR = Math.max(viewW, viewH) * 0.75;

  const g = ctx.createRadialGradient(cx, cy, innerR, cx, cy, outerR);
  g.addColorStop(0, 'rgba(0,0,0,0)');
  g.addColorStop(0.5, `${vignetteBase}${(strength * 0.3).toFixed(3)})`);
  g.addColorStop(1, `${vignetteBase}${strength.toFixed(3)})`);

  _vignetteCache = g;
  _vignetteCacheKey = key;

  return g;
}

/**
 * Get or create a cached hurt overlay gradient.
 * Only recreates when view dimensions change.
 */
export function getHurtGradient(ctx, viewW, viewH) {
  const key = `${viewW}:${viewH}`;

  if (_hurtCacheKey === key && _hurtCache) {
    return _hurtCache;
  }

  const cx = viewW / 2;
  const cy = viewH / 2;
  const r0 = Math.min(viewW, viewH) * 0.10;
  const r1 = Math.min(viewW, viewH) * 0.70;

  const g = ctx.createRadialGradient(cx, cy, r0, cx, cy, r1);
  // Base gradient with full alpha - we'll adjust globalAlpha when drawing
  g.addColorStop(0, 'rgba(255, 60, 92, 0)');
  g.addColorStop(1, 'rgba(255, 60, 92, 1)');

  _hurtCache = g;
  _hurtCacheKey = key;

  return g;
}

/**
 * Create a fireball gradient at the given position/size.
 * Uses pre-defined color stops for consistency.
 */
export function createFireballGradient(ctx, x, y, r) {
  const grad = ctx.createRadialGradient(x, y, 0, x, y, r);
  for (const [stop, color] of FIREBALL_STOPS) {
    grad.addColorStop(stop, color);
  }
  return grad;
}

/**
 * Create a fire particle gradient at the given position/size.
 */
export function createFireGradient(ctx, x, y, r) {
  const grad = ctx.createRadialGradient(x, y, 0, x, y, r);
  for (const [stop, color] of FIRE_STOPS) {
    grad.addColorStop(stop, color);
  }
  return grad;
}

/**
 * Create a muzzle cone gradient.
 */
export function createMuzzleGradient(ctx, len, col) {
  const grad = ctx.createRadialGradient(0, 0, 0, len * 0.6, 0, len);
  grad.addColorStop(0, '#ffffff');
  grad.addColorStop(0.3, col || '#fff8c0');
  grad.addColorStop(1, 'rgba(255,200,100,0)');
  return grad;
}

