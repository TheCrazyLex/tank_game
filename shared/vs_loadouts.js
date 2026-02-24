// shared/vs_loadouts.js

// Versus loadouts.
//
// UI fields:
// - icon: shown in lobby cards
// - accentColor: CSS color used for the card border/glow
// - perkText: short one-liner for quick scanning
//
// Projectile speed:
// - speedMult: projectile speed as a multiple of tank base speed
//   e.g., speedMult 1.35 at tank speed 230 = 310 px/s projectile
//   This ensures projectiles scale proportionally with tank speed settings.

export const VS_LOADOUTS = [
  {
    id: 'classic',
    name: 'Classic',
    icon: '🎯',
    accentColor: '#3ad77e',
    perkText: 'Fast reload · 1 bounce',
    keywords: ['Baseline', 'Fast reload', '1 bounce'],
    description: 'Baseline · Fast reload · 1 bounce',
    projectile: 'bullet',
    fireEvery: 0.34,
    speedMult: 1.35,  // Baseline: trackable but not trivial
  },
  {
    id: 'bouncer',
    name: 'Bouncer',
    icon: '🔁',
    accentColor: '#b857d7',
    perkText: '3 bounces · bank shots',
    keywords: ['Bank shots', '3 bounces', 'Slow reload'],
    description: 'Bank shots · 3 bounces · Slow reload',
    projectile: 'bouncy',
    fireEvery: 0.46,
    speedMult: 1.05,  // Slow - geometry/bounces are the threat, not speed
  },
  {
    id: 'rocketeer',
    name: 'Rocketeer',
    icon: '🚀',
    accentColor: '#1fa7a9',
    perkText: 'Homing · splash damage',
    keywords: ['Homing', 'Splash', 'Very slow'],
    description: 'Homing · Splash · Very slow',
    projectile: 'rocket_vs',
    fireEvery: 0.76,
    speedMult: 1.45,  // Reduced significantly - homing compensates
  },
  {
    id: 'heavy',
    name: 'Heavy',
    icon: '💥',
    accentColor: '#3a8fd7',
    perkText: 'Direct-hit boom · clears cover',
    keywords: ['Big shell', 'Chips cover', 'Slow'],
    description: 'Big shell · Chips cover · Slow',
    projectile: 'shell',
    fireEvery: 0.65,
    speedMult: 1.55,  // Telegraphed, rewards prediction
  },
  {
    id: 'piercer',
    name: 'Piercer',
    icon: '⚡',
    accentColor: '#ffd35c',
    perkText: 'Deletes cover · very fast shot',
    keywords: ['Very fast', 'Breaks cover', 'Precision'],
    description: 'Very fast · Breaks cover · Precision',
    projectile: 'rail',
    fireEvery: 0.44,
    speedMult: 2.8,   // Fast sniper fantasy, punishes static play
  },
  {
    id: 'splitter',
    name: 'Splitter',
    icon: '🔱',
    accentColor: '#ff6a8a',
    perkText: 'Splits mid-air · tricky',
    keywords: ['Mid-air split', 'Traps', 'Control'],
    description: 'Mid-air split · Traps · Control',
    projectile: 'splitter',
    fireEvery: 0.52,
    speedMult: 1.35,  // Area denial, not speed - shards inherit proportionally
  },
];
