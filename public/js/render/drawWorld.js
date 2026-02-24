import { TILE } from '../core/constants.js';
import { TAU } from '../core/math.js';
import { resolveWorldTheme } from './themes.js';

export function drawWorldTiles(renderer, view, world) {
  const ctx = renderer.ctx;
  const theme = resolveWorldTheme(world?.theme);

  const minTx = Math.floor((-view.offX) / TILE) - 1;
  const minTy = Math.floor((-view.offY) / TILE) - 1;
  const maxTx = Math.floor((view.w - view.offX) / TILE) + 1;
  const maxTy = Math.floor((view.h - view.offY) / TILE) + 1;

  for (let ty = minTy; ty <= maxTy; ty++) {
    for (let tx = minTx; tx <= maxTx; tx++) {
      const t = world.tileAt(tx, ty);
      const x = tx * TILE + view.offX;
      const y = ty * TILE + view.offY;

      // floor
      const floorCol = ((tx + ty) & 1) ? (theme.floor2 || theme.floor) : theme.floor;
      ctx.fillStyle = floorCol;
      ctx.fillRect(x, y, TILE, TILE);

      if (t === '#') {
        // Ambient occlusion shadow (larger, softer)
        ctx.globalAlpha = 0.12;
        ctx.fillStyle = '#000000';
        ctx.fillRect(x + 1, y + 5, TILE - 2, TILE - 3);

        // Contact shadow (smaller, darker)
        ctx.globalAlpha = 0.28;
        ctx.fillStyle = theme.wallShadow || '#000000';
        ctx.fillRect(x + 4, y + 5, TILE - 8, TILE - 6);

        // Main wall body
        ctx.globalAlpha = 1;
        ctx.fillStyle = theme.wall;
        ctx.fillRect(x + 3, y + 3, TILE - 6, TILE - 6);

        // Top bevel highlight (simulates overhead light)
        ctx.globalAlpha = 0.18;
        ctx.fillStyle = '#ffffff';
        ctx.fillRect(x + 4, y + 4, TILE - 8, 2);

        // Left edge highlight
        ctx.globalAlpha = 0.08;
        ctx.fillRect(x + 4, y + 4, 2, TILE - 10);

        // Bottom/right shadow for depth
        ctx.globalAlpha = 0.22;
        ctx.fillStyle = theme.wallShadow || '#000000';
        ctx.fillRect(x + 3, y + TILE - 5, TILE - 6, 2);
        ctx.fillRect(x + TILE - 5, y + 5, 2, TILE - 10);

        ctx.globalAlpha = 1;
      } else if (t === 'D') {
        const hp = world.getDestructHP ? (world.getDestructHP(tx, ty) ?? 2) : 2;
        const damaged = hp < 2;

        // Ambient shadow
        ctx.globalAlpha = 0.10;
        ctx.fillStyle = '#000000';
        ctx.fillRect(x + 2, y + 6, TILE - 4, TILE - 5);

        // Main body
        ctx.globalAlpha = 1;
        ctx.fillStyle = damaged ? theme.destructLo : theme.destructHi;
        ctx.fillRect(x + 4, y + 4, TILE - 8, TILE - 8);

        // Top highlight
        ctx.globalAlpha = 0.15;
        ctx.fillStyle = '#ffffff';
        ctx.fillRect(x + 5, y + 5, TILE - 10, 2);

        // Bottom shadow
        ctx.globalAlpha = 0.25;
        ctx.fillStyle = theme.wallShadow || '#000000';
        ctx.fillRect(x + 4, y + TILE - 6, TILE - 8, 2);

        // Cracks - more visible when damaged
        ctx.globalAlpha = damaged ? 0.35 : 0.18;
        ctx.strokeStyle = theme.floorBevel || '#ffffff';
        ctx.lineWidth = damaged ? 1.5 : 1;
        ctx.beginPath();
        ctx.moveTo(x + 10, y + 14);
        ctx.lineTo(x + TILE - 12, y + TILE - 16);
        if (damaged) {
          ctx.moveTo(x + TILE - 14, y + 12);
          ctx.lineTo(x + 14, y + TILE - 14);
          ctx.moveTo(x + TILE / 2, y + 8);
          ctx.lineTo(x + TILE / 2 + 4, y + TILE - 10);
        }
        ctx.stroke();
        ctx.lineWidth = 1;
        ctx.globalAlpha = 1;
      } else if (t === 'F') {
        // Fence: blocks tanks only, not projectiles. Render it as light rails
        // so it shapes movement without creating "cover".
        ctx.globalAlpha = 0.75;
        ctx.fillStyle = theme.fence || '#5c6a86';
        // posts
        for (let i = 6; i <= TILE - 6; i += 10) {
          ctx.fillRect(x + i, y + 7, 2, TILE - 14);
        }
        // top/bottom rails
        ctx.globalAlpha = 0.55;
        ctx.fillRect(x + 6, y + 10, TILE - 12, 2);
        ctx.fillRect(x + 6, y + TILE - 12, TILE - 12, 2);

        ctx.globalAlpha = 0.22;
        ctx.fillStyle = theme.wallShadow || '#000000';
        ctx.fillRect(x + 6, y + 10, TILE - 12, 1);
        ctx.globalAlpha = 1;
      } else if (t === 'I') {
        ctx.fillStyle = theme.ice;
        ctx.fillRect(x + 2, y + 2, TILE - 4, TILE - 4);
        ctx.globalAlpha = 0.10;
        ctx.strokeStyle = theme.iceLine || '#ffffff';
        ctx.beginPath();
        ctx.moveTo(x + 8, y + TILE - 10);
        ctx.lineTo(x + TILE - 8, y + 10);
        ctx.stroke();
        ctx.beginPath();
        ctx.moveTo(x + 10, y + 12);
        ctx.lineTo(x + TILE - 10, y + TILE - 12);
        ctx.stroke();
        ctx.globalAlpha = 1;
      } else if (t === 'W') {
        // Enhanced water tile - beautiful animated waves and ripples
        const time = Date.now() * 0.001;
        const isToxic = theme.waterToxic;

        // Base water with slight gradient feel
        ctx.fillStyle = theme.water || '#1a2838';
        ctx.fillRect(x + 2, y + 2, TILE - 4, TILE - 4);

        // Wave patterns - 3 layered sine waves for natural motion
        ctx.strokeStyle = theme.waterRipple || '#3a5878';
        ctx.lineWidth = 1.5;

        for (let w = 0; w < 3; w++) {
          const wavePhase = time * (0.8 + w * 0.25) + tx * 0.4 + ty * 0.3 + w * 0.7;
          const waveY = y + TILE * (0.3 + w * 0.2);

          ctx.globalAlpha = 0.18 - w * 0.04;
          ctx.beginPath();
          ctx.moveTo(x + 4, waveY + Math.sin(wavePhase) * 2);
          for (let wx = 4; wx <= TILE - 4; wx += 4) {
            const wy = Math.sin(wavePhase + wx * 0.12) * (2 - w * 0.3);
            ctx.lineTo(x + wx, waveY + wy);
          }
          ctx.stroke();
        }

        // Ripple rings (2 staggered expanding circles)
        ctx.lineWidth = 1;
        for (let r = 0; r < 2; r++) {
          const ripplePhase = (time * 0.7 + tx * 0.25 + ty * 0.35 + r * 0.5) % 1;
          const rippleR = 3 + ripplePhase * 14;
          const rippleAlpha = 0.28 * (1 - ripplePhase);

          ctx.globalAlpha = rippleAlpha;
          ctx.beginPath();
          ctx.arc(x + TILE / 2, y + TILE / 2, rippleR, 0, TAU);
          ctx.stroke();
        }

        // Specular highlight (shimmering light reflection)
        ctx.globalAlpha = 0.15 + 0.08 * Math.sin(time * 2.5 + tx * 0.8);
        ctx.fillStyle = theme.waterHighlight || '#ffffff';
        ctx.beginPath();
        ctx.ellipse(x + TILE * 0.35, y + TILE * 0.32, 5, 2.5, -0.4, 0, TAU);
        ctx.fill();

        // Secondary smaller highlight
        ctx.globalAlpha = 0.08 + 0.05 * Math.sin(time * 1.8 + ty);
        ctx.beginPath();
        ctx.ellipse(x + TILE * 0.6, y + TILE * 0.55, 3, 1.5, 0.3, 0, TAU);
        ctx.fill();

        // Toxic water bubble effect
        if (isToxic && (tx + ty) % 2 === 0) {
          const bubblePhase = (time * 0.4 + tx * 0.3) % 1;
          if (bubblePhase < 0.6) {
            ctx.globalAlpha = 0.3 * (1 - bubblePhase / 0.6);
            ctx.fillStyle = theme.waterHighlight || '#50a030';
            ctx.beginPath();
            ctx.arc(x + TILE * 0.5, y + TILE * (0.7 - bubblePhase * 0.4), 2.5, 0, TAU);
            ctx.fill();
          }
        }

        ctx.lineWidth = 1;
        ctx.globalAlpha = 1;
      } else if (t === '>' || t === '<' || t === '^' || t === 'v') {
        // Conveyor belt tile - animated arrow pattern
        // Base conveyor
        ctx.fillStyle = theme.conveyor || '#2a2a32';
        ctx.fillRect(x + 2, y + 2, TILE - 4, TILE - 4);

        // Arrow direction
        ctx.fillStyle = theme.conveyorArrow || '#5a5a6a';
        ctx.globalAlpha = 0.8;

        const cx = x + TILE / 2;
        const cy = y + TILE / 2;
        const arrowSize = 8;

        ctx.save();
        ctx.translate(cx, cy);

        switch (t) {
          case '<': ctx.rotate(Math.PI); break;
          case '^': ctx.rotate(-Math.PI / 2); break;
          case 'v': ctx.rotate(Math.PI / 2); break;
        }

        // Draw two chevrons
        for (let i = -1; i <= 1; i += 2) {
          const ox = i * 10;
          ctx.beginPath();
          ctx.moveTo(ox - arrowSize, -arrowSize * 0.6);
          ctx.lineTo(ox + arrowSize * 0.3, 0);
          ctx.lineTo(ox - arrowSize, arrowSize * 0.6);
          ctx.fill();
        }

        ctx.restore();
        ctx.globalAlpha = 1;
      }
    }
  }
}
