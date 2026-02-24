// shared/physics.js
//
// Small shared physics helpers used by both server + client.
// The goal is to keep collision math from drifting between implementations.

import { TILE, clamp } from './constants.js';

export function circleVsAabb(cx, cy, r, ax, ay, aw, ah) {
  // Closest point on AABB to circle center
  const px = clamp(cx, ax, ax + aw);
  const py = clamp(cy, ay, ay + ah);
  const dx = cx - px;
  const dy = cy - py;
  return (dx * dx + dy * dy) <= (r * r);
}

// tileAt(tx, ty) should return a tile char ('.', '#', 'D', 'I', 'F', 'W', '>', etc)
// or '#' outside bounds.
export function circleCollidesWithGrid(tileAt, x, y, r, blockFences = true, tileSize = TILE) {
  const minTx = Math.floor((x - r) / tileSize);
  const maxTx = Math.floor((x + r) / tileSize);
  const minTy = Math.floor((y - r) / tileSize);
  const maxTy = Math.floor((y + r) / tileSize);

  for (let ty = minTy; ty <= maxTy; ty++) {
    for (let tx = minTx; tx <= maxTx; tx++) {
      const t = tileAt(tx, ty);
      // Solid tile rules:
      // - '#' walls + 'D' destructibles block tanks + projectiles
      // - 'F' fences block tanks only (projectiles pass)
      // - 'I' ice, 'W' water, '>', '<', '^', 'v' conveyors are passable
      const solid = (t === '#') || (t === 'D') || (blockFences && t === 'F');
      if (!solid) continue;

      const ax = tx * tileSize;
      const ay = ty * tileSize;
      if (circleVsAabb(x, y, r, ax, ay, tileSize, tileSize)) {
        return { hit: true, tx, ty, tile: t };
      }
    }
  }
  return { hit: false };
}
