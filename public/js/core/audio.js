// Lightweight WebAudio sound design (no external assets).

export class AudioManager {
  constructor() {
    this._audio = null;
    this.enabled = true;

    // Persisted settings hook. Interpreted as a percentage (0..200).
    // Default is intentionally louder than early builds.
    this._sfxVolumePct = 180;

    // Base master gain. We multiply this by the percentage above.
    // This is the "character" volume for the whole game.
    this._baseMaster = 0.24;
  }

  setSfxVolumePct(pct) {
    const v = Number(pct);
    if (!Number.isFinite(v)) return;
    this._sfxVolumePct = Math.max(0, Math.min(200, v));

    // If audio is already initialized, apply immediately.
    if (this._audio && this._audio.master) {
      this._audio.master.gain.value = this._baseMaster * (this._sfxVolumePct / 100);
    }
  }

  getSfxVolumePct() {
    return this._sfxVolumePct;
  }

  ensure() {
    if (this._audio) return this._audio;
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return null;

    const ac = new AC();
    const master = ac.createGain();
    // Overall volume (multiplied by settings). Default is louder.
    master.gain.value = this._baseMaster * (this._sfxVolumePct / 100);
    master.connect(ac.destination);

    this._audio = { ac, master };
    return this._audio;
  }

  _resumeIfNeeded(a) {
    if (!a) return;
    if (a.ac.state === 'suspended') {
      a.ac.resume().catch(() => { });
    }
  }

  // Basic tone (optionally swept) with a simple envelope.
  tone({ type = 'sine', f0 = 440, f1 = null, dur = 0.08, gain = 0.2, attack = 0.001, release = 0.06, detune = 0 } = {}) {
    const a = this.ensure();
    if (!a || !this.enabled) return;
    this._resumeIfNeeded(a);

    const o = a.ac.createOscillator();
    const g = a.ac.createGain();

    o.type = type;
    o.detune.value = detune || 0;

    const t0 = a.ac.currentTime;
    const d = Math.max(0.02, Number(dur) || 0.08);

    // Frequency
    o.frequency.setValueAtTime(Math.max(20, f0 || 440), t0);
    if (f1 != null) {
      const target = Math.max(20, f1);
      // Exponential ramps sound nicer for pitch.
      o.frequency.exponentialRampToValueAtTime(target, t0 + d);
    }

    // Envelope
    const peak = Math.max(0.0001, gain ?? 0.2);
    g.gain.setValueAtTime(0.0001, t0);
    g.gain.exponentialRampToValueAtTime(peak, t0 + Math.max(0.0005, attack));
    g.gain.exponentialRampToValueAtTime(0.0001, t0 + d + Math.max(0.01, release));

    o.connect(g);
    g.connect(a.master);

    o.start(t0);
    o.stop(t0 + d + Math.max(0.02, release));
  }

  // Short noise burst (good for impacts/explosions).
  noise({ dur = 0.08, gain = 0.18, f0 = 9000, f1 = 1400, type = 'lowpass', q = 0.8 } = {}) {
    const a = this.ensure();
    if (!a || !this.enabled) return;
    this._resumeIfNeeded(a);

    const t0 = a.ac.currentTime;
    const d = Math.max(0.02, Number(dur) || 0.08);

    // Buffer of white noise
    const sr = a.ac.sampleRate;
    const len = Math.max(1, Math.floor(sr * d));
    const buf = a.ac.createBuffer(1, len, sr);
    const data = buf.getChannelData(0);
    for (let i = 0; i < len; i++) data[i] = (Math.random() * 2 - 1);

    const src = a.ac.createBufferSource();
    src.buffer = buf;

    const filter = a.ac.createBiquadFilter();
    filter.type = type;
    filter.Q.value = q;
    filter.frequency.setValueAtTime(Math.max(80, f0 || 9000), t0);
    filter.frequency.exponentialRampToValueAtTime(Math.max(80, f1 || 1400), t0 + d);

    const g = a.ac.createGain();
    const peak = Math.max(0.0001, gain ?? 0.18);
    g.gain.setValueAtTime(0.0001, t0);
    g.gain.exponentialRampToValueAtTime(peak, t0 + 0.002);
    g.gain.exponentialRampToValueAtTime(0.0001, t0 + d + 0.06);

    src.connect(filter);
    filter.connect(g);
    g.connect(a.master);

    src.start(t0);
    src.stop(t0 + d + 0.08);
  }

  // Helper for direct beep calls.
  beep(type, freq, dur, gain) {
    this.tone({ type: type || 'square', f0: freq || 440, dur: dur || 0.08, gain: gain ?? 0.25, attack: 0.001, release: 0.05 });
  }

