import { TAU, clamp } from '../core/math.js';
import { getVignetteGradient, getHurtGradient } from './gradientCache.js';

// --- Screen FX -----------------------------------------------------------
// These are optional and purely client-side "juice". They do not affect the sim.

/**
 * Draw a constant vignette overlay for atmospheric effect.
 * Uses cached gradient to avoid recreating every frame.
 * @param {object} renderer - Renderer instance
 * @param {object} view - View dimensions {w, h}
 * @param {object} theme - Theme object with vignetteStrength and vignetteColor
 */
export function drawVignette(renderer, view, theme) {
  const ctx = renderer.ctx;
  const strength = theme?.vignetteStrength ?? 0.32;
  if (strength <= 0) return;

  const vignetteBase = theme?.vignetteColor ?? 'rgba(0,0,0,';
  const g = getVignetteGradient(ctx, view.w, view.h, strength, vignetteBase);

  ctx.fillStyle = g;
  ctx.fillRect(0, 0, view.w, view.h);
}

/**
 * Draw a subtle color tint overlay for theme atmosphere.
 * @param {object} renderer - Renderer instance
 * @param {object} view - View dimensions {w, h}
 * @param {object} theme - Theme object with colorTint
 */
export function drawColorTint(renderer, view, theme) {
  const ctx = renderer.ctx;
  const tint = theme?.colorTint;
  if (!tint) return;

  ctx.globalCompositeOperation = 'overlay';
  ctx.fillStyle = tint;
  ctx.fillRect(0, 0, view.w, view.h);
  ctx.globalCompositeOperation = 'source-over';
}

export function drawHurtOverlay(renderer, view, hurtT) {
  const ctx = renderer.ctx;
  const t = clamp(hurtT / 0.45, 0, 1);
  if (t <= 0) return;

  // Subtle radial vignette pulse. Uses cached gradient with alpha modulation.
  const g = getHurtGradient(ctx, view.w, view.h);
  const a = 0.26 * t;

  ctx.globalAlpha = a;
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, view.w, view.h);
  ctx.globalAlpha = 1;
}

export function drawHitMarker(renderer, _view, input, hitT, col = '#ffffff') {
  const ctx = renderer.ctx;
  const t = clamp(hitT / 0.18, 0, 1);
  if (t <= 0) return;

  const x = input.mouseX;
  const y = input.mouseY;
  const s = 9;
  const gap = 4;

  ctx.globalAlpha = 0.95 * t;
  ctx.strokeStyle = col;
  ctx.lineWidth = 2;
  ctx.beginPath();
  // 4 little ticks like a shooter hitmarker
  ctx.moveTo(x - gap - s, y - gap - s);
  ctx.lineTo(x - gap, y - gap);

  ctx.moveTo(x + gap + s, y - gap - s);
  ctx.lineTo(x + gap, y - gap);

  ctx.moveTo(x - gap - s, y + gap + s);
  ctx.lineTo(x - gap, y + gap);

  ctx.moveTo(x + gap + s, y + gap + s);
  ctx.lineTo(x + gap, y + gap);
  ctx.stroke();
  ctx.lineWidth = 1;
  ctx.globalAlpha = 1;
}

export function drawCrosshair(renderer, _view, input) {
  const ctx = renderer.ctx;
  const x = input.mouseX;
  const y = input.mouseY;
  ctx.globalAlpha = 0.9;
  ctx.strokeStyle = '#e9eef7';
  ctx.beginPath();
  ctx.arc(x, y, 10, 0, TAU);
  ctx.stroke();
  ctx.beginPath();
  ctx.moveTo(x - 14, y);
  ctx.lineTo(x - 6, y);
  ctx.moveTo(x + 6, y);
  ctx.lineTo(x + 14, y);
  ctx.moveTo(x, y - 14);
  ctx.lineTo(x, y - 6);
  ctx.moveTo(x, y + 6);
  ctx.lineTo(x, y + 14);
  ctx.stroke();
  ctx.globalAlpha = 1;
}
