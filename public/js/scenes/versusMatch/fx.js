import { TAU } from '../../core/math.js';
import { spawnPooled } from '../../core/particlePool.js';

export function p(scene, kind, x, y, vx, vy, life, extra = null) {
  spawnPooled(scene.particles, kind, x, y, vx, vy, life, extra);
}

export function spawnExplosion(scene, x, y, radius = 60) {
  const r = Math.max(32, radius);

  // Phase 1: Initial bright flash + shockwave ring
  p(scene, 'flash', x, y, 0, 0, 0.10, { size: r * 1.1, col: '#ffffff' });
  p(scene, 'ring', x, y, 0, 0, 0.35, { size: r * 1.40, col: '#fff8e0' });

  // Phase 2: Fireball (new particle type)
  p(scene, 'fireball', x, y, 0, 0, 0.28, { size: r * 0.85 });

  // Secondary flash (slightly delayed feel via larger initial size)
  p(scene, 'flash', x, y, 0, 0, 0.18, { size: r * 0.7, col: '#ffd8b5' });

  // Phase 3: Fire particles radiating outward
  const fireN = Math.round(8 * (r / 72));
  for (let i = 0; i < fireN; i++) {
    const a = Math.random() * TAU;
    const sp = 60 + Math.random() * 120;
    p(scene, 'fire', x, y, Math.cos(a) * sp, Math.sin(a) * sp - 40, 0.25 + Math.random() * 0.15, { size: 6 + Math.random() * 5 });
  }

  // Sparks (faster, more dramatic)
  const sparkN = Math.round(12 * (r / 72));
  for (let i = 0; i < sparkN; i++) {
    const a = Math.random() * TAU;
    const sp = 450 + Math.random() * 550;
    p(scene, 'spark', x, y, Math.cos(a) * sp, Math.sin(a) * sp, 0.12 + Math.random() * 0.10, { col: '#fff4b0' });
  }

  // Embers (slow-rising glowing dots)
  const emberN = Math.round(6 * (r / 72));
  for (let i = 0; i < emberN; i++) {
    const a = Math.random() * TAU;
    const sp = 40 + Math.random() * 80;
    p(scene, 'ember', x, y, Math.cos(a) * sp * 0.5, -30 - Math.random() * 50, 0.6 + Math.random() * 0.5, { size: 2 + Math.random() * 2, col: '#ff9040' });
  }

  // Debris
  const crumbN = Math.round(16 * (r / 72));
  for (let i = 0; i < crumbN; i++) {
    const a = Math.random() * TAU;
    const sp = 100 + Math.random() * 280;
    p(scene, 'crumb', x, y, Math.cos(a) * sp, Math.sin(a) * sp, 0.50 + Math.random() * 0.50, { size: 4 + Math.random() * 3 });
  }

  // Phase 4: Lingering smoke
  const smokeN = Math.round(10 * (r / 72));
  for (let i = 0; i < smokeN; i++) {
    const a = Math.random() * TAU;
    const sp = 25 + Math.random() * 70;
    p(scene, 'smoke', x, y, Math.cos(a) * sp, Math.sin(a) * sp - 15, 0.90 + Math.random() * 0.55, { size: 20 + Math.random() * 22, col: '#a5a0b2' });
  }

  // Ground scorch mark (long-lasting)
  p(scene, 'scorch', x, y, 0, 0, 2.5, { size: r * 0.6 });
}

export function spawnSparks(scene, x, y, n = 6, col = '#fff4b0') {
  for (let i = 0; i < n; i++) {
    const a = Math.random() * TAU;
    const sp = 260 + Math.random() * 360;
    p(scene, 'spark', x, y, Math.cos(a) * sp, Math.sin(a) * sp, 0.10 + Math.random() * 0.08, { col });
  }
}

