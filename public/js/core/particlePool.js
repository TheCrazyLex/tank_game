/**
 * Particle Object Pool - Reduces GC pressure by reusing particle objects.
 *
 * Instead of creating new particle objects and letting them get garbage collected,
 * we maintain a pool of reusable objects. When a particle "dies", it goes back
 * to the pool. When we need a new particle, we grab one from the pool.
 *
 * This eliminates the repeated allocations and splice() operations that cause
 * GC pauses during heavy combat.
 */

const MAX_POOL_SIZE = 512;
const MAX_ACTIVE = 1024;

// Pool of inactive particle objects ready for reuse
const _pool = [];

// Pre-allocate some particles
for (let i = 0; i < 128; i++) {
  _pool.push(_createEmptyParticle());
}

function _createEmptyParticle() {
  return {
    kind: '',
    x: 0,
    y: 0,
    vx: 0,
    vy: 0,
    life: 0,
    ttl: 0,
    size: 0,
    col: null,
    ang: 0,
    angV: 0,
    w: 0,
    h: 0,
    stroke: null,
    _active: false,
  };
}

/**
 * Acquire a particle from the pool (or create new if pool is empty).
 * Returns an object that should be configured with particle properties.
 */
function acquireParticle() {
  if (_pool.length > 0) {
    const p = _pool.pop();
    p._active = true;
    return p;
  }
  const p = _createEmptyParticle();
  p._active = true;
  return p;
}

/**
 * Release a particle back to the pool for reuse.
 */
function releaseParticle(p) {
  if (!p || !p._active) return;

  p._active = false;

  // Reset to defaults to avoid stale data
  p.kind = '';
  p.x = 0;
  p.y = 0;
  p.vx = 0;
  p.vy = 0;
  p.life = 0;
  p.ttl = 0;
  p.size = 0;
  p.col = null;
  p.ang = 0;
  p.angV = 0;
  p.w = 0;
  p.h = 0;
  p.stroke = null;

  if (_pool.length < MAX_POOL_SIZE) {
    _pool.push(p);
  }
  // If pool is full, let GC collect this one
}

/**
 * Spawn a particle into an array, using pooled objects.
 * This is a drop-in replacement for particles.push({ ... }).
 *
 * @param {Array} particles - The active particles array
 * @param {string} kind - Particle type
 * @param {number} x - X position
 * @param {number} y - Y position
 * @param {number} vx - X velocity
 * @param {number} vy - Y velocity
 * @param {number} life - Lifetime in seconds
 * @param {object} extra - Additional properties (size, col, ang, etc.)
 * @returns {object} The particle object (for reference if needed)
 */
export function spawnPooled(particles, kind, x, y, vx, vy, life, extra = null) {
  // Safety cap to prevent runaway particle counts
  if (particles.length >= MAX_ACTIVE) {
    // Remove oldest particles to make room
    const toRemove = particles.length - MAX_ACTIVE + 10;
    for (let i = 0; i < toRemove && particles.length > 0; i++) {
      const old = particles.shift();
      releaseParticle(old);
    }
  }

  const p = acquireParticle();
  p.kind = kind;
  p.x = x;
  p.y = y;
  p.vx = vx;
  p.vy = vy;
  p.life = life;
  p.ttl = life;

  if (extra) {
    if (extra.size !== undefined) p.size = extra.size;
    if (extra.col !== undefined) p.col = extra.col;
    if (extra.ang !== undefined) p.ang = extra.ang;
    if (extra.angV !== undefined) p.angV = extra.angV;
    if (extra.w !== undefined) p.w = extra.w;
    if (extra.h !== undefined) p.h = extra.h;
    if (extra.stroke !== undefined) p.stroke = extra.stroke;
  }

  particles.push(p);
  return p;
}

/**
 * Update particles and remove dead ones, returning them to the pool.
 * This replaces the pattern of splice() in a backward loop.
 *
 * @param {Array} particles - The active particles array
 * @param {number} dt - Delta time in seconds
 */
export function updatePooledParticles(particles, dt) {
  let writeIdx = 0;

  for (let i = 0; i < particles.length; i++) {
    const p = particles[i];

    p.life -= dt;
    p.x += p.vx * dt;
    p.y += p.vy * dt;
    p.vx *= 0.96;
    p.vy *= 0.96;

    if (p.angV) {
      p.ang = (p.ang || 0) + p.angV * dt;
      p.angV *= 0.98;
    }

    if (p.life > 0) {
      // Keep this particle
      if (writeIdx !== i) {
        particles[writeIdx] = p;
      }
      writeIdx++;
    } else {
      // Return to pool
      releaseParticle(p);
    }
  }

  // Truncate array in place (no splice, just length adjustment)
  particles.length = writeIdx;
}

/**
 * Clear all particles from an array, returning them to the pool.
 */
export function clearPooledParticles(particles) {
  for (const p of particles) {
    releaseParticle(p);
  }
  particles.length = 0;
}

/**
 * Get pool statistics for debugging.
 */
