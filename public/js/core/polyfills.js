export function polyfillRoundRect() {
  // Provide roundRect when missing.
  if (!CanvasRenderingContext2D.prototype.roundRect) {
    CanvasRenderingContext2D.prototype.roundRect = function (x, y, w, h, r) {
      const rr = Array.isArray(r) ? r : [r, r, r, r];
      const [r1, r2, r3, r4] = rr.map(v => Math.max(0, Math.min(v, Math.min(w, h) / 2)));
      this.beginPath();
      this.moveTo(x + r1, y);
      this.arcTo(x + w, y, x + w, y + h, r2);
      this.arcTo(x + w, y + h, x, y + h, r3);
      this.arcTo(x, y + h, x, y, r4);
      this.arcTo(x, y, x + w, y, r1);
      this.closePath();
      return this;
    };
  }
}
