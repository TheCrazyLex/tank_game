import { TAU, clamp } from '../core/math.js';
import { createFireballGradient, createFireGradient, createMuzzleGradient } from './gradientCache.js';

export function drawParticle(renderer, view, p) {
  const ctx = renderer.ctx;
  const x = p.x + view.offX;
  const y = p.y + view.offY;

  const ttl = (p.ttl != null) ? p.ttl : (p.life || 1);
  const t = clamp(1 - (p.life / ttl), 0, 1); // 0..1
  const a = clamp(p.life / ttl, 0, 1);

  const col = p.col || '#ffffff';

  if (p.kind === 'piece') {
    const w = p.w || p.size || 8;
    const h = p.h || p.size || 6;
    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(p.ang || 0);
    ctx.globalAlpha = 0.85 * a;
    ctx.fillStyle = col;
    ctx.fillRect(-w / 2, -h / 2, w, h);
    if (p.stroke) {
      ctx.globalAlpha = 0.35 * a;
      ctx.strokeStyle = p.stroke;
      ctx.strokeRect(-w / 2, -h / 2, w, h);
    }
    ctx.restore();
    ctx.globalAlpha = 1;
    return;
  }

  if (p.kind === 'track') {
    ctx.globalAlpha = 0.10 * a;
    ctx.fillStyle = col;
    ctx.fillRect(x - 2, y - 2, 4, 4);
    ctx.globalAlpha = 1;
    return;
  }

  if (p.kind === 'smoke') {
    const r = (p.size || 20) * (0.45 + t * 1.15);
    ctx.globalAlpha = 0.10 * a;
    ctx.fillStyle = col;
    ctx.beginPath();
    ctx.arc(x, y, r, 0, TAU);
    ctx.fill();
    ctx.globalAlpha = 1;
    return;
  }

  if (p.kind === 'flash') {
    const r = (p.size || 56) * (0.18 + t * 0.92);
    ctx.globalAlpha = 0.60 * (1 - t);
    ctx.fillStyle = col;
    ctx.beginPath();
    ctx.arc(x, y, r, 0, TAU);
    ctx.fill();
    ctx.globalAlpha = 1;
    return;
  }

  if (p.kind === 'ring') {
    const r = (p.size || 72) * (0.22 + t * 0.95);
    ctx.globalAlpha = 0.55 * (1 - t);
    ctx.strokeStyle = col;
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.arc(x, y, r, 0, TAU);
    ctx.stroke();
    ctx.lineWidth = 1;
    ctx.globalAlpha = 1;
    return;
  }

  if (p.kind === 'spark') {
    const dx = (p.vx || 0) * 0.035;
    const dy = (p.vy || 0) * 0.035;
    ctx.globalAlpha = 0.85 * a;
    ctx.strokeStyle = col;
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(x, y);
    ctx.lineTo(x - dx, y - dy);
    ctx.stroke();
    ctx.lineWidth = 1;
    ctx.globalAlpha = 1;
    return;
  }

  // Fireball: radial gradient expanding circle (for explosions)
  if (p.kind === 'fireball') {
    const r = (p.size || 40) * (0.3 + t * 0.8);
    const grad = createFireballGradient(ctx, x, y, r);
    ctx.globalAlpha = 0.85 * (1 - t * 0.6);
    ctx.fillStyle = grad;
    ctx.beginPath();
    ctx.arc(x, y, r, 0, TAU);
    ctx.fill();
    ctx.globalAlpha = 1;
    return;
  }

  // Fire: rising orange particles with flicker
  if (p.kind === 'fire') {
    const flicker = 0.7 + 0.3 * Math.sin(p.life * 20);
    const r = (p.size || 8) * (0.5 + a * 0.5) * flicker;
    const grad = createFireGradient(ctx, x, y, r);
    ctx.globalAlpha = 0.75 * a;
    ctx.fillStyle = grad;
    ctx.beginPath();
    ctx.arc(x, y, r, 0, TAU);
    ctx.fill();
    ctx.globalAlpha = 1;
    return;
  }

  // Ember: slow-rising glowing dot
  if (p.kind === 'ember') {
    const flicker = 0.6 + 0.4 * Math.sin(p.life * 15);
    const r = (p.size || 3) * flicker;
    ctx.globalAlpha = 0.80 * a * flicker;
    ctx.fillStyle = col || '#ff9040';
    ctx.beginPath();
    ctx.arc(x, y, r, 0, TAU);
    ctx.fill();
    // Outer glow
    ctx.globalAlpha = 0.25 * a * flicker;
    ctx.beginPath();
    ctx.arc(x, y, r * 2.5, 0, TAU);
    ctx.fill();
    ctx.globalAlpha = 1;
    return;
  }

  // Glow: soft radial glow for light effects
  if (p.kind === 'glow') {
    const r = (p.size || 30) * (0.6 + t * 0.4);
    const grad = ctx.createRadialGradient(x, y, 0, x, y, r);
    grad.addColorStop(0, col || '#ffffff');
    grad.addColorStop(0.3, col ? col.replace(')', ',0.5)').replace('rgb', 'rgba') : 'rgba(255,255,255,0.5)');
    grad.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.globalAlpha = 0.70 * (1 - t);
    ctx.fillStyle = grad;
    ctx.beginPath();
    ctx.arc(x, y, r, 0, TAU);
    ctx.fill();
    ctx.globalAlpha = 1;
    return;
  }

  // Muzzle cone: directional flash (not circular)
  if (p.kind === 'muzzleCone') {
    const ang = p.ang || 0;
    const len = (p.size || 30) * (0.3 + (1 - t) * 0.7);
    const spread = 0.4;

    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(ang);
    ctx.globalAlpha = 0.80 * (1 - t);

    const grad = createMuzzleGradient(ctx, len, col);

    ctx.fillStyle = grad;
    ctx.beginPath();
    ctx.moveTo(0, 0);
    ctx.lineTo(len, -Math.tan(spread) * len);
    ctx.lineTo(len, Math.tan(spread) * len);
    ctx.closePath();
    ctx.fill();

    ctx.restore();
    ctx.globalAlpha = 1;
    return;
  }

  // Deflect: special effect for shield/dash blocking explosive shots
  // Creates a distinctive hexagonal burst pattern to clearly indicate a block
  if (p.kind === 'deflect') {
    const r = (p.size || 48) * (0.3 + t * 0.8);
    const segments = 6;
    const innerR = r * 0.4;
    const outerR = r;

    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(p.ang || 0);

    // Outer burst lines (hexagonal pattern)
    ctx.globalAlpha = 0.85 * (1 - t);
    ctx.strokeStyle = col;
    ctx.lineWidth = 3;
    ctx.beginPath();
    for (let i = 0; i < segments; i++) {
      const angle = (i / segments) * TAU;
      ctx.moveTo(Math.cos(angle) * innerR, Math.sin(angle) * innerR);
      ctx.lineTo(Math.cos(angle) * outerR, Math.sin(angle) * outerR);
    }
    ctx.stroke();

    // Inner glow ring
    ctx.globalAlpha = 0.65 * (1 - t);
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.arc(0, 0, innerR, 0, TAU);
    ctx.stroke();

    // Center flash
    ctx.globalAlpha = 0.55 * (1 - t * 0.7);
    ctx.fillStyle = col;
    ctx.beginPath();
    ctx.arc(0, 0, innerR * 0.5, 0, TAU);
    ctx.fill();

    ctx.restore();
    ctx.globalAlpha = 1;
    return;
  }

  // DashPhase: "phasing through" effect when dashing through regular projectiles
  // Shows a directional streak indicating the projectile passed through
  if (p.kind === 'dashPhase') {
    const r = (p.size || 36) * (0.4 + t * 0.6);
    const ang = p.ang || 0;

    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(ang);

    // Streak lines showing projectile direction
    ctx.globalAlpha = 0.75 * (1 - t);
    ctx.strokeStyle = col;
    ctx.lineWidth = 2.5;
    ctx.beginPath();
    // Main streak
    ctx.moveTo(-r * 0.8, 0);
    ctx.lineTo(r * 0.8, 0);
    // Side streaks (V shape behind)
    ctx.moveTo(-r * 0.5, -r * 0.3);
    ctx.lineTo(-r * 0.2, 0);
    ctx.moveTo(-r * 0.5, r * 0.3);
    ctx.lineTo(-r * 0.2, 0);
    ctx.stroke();

    // Center circle (where projectile passed)
    ctx.globalAlpha = 0.55 * (1 - t * 0.8);
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.arc(0, 0, r * 0.25, 0, TAU);
    ctx.stroke();

    // Outer ring expanding
    ctx.globalAlpha = 0.40 * (1 - t);
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.arc(0, 0, r * 0.55, 0, TAU);
    ctx.stroke();

    ctx.restore();
    ctx.globalAlpha = 1;
    return;
  }

  // Scorch: ground burn mark
  if (p.kind === 'scorch') {
    const r = (p.size || 30) * (0.8 + t * 0.2);
    ctx.globalAlpha = 0.40 * a;
    ctx.fillStyle = '#1a1010';
    ctx.beginPath();
    ctx.arc(x, y, r, 0, TAU);
    ctx.fill();
    // Darker center
    ctx.globalAlpha = 0.20 * a;
    ctx.fillStyle = '#000000';
    ctx.beginPath();
    ctx.arc(x, y, r * 0.5, 0, TAU);
    ctx.fill();
    ctx.globalAlpha = 1;
    return;
  }

  // Default: crumb / misc
  const sz = p.size || 4;
  ctx.globalAlpha = 0.70 * a;
  ctx.fillStyle = (p.kind === 'crumb') ? (p.col || '#c9c0d8') : col;
  ctx.fillRect(x - sz / 2, y - sz / 2, sz, sz);
  ctx.globalAlpha = 1;
}
