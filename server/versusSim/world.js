import { TILE } from '../../shared/constants.js';
import { circleCollidesWithGrid as circleCollidesWithGridShared } from '../../shared/physics.js';

export function tileAt(sim, tx, ty) {
  if (tx < 0 || ty < 0 || tx >= sim.gridW || ty >= sim.gridH) return '#';
  return sim.tiles[ty][tx] || '#';
}

export function worldToTile(sim, x, y) {
  return {
    tx: Math.floor(x / TILE),
    ty: Math.floor(y / TILE),
  };
}

export function tileFrictionAt(sim, x, y) {
  const { tx, ty } = worldToTile(sim, x, y);
  const t = tileAt(sim, tx, ty);
  if (t === 'I') return 0.22;  // Ice: low friction
  if (t === 'W') return 0.5;   // Water: medium friction
  return 1.0;
}

// Water slows by 40%
export function tileSpeedMultAt(sim, x, y) {
  const { tx, ty } = worldToTile(sim, x, y);
  const t = tileAt(sim, tx, ty);
  if (t === 'W') return 0.6;  // Water: 40% slower
  return 1.0;
}

// Conveyor tiles push tanks in a direction.
// The force value is scaled to produce ~80 px/sec terminal velocity when
// combined with the standard friction decay (friction rate 10).
const CONVEYOR_SPEED = 800;
export function getConveyorForce(sim, x, y) {
  const { tx, ty } = worldToTile(sim, x, y);
  const t = tileAt(sim, tx, ty);
  switch (t) {
    case '>': return { fx: CONVEYOR_SPEED, fy: 0 };
    case '<': return { fx: -CONVEYOR_SPEED, fy: 0 };
    case '^': return { fx: 0, fy: -CONVEYOR_SPEED };
    case 'v': return { fx: 0, fy: CONVEYOR_SPEED };
    default: return null;
  }
}

export function circleCollidesWithGrid(sim, x, y, r, blockFences = true) {
  // Shared grid collision helper (kept in shared/physics.js to avoid server/client drift).
  return circleCollidesWithGridShared((tx, ty) => tileAt(sim, tx, ty), x, y, r, blockFences, TILE);
}

export function circleCollidesWithWorld(sim, x, y, r, blockFences) {
  const c = circleCollidesWithGrid(sim, x, y, r, blockFences);
  if (c.hit) return c;
  return { hit: false };
}

export function damageDestructible(sim, tx, ty, dmg) {
  const key = `${tx},${ty}`;
  const hp = sim.destructHP.get(key);
  if (hp == null) return false;

  const nhp = hp - dmg;
  if (nhp <= 0) {
    sim.destructHP.delete(key);
    sim.tiles[ty][tx] = '.';
    sim.events.push({ type: 'destruct_break', x: (tx + 0.5) * TILE, y: (ty + 0.5) * TILE });
    return true;
  }
  sim.destructHP.set(key, nhp);
  return false;
}
