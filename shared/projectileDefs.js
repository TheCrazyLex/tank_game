// shared/projectileDefs.js
//
// Projectile archetypes used in Versus.
// Common fields:
// - radius (px)
// - speed (px/s)
// - bounces (int)
// - ttl (seconds)
// - damage (int; direct-hit damage to tanks)
// - homing (turn-rate rad/s; 0 = none)
// - explode (radius px; 0 = none)
// - splashDamage (int; explosion damage to tanks)
// - trail (0/1)
// - destructDmg (damage to destructible tiles per impact; default 1)
// - splashDamagesTanks (explosion deals damage to tanks; default true)
//
// Optional fields:
// - splitAfter (seconds) + splitCount + splitAngle + splitKind
// - piercesProjectiles (bool): survives projectile-projectile collisions

export const PROJECTILE_DEFS = {
  bullet: {
    radius: 4,
    speed: 280,
    bounces: 1,
    ttl: 5.0,
    damage: 1,
    homing: 0,
    explode: 0,
    splashDamage: 0,
    trail: 0,
    destructDmg: 1,
  },

  bouncy: {
    radius: 4,
    speed: 240,
    bounces: 4,
    ttl: 7.0,
    damage: 1,
    homing: 0,
    explode: 0,
    splashDamage: 0,
    trail: 0,
    destructDmg: 1,
  },

  rocket_vs: {
    radius: 5,
    speed: 500,
    bounces: 0,
    ttl: 3.1,
    damage: 2,
    homing: 1.85,
    explode: 64,
    splashDamage: 1,
    trail: 1,
    destructDmg: 1,
    splashDamagesTanks: true,
  },

  shell: {
    radius: 6,
    speed: 430,
    bounces: 0,
    ttl: 2.6,
    damage: 2,
    homing: 0,
    explode: 78,
    splashDamage: 0,
    trail: 0,
    destructDmg: 1,
    splashDamagesTanks: false,
  },

  rail: {
    radius: 3,
    speed: 760,
    bounces: 0,
    ttl: 2.0,
    damage: 1,
    homing: 0,
    explode: 0,
    splashDamage: 0,
    trail: 0,
    destructDmg: 2,
  },

  splitter: {
    radius: 5,
    speed: 480,
    bounces: 0,
    ttl: 2.4,
    damage: 1,
    homing: 0,
    explode: 0,
    splashDamage: 0,
    trail: 0,
    destructDmg: 1,
    splitAfter: 0.38,
    splitCount: 2,
    splitAngle: 0.38,
    splitKind: 'shard',
  },

  shard: {
    radius: 3,
    speed: 620,
    bounces: 1,
    ttl: 1.5,
    damage: 1,
    homing: 0,
    explode: 0,
    splashDamage: 0,
    trail: 0,
    destructDmg: 1,
  },
};
