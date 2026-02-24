// --- Weather Effects System ---
// Renders atmospheric weather effects based on theme settings.
// Supports: rain, storm (rain + lightning), blizzard, ash, mist, digital

const TAU = Math.PI * 2;

class WeatherSystem {
  constructor() {
    this.particles = [];
    this.lightningFlash = 0;
    this.lightningCooldown = 0;
    this.time = 0;
    this.mistPatches = [];
    this.scanlineOffset = 0;
  }

  update(dt, theme, viewW, viewH) {
    if (!theme?.weather) return;

    this.time += dt;
    const weather = theme.weather;

    // Update lightning for storm theme
    if (weather === 'storm' && theme.lightningFrequency) {
      this.lightningCooldown -= dt;
      if (this.lightningCooldown <= 0 && Math.random() < theme.lightningFrequency) {
        this.lightningFlash = 0.12 + Math.random() * 0.08;
        this.lightningCooldown = 0.5 + Math.random() * 2;
      }
      this.lightningFlash = Math.max(0, this.lightningFlash - dt * 8);
    }

    // Update scanline offset for cyber theme
    if (weather === 'digital') {
      this.scanlineOffset = (this.scanlineOffset + dt * 30) % 4;
    }

    // Update mist patches
    if (weather === 'mist') {
      this._updateMist(dt, theme, viewW, viewH);
    }

    // Spawn new particles based on weather type
    const targetCount = this._getTargetParticleCount(weather, theme, viewW, viewH);

    while (this.particles.length < targetCount) {
      this._spawnParticle(weather, theme, viewW, viewH);
    }

    // Update existing particles
    for (let i = this.particles.length - 1; i >= 0; i--) {
      const p = this.particles[i];
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      p.life -= dt;

      // Remove dead or off-screen particles
      if (p.life <= 0 || p.y > viewH + 50 || p.y < -50 || p.x < -50 || p.x > viewW + 50) {
        this.particles.splice(i, 1);
      }
    }
  }

  _getTargetParticleCount(weather, theme, viewW, viewH) {
    const area = (viewW * viewH) / (1000 * 700);
    switch (weather) {
      case 'rain':
        return Math.floor((theme.rainIntensity || 0.5) * 100 * area);
      case 'storm':
        return Math.floor((theme.rainIntensity || 1.0) * 150 * area);
      case 'blizzard':
        return Math.floor((theme.snowIntensity || 1.0) * 120 * area);
      case 'ash':
        return Math.floor((theme.ashIntensity || 0.8) * 80 * area);
      case 'mist':
        return Math.floor((theme.mistIntensity || 0.7) * 40 * area);
      case 'digital':
        return Math.floor((theme.digitalRainIntensity || 0.6) * 60 * area);
      default:
        return 0;
    }
  }

