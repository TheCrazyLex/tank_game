const LS_SETTINGS = 'tankGameSettings_v1';

// Lightweight persisted settings (client-side only).
export class SettingsStore {
  constructor() {
    this.data = this.load();
  }

  load() {
    try {
      const raw = localStorage.getItem(LS_SETTINGS);
      if (!raw) {
        return { sfxVolumePct: 180 };
      }
      const d = JSON.parse(raw);
      if (!d || typeof d !== 'object') throw new Error('bad');
      const pct = Number(d.sfxVolumePct);
      return {
        sfxVolumePct: Number.isFinite(pct) ? Math.max(0, Math.min(200, pct)) : 180,
      };
    } catch {
      return { sfxVolumePct: 180 };
    }
  }

  save() {
    try {
      localStorage.setItem(LS_SETTINGS, JSON.stringify(this.data));
    } catch {}
  }

  setSfxVolumePct(pct) {
    const v = Number(pct);
    if (!Number.isFinite(v)) return;
    this.data.sfxVolumePct = Math.max(0, Math.min(200, v));
    this.save();
  }
}