  get sfx() {
    return {
      // UI
      click: () => {
        this.tone({ type: 'square', f0: 980, f1: 720, dur: 0.04, gain: 0.13, attack: 0.001, release: 0.03 });
      },

      lockOn: () => {
        // Crisp "lock" toggle.
        this.tone({ type: 'triangle', f0: 740, f1: 980, dur: 0.06, gain: 0.20, attack: 0.001, release: 0.05 });
        this.tone({ type: 'sine', f0: 1680, dur: 0.035, gain: 0.10, attack: 0.001, release: 0.03 });
      },

      lockOff: () => {
        // Short "unlock" drop.
        this.tone({ type: 'triangle', f0: 980, f1: 620, dur: 0.06, gain: 0.18, attack: 0.001, release: 0.05 });
      },

      // Tank actions
      shoot: () => {
        // "Pew" + tiny crisp noise.
        this.tone({ type: 'triangle', f0: 840, f1: 520, dur: 0.07, gain: 0.20, attack: 0.001, release: 0.04 });
        this.noise({ dur: 0.03, gain: 0.07, f0: 9000, f1: 5000, type: 'highpass', q: 0.7 });
      },

      bounce: () => {
        this.tone({ type: 'triangle', f0: 620, f1: 880, dur: 0.04, gain: 0.14, attack: 0.001, release: 0.03 });
      },

      // Impacts
      hit: () => {
        // Generic hit for spectators / non-local context.
        this.tone({ type: 'sawtooth', f0: 220, f1: 140, dur: 0.09, gain: 0.15, attack: 0.001, release: 0.06 });
        this.noise({ dur: 0.04, gain: 0.05, f0: 2600, f1: 900, type: 'lowpass', q: 0.7 });
      },

      hitThem: () => {
        // Clear, happy "hit confirm" ping (cuts through chaos).
        this.tone({ type: 'triangle', f0: 1180, f1: 1580, dur: 0.07, gain: 0.22, attack: 0.001, release: 0.05 });
        this.tone({ type: 'sine', f0: 2100, dur: 0.035, gain: 0.10, attack: 0.001, release: 0.03 });
        this.noise({ dur: 0.02, gain: 0.05, f0: 9000, f1: 5000, type: 'highpass', q: 0.8 });
      },

      hitMe: () => {
        // Urgent "hurt" thud (distinct from hit-confirm).
        this.tone({ type: 'sine', f0: 130, f1: 58, dur: 0.16, gain: 0.30, attack: 0.001, release: 0.12 });
        this.tone({ type: 'square', f0: 260, f1: 170, dur: 0.07, gain: 0.10, attack: 0.001, release: 0.06 });
        this.noise({ dur: 0.10, gain: 0.14, f0: 2400, f1: 600, type: 'lowpass', q: 0.9 });
      },

      boom: () => {
        // Low thump + noise burst.
        this.tone({ type: 'sine', f0: 92, f1: 44, dur: 0.22, gain: 0.28, attack: 0.001, release: 0.16 });
        this.noise({ dur: 0.16, gain: 0.14, f0: 4200, f1: 700, type: 'lowpass', q: 0.8 });
      },

      // Items
      powerup: () => {
        this.tone({ type: 'triangle', f0: 820, f1: 1140, dur: 0.08, gain: 0.15, attack: 0.001, release: 0.05 });
        setTimeout(() => this.tone({ type: 'triangle', f0: 1240, f1: 1520, dur: 0.07, gain: 0.13, attack: 0.001, release: 0.05 }), 60);
      },

      shieldBreak: () => {
        this.noise({ dur: 0.09, gain: 0.11, f0: 5200, f1: 900, type: 'bandpass', q: 1.1 });
        this.tone({ type: 'square', f0: 260, f1: 120, dur: 0.10, gain: 0.12, attack: 0.001, release: 0.08 });
      },

      // Round / UI stingers
      win: () => {
        this.tone({ type: 'triangle', f0: 880, f1: 1040, dur: 0.12, gain: 0.16, attack: 0.001, release: 0.08 });
        setTimeout(() => this.tone({ type: 'triangle', f0: 1040, f1: 1320, dur: 0.10, gain: 0.14, attack: 0.001, release: 0.08 }), 110);
      },

      countdown: (n = 3) => {
        // 3-2-1 tick (descending pitch)
        const map = { 3: 640, 2: 520, 1: 420 };
        const f = map[n] || 520;
        this.tone({ type: 'square', f0: f, dur: 0.06, gain: 0.22, attack: 0.001, release: 0.05 });
      },

      go: () => {
        // Quick upbeat "GO!" chirp.
        this.tone({ type: 'triangle', f0: 740, f1: 1240, dur: 0.12, gain: 0.30, attack: 0.001, release: 0.08 });
        this.noise({ dur: 0.04, gain: 0.10, f0: 7000, f1: 3000, type: 'highpass', q: 0.7 });
      },
    };
  }
}
