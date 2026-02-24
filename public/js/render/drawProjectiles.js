import { TAU, clamp } from '../core/math.js';

const MAX_TRAIL_POINTS = 300;
const TRAIL_LIFETIME = 0.12;

const trailPoints = [];

export function updateTrails(projectiles, dt) {
  for (const p of projectiles) {
    const speed = Math.hypot(p.vx || 0, p.vy || 0);
    if (speed > 150) {
      trailPoints.push({
        x: p.x,
        y: p.y,
        size: p.r * 0.7,
        life: TRAIL_LIFETIME,
        col: getTrailColor(p),
        alpha: 0.35,
      });
    }
  }

  for (let i = trailPoints.length - 1; i >= 0; i--) {
    trailPoints[i].life -= dt;
    if (trailPoints[i].life <= 0) {
      trailPoints.splice(i, 1);
    }
  }

  while (trailPoints.length > MAX_TRAIL_POINTS) {
    trailPoints.shift();
  }
}

export function drawTrails(renderer, view) {
  const ctx = renderer.ctx;

  for (const t of trailPoints) {
    const x = t.x + view.offX;
    const y = t.y + view.offY;
    const alpha = clamp(t.life / TRAIL_LIFETIME, 0, 1);
    const size = t.size * (0.5 + alpha * 0.5);

    ctx.globalAlpha = t.alpha * alpha;
    ctx.fillStyle = t.col;
    ctx.beginPath();
    ctx.arc(x, y, size, 0, TAU);
    ctx.fill();
  }

  ctx.globalAlpha = 1;
}

function getTrailColor(p) {
  const kind = p.kind || 'bullet';
  switch (kind) {
    case 'rocket_vs':
      return '#80ffff';
    case 'shell':
      return '#a0d0ff';
    case 'rail':
      return '#fff0a0';
    case 'splitter':
    case 'shard':
      return '#ffa0c0';
    default:
      return '#ffffff';
  }
}

export function drawProjectile(renderer, view, p) {
  const ctx = renderer.ctx;
  const x = p.x + view.offX;
  const y = p.y + view.offY;

  const ownerBody = p.owner?.bodyColor || (p.owner?.isPlayer ? '#3ad77e' : (p.owner?.def?.body || '#d85a5a'));
  const ownerTurret = p.owner?.turretColor || (p.owner?.isPlayer ? '#d8fff0' : (p.owner?.def?.turret || '#ffe0e0'));

  let core = ownerTurret;
  if (p.kind === 'rocket_vs') core = '#c8ffff';
  if (p.kind === 'shell') core = '#d9f0ff';
  if (p.kind === 'rail') core = '#fff1b3';
  if (p.kind === 'splitter') core = '#ffb3c5';
  if (p.kind === 'shard') core = '#ffe2ea';

  if (p.kind === 'rail') {
    const vx = p.vx || 1;
    const vy = p.vy || 0;
    const inv = 1 / Math.max(1e-6, Math.hypot(vx, vy));
    const lx = vx * inv;
    const ly = vy * inv;
    const len = p.r * 10;

    ctx.globalAlpha = 0.14;
    ctx.strokeStyle = ownerBody;
    ctx.lineWidth = 10;
    ctx.beginPath();
    ctx.moveTo(x - lx * len, y - ly * len);
    ctx.lineTo(x + lx * len, y + ly * len);
    ctx.stroke();

    ctx.globalAlpha = 1;
    ctx.strokeStyle = core;
    ctx.lineWidth = 3.2;
    ctx.beginPath();
    ctx.moveTo(x - lx * len, y - ly * len);
    ctx.lineTo(x + lx * len, y + ly * len);
    ctx.stroke();

    ctx.fillStyle = core;
    ctx.beginPath();
    ctx.arc(x, y, Math.max(2, p.r * 0.65), 0, TAU);
    ctx.fill();

    ctx.lineWidth = 1;
    ctx.globalAlpha = 1;
    return;
  }

  ctx.globalAlpha = 0.18;
  ctx.fillStyle = ownerBody;
  ctx.beginPath();
  ctx.arc(x, y, p.r * 2.15, 0, TAU);
  ctx.fill();

  ctx.globalAlpha = 1;
  ctx.fillStyle = core;
  ctx.beginPath();
  ctx.arc(x, y, p.r, 0, TAU);
  ctx.fill();

  ctx.globalAlpha = 0.95;
  ctx.strokeStyle = ownerBody;
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.arc(x, y, p.r + 0.5, 0, TAU);
  ctx.stroke();
  ctx.lineWidth = 1;
  ctx.globalAlpha = 1;
}