  _spawnParticle(weather, theme, viewW, viewH) {
    const p = {
      x: Math.random() * (viewW + 100) - 50,
      y: -20 - Math.random() * 50,
      vx: 0,
      vy: 0,
      life: 0,
      size: 1,
      alpha: 1,
      color: '#ffffff',
      type: weather,
    };

    switch (weather) {
      case 'rain':
      case 'storm': {
        const speed = theme.rainSpeed || 700;
        const windAngle = weather === 'storm' ? 0.15 : 0.05;
        p.vy = speed * (0.8 + Math.random() * 0.4);
        p.vx = p.vy * windAngle * (Math.random() - 0.3);
        p.life = 2;
        p.size = 1 + Math.random() * 1.5;
        p.length = 8 + Math.random() * 12;
        p.alpha = 0.3 + Math.random() * 0.3;
        p.color = theme.rainColor || '#6080b0';
        break;
      }

      case 'blizzard': {
        const wind = theme.windStrength || 0.6;
        p.vy = 80 + Math.random() * 120;
        p.vx = 150 * wind + Math.random() * 100 * wind;
        p.life = 4;
        p.size = 2 + Math.random() * 3;
        p.alpha = 0.5 + Math.random() * 0.4;
        p.color = theme.snowColor || '#ffffff';
        p.wobble = Math.random() * TAU;
        p.wobbleSpeed = 2 + Math.random() * 3;
        break;
      }

      case 'ash': {
        const isEmber = Math.random() < (theme.emberChance || 0.15);
        if (isEmber) {
          // Rising ember
          p.y = viewH + 20;
          p.vy = -(80 + Math.random() * 60);
          p.vx = (Math.random() - 0.5) * 40;
          p.life = 2 + Math.random() * 2;
          p.size = 2 + Math.random() * 2;
          p.alpha = 0.7 + Math.random() * 0.3;
          p.color = theme.emberColor || '#ff6600';
          p.type = 'ember';
          p.flicker = Math.random() * TAU;
        } else {
          // Falling ash
          p.vy = 30 + Math.random() * 50;
          p.vx = (Math.random() - 0.5) * 30;
          p.life = 5 + Math.random() * 3;
          p.size = 2 + Math.random() * 3;
          p.alpha = 0.3 + Math.random() * 0.3;
          p.color = theme.ashColor || '#804020';
          p.rotation = Math.random() * TAU;
          p.rotationSpeed = (Math.random() - 0.5) * 2;
        }
        break;
      }

      case 'mist': {
        // Small floating particles in mist
        p.x = Math.random() * viewW;
        p.y = Math.random() * viewH;
        p.vy = -5 - Math.random() * 10;
        p.vx = (Math.random() - 0.5) * 20;
        p.life = 3 + Math.random() * 4;
        p.size = 3 + Math.random() * 5;
        p.alpha = 0.15 + Math.random() * 0.15;
        p.color = theme.mistColor || '#40a030';
        break;
      }

      case 'digital': {
        // Matrix-style digital rain
        p.vy = 200 + Math.random() * 300;
        p.vx = 0;
        p.life = 1.5 + Math.random() * 1.5;
        p.size = 8 + Math.random() * 4;
        p.alpha = 0.4 + Math.random() * 0.4;
        p.color = theme.digitalRainColor || '#00ff88';
        p.char = String.fromCharCode(0x30A0 + Math.floor(Math.random() * 96)); // Katakana
        p.charTimer = 0;
        break;
      }
    }

    this.particles.push(p);
  }

  _updateMist(dt, theme, viewW, viewH) {
    // Spawn mist patches if needed
    const targetPatches = Math.floor((theme.mistIntensity || 0.7) * 6);
    while (this.mistPatches.length < targetPatches) {
      this.mistPatches.push({
        x: Math.random() * viewW,
        y: Math.random() * viewH,
        radius: 60 + Math.random() * 80,
        alpha: 0,
        targetAlpha: 0.1 + Math.random() * 0.15,
        vx: (Math.random() - 0.5) * 15,
        vy: -5 - Math.random() * 10,
        life: 8 + Math.random() * 6,
      });
    }

    // Update mist patches
    for (let i = this.mistPatches.length - 1; i >= 0; i--) {
      const m = this.mistPatches[i];
      m.x += m.vx * dt;
      m.y += m.vy * dt;
      m.life -= dt;

      // Fade in/out
      if (m.life > 2) {
        m.alpha = Math.min(m.alpha + dt * 0.3, m.targetAlpha);
      } else {
        m.alpha = Math.max(m.alpha - dt * 0.15, 0);
      }

      if (m.life <= 0 || m.alpha <= 0) {
        this.mistPatches.splice(i, 1);
      }
    }
  }

  render(ctx, theme, viewW, viewH) {
    if (!theme?.weather) return;

    const weather = theme.weather;

    // Render lightning flash overlay
    if (this.lightningFlash > 0) {
      ctx.globalAlpha = this.lightningFlash * 0.8;
      ctx.fillStyle = theme.lightningColor || '#ffffff';
      ctx.fillRect(0, 0, viewW, viewH);
      ctx.globalAlpha = 1;
    }

    // Render mist patches (behind particles)
    if (weather === 'mist') {
      this._renderMist(ctx, theme);
    }

    // Render particles
    for (const p of this.particles) {
      this._renderParticle(ctx, p);
    }

    // Render scanlines for cyber theme
    if (weather === 'digital' && theme.scanlineAlpha) {
      this._renderScanlines(ctx, theme, viewW, viewH);
    }
  }

