import { TAU } from '../core/math.js';
import { nowMs } from '../core/time.js';
import { ITEM_DEFS } from '/shared/items.js';

export function drawItem(renderer, view, it) {
  const ctx = renderer.ctx;
  const x = it.x + view.offX;
  const y = it.y + view.offY;

  const def = ITEM_DEFS[it.type] || null;
  const col = def?.col || '#ffffff';
  const icon = def?.icon || '?';

  const t = nowMs() * 0.0025;
  const pulse = 0.5 + 0.5 * Math.sin(t * TAU);
  const r = 12 + pulse * 2.5;

  ctx.globalAlpha = 0.18 + 0.10 * pulse;
  ctx.fillStyle = col;
  ctx.beginPath();
  ctx.arc(x, y, r * 1.55, 0, TAU);
  ctx.fill();

  ctx.globalAlpha = 0.92;
  ctx.fillStyle = '#0e1014';
  ctx.beginPath();
  ctx.moveTo(x, y - r);
  ctx.lineTo(x + r, y);
  ctx.lineTo(x, y + r);
  ctx.lineTo(x - r, y);
  ctx.closePath();
  ctx.fill();

  ctx.globalAlpha = 0.95;
  ctx.strokeStyle = col;
  ctx.lineWidth = 2;
  ctx.stroke();
  ctx.lineWidth = 1;

  ctx.globalAlpha = 0.95;
  ctx.fillStyle = col;
  ctx.font = 'bold 12px system-ui, sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(icon, x, y + 1);

  ctx.globalAlpha = 1;
}