export function spawnTankGibs(scene, tank, x, y) {
  // Spawn a handful of chunky fragments so destroyed tanks don't just "disappear".
  const isPlayer = !!(tank?.isPlayer || tank?.kind === 'player' || (tank?.id && tank.id === scene.net.clientId));
  const bodyCol = isPlayer ? '#3ad77e' : (tank?.def?.body || '#d85a5a');
  const turretCol = isPlayer ? '#d8fff0' : (tank?.def?.turret || '#ffd0d0');

  // Initial death flash
  p(scene, 'flash', x, y, 0, 0, 0.12, { size: 50, col: '#ffffff' });
  p(scene, 'fireball', x, y, 0, 0, 0.22, { size: 35 });

  const spawnPiece = (col, w, h, spMin, spMax, lifeMin, lifeMax, hasTrail = false) => {
    const a = Math.random() * TAU;
    const sp = spMin + Math.random() * (spMax - spMin);
    p(scene, 'piece', x, y,
      Math.cos(a) * sp,
      Math.sin(a) * sp,
      lifeMin + Math.random() * (lifeMax - lifeMin),
      {
        col,
        w,
        h,
        ang: Math.random() * TAU,
        angV: (-12 + Math.random() * 24),
        stroke: hasTrail ? '#ff6040' : null,
      }
    );
  };

  // Body chunks (some with fire trails)
  for (let i = 0; i < 8; i++) {
    spawnPiece(bodyCol, 10 + Math.random() * 8, 6 + Math.random() * 5, 180, 450, 0.60, 1.15, i < 3);
  }
  // Turret chunks
  for (let i = 0; i < 5; i++) {
    spawnPiece(turretCol, 8 + Math.random() * 6, 5 + Math.random() * 4, 150, 400, 0.55, 1.10);
  }

  // Fire particles rising from wreck
  for (let i = 0; i < 6; i++) {
    const ox = (Math.random() - 0.5) * 20;
    const oy = (Math.random() - 0.5) * 20;
    p(scene, 'fire', x + ox, y + oy, (Math.random() - 0.5) * 30, -40 - Math.random() * 40, 0.35 + Math.random() * 0.25, { size: 7 + Math.random() * 5 });
  }

  // Smoke plume
  for (let i = 0; i < 4; i++) {
    const ox = (Math.random() - 0.5) * 15;
    p(scene, 'smoke', x + ox, y, (Math.random() - 0.5) * 20, -20 - Math.random() * 30, 0.80 + Math.random() * 0.50, { size: 18 + Math.random() * 15, col: '#888888' });
  }

  // Embers rising
  for (let i = 0; i < 5; i++) {
    const ox = (Math.random() - 0.5) * 25;
    p(scene, 'ember', x + ox, y, (Math.random() - 0.5) * 25, -50 - Math.random() * 40, 0.70 + Math.random() * 0.50, { size: 2 + Math.random() * 2 });
  }

  // Ground scorch (permanent)
  p(scene, 'scorch', x, y, 0, 0, 99999, { size: 28 });
}

export function spawnDashFx(scene, x, y) {
  p(scene, 'ring', x, y, 0, 0, 0.28, { size: 42, col: '#b7f0ff' });

  for (let i = 0; i < 8; i++) {
    const a = Math.random() * TAU;
    const sp = 120 + Math.random() * 220;
    p(scene, 'crumb', x, y, Math.cos(a) * sp, Math.sin(a) * sp, 0.35 + Math.random() * 0.25, { size: 3 + Math.random() * 2 });
  }
}

export function spawnMuzzleFx(scene, x, y, angle = null) {
  // Directional muzzle cone if angle provided
  if (angle !== null) {
    p(scene, 'muzzleCone', x, y, 0, 0, 0.07, { size: 32, col: '#fff8d0', ang: angle });

    // Directional sparks
    for (let i = 0; i < 5; i++) {
      const a = angle + (Math.random() - 0.5) * 0.7;
      const sp = 320 + Math.random() * 380;
      p(scene, 'spark', x, y, Math.cos(a) * sp, Math.sin(a) * sp, 0.07 + Math.random() * 0.05, { col: '#fff4b0' });
    }

    // Small smoke puff
    p(scene, 'smoke', x, y, Math.cos(angle) * 35, Math.sin(angle) * 35, 0.30, { size: 10, col: '#888888' });
  } else {
    // Fallback to omnidirectional flash
    p(scene, 'flash', x, y, 0, 0, 0.08, { size: 28, col: '#fff3c9' });

    for (let i = 0; i < 4; i++) {
      const a = Math.random() * TAU;
      const sp = 260 + Math.random() * 320;
      p(scene, 'spark', x, y, Math.cos(a) * sp, Math.sin(a) * sp, 0.08 + Math.random() * 0.06, { col: '#fff4b0' });
    }
  }
}

export function recentlyDidLocalFx(scene, type, x, y, ttlMs = 240, dist = 26) {
  // Tiny dedupe helper so locally-predicted FX don't double-play when the
  // server event arrives a moment later.
  const now = performance.now();
  const bufName = (type === 'boom') ? '_recentBoomFx' : (type === 'destruct') ? '_recentDestructFx' : '_recentFx';
  const buf = scene[bufName] || (scene[bufName] = []);

  // Prune
  for (let i = buf.length - 1; i >= 0; i--) {
    if ((now - buf[i].t) > ttlMs) buf.splice(i, 1);
  }

  // Check
  for (const r of buf) {
    const d = Math.hypot(r.x - x, r.y - y);
    if (d <= dist) return true;
  }
  return false;
}

export function markLocalFx(scene, type, x, y) {
  const now = performance.now();
  const bufName = (type === 'boom') ? '_recentBoomFx' : (type === 'destruct') ? '_recentDestructFx' : '_recentFx';
  const buf = scene[bufName] || (scene[bufName] = []);
  buf.push({ x, y, t: now });
  if (buf.length > 16) buf.splice(0, buf.length - 16);
}
