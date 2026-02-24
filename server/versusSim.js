import { TILE, normalizeMatchSettings, cooldownDurationScale } from '../shared/constants.js';
import { initItems, stepItems } from './versusSim/items.js';
import { spawnProjectile, stepProjectiles } from './versusSim/projectiles.js';
import { spawnTanks, moveTank, damageTank, killTank, checkMatchEnd, stepTanks } from './versusSim/tanks.js';
import { tileAt, worldToTile, tileFrictionAt, tileSpeedMultAt, getConveyorForce, circleCollidesWithGrid, circleCollidesWithWorld, damageDestructible } from './versusSim/world.js';

export class VersusSim {
  constructor({ map, players, settings }) {
    this.map = map;
    this.players = players; // [{id, role, loadoutId}...]

    this.settings = settings || {};
    this.allowSelfKill = !!this.settings.allowSelfKill;

    // Shared rules for both players (configured in lobby)
    const normalized = normalizeMatchSettings(this.settings);
    this.livesPerPlayer = normalized.lives;
    this.maxHpPerLife = normalized.hp;
    this.baseSpeed = normalized.speed;
    this.cooldownScale = cooldownDurationScale(this.baseSpeed);

    // Timings (tuned for "feel")
    this.respawnDelay = 1.15; // seconds before a killed tank respawns (if lives remain)
    this.endDelay = 1.10;     // seconds to linger after last kill before match_end

    this._pendingOutcome = null;
    this._endT = 0;

    this.gridH = map.grid.length;
    this.gridW = map.grid[0].length;

    // Tiles are mutable (destructibles can be removed).
    this.tiles = map.grid.map(row => row.split(''));

    this.w = this.gridW * TILE;
    this.h = this.gridH * TILE;

    this.destructHP = new Map();
    for (let ty = 0; ty < this.gridH; ty++) {
      for (let tx = 0; tx < this.gridW; tx++) {
        if (this.tiles[ty][tx] === 'D') {
          this.destructHP.set(`${tx},${ty}`, 2);
        }
      }
    }


    this.tanks = new Map();
    this.projectiles = [];
    // Stable projectile ids so clients can smooth/interpolate projectiles reliably.
    // IDs are strings for consistent comparison across client/server.
    this._nextProjId = 1;

    this.events = [];
    this.time = 0;

    // Round intro countdown (server-authoritative). While this is > 0,
    // tanks can aim but cannot move/shoot/dash.
    this.roundStartT = 3.0;

    spawnTanks(this);
    initItems(this);
  }

  getInitialSnapshot() {
    this.events = [];
    return this.snapshot();
  }

  tileAt(tx, ty) {
    return tileAt(this, tx, ty);
  }

  worldToTile(x, y) {
    return worldToTile(this, x, y);
  }

  tileFrictionAt(x, y) {
    return tileFrictionAt(this, x, y);
  }

  tileSpeedMultAt(x, y) {
    return tileSpeedMultAt(this, x, y);
  }

  getConveyorForce(x, y) {
    return getConveyorForce(this, x, y);
  }

  circleCollidesWithGrid(x, y, r, blockFences = true) {
    return circleCollidesWithGrid(this, x, y, r, blockFences);
  }

  circleCollidesWithWorld(x, y, r, blockFences) {
    return circleCollidesWithWorld(this, x, y, r, blockFences);
  }

  damageDestructible(tx, ty, dmg) {
    return damageDestructible(this, tx, ty, dmg);
  }

  moveTank(t, dt) {
    return moveTank(this, t, dt);
  }

  _spawnProjectile(ownerId, kind, x, y, ang, spawnSeq = 0, opts = null) {
    return spawnProjectile(this, ownerId, kind, x, y, ang, spawnSeq, opts);
  }

  _stepItems(dt) {
    return stepItems(this, dt);
  }

  _damageTank(tankId, dmg, meta) {
    return damageTank(this, tankId, dmg, meta);
  }

  _killTank(tankId, meta) {
    return killTank(this, tankId, meta);
  }

