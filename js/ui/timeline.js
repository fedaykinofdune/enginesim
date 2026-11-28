/*
 * Firing timeline (one row per bank, 0..720°), optional "at the collector" row when runner
 * lengths differ, and the per-cylinder stroke chips (tap = spark cut).
 */
const STROKES4 = [['FIRE', 's-fire'], ['OUT', 's-out'], ['IN', 's-in'], ['SQUEEZE', 's-sq']];

export class Timeline {
  constructor(root, { onKill }) { this.root = root; this.onKill = onKill; }

  build(engine, spec, derived) {
    this.spec = spec; this.derived = derived; this.cyc = derived.cyc;
    const cyc = this.cyc, n = spec.cyl.length;
    const multi = derived.bankRows.length > 1;
    const uel = spec.exhaust.group === 'all' && spec.cyl.some(c => c.extra > 0.05) && spec.exhaust.header !== 'open';
    this.uel = uel;
    const root = this.root;
    root.innerHTML = '';
    const head = document.createElement('div'); head.className = 'tl-head';
    head.innerHTML = `<span class="tl-title">${engine.tag}</span><span class="tl-axis">FIRING EVENTS / ${cyc}°</span>`;
    root.appendChild(head);
    this.heads = []; this.ticks = new Array(n); this.ghosts = new Array(n);
    const mkRow = (label, cls) => {
      const row = document.createElement('div'); row.className = 'tl-row ' + (cls || '');
      row.innerHTML = `<span class="rl">${label}</span><div class="track"><span class="playhead"></span></div>`;
      root.appendChild(row);
      const track = row.querySelector('.track');
      this.heads.push(row.querySelector('.playhead'));
      return track;
    };
    derived.bankRows.forEach((br, k) => {
      const track = mkRow(multi ? `BANK ${br.bank + 1}` : (n === 1 ? 'CYL' : 'FIRES'));
      br.cyl.forEach(c => {
        const t = document.createElement('span'); t.className = 'tick' + (k % 2 ? ' b1' : '');
        t.style.left = (c.fire / cyc * 100) + '%';
        t.innerHTML = `<span>${c.label}</span>`;
        t.title = `Cylinder ${c.label} fires at ${Math.round(c.fire)}°`;
        track.appendChild(t); this.ticks[c.index] = t;
      });
    });
    if (uel) {
      const track = mkRow('AT COLL.', 'col');
      derived.cyl.forEach(c => {
        const t = document.createElement('span'); t.className = 'tick ghost';
        t.innerHTML = `<span>${c.label}</span>`;
        track.appendChild(t); this.ghosts[c.index] = t;
      });
    }
    // chips
    const chips = document.createElement('div'); chips.className = 'chips';
    const cols = n <= 8 ? n : Math.ceil(n / 2);
    chips.style.gridTemplateColumns = `repeat(${cols}, minmax(0, 1fr))`;
    this.chips = derived.cyl.map((c, i) => {
      const b = document.createElement('button'); b.className = 'cchip';
      b.innerHTML = `<b>${c.label}</b><i>—</i>`;
      b.setAttribute('aria-label', `Cylinder ${c.label}: tap to cut spark`);
      b.addEventListener('click', () => this.onKill(i));
      chips.appendChild(b);
      return { el: b, lab: b.querySelector('i'), state: '' };
    });
    root.appendChild(chips);
    const fo = document.createElement('div'); fo.className = 'fo';
    const iv = derived.intervals.map(Math.round).join('-');
    fo.innerHTML = `<span>Firing order <b>${derived.firingOrder}</b></span><span>Intervals <b>${iv}</b></span><span class="hint">TAP A CYLINDER TO CUT ITS SPARK</span>`;
    root.appendChild(fo);
    const ex = spec.cam;
    this.evoA = spec.strokes === 2 ? 180 - ex.evo : 180 - ex.evo;
  }

  /** Returns true when any (live) cylinder's exhaust opened during this frame (for flames). */
  update(vis, prev, rpm, killed, cyc) {
    if (!this.chips) return false;
    const pct = (vis / cyc * 100) + '%';
    for (const h of this.heads) h.style.left = pct;
    const step = ((vis - prev) % cyc + cyc) % cyc;
    let crossedEvo = false;
    const two = this.spec.strokes === 2;
    this.derived.cyl.forEach((c, i) => {
      const a = ((vis - c.fire) % cyc + cyc) % cyc;
      let st;
      if (two) st = a < this.evoA ? ['FIRE', 's-fire'] : a < 360 - this.evoA ? ['OUT', 's-out'] : ['SQUEEZE', 's-sq'];
      else st = STROKES4[Math.min(3, Math.floor(a / 180))];
      const key = st[0] + (killed[i] ? 'x' : '');
      const chip = this.chips[i];
      if (chip.state !== key) {
        chip.state = key;
        chip.el.className = 'cchip ' + st[1] + (killed[i] ? ' dead' : '');
        chip.lab.textContent = killed[i] && st[0] === 'FIRE' ? 'NO SPARK' : st[0];
      }
      const tick = this.ticks[i];
      if (tick) {
        tick.classList.toggle('dead', !!killed[i]);
        const fired = step > 0 && step < cyc / 2 && ((c.fire - prev) % cyc + cyc) % cyc <= step;
        if (fired && !killed[i]) { tick.classList.add('flash'); tick._f = performance.now(); }
        else if (tick._f && performance.now() - tick._f > Math.max(90, Math.min(260, 60000 / Math.max(rpm, 1)))) { tick.classList.remove('flash'); tick._f = 0; }
      }
      if (step > 0 && step < cyc / 2 && !killed[i]) {
        const evo = c.fire + this.evoA;
        if (((evo - prev) % cyc + cyc) % cyc <= step) crossedEvo = true;
      }
      const g = this.ghosts[i];
      if (g) {
        // pulse arrival at the collector: valve opening + travel time down the runner (in crank degrees)
        // drawn relative to the shortest runner, so equal runners sit right under their firing tick
        const delay = 6 * Math.max(rpm, 600) * (c.extra || 0) / 560;
        g.style.left = (((c.fire + delay) % cyc) / cyc * 100) + '%';
      }
    });
    return crossedEvo;
  }
}
