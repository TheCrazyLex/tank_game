// public/js/game/gridWorld.js
//
// Client-side grid world for Versus rendering + prediction.
// Collision math is delegated to shared/physics.js to keep behavior consistent with the server.

import { TILE } from '../core/constants.js';
import { circleCollidesWithGrid as circleCollidesWithGridShared } from '/shared/physics.js';

export class GridWorld {
  constructor(tiles) {
    this.tiles = tiles;
    // Grid dimensions in tiles.
    this.gridH = tiles.length;
    this.gridW = tiles[0].length;

    // World dimensions in pixels (many systems clamp using world.w/h).
    this.w = this.gridW * TILE;
    this.h = this.gridH * TILE;

    // Destructible health cache (key: "x,y" -> hp)
    this.destructHP = new Map();
  }

  tileAt(tx, ty) {
    if (tx < 0 || ty < 0 || tx >= this.gridW || ty >= this.gridH) return '#';
    return this.tiles[ty][tx];
  }

  worldToTile(v) {
    return Math.floor(v / TILE);
  }

  tileFrictionAt(x, y) {
    const tx = this.worldToTile(x);
    const ty = this.worldToTile(y);
    const t = this.tileAt(tx, ty);

    // Tile legend (shared with server):
    // - 'I' ice: very low friction (slippery)
    // - 'W' water: moderate friction but slower movement
    // - '.' floor: normal friction
    if (t === 'I') return 0.22;
    if (t === 'W') return 0.5;
    return 1.0;
  }

  // Returns speed multiplier for the tile at (x, y)
  // Water slows by 40%
  tileSpeedMultAt(x, y) {
    const tx = this.worldToTile(x);
    const ty = this.worldToTile(y);
    const t = this.tileAt(tx, ty);

    if (t === 'W') return 0.6; // 40% slower in water
    return 1.0;
  }

  // Returns conveyor push force { fx, fy } for the tile at (x, y)
  // Returns null if not a conveyor tile
  getConveyorForce(x, y) {
    const tx = this.worldToTile(x);
    const ty = this.worldToTile(y);
    const t = this.tileAt(tx, ty);

    // Force value scaled to produce ~80 px/sec terminal velocity with friction
    const CONVEYOR_SPEED = 800;
    switch (t) {
      case '>': return { fx: CONVEYOR_SPEED, fy: 0 };
      case '<': return { fx: -CONVEYOR_SPEED, fy: 0 };
      case '^': return { fx: 0, fy: -CONVEYOR_SPEED };
      case 'v': return { fx: 0, fy: CONVEYOR_SPEED };
      default: return null;
    }
  }

  setTile(tx, ty, ch) {
    if (tx < 0 || ty < 0 || tx >= this.gridW || ty >= this.gridH) return;
    const row = this.tiles[ty].split('');
    row[tx] = ch;
    this.tiles[ty] = row.join('');
  }

  // Damage a destructible tile. Returns true if it was destroyed this call.
  damageDestructible(tx, ty, dmg = 1) {
    const key = `${tx},${ty}`;
    const cur = this.destructHP.has(key) ? this.destructHP.get(key) : 2;
    const nxt = cur - dmg;
    if (nxt <= 0) {
      this.destructHP.delete(key);
      this.setTile(tx, ty, '.');
      return true;
    }
    this.destructHP.set(key, nxt);
    return false;
  }

  getDestructHP(tx, ty) {
    const key = `${tx},${ty}`;
    if (this.destructHP.has(key)) return this.destructHP.get(key);
    return (this.tileAt(tx, ty) === 'D') ? 2 : null;
  }

  applyDestructList(list) {
    // The server sends an authoritative list of *remaining* destructibles.
    // Treat it as the source of truth:
    // - Any tile not present in the list is destroyed (should become '.')
    // - Any tile present is forced to 'D' with the specified HP
    if (!Array.isArray(list)) return;

    const keep = new Map(); // key -> hp
    for (const d of list) {
      if (!d) continue;
      const tx = Number(d.tx);
      const ty = Number(d.ty);
      const hp = Number(d.hp);
      if (!Number.isFinite(tx) || !Number.isFinite(ty)) continue;
      if (!Number.isFinite(hp) || hp <= 0) continue;
      keep.set(`${tx},${ty}`, hp);
    }

    // Sync tiles + HP cache.
    // Grid sizes are small, so a full scan is cheap and keeps logic simple.
    for (let ty = 0; ty < this.gridH; ty++) {
      const row = this.tiles[ty];
      const chars = row.split('');
      let changed = false;

      for (let tx = 0; tx < this.gridW; tx++) {
        const key = `${tx},${ty}`;
        const hp = keep.get(key);
        const isD = chars[tx] === 'D';

        if (hp != null) {
          // Server says this destructible still exists.
          if (!isD) { chars[tx] = 'D'; changed = true; }
          this.destructHP.set(key, hp);
        } else {
          // Server says no destructible here.
          if (isD) { chars[tx] = '.'; changed = true; }
          this.destructHP.delete(key);
        }
      }

      if (changed) this.tiles[ty] = chars.join('');
    }
  }

  circleCollidesWithGrid(x, y, r, blockFences = true) {
    // Shared collision routine (matches server).
    return circleCollidesWithGridShared((tx, ty) => this.tileAt(tx, ty), x, y, r, blockFences, TILE);
  }
}
