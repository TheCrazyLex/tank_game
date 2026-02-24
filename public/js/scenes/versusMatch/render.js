import { TAU } from '../../core/math.js';

export function render(scene) {
  const youId = scene.net.clientId;
  const me = scene.tanksById.get(youId) || null;
  const meAlive = me && me.alive ? me : null;
  const meRender = meAlive ? {
    ...meAlive,
    x: meAlive.x + (meAlive.renderOffX || 0),
    y: meAlive.y + (meAlive.renderOffY || 0),
  } : null;
  const others = [...scene.tanksById.values()].filter(t => t.id !== youId && t.alive);
  const projectiles = [...scene.projsById.values()];
  const items = [...scene.itemsById.values()];

  scene.renderer.frame({
    world: scene.world,
    camera: scene.camera,
    player: meRender,
    enemies: others,
    items,
    projectiles,
    particles: scene.particles,
    input: scene.input,
    mode: (scene.pauseOpen || !scene.running) ? 'paused' : 'playing',
    dt: 1 / 60, // Approximate frame time for visual effects
  });

  // --- On-canvas overlays (countdown, hit feedback) ---
  const ctx = scene.renderer.ctx;
  const rect = scene.renderer.canvas.getBoundingClientRect();
  const w = rect.width || window.innerWidth;
  const h = rect.height || window.innerHeight;

  // Round countdown - big, animated, color-coded
  if (scene.roundStartT > 0.05) {
    const n = Math.max(1, Math.ceil(scene.roundStartT));
    const text = String(n);
    // Progress within current second (0 = just started, 1 = about to switch)
    const frac = 1 - (scene.roundStartT - Math.floor(scene.roundStartT));
    // Scale animation: starts big, settles to normal
    const popScale = 1 + 0.25 * Math.pow(1 - frac, 3);
    // Color progression: red -> yellow -> green
    const colors = { 3: '#ff5555', 2: '#ffcc33', 1: '#44ff88' };
    const glows = { 3: '#ff2222', 2: '#ffaa00', 1: '#22ff66' };
    const col = colors[n] || '#ffffff';
    const glow = glows[n] || col;

    const baseSize = 180;
    const size = Math.round(baseSize * popScale);

    ctx.save();
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.font = `900 ${size}px system-ui, -apple-system, Segoe UI, Roboto, sans-serif`;

    // Outer glow layers
    ctx.shadowColor = glow;
    ctx.shadowBlur = 60;
    ctx.globalAlpha = 0.6;
    ctx.fillStyle = glow;
    ctx.fillText(text, w / 2, h / 2);

    // Dark outline for contrast
    ctx.shadowBlur = 0;
    ctx.globalAlpha = 0.5;
    ctx.lineWidth = 10;
    ctx.strokeStyle = '#000000';
    ctx.strokeText(text, w / 2, h / 2);

    // Main text
    ctx.globalAlpha = 1;
    ctx.fillStyle = col;
    ctx.fillText(text, w / 2, h / 2);

    // Inner bright highlight
    ctx.globalAlpha = 0.4;
    ctx.fillStyle = '#ffffff';
    ctx.fillText(text, w / 2, h / 2);
    ctx.restore();
  } else if (scene._goFlashT > 0.02) {
    const t = scene._goFlashT;
    const a = Math.min(1, t / 0.65);
    // Scale: starts big, shrinks as it fades
    const popScale = 1 + 0.3 * a;
    const baseSize = 160;
    const size = Math.round(baseSize * popScale);

    ctx.save();
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.font = `900 ${size}px system-ui, -apple-system, Segoe UI, Roboto, sans-serif`;

    // Green glow
    ctx.shadowColor = '#22ff88';
    ctx.shadowBlur = 70 * a;
    ctx.globalAlpha = 0.7 * a;
    ctx.fillStyle = '#22ff88';
    ctx.fillText('GO!', w / 2, h / 2);

    // Dark outline
    ctx.shadowBlur = 0;
    ctx.globalAlpha = 0.5 * a;
    ctx.lineWidth = 8;
    ctx.strokeStyle = '#000000';
    ctx.strokeText('GO!', w / 2, h / 2);

    // Main text
    ctx.globalAlpha = a;
    ctx.fillStyle = '#66ffaa';
    ctx.fillText('GO!', w / 2, h / 2);

    // Bright highlight
    ctx.globalAlpha = 0.5 * a;
    ctx.fillStyle = '#ffffff';
    ctx.fillText('GO!', w / 2, h / 2);
    ctx.restore();
  }

  // Lives remaining banner (after a kill)
  if (scene._livesBannerT > 0.001 && scene._livesBannerText) {
    const tot = 1.25;
    const t = scene._livesBannerT;
    const elapsed = tot - t;
    const fadeIn = 0.10;
    const fadeOut = 0.22;
    let a = 1;
    if (elapsed < fadeIn) a = elapsed / fadeIn;
    if (t < fadeOut) a = Math.min(a, t / fadeOut);
    a = Math.max(0, Math.min(1, a));

    const y = h * 0.22;
    ctx.save();
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.font = '800 46px system-ui, -apple-system, Segoe UI, Roboto, sans-serif';
    ctx.globalAlpha = 0.22 * a;
    ctx.fillStyle = '#000000';
    ctx.fillText(scene._livesBannerText, w / 2 + 4, y + 6);
    ctx.globalAlpha = 0.94 * a;
    ctx.fillStyle = scene._livesBannerCol || '#ffffff';
    ctx.fillText(scene._livesBannerText, w / 2, y);
    ctx.restore();
  }

  // "You hit them" marker (tiny and fast, near screen center)
  if (scene._hitMarkerT > 0.001) {
    const a = Math.min(1, scene._hitMarkerT / 0.22);
    const cx = w / 2;
    const cy = h / 2;
    const s = 15;
    ctx.save();
    ctx.globalAlpha = 0.85 * a;
    ctx.strokeStyle = '#eafff3';
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.moveTo(cx - s, cy - s);
    ctx.lineTo(cx - 3, cy - 3);
    ctx.moveTo(cx + s, cy - s);
    ctx.lineTo(cx + 3, cy - 3);
    ctx.moveTo(cx - s, cy + s);
    ctx.lineTo(cx - 3, cy + 3);
    ctx.moveTo(cx + s, cy + s);
    ctx.lineTo(cx + 3, cy + 3);
    // small center ring
    ctx.moveTo(cx + 6, cy);
    ctx.arc(cx, cy, 6, 0, TAU);
    ctx.stroke();
    ctx.restore();
  }
}
