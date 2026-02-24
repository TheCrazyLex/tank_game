// --- Ambient Particles -----------------------------------------------------
// Floating dust, snow, embers etc. that create atmospheric depth.
// These are screen-space particles that drift slowly in the background.

import { TAU } from '../core/math.js';

const MAX_AMBIENT_PARTICLES = 80;

/**
 * Ambient particle pool - managed separately from game particles.
 * These persist across frames and respawn at edges.
 */
class AmbientParticleSystem {
  constructor() {
    this.particles = [];
    this.lastTheme = null;
    this.time = 0;
  }

  /**
   * Initialize particles for a given theme and screen size.
   */
  init(theme, viewW, viewH) {
    const density = theme?.dustDensity ?? 40;
    const count = Math.min(density, MAX_AMBIENT_PARTICLES);

    this.particles = [];
    for (let i = 0; i < count; i++) {
      this.particles.push(this._createParticle(theme, viewW, viewH, true));
    }
    this.lastTheme = theme;
  }

  _createParticle(theme, viewW, viewH, randomPos = false) {
    const speed = theme?.dustSpeed ?? 12;
    const isFalling = theme?.dustFall ?? false;
    const isGlitch = theme?.dustGlitch ?? false;

    let x, y, vx, vy;

    if (randomPos) {
      x = Math.random() * viewW;
      y = Math.random() * viewH;
    } else {
      // Spawn at edge
      const edge = Math.floor(Math.random() * 4);
      if (edge === 0) { x = -10; y = Math.random() * viewH; }
      else if (edge === 1) { x = viewW + 10; y = Math.random() * viewH; }
      else if (edge === 2) { x = Math.random() * viewW; y = -10; }
      else { x = Math.random() * viewW; y = viewH + 10; }
    }

    if (isFalling) {
      // Snow/frost - gentle fall with slight drift
      vx = (Math.random() - 0.5) * speed * 0.5;
      vy = speed * (0.5 + Math.random() * 0.5);
    } else if (isGlitch) {
      // Glitch particles - random teleport-like movement
      vx = (Math.random() - 0.5) * speed * 2;
      vy = (Math.random() - 0.5) * speed * 2;
    } else {
      // Standard dust - slow drift
      const angle = Math.random() * TAU;
      const s = speed * (0.3 + Math.random() * 0.7);
      vx = Math.cos(angle) * s;
      vy = Math.sin(angle) * s;
    }

    return {
      x, y, vx, vy,
      size: 1 + Math.random() * 2.5,
      alpha: 0.06 + Math.random() * 0.10,
      twinkle: Math.random() * TAU,
      glitchTimer: isGlitch ? Math.random() * 0.5 : 0,
    };
  }

  /**
   * Update particle positions. Call each frame.
   */
  update(dt, theme, viewW, viewH) {
    this.time += dt;
    const isGlitch = theme?.dustGlitch ?? false;

    for (const p of this.particles) {
      // Glitch particles randomly teleport
      if (isGlitch) {
        p.glitchTimer -= dt;
        if (p.glitchTimer <= 0) {
          p.x = Math.random() * viewW;
          p.y = Math.random() * viewH;
          p.glitchTimer = 0.1 + Math.random() * 0.4;
        }
      }

      p.x += p.vx * dt;
      p.y += p.vy * dt;
      p.twinkle += dt * 2;

      // Respawn if off-screen
      const margin = 20;
      if (p.x < -margin || p.x > viewW + margin ||
          p.y < -margin || p.y > viewH + margin) {
        const newP = this._createParticle(theme, viewW, viewH, false);
        Object.assign(p, newP);
      }
    }

    // Handle theme changes
    if (theme !== this.lastTheme) {
      this.init(theme, viewW, viewH);
    }
  }

  /**
   * Render ambient particles.
   */
  render(ctx, theme) {
    const color = theme?.dustColor ?? '#a0a8c0';
    const isGlitch = theme?.dustGlitch ?? false;
    const isFalling = theme?.dustFall ?? false;

    ctx.fillStyle = color;

    for (const p of this.particles) {
      // Subtle twinkle effect
      const twinkleAlpha = 0.7 + 0.3 * Math.sin(p.twinkle);
      ctx.globalAlpha = p.alpha * twinkleAlpha;

      if (isGlitch) {
        // Glitch: small rectangles with random aspect
        const w = p.size * (0.5 + Math.random() * 1.5);
        const h = p.size * (0.3 + Math.random() * 0.7);
        ctx.fillRect(p.x - w / 2, p.y - h / 2, w, h);
      } else if (isFalling) {
        // Snow: slightly larger, softer circles
        ctx.beginPath();
        ctx.arc(p.x, p.y, p.size * 1.2, 0, TAU);
        ctx.fill();
      } else {
        // Dust: simple circles
        ctx.beginPath();
        ctx.arc(p.x, p.y, p.size, 0, TAU);
        ctx.fill();
      }
    }

    ctx.globalAlpha = 1;
  }
}

// Singleton for easy use
let _instance = null;
export function getAmbientParticles() {
  if (!_instance) _instance = new AmbientParticleSystem();
  return _instance;
}
