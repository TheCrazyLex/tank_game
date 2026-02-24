import { TAU, clamp } from '../core/math.js';
import { nowMs } from '../core/time.js';
import { ITEM_DEFS } from '/shared/items.js';

const RESPAWN_INVUL_MAX = 6;

export function drawTank(renderer, view, t) {
  const ctx = renderer.ctx;
  const x = t.x + view.offX;
  const y = t.y + view.offY;
  const r = t.r;
  const s = Math.max(1, (r || 18) / 18);

  let alpha = 1;
  if ((t.invul || 0) > 0) {
    alpha *= (0.82 + 0.18 * Math.sin(nowMs() * 0.02));
  }

  const bodyCol = t.bodyColor || (t.isPlayer ? '#3ad77e' : (t.def?.body || '#d85a5a'));
  const turretCol = t.turretColor || (t.isPlayer ? '#d8fff0' : (t.def?.turret || '#ffe0e0'));

  ctx.save();
  ctx.translate(x, y);
  ctx.globalAlpha = alpha;

  ctx.globalAlpha *= 0.28;
  ctx.fillStyle = '#000000';
  ctx.beginPath();
  ctx.arc(3, 4, t.r * 1.02, 0, TAU);
  ctx.fill();
  ctx.globalAlpha = alpha;

  ctx.rotate(t.bodyAng);

  const rr = t.r;
  const treadW = 5 * s;
  const treadH = rr * 2 - 6 * s;
  const treadY = -rr + 3 * s;
  const treadX1 = -rr - treadW + 1 * s;
  const treadX2 = rr - 1 * s;

  ctx.globalAlpha = alpha * 0.32;
  ctx.fillStyle = '#000000';
  ctx.fillRect(treadX1, treadY, treadW, treadH);
  ctx.fillRect(treadX2, treadY, treadW, treadH);

  ctx.globalAlpha = alpha * 0.10;
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(treadX1, treadY, treadW, 1);
  ctx.fillRect(treadX2, treadY, treadW, 1);

  ctx.globalAlpha = alpha;
  ctx.fillStyle = bodyCol;
  ctx.beginPath();
  ctx.roundRect(-rr, -rr, rr * 2, rr * 2, Math.max(5, 8 * s));
  ctx.fill();

  ctx.rotate(-t.bodyAng);
  ctx.rotate(t.turretAng);

  ctx.fillStyle = turretCol;
  ctx.beginPath();
  ctx.roundRect(-8 * s, -8 * s, 26 * s, 16 * s, 7 * s);
  ctx.fill();

  ctx.fillStyle = '#10141f';
  ctx.beginPath();
  ctx.roundRect(8 * s, -3 * s, 20 * s, 6 * s, 3 * s);
  ctx.fill();

  ctx.restore();

  const pulse = 0.5 + 0.5 * Math.sin(nowMs() * 0.02 + (t.x + t.y) * 0.01);
  if ((t.overclockT || 0) > 0) {
    ctx.globalAlpha = 0.26 + 0.12 * pulse;
    ctx.strokeStyle = ITEM_DEFS.overclock.col;
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.arc(x, y, r + 6, 0, TAU);
    ctx.stroke();
    ctx.lineWidth = 1;
    ctx.globalAlpha = 1;
  }
  if ((t.dashBoostT || 0) > 0) {
    ctx.globalAlpha = 0.22 + 0.10 * pulse;
    ctx.strokeStyle = ITEM_DEFS.dash.col;
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.arc(x, y, r + 4, 0, TAU);
    ctx.stroke();
    ctx.lineWidth = 1;
    ctx.globalAlpha = 1;
  }
  if ((t.speedBoostT || 0) > 0) {
    ctx.globalAlpha = 0.20 + 0.10 * pulse;
    ctx.strokeStyle = ITEM_DEFS.speed.col;
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.arc(x, y, r + 6, 0, TAU);
    ctx.stroke();
    ctx.lineWidth = 1;
    ctx.globalAlpha = 1;
  }

  const inv = (t.invul || 0);
  if (inv > 0.001) {
    const frac = clamp(inv / RESPAWN_INVUL_MAX, 0, 1);
    const start = -Math.PI / 2;
    const end = start + frac * TAU;
    const rr2 = r + 16;
    ctx.save();
    ctx.globalAlpha = (0.10 + 0.06 * pulse) * alpha;
    ctx.strokeStyle = 'rgba(183,240,255,0.25)';
    ctx.lineWidth = 8;
    ctx.beginPath();
    ctx.arc(x, y, rr2, 0, TAU);
    ctx.stroke();

    ctx.globalAlpha = (0.70 + 0.18 * pulse) * alpha;
    ctx.strokeStyle = '#b7f0ff';
    ctx.lineWidth = 4;
    ctx.beginPath();
    ctx.arc(x, y, rr2, start, end);
    ctx.stroke();
    ctx.restore();
    ctx.globalAlpha = 1;
    ctx.lineWidth = 1;
  }

  if ((t.shield || 0) > 0 && (t.shieldT || 0) > 0) {
    ctx.globalAlpha = 0.55 + 0.20 * pulse;
    ctx.strokeStyle = ITEM_DEFS.shield.col;
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.arc(x, y, r + 10, 0, TAU);
    ctx.stroke();
    ctx.globalAlpha = 0.10 + 0.06 * pulse;
    ctx.lineWidth = 8;
    ctx.beginPath();
    ctx.arc(x, y, r + 10, 0, TAU);
    ctx.stroke();
    ctx.lineWidth = 1;
    ctx.globalAlpha = 1;
  }

  if (typeof t.maxHp === 'number' && typeof t.hp === 'number') {
    const max = Math.max(1, Math.trunc(t.maxHp));
    const cur = clamp(Math.trunc(t.hp), 0, max);

    const barW = 34;
    const barH = 5;
    const by = y - r - 14;
    const gap = 1;
    const segW = (barW - gap * (max - 1)) / max;

    ctx.globalAlpha = 0.7 * alpha;
    ctx.fillStyle = 'rgba(0,0,0,0.55)';
    ctx.fillRect(x - barW / 2, by, barW, barH);

    ctx.globalAlpha = 0.85 * alpha;
    ctx.fillStyle = bodyCol;
    for (let i = 0; i < cur; i++) {
      const sx = x - barW / 2 + i * (segW + gap);
      ctx.fillRect(sx, by, segW, barH);
    }

    ctx.globalAlpha = 0.45 * alpha;
    ctx.strokeStyle = 'rgba(255,255,255,0.35)';
    ctx.strokeRect(x - barW / 2, by, barW, barH);
  }

  ctx.globalAlpha = 1;
}
