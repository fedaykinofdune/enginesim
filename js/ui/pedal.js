/*
 * Vertical throttle pad. Drag up/down; releases to 0 unless "sticky" (hold & slow-mo modes,
 * where it acts as a load lever). Supports timed pulses for BLIP / LIMITER buttons.
 */
export class Pedal {
  constructor(el, fill, pct, onChange, onFirstTouch) {
    this.el = el; this.fillEl = fill; this.pctEl = pct; this.onChange = onChange;
    this.value = 0; this.sticky = false; this.hold = false; this.pulseT = 0;
    const setFromEvent = (e) => {
      const r = el.getBoundingClientRect();
      const v = 1 - (e.clientY - r.top - 10) / (r.height - 20);
      this.set(Math.max(0, Math.min(1, v)));
    };
    el.addEventListener('pointerdown', (e) => {
      onFirstTouch && onFirstTouch();
      el.setPointerCapture(e.pointerId); this.dragging = true; this.pulseT = 0;
      el.classList.add('active'); setFromEvent(e); e.preventDefault();
    });
    el.addEventListener('pointermove', (e) => { if (this.dragging) setFromEvent(e); });
    const end = () => {
      if (!this.dragging) return;
      this.dragging = false; el.classList.remove('active');
      if (!this.sticky && !this.hold) this.set(0);
    };
    el.addEventListener('pointerup', end); el.addEventListener('pointercancel', end);
    el.addEventListener('keydown', (e) => {
      if (e.key === 'ArrowUp') { this.set(Math.min(1, this.value + 0.1)); e.preventDefault(); }
      if (e.key === 'ArrowDown') { this.set(Math.max(0, this.value - 0.1)); e.preventDefault(); }
    });
  }
  setSticky(s) { this.sticky = s; this.hold = false; }
  set(v, fromKey) {
    v = Math.round(v * 100) / 100;
    if (v === this.value) return;
    this.value = v;
    this.fillEl.style.height = (v * 100) + '%';
    this.pctEl.textContent = Math.round(v * 100);
    this.el.setAttribute('aria-valuenow', String(Math.round(v * 100)));
    this.onChange(v);
  }
  /** Hold throttle at v for `sec` seconds, then release (BLIP / LIMITER buttons). */
  pulse(v, sec) { this.set(v); this.pulseT = sec; }
  tick(dt) {
    if (this.pulseT > 0) { this.pulseT -= dt; if (this.pulseT <= 0 && !this.dragging && !this.sticky) this.set(0); }
  }
}
