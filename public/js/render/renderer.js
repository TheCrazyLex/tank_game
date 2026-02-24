import { drawWorldTiles } from './drawWorld.js';
import { drawItem } from './drawObjects.js';
import { drawTank } from './drawTank.js';
import { drawProjectile, drawTrails, updateTrails } from './drawProjectiles.js';
import { drawParticle } from './drawParticles.js';
import { drawHurtOverlay, drawHitMarker, drawCrosshair, drawVignette, drawColorTint } from './drawScreenFx.js';
import { getAmbientParticles } from './ambientParticles.js';
import { resolveWorldTheme } from './themes.js';
import { weatherSystem } from './weatherEffects.js';

export class Renderer {
  constructor(canvas, ctx) {
    this.canvas = canvas;
    this.ctx = ctx;
  }

  getView(camera) {
    const rect = this.canvas.getBoundingClientRect();
    const w = rect.width || window.innerWidth;
    const h = rect.height || window.innerHeight;

    let offX = w / 2 - (camera?.x || 0);
    let offY = h / 2 - (camera?.y || 0);

    if (camera?.shake) {
      offX += (Math.random() - 0.5) * camera.shake;
      offY += (Math.random() - 0.5) * camera.shake;
    }

    return { w, h, offX, offY };
  }

  frame({ world, camera, player, enemies, projectiles, particles, items, input, mode, screenFx, dt }) {
    const ctx = this.ctx;
    const view = this.getView(camera);
    const theme = resolveWorldTheme(world?.theme);

    // Background
    ctx.fillStyle = '#0e1014';
    ctx.fillRect(0, 0, view.w, view.h);

    // Ambient particles (background layer)
    const ambientSystem = getAmbientParticles();
    if (dt && mode !== 'paused') {
      ambientSystem.update(dt, theme, view.w, view.h);
    }
    ambientSystem.render(ctx, theme);

    // World tiles
    if (world) this.drawWorldTiles(view, world);

    // Items
    for (const it of (items || [])) this.drawItem(view, it);

    // Projectile trails (underneath projectiles)
    if (projectiles && dt) {
      updateTrails(projectiles, dt);
    }
    drawTrails(this, view);

    // Projectiles
    for (const p of (projectiles || [])) this.drawProjectile(view, p);

    // Ground-level particles (scorch marks - must be below tanks)
    for (const p of (particles || [])) {
      if (p.kind === 'scorch') this.drawParticle(view, p);
    }

    // Tanks
    if (player) this.drawTank(view, player);
    for (const e of (enemies || [])) this.drawTank(view, e);

    // Particles (above-ground effects)
    for (const p of (particles || [])) {
      if (p.kind !== 'scorch') this.drawParticle(view, p);
    }

    // Weather effects (rain, snow, ash, mist, digital rain, etc.)
    if (dt && mode !== 'paused') {
      weatherSystem.update(dt, theme, view.w, view.h);
    }
    weatherSystem.render(ctx, theme, view.w, view.h);

    // Vignette (always on, atmospheric)
    drawVignette(this, view, theme);

    // Color tint overlay
    drawColorTint(this, view, theme);

    // Screen-space feedback overlays
    if (mode === 'playing' && screenFx?.hurt > 0) {
      this.drawHurtOverlay(view, Number(screenFx.hurt) || 0);
    }

    if (mode === 'playing' && input) this.drawCrosshair(view, input);

    if (mode === 'playing' && input && screenFx?.hit > 0) {
      this.drawHitMarker(view, input, Number(screenFx.hit) || 0, String(screenFx.hitCol || '#ffffff'));
    }

    // Pause overlay
    if (mode === 'paused') {
      ctx.globalAlpha = 0.20;
      ctx.fillStyle = '#000000';
      ctx.fillRect(0, 0, view.w, view.h);
      ctx.globalAlpha = 1;
    }

    return view;
  }

  drawWorldTiles(view, world) {
    return drawWorldTiles(this, view, world);
  }

  drawItem(view, it) {
    return drawItem(this, view, it);
  }

  drawTank(view, t) {
    return drawTank(this, view, t);
  }

  drawProjectile(view, p) {
    return drawProjectile(this, view, p);
  }

  drawParticle(view, p) {
    return drawParticle(this, view, p);
  }

  drawHurtOverlay(view, hurtT) {
    return drawHurtOverlay(this, view, hurtT);
  }

  drawHitMarker(view, input, hitT, col = '#ffffff') {
    return drawHitMarker(this, view, input, hitT, col);
  }

  drawCrosshair(view, input) {
    return drawCrosshair(this, view, input);
  }
}