  _renderParticle(ctx, p) {
    ctx.globalAlpha = p.alpha * (p.life > 0.5 ? 1 : p.life * 2);

    switch (p.type) {
      case 'rain':
      case 'storm': {
        // Rain drops as angled lines
        ctx.strokeStyle = p.color;
        ctx.lineWidth = p.size;
        ctx.lineCap = 'round';
        ctx.beginPath();
        const angle = Math.atan2(p.vy, p.vx);
        const len = p.length;
        ctx.moveTo(p.x, p.y);
        ctx.lineTo(p.x - Math.cos(angle) * len, p.y - Math.sin(angle) * len);
        ctx.stroke();
        break;
      }

      case 'blizzard': {
        // Snowflakes with wobble
        const wobbleX = Math.sin(this.time * p.wobbleSpeed + p.wobble) * 3;
        ctx.fillStyle = p.color;
        ctx.beginPath();
        ctx.arc(p.x + wobbleX, p.y, p.size, 0, TAU);
        ctx.fill();
        break;
      }

      case 'ash': {
        // Ash flakes (irregular shapes)
        ctx.fillStyle = p.color;
        ctx.save();
        ctx.translate(p.x, p.y);
        ctx.rotate(p.rotation || 0);
        ctx.fillRect(-p.size / 2, -p.size / 3, p.size, p.size * 0.6);
        ctx.restore();
        // Update rotation
        if (p.rotationSpeed) p.rotation += p.rotationSpeed * 0.016;
        break;
      }

      case 'ember': {
        // Glowing embers
        const flicker = 0.7 + 0.3 * Math.sin(this.time * 15 + (p.flicker || 0));
        ctx.globalAlpha = p.alpha * flicker * (p.life > 0.5 ? 1 : p.life * 2);

        // Outer glow
        ctx.fillStyle = p.color;
        ctx.globalAlpha *= 0.3;
        ctx.beginPath();
        ctx.arc(p.x, p.y, p.size * 2, 0, TAU);
        ctx.fill();

        // Core
        ctx.globalAlpha = p.alpha * flicker;
        ctx.fillStyle = '#ffcc44';
        ctx.beginPath();
        ctx.arc(p.x, p.y, p.size, 0, TAU);
        ctx.fill();
        break;
      }

      case 'mist': {
        // Floating mist particles
        ctx.fillStyle = p.color;
        ctx.beginPath();
        ctx.arc(p.x, p.y, p.size, 0, TAU);
        ctx.fill();
        break;
      }

      case 'digital': {
        // Matrix-style characters
        ctx.fillStyle = p.color;
        ctx.font = `${p.size}px monospace`;
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';

        // Occasionally change character
        p.charTimer -= 0.016;
        if (p.charTimer <= 0) {
          p.char = String.fromCharCode(0x30A0 + Math.floor(Math.random() * 96));
          p.charTimer = 0.1 + Math.random() * 0.2;
        }

        // Draw with glow effect
        ctx.shadowColor = p.color;
        ctx.shadowBlur = 8;
        ctx.fillText(p.char, p.x, p.y);
        ctx.shadowBlur = 0;
        break;
      }
    }

    ctx.globalAlpha = 1;
  }

  _renderMist(ctx, theme) {
    for (const m of this.mistPatches) {
      const gradient = ctx.createRadialGradient(m.x, m.y, 0, m.x, m.y, m.radius);
      gradient.addColorStop(0, `rgba(${this._hexToRgb(theme.mistColor || '#40a030')}, ${m.alpha})`);
      gradient.addColorStop(1, `rgba(${this._hexToRgb(theme.mistColor || '#40a030')}, 0)`);

      ctx.fillStyle = gradient;
      ctx.beginPath();
      ctx.arc(m.x, m.y, m.radius, 0, TAU);
      ctx.fill();
    }
  }

  _renderScanlines(ctx, theme, viewW, viewH) {
    ctx.globalAlpha = theme.scanlineAlpha || 0.06;
    ctx.fillStyle = '#000000';

    const lineHeight = 2;
    const gap = 2;
    const offset = Math.floor(this.scanlineOffset);

    for (let y = offset; y < viewH; y += lineHeight + gap) {
      ctx.fillRect(0, y, viewW, lineHeight);
    }

    ctx.globalAlpha = 1;
  }

  _hexToRgb(hex) {
    const result = /^#?([a-f\d]{2})([a-f\d]{2})([a-f\d]{2})$/i.exec(hex);
    if (result) {
      return `${parseInt(result[1], 16)}, ${parseInt(result[2], 16)}, ${parseInt(result[3], 16)}`;
    }
    return '100, 100, 100';
  }

  reset() {
    this.particles = [];
    this.mistPatches = [];
    this.lightningFlash = 0;
    this.lightningCooldown = 0;
  }
}

// Singleton instance
export const weatherSystem = new WeatherSystem();