  _checkMatchEnd() {
    return checkMatchEnd(this);
  }

  step(dt, inputsById) {
    this.time += dt;

    // If the match has already been decided, linger a bit so the final explosion
    // can "land" before we report done.
    if (this._endT > 0) {
      this._endT -= dt;
      if (this._endT <= 0 && this._pendingOutcome) {
        return { done: true, reason: this._pendingOutcome.reason, winnerId: this._pendingOutcome.winnerId };
      }
      return { done: false };
    }

    // Server-authoritative round intro (3-2-1). We intentionally freeze all
    // gameplay motion/shot simulation so both players start fairly even if one
    // has higher ping.
    if (this.roundStartT > 0) {
      const before = this.roundStartT;
      this.roundStartT = Math.max(0, this.roundStartT - dt);

      // Turret aim still updates so players can line up their first shot.
      for (const [id, t] of this.tanks.entries()) {
        if (!t.alive) continue;
        const inp = inputsById[id] || {};
        if (Number.isFinite(inp.aim)) t.turretAng = inp.aim;

        // Keep timers ticking so the HUD looks consistent.
        t.invul = Math.max(0, t.invul - dt);
        t.fireCd = Math.max(0, t.fireCd - dt);
        t.dashCd = Math.max(0, t.dashCd - dt);
        t.shieldT = Math.max(0, (t.shieldT || 0) - dt);
        if (t.shieldT <= 0) t.shield = 0;
        t.overclockT = Math.max(0, (t.overclockT || 0) - dt);
        t.dashBoostT = Math.max(0, (t.dashBoostT || 0) - dt);
      }

      // Optional lightweight countdown events for clients that want to sync SFX.
      const bn = Math.ceil(before);
      const an = Math.ceil(this.roundStartT);
      if (an !== bn) {
        if (an > 0) this.events.push({ type: 'countdown', n: an });
        else this.events.push({ type: 'countdown_go' });
      }

      return { done: false };
    }

    stepTanks(this, dt, inputsById);
    this._stepItems(dt);
    stepProjectiles(this, dt);

    return { done: false };
  }

  snapshot() {
    const events = this.events;
    this.events = [];
    // Send only destructibles that remain
    const destruct = [];
    for (const [key, hp] of this.destructHP.entries()) {
      const [tx, ty] = key.split(',').map(Number);
      destruct.push({ tx, ty, hp });
    }

    return {
      time: this.time,
      roundStartT: this.roundStartT,
      items: this.items.map(it => ({ id: it.id, type: it.type, x: it.x, y: it.y })),
      tanks: [...this.tanks.values()].map(t => ({
        id: t.id,
        role: t.role,
        loadoutId: t.loadoutId,
        x: t.x,
        y: t.y,
        vx: t.vx,
        vy: t.vy,
        r: t.r,
        bodyAng: t.bodyAng,
        turretAng: t.turretAng,
        // Include dashT so clients can reconcile dash state precisely.
        // (Without this, client prediction can diverge mid-dash and never
        // fully converge for the local player under latency.)
        dashT: t.dashT,
        dashCd: t.dashCd,
        fireCd: t.fireCd,
        shield: t.shield || 0,
        shieldT: t.shieldT || 0,
        overclockT: t.overclockT || 0,
        dashBoostT: t.dashBoostT || 0,
        speedBoostT: t.speedBoostT || 0,
        invul: t.invul,
        alive: t.alive,
        hp: t.hp,
        maxHp: t.maxHp,
        lives: t.lives,
        respawnT: t.respawnT,
      })),
      projectiles: this.projectiles.map(p => ({
        id: p.id,
        ownerId: p.ownerId,
        kind: p.kind,
        x: p.x,
        y: p.y,
        vx: p.vx,
        vy: p.vy,
        r: p.r,
        bounces: p.bounces,
        spawnSeq: p.spawnSeq || 0,
      })),
      destruct,
      events,
    };
  }

  consumeEvents() {
    const e = this.events;
    this.events = [];
    return e;
  }
}
