export const TILE = 48;
export const TAU = Math.PI * 2;

export const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
export const lerp = (a, b, t) => a + (b - a) * t;

export function angleDiff(target, current) {
  let d = ((target - current + Math.PI) % TAU + TAU) % TAU - Math.PI;
  if (Number.isNaN(d)) d = 0;
  return d;
}

export function norm(x, y) {
  const l = Math.hypot(x, y);
  if (!l) return { x: 0, y: 0 };
  return { x: x / l, y: y / l };
}

// Match settings defaults and ranges (shared between client and server)
export const MATCH_SETTINGS = {
  lives: { min: 1, max: 9, def: 2 },
  hp: { min: 1, max: 6, def: 3 },
  speed: { min: 100, max: 300, def: 210 },
};

/**
 * Convert room speed into cooldown duration scaling.
 * 1.0 at default speed; higher speed shortens cooldowns, lower speed lengthens them.
 * @param {number} speed - Active match speed
 * @param {number} [baseSpeed=MATCH_SETTINGS.speed.def] - Baseline speed that maps to 1.0
 * @returns {number}
 */
export function cooldownDurationScale(speed, baseSpeed = MATCH_SETTINGS.speed.def) {
  const s = Number(speed);
  const b = Number(baseSpeed);
  if (!Number.isFinite(s) || s <= 0 || !Number.isFinite(b) || b <= 0) return 1;
  return b / s;
}

/**
 * Normalize match settings to valid ranges with defaults.
 * @param {object} raw - Raw settings object
 * @returns {object} Normalized settings
 */
export function normalizeMatchSettings(raw = {}) {
  const coerce = (v, { min, max, def }) => {
    const n = Number(v);
    if (!Number.isFinite(n)) return def;
    const i = Math.trunc(n);
    if (i < min) return min;
    if (i > max) return max;
    return i;
  };

  return {
    lives: coerce(raw.lives, MATCH_SETTINGS.lives),
    hp: coerce(raw.hp, MATCH_SETTINGS.hp),
    speed: coerce(raw.speed, MATCH_SETTINGS.speed),
  };
}
