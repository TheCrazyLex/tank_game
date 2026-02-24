import { ITEM_DEFS } from '../../shared/items.js';
import { TILE } from '../../shared/constants.js';

export function initItems(sim) {
  // --- Items (rare multiplayer pickups) ---
  // Items spawn at designated locations in the map definition (some flagged
  // "secret"). The server is authoritative for spawns + pickups.
  sim.items = [];
  // IDs are strings for consistent comparison across client/server.
  sim._nextItemId = 1;
  sim._lastItemType = null;

  // Precompute spawn points in world coords.
  sim.itemSpawns = (sim.map.itemSpawns || []).map(s => ({
    x: (s.x + 0.5) * TILE,
    y: (s.y + 0.5) * TILE,
    secret: !!s.secret,
    tx: s.x,
    ty: s.y,
  }));

  // A little initial delay so the first few seconds stay pure.
  sim._itemSpawnT = 12.0 + Math.random() * 6.0;
  sim._itemTtl = 13.5;
}

function isItemTilePassable(sim, tx, ty) {
  const t = sim.tileAt(tx, ty);
  return t === '.' || t === 'I';
}

function itemSpawnClear(sim, sp) {
  if (!sp) return false;
  if (!isItemTilePassable(sim, sp.tx, sp.ty)) return false;
  return true;
}

function pickItemType(secret) {
  // Secret spawns skew slightly toward more "impactful" buffs.
  const table = secret
    ? [
      ['shield', 0.28],
      ['overclock', 0.26],
      ['dash', 0.20],
      ['speed', 0.14],
      ['repair', 0.12],
    ]
    : [
      ['repair', 0.30],
      ['dash', 0.24],
      ['overclock', 0.18],
      ['shield', 0.15],
      ['speed', 0.13],
    ];

  const r = Math.random();
  let acc = 0;
  for (const [k, w] of table) {
    acc += Number(w);
    if (r <= acc) return k;
  }
  return table[table.length - 1][0];
}

function pickItemSpawn(sim, { preferSecret = false } = {}) {
  const all = sim.itemSpawns || [];
  if (all.length === 0) return null;

  let candidates = all.filter(s => (preferSecret ? s.secret : !s.secret));
  if (candidates.length === 0) candidates = all;

  // Remove invalid (blocked) spawn points.
  candidates = candidates.filter(sp => itemSpawnClear(sim, sp));
  if (candidates.length === 0) return null;

  // Try to avoid spawning right on top of a tank.
  const alive = [...sim.tanks.values()].filter(t => t.alive);
  const minDist = 110;
  const far = candidates.filter(sp => alive.every(t => Math.hypot(t.x - sp.x, t.y - sp.y) > minDist));
  if (far.length > 0) candidates = far;

  // Fairness: prefer points with similar distance to both players.
  const p1 = [...sim.tanks.values()].find(t => t.role === 'p1');
  const p2 = [...sim.tanks.values()].find(t => t.role === 'p2');
  const s1x = p1 ? p1.x : (sim.map.spawns.p1.x + 0.5) * TILE;
  const s1y = p1 ? p1.y : (sim.map.spawns.p1.y + 0.5) * TILE;
  const s2x = p2 ? p2.x : (sim.map.spawns.p2.x + 0.5) * TILE;
  const s2y = p2 ? p2.y : (sim.map.spawns.p2.y + 0.5) * TILE;

  candidates.sort((a, b) => {
    const da = Math.abs(Math.hypot(a.x - s1x, a.y - s1y) - Math.hypot(a.x - s2x, a.y - s2y));
    const db = Math.abs(Math.hypot(b.x - s1x, b.y - s1y) - Math.hypot(b.x - s2x, b.y - s2y));
    return da - db;
  });

  const pickFrom = candidates.slice(0, Math.min(3, candidates.length));
  return pickFrom[Math.floor(Math.random() * pickFrom.length)];
}

function spawnItemAt(sim, sp, type) {
  const def = ITEM_DEFS[type];
  if (!sp || !def) return;

  const it = {
    id: String(sim._nextItemId++),
    type,
    x: sp.x,
    y: sp.y,
    ttl: sim._itemTtl,
    secret: !!sp.secret,
  };
  sim.items.push(it);
  sim.events.push({
    type: 'item_spawn',
    item: { id: it.id, type: it.type, x: it.x, y: it.y },
    secret: it.secret,
  });
}

function applyItemToTank(sim, t, type) {
  const def = ITEM_DEFS[type];
  if (!t || !t.alive || !def) return;

  switch (type) {
    case 'repair':
      t.hp = t.maxHp;
      break;
    case 'shield':
      t.shield = 1;
      t.shieldT = def.duration;
      break;
    case 'overclock':
      t.overclockT = def.duration;
      break;
    case 'dash':
      t.dashBoostT = def.duration;
      // Instant gratification: you can dash immediately.
      t.dashCd = 0;
      break;
    case 'speed':
      t.speedBoostT = def.duration;
      break;
    default:
      break;
  }
}

export function stepItems(sim, dt) {
  // Tick down existing items + despawn.
  for (const it of sim.items) {
    it.ttl -= dt;
  }
  sim.items = sim.items.filter(it => it.ttl > 0);

  // Spawn cadence (rare by design).
  sim._itemSpawnT -= dt;
  if (sim._itemSpawnT <= 0 && sim.items.length === 0 && sim.itemSpawns.length > 0) {
    const hasSecret = sim.itemSpawns.some(s => s.secret);
    const wantSecret = hasSecret && Math.random() < 0.22;

    const sp = pickItemSpawn(sim, { preferSecret: wantSecret });
    if (sp) {
      const isSecret = !!sp.secret;
      let type = pickItemType(isSecret);

      // Mild "no repeats" bias so items feel more varied.
      if (type === sim._lastItemType && Math.random() < 0.65) {
        const t2 = pickItemType(isSecret);
        if (t2 !== type) type = t2;
      }
      sim._lastItemType = type;

      spawnItemAt(sim, sp, type);
      // Next spawn (longer than item TTL so items don't feel spammy).
      sim._itemSpawnT = 22.0 + Math.random() * 10.0;
    } else {
      // No eligible spawn (blocked by tanks/terrain). Retry soon.
      sim._itemSpawnT = 2.0;
    }
  } else if (sim._itemSpawnT <= 0) {
    // If we couldn't spawn (no spots / item still present), try again soon.
    sim._itemSpawnT = 2.0;
  }

  // Pickups
  if (sim.items.length === 0) return;

  const pickupR = 18;
  const pickedUpIds = new Set();

  for (const t of sim.tanks.values()) {
    if (!t.alive) continue;

    for (const it of sim.items) {
      if (pickedUpIds.has(it.id)) continue;
      const d = Math.hypot(t.x - it.x, t.y - it.y);
      if (d <= t.r + pickupR) {
        applyItemToTank(sim, t, it.type);
        sim.events.push({ type: 'item_pickup', id: t.id, item: it.type, x: it.x, y: it.y });
        pickedUpIds.add(it.id);
        break;
      }
    }
  }

  if (pickedUpIds.size > 0) {
    sim.items = sim.items.filter(it => !pickedUpIds.has(it.id));
  }
}
