/*
 * Bottom-sheet panels: Garage, Exhaust, Intake, Tune, Sound, Lab, Learn.
 * Controls read the resolved spec and write user overrides into the active slot's mods.
 */
import { ENGINES, GROUPS, CAMS, engineById } from '../engine-data.js';
import { defaultMods, cycleOf } from '../engine-config.js';
import { ENVIRONMENTS } from '../audio/audio-host.js';

const TITLES = { garage: 'Garage', exhaust: 'Exhaust', intake: 'Induction & cams', tune: 'Tune', sound: 'Sound', lab: 'Crank lab', learn: 'Learn' };

export class Panels {
  constructor(sheet, title, body, app) {
    this.sheet = sheet; this.title = title; this.body = body; this.app = app;
    this.current = null;
  }

  toggle(name) { if (this.current === name) this.close(); else this.open(name); }
  open(name) {
    this.current = name;
    this.sheet.hidden = false;
    this.dock();
    this.title.textContent = TITLES[name];
    document.querySelectorAll('#tabs button').forEach(b => b.setAttribute('aria-pressed', String(b.dataset.panel === name)));
    this.render();
    this.body.scrollTop = 0;
  }
  /** Keep the tab bar reachable: the sheet sits directly above it. */
  dock() {
    const tabs = document.getElementById('tabs');
    if (!tabs) return;
    const r = tabs.getBoundingClientRect();
    this.sheet.style.bottom = Math.max(0, window.innerHeight - r.top) + 'px';
  }
  close() {
    this.current = null; this.sheet.hidden = true;
    document.querySelectorAll('#tabs button').forEach(b => b.setAttribute('aria-pressed', 'false'));
  }
  refresh() { if (this.current) { const st = this.body.scrollTop; this.render(); this.body.scrollTop = st; } }

  render() {
    const b = this.body; b.innerHTML = '';
    this.scope = null; this.traceCv = null;
    this['p_' + this.current]();
  }

  /* ------------------------------------------------------------ helpers */
  get slot() { return this.app.state.slots[this.app.state.active]; }
  get mods() { return this.slot.mods; }
  setMod(path, v, kind = 'config') {
    const [a, b] = path.split('.');
    if (b) { this.mods[a] = this.mods[a] || {}; this.mods[a][b] = v; } else this.mods[a] = v;
    this.app.ensureAudio();
    this.app.apply(kind);
  }
  h(text, small) { const d = document.createElement('div'); d.className = 'group-h'; d.innerHTML = `<span>${text}</span>${small ? `<small>${small}</small>` : ''}`; this.body.appendChild(d); return d; }
  p(html, cls = 'prose') { const d = document.createElement('div'); d.className = cls; d.innerHTML = html; this.body.appendChild(d); return d; }
  seg(label, opts, value, on, note) {
    const c = document.createElement('div'); c.className = 'ctl';
    c.innerHTML = `<div class="cl"><span>${label}</span></div><div class="seg" role="group" aria-label="${label}"></div>${note ? `<div class="note">${note}</div>` : ''}`;
    const seg = c.querySelector('.seg');
    opts.forEach(([v, t]) => {
      const b = document.createElement('button'); b.textContent = t;
      b.setAttribute('aria-pressed', String(v === value));
      b.addEventListener('click', () => on(v));
      seg.appendChild(b);
    });
    this.body.appendChild(c); return c;
  }
  range(label, min, max, step, value, fmt, on, { live = false, note } = {}) {
    const c = document.createElement('div'); c.className = 'ctl';
    const id = 'r_' + label.replace(/\W+/g, '_').toLowerCase();
    c.innerHTML = `<label for="${id}"><span>${label}</span><span class="v"></span></label><input id="${id}" type="range" min="${min}" max="${max}" step="${step}" value="${value}">${note ? `<div class="note">${note}</div>` : ''}`;
    const inp = c.querySelector('input'), v = c.querySelector('.v');
    const upd = () => { v.textContent = fmt(+inp.value); inp.style.setProperty('--pct', ((inp.value - min) / (max - min) * 100) + '%'); };
    inp.addEventListener('input', () => { upd(); if (live) on(+inp.value); });
    if (!live) inp.addEventListener('change', () => on(+inp.value));
    upd(); this.body.appendChild(c); return c;
  }
  sw(label, value, on, note) {
    const c = document.createElement('div'); c.className = 'toggle';
    c.innerHTML = `<span>${label}${note ? `<br><small style="color:var(--ink2);font-size:12px">${note}</small>` : ''}</span><button aria-pressed="${!!value}" aria-label="${label}"></button>`;
    c.querySelector('button').addEventListener('click', () => on(!value));
    this.body.appendChild(c); return c;
  }
  buttons(list) {
    const r = document.createElement('div'); r.className = 'btnrow';
    list.forEach(([t, fn, cls]) => { const b = document.createElement('button'); b.className = 'btn ' + (cls || ''); b.textContent = t; b.addEventListener('click', fn); r.appendChild(b); });
    this.body.appendChild(r); return r;
  }

  /* -------------------------------------------------------------- garage */
  p_garage() {
    const app = this.app;
    const other = app.state.active === 'A' ? 'B' : 'A';
    this.p(`<p>Pick an engine for <b>slot ${app.state.active}</b>. Load something different into the other slot, then flip between A and B at the same rpm (HOLD RPM mode) to hear what changed.</p>`);
    this.buttons([[`COPY ${app.state.active} → ${other}`, () => {
      app.state.slots[other] = JSON.parse(JSON.stringify(app.state.slots[app.state.active]));
      app.apply('none'); app.toast(`Copied to slot ${other}. Change something there and compare.`);
    }]]);
    GROUPS.forEach(g => {
      this.h(g.label, g.note || '');
      const list = document.createElement('div'); list.className = 'elist';
      ENGINES.filter(e => e.group === g.id).forEach(e => {
        const b = document.createElement('button');
        b.className = 'eitem' + (this.slot.engine === e.id ? ' on' : '');
        b.innerHTML = `<span class="en">${e.name}</span><span class="et">${e.tag} · ${e.example}</span>${glyph(e)}`;
        b.addEventListener('click', () => {
          this.slot.engine = e.id; this.slot.mods = defaultMods();
          app.ensureAudio(); app.apply('config'); app.setMode(app.state.mode); this.close();
          app.toast(`${e.name} loaded into slot ${app.state.active}`);
        });
        list.appendChild(b);
      });
      this.body.appendChild(list);
    });
  }

  /* ------------------------------------------------------------- exhaust */
  p_exhaust() {
    const app = this.app, sp = app.spec, ex = sp.exhaust, e = app.engine;
    const twoT = sp.strokes === 2;
    const n = sp.cyl.length;
    const banks = new Set(sp.cyl.map(c => c.bank)).size;
    if (twoT) {
      this.seg('Pipe', [['expansion', 'Expansion chamber'], ['open', 'Open stub']], ex.header, v => this.setMod('exhaust.header', v),
        'The expansion chamber bounces a suction wave and then a plugging wave back at the port. That resonance is the power band you hear come "on the pipe".');
    } else {
      this.seg('Header', [['nto1', `${n}-into-1`], ['triy', '4-2-1 (tri-Y)'], ['log', 'Cast log'], ['open', 'Open stacks']], ex.header, v => this.setMod('exhaust.header', v),
        'Long, separate runners keep pulses apart. A log manifold lets them crash into each other right at the head. Open stacks have no collector at all.');
      this.range('Primary length', 0.08, 1.4, 0.01, ex.primaryLen, v => v.toFixed(2) + ' m', v => this.setMod('exhaust.primaryLen', v),
        { note: 'Longer primaries tune the reflected suction wave to arrive at lower rpm and change the runner resonance.' });
      this.range('Primary diameter', 28, 60, 1, ex.primaryDia, v => v + ' mm', v => this.setMod('exhaust.primaryDia', v));
      this.range('Runner mismatch (UEL)', 0, 1.2, 0.01, ex.uel || 0, v => v ? '+' + v.toFixed(2) + ' m' : 'equal', v => this.setMod('exhaust.uel', v),
        { note: e.layout === 'boxer' ? 'Extra length on one bank’s runners. This is the boxer rumble knob.' : 'Extra length on bank 2 (or every other cylinder). Pulses arrive late and unevenly at the collector.' });
      if (n >= 4 && (banks > 1 || n >= 5)) {
        this.seg('Collectors', [['all', 'One'], ['bank', 'One per bank'], ['half', 'Front / rear']], ex.group, v => this.setMod('exhaust.group', v));
      }
      if (ex.group !== 'all' && ex.header !== 'open' && n > 1) {
        this.seg('Merge', [['y', 'Y-pipe (single)'], ['dual', 'True dual'], ['x', 'X-pipe'], ['h', 'H-pipe']], ex.merge, v => this.setMod('exhaust.merge', v),
          'True dual keeps each bank’s rhythm separate, left and right. An X-pipe blends the banks into one smoother pulse train.');
      }
    }
    if (ex.header !== 'open') {
      this.h('Downstream');
      if (!twoT) {
        this.sw('Catalytic converter', ex.cat, v => this.setMod('exhaust.cat', v), 'The ceramic brick knocks off some high end.');
        this.sw('Resonator', ex.resonator, v => this.setMod('exhaust.resonator', v), 'An absorptive can that kills drone and rasp.');
      }
      this.seg('Muffler', [['none', 'Straight pipe'], ['straight', 'Straight-through'], ['chambered', 'Chambered'], ['stock', 'Stock']], ex.muffler, v => this.setMod('exhaust.muffler', v),
        'Straight-through packing soaks up the highs. Chambers reflect sound back (honk and drone). Stock does both, heavily.');
      if (!twoT) {
        this.range('Pipe diameter', 38, 102, 1, ex.pipeDia, v => v + ' mm', v => this.setMod('exhaust.pipeDia', v));
        this.range('Mid-pipe length', 0.1, 3.5, 0.05, ex.midLen, v => v.toFixed(2) + ' m', v => this.setMod('exhaust.midLen', v));
      }
      this.range('Tailpipe length', 0.05, 1.5, 0.01, ex.tailLen, v => v.toFixed(2) + ' m', v => this.setMod('exhaust.tailLen', v));
    }
    this.buttons([['RESET EXHAUST', () => { this.mods.exhaust = {}; app.apply('config'); }]]);
  }

  /* -------------------------------------------------------------- intake */
  p_intake() {
    const app = this.app, sp = app.spec, ind = sp.induction, e = app.engine;
    const diesel = sp.fuel === 'diesel';
    this.seg('Induction', [['na', 'Natural'], ['turbo', 'Turbo'], ['sc', 'Supercharger']], ind.type, v => this.setMod('induction.type', v),
      'A turbine in the exhaust softens the pulses. A supercharger adds a gear-driven whine that rises with rpm.');
    if (ind.type === 'turbo') {
      this.range('Boost', 0.3, 2.2, 0.05, ind.boost, v => v.toFixed(2) + ' bar', v => this.setMod('induction.boost', v));
      this.range('Turbo lag', 0.3, 1.8, 0.05, ind.lag, v => v.toFixed(2) + ' s', v => this.setMod('induction.lag', v));
      this.seg('On lift-off', [['vent', 'Vent BOV (pssh)'], ['recirc', 'Recirculating'], ['none', 'No BOV (flutter)']], ind.bov, v => this.setMod('induction.bov', v),
        'Floor it, let boost build, then snap off the throttle.');
    } else if (ind.type === 'sc') {
      this.range('Boost', 0.2, 1.2, 0.05, ind.boost, v => v.toFixed(2) + ' bar', v => this.setMod('induction.boost', v));
    }
    if (!diesel) {
      this.seg('Intake', [['airbox', 'Airbox'], ['cone', 'Cone filter'], ['itb', 'Individual throttles']], ind.intake, v => this.setMod('induction.intake', v),
        'ITBs give every cylinder its own trumpet, the loudest intake honk you can build. Switch the listener to Engine bay to hear it best.');
      const cam = app.spec && this.mods.cam ? this.mods.cam : (typeof e.cam === 'string' ? e.cam : 'custom');
      if (sp.strokes !== 2) this.seg('Camshafts', Object.entries(CAMS).map(([k, c]) => [k, c.label]), cam, v => this.setMod('cam', v),
        'More overlap gives more top-end and a loping, hunting idle as exhaust gas dilutes the next charge.');
      if (e.vtec && ind.type === 'na') this.sw(`Cam crossover at ${e.vtec.toLocaleString()} rpm`, this.mods.vtec !== false, v => this.setMod('vtec', v),
        'Above the crossover at full throttle, a high-lift lobe takes over. The intake note hardens right on the switch.');
    } else this.p('<p>Diesels have no throttle plate. The pedal sets fuel quantity.</p>', 'note');
  }

  /* ---------------------------------------------------------------- tune */
  p_tune() {
    const app = this.app, sp = app.spec, t = sp.tune, e = app.engine;
    this.seg('Rev limiter', [['hard', 'Hard cut (fuel)'], ['soft', 'Soft cut (spark)']], t.limiterType, v => this.setMod('tune.limiterType', v, 'tune'),
      'Fuel cut goes silent and bounces. Spark cut leaves raw fuel in the pipe, which bangs.');
    this.range('Limiter', Math.round(e.redline * 0.6 / 100) * 100, Math.round(e.redline * 1.15 / 100) * 100, 100, sp.limiter, v => v.toLocaleString() + ' rpm', v => this.setMod('limiter', v));
    const pops = t.pops >= 0.6 ? 0.8 : t.pops > 0 ? 0.35 : 0;
    this.seg('Pops & bangs', [[0, 'Off'], [0.35, 'Mild'], [0.8, 'Loud']], pops, v => this.setMod('tune.pops', v, 'tune'),
      'A burble tune keeps injecting fuel on overrun with retarded spark, so it lights off in the exhaust.');
    this.sw('2-step launch control', t.twoStep, v => this.setMod('tune.twoStep', v, 'tune'), 'At full throttle (stationary) the limiter drops to the launch rpm and cuts spark.');
    if (t.twoStep) this.range('Launch rpm', 2500, 7000, 100, t.launchRpm, v => v.toLocaleString() + ' rpm', v => this.setMod('tune.launchRpm', v, 'tune'));
    if (sp.induction.type === 'turbo') this.sw('Anti-lag', t.als, v => this.setMod('tune.als', v, 'tune'), 'Rally trick: it keeps firing into the turbine off-throttle to hold boost. Expect gunfire.');
    this.range('Flywheel', 0.4, 2.5, 0.05, this.mods.flywheel || 1, v => '×' + v.toFixed(2), v => this.setMod('flywheel', v),
      { note: 'A lighter flywheel revs faster and makes idle speed wobble between firings. Heavier smooths it out.' });
  }

  /* --------------------------------------------------------------- sound */
  p_sound() {
    const app = this.app, s = app.settings;
    const setS = (k, v, kind = 'sound') => { s[k] = v; app.ensureAudio(); app.apply(kind); };
    this.seg('Listen from', [['rear', 'Tailpipe'], ['cabin', 'Cabin'], ['bay', 'Engine bay']], s.listener, v => setS('listener', v));
    this.seg('Space', Object.entries(ENVIRONMENTS).map(([k, e]) => [k, e.label]), s.env, v => { s.env = v; app.host.setEnvironment(v); app.save(); this.refresh(); });
    this.range('Volume', 0, 1.5, 0.01, s.volume, v => Math.round(v * 100) + '%', v => { s.volume = v; app.host.setVolume(v); app.save(); }, { live: true });
    this.h('Mix');
    this.range('Exhaust', 0, 2, 0.05, s.exh, v => '×' + v.toFixed(2), v => setS('exh', v), { live: true });
    this.range('Intake', 0, 3, 0.05, s.intake, v => '×' + v.toFixed(2), v => setS('intake', v), { live: true });
    this.range('Mechanical', 0, 3, 0.05, s.mech, v => '×' + v.toFixed(2), v => setS('mech', v), { live: true });
    this.range('Turbo / supercharger', 0, 3, 0.05, s.turbo, v => '×' + v.toFixed(2), v => setS('turbo', v), { live: true });
    this.h('Character');
    this.range('Rasp', 0, 1.2, 0.05, s.rasp, v => v.toFixed(2), v => setS('rasp', v), { live: true, note: 'Steepening of strong pressure waves into near-shocks. It adds edge at high load.' });
    this.range('Turbulence', 0, 1.5, 0.05, s.noise, v => v.toFixed(2), v => setS('noise', v), { live: true, note: 'Broadband jet noise riding on each exhaust pulse.' });
    this.range('Cycle variation', 0, 2.5, 0.05, s.variation, v => '×' + v.toFixed(2), v => setS('variation', v), { live: true, note: 'No two combustion events are identical. At zero it sounds like a machine-gun loop.' });
    this.range('Dynamics squeeze', 0, 1, 0.05, s.comp, v => Math.round(v * 100) + '%', v => setS('comp', v), { live: true, note: 'Lifts idle so a phone speaker can carry it. Set it to 0 for the raw difference between idle and full throttle.' });
    this.h('Visuals');
    this.range('Vibration', 0, 1.5, 0.05, s.shake, v => v ? '×' + v.toFixed(2) : 'off', v => { s.shake = v; app.save(); }, { live: true, note: 'Rocks the model with the engine’s real unbalanced piston forces (see Learn).' });
    this.sw('Real-time visuals', s.realVis, v => { s.realVis = v; app.save(); this.refresh(); }, 'Above ~150 rpm the model runs slowed so you can follow it. Real time will strobe.');
    this.sw('High-quality audio (48 kHz)', s.hq, v => { s.hq = v; app.save(); this.refresh(); app.toast('Takes effect next time the app loads.'); }, 'More CPU. The default 32 kHz already covers everything an engine makes.');
  }

  /* ----------------------------------------------------------------- lab */
  p_lab() {
    const app = this.app, sp = app.spec, d = app.derived, e = app.engine;
    const cyc = cycleOf(e), n = sp.cyl.length;
    const fires = this.mods.fires ? this.mods.fires.slice() : e.cyl.map(c => c[3] % cyc);
    this.p(`<p>Set the crank angle where each cylinder fires. The crank-pin angles are <b>recomputed to match</b> on this ${e.layout === 'v' ? e.vAngle + '° V' : e.layout} block, so the 3D crank, the timeline, the balance numbers and the sound all follow.</p>`);
    const step = this.labStep || 15;
    this.seg('Snap', [[1, '1°'], [15, '15°'], [45, '45°'], [90, '90°']], step, v => { this.labStep = v; this.refresh(); });
    e.cyl.forEach((c, i) => {
      const row = document.createElement('div'); row.className = 'firerow';
      row.innerHTML = `<b>${c[0]}</b><input type="range" min="0" max="${cyc - step}" step="${step}" value="${Math.round(fires[i] / step) * step}" aria-label="Cylinder ${c[0]} firing angle"><span class="v">${Math.round(fires[i])}°</span>`;
      const inp = row.querySelector('input'), v = row.querySelector('.v');
      const upd = () => { v.textContent = inp.value + '°'; inp.style.setProperty('--pct', (inp.value / (cyc - step) * 100) + '%'); };
      inp.addEventListener('input', upd);
      inp.addEventListener('change', () => { fires[i] = +inp.value; this.setMod('fires', fires.slice()); });
      upd(); this.body.appendChild(row);
    });
    const setF = (arr) => this.setMod('fires', arr.map(v => ((Math.round(v) % cyc) + cyc) % cyc));
    const byPos = e.cyl.map((c, i) => i).sort((a, b) => e.cyl[a][2] - e.cyl[b][2]);
    this.buttons([
      ['EVEN FIRE', () => { const order = e.cyl.map((c, i) => i).sort((a, b) => fires[a] - fires[b]); const out = []; order.forEach((ci, k) => { out[ci] = k * cyc / n; }); setF(out); }],
      ['BIG BANG', () => { const out = []; byPos.forEach((ci, k) => { out[ci] = k * Math.min(90, cyc / n / 2); }); setF(out); }],
      ['PAIRS', () => { const out = []; byPos.forEach((ci, k) => { out[ci] = Math.floor(k / 2) * (cyc / Math.ceil(n / 2)) + (k % 2) * 30; }); setF(out); }],
      ['RANDOM', () => setF(e.cyl.map(() => Math.round(Math.random() * (cyc / 15 - 1)) * 15))],
      ['STOCK', () => this.setMod('fires', null), 'primary']
    ]);
    this.p(`<p>Now <b>${d.even ? 'even' : 'uneven'}</b>: ${d.intervals.map(Math.round).join('-')}. Order ${d.firingOrder}. Watch the crank in CRANK view, and check Learn for what happened to the balance.</p>`);
  }

  /* --------------------------------------------------------------- learn */
  p_learn() {
    const app = this.app, e = app.engine, d = app.derived, b = app.balance, sp = app.spec;
    const n = sp.cyl.length, cyc = d.cyc;
    const order = n * 360 / cyc;
    const multi = d.bankRows.length > 1;
    this.p(`<p>${e.learn}</p>`);
    this.h('What to listen for');
    const tips = [];
    tips.push(`<b>Firing frequency</b> = rpm ÷ 60 × ${order % 1 ? order.toFixed(1) : order}. That's engine order ${order % 1 ? order.toFixed(1) : order}. At 3,000 rpm it is ${Math.round(3000 / 60 * order)} Hz.`);
    if (!d.even) tips.push(`<b>Uneven intervals</b> (${d.intervals.map(Math.round).join('-')}) repeat once per ${cyc}°, so energy lands on <b>half orders</b> too. That's the burble or lope.`);
    if (multi && sp.exhaust.group === 'bank') {
      const ivs = d.bankRows.map(r => r.intervals.map(Math.round).join('-'));
      tips.push(`Each bank has its own exhaust. Bank intervals: ${ivs.map((s, i) => `bank ${i + 1} <b>${s}</b>`).join(', ')}.`);
    }
    if (sp.cyl.some(c => c.extra > 0.05)) tips.push('<b>Unequal runners</b>: the AT COLL. row on the timeline shows the pulses arriving late at the collector. That gap grows with rpm.');
    this.p('<p>' + tips.join('</p><p>') + '</p>');
    this.h('Live spectrum', 'ENGINE ORDERS MARKED');
    const cv = document.createElement('canvas'); cv.className = 'scope'; this.body.appendChild(cv); this.scope = cv;
    this.p(`<div class="legend"><span><i style="background:var(--amber)"></i>firing order (${order % 1 ? order.toFixed(1) : order})</span><span><i style="background:var(--mint)"></i>whole orders</span><span><i style="background:var(--mint-dim)"></i>half orders</span></div>`, '');
    this.h('One cycle at the collector', `${cyc}°`);
    const tc = document.createElement('canvas'); tc.className = 'scope'; this.body.appendChild(tc); this.traceCv = tc;
    this.p(`<div class="legend"><span><i style="background:var(--mint)"></i>${multi && sp.exhaust.group !== 'all' ? 'bank 1 collector' : 'collector'}</span>${multi && sp.exhaust.group !== 'all' ? '<span><i style="background:var(--amber)"></i>bank 2 collector</span>' : ''}<span><i style="background:#fff"></i>firing</span></div>`, '');
    if (this.app.trace) this.onTrace(this.app.trace);
    this.h('Balance', 'RECIPROCATING');
    const bars = document.createElement('div'); bars.className = 'bars';
    const mx = Math.max(4, b.pf, b.pc, b.sf, b.sc);
    [['Primary force', b.pf], ['Primary couple', b.pc], ['Secondary force', b.sf], ['Secondary couple', b.sc]].forEach(([k, v]) => {
      const r = document.createElement('div'); r.className = 'bar' + (v ? '' : ' zero');
      r.innerHTML = `<span>${k}</span><span class="bt"><i style="width:${(v / mx * 100).toFixed(1)}%"></i></span><span class="bv">${v ? v.toFixed(2) : '0'}</span>`;
      bars.appendChild(r);
    });
    this.body.appendChild(bars);
    this.p('<p>' + b.summary.join('</p><p>') + '</p><p style="font-size:12.5px">Units: multiples of one piston’s force (couples × cylinder pitch). Rotating primary forces and couples can be cancelled with crank counterweights. Secondary ones need balance shafts.</p>');
    this.h('Why firing order matters');
    this.p(`<p>Every fire sends a pressure pulse down its runner. What you hear is the <b>pulse train</b>: how evenly the pulses are spaced, how big each one is, and how the pipes ring between them. Even spacing gives a clean tone at the firing frequency. Uneven spacing gives lope and rumble. Pairing cylinders 360° apart in a 4-2-1 header uses one pulse's suction wave to empty the next cylinder.</p><p>The crank sets the spacing, the headers decide which pulses meet, and the muffler decides how much of it you get to hear.</p>`);
  }

  onTrace(m) {
    const cv = this.traceCv; if (!cv) return;
    const app = this.app, cyc = app.derived.cyc;
    const ctx = cv.getContext('2d');
    const W = cv.width = cv.clientWidth * devicePixelRatio, H = cv.height = cv.clientHeight * devicePixelRatio;
    ctx.clearRect(0, 0, W, H);
    const css = getComputedStyle(document.documentElement);
    const mint = css.getPropertyValue('--mint').trim(), amber = css.getPropertyValue('--amber').trim(), dim = css.getPropertyValue('--line-2').trim();
    ctx.strokeStyle = dim; ctx.lineWidth = 1;
    for (let k = 0; k <= cyc; k += 90) { const x = k / cyc * W; ctx.beginPath(); ctx.moveTo(x, 0); ctx.lineTo(x, H); ctx.stroke(); }
    const draw = (arr, col) => {
      if (!arr) return;
      let mn = Infinity, mxv = -Infinity;
      for (const v of arr) { mn = Math.min(mn, v); mxv = Math.max(mxv, v); }
      const span = Math.max(1e-6, mxv - mn);
      ctx.strokeStyle = col; ctx.lineWidth = 1.6 * devicePixelRatio; ctx.beginPath();
      arr.forEach((v, i) => { const x = i / (arr.length - 1) * W, y = H - 10 - (v - mn) / span * (H - 28); i ? ctx.lineTo(x, y) : ctx.moveTo(x, y); });
      ctx.stroke();
    };
    draw(m.g0, mint); draw(m.g1, amber);
    ctx.fillStyle = '#fff'; ctx.font = `${10 * devicePixelRatio}px JetBrains Mono, monospace`;
    app.derived.cyl.forEach(c => { const x = c.fire / cyc * W; ctx.fillRect(x - 1, H - 6, 2, 6); ctx.fillText(c.label, x + 3, H - 2); });
  }

  tick() {
    const cv = this.scope; if (!cv || !this.app.host.analyser) return;
    const an = this.app.host.analyser;
    if (!this.fbuf || this.fbuf.length !== an.frequencyBinCount) this.fbuf = new Float32Array(an.frequencyBinCount);
    an.getFloatFrequencyData(this.fbuf);
    const ctx = cv.getContext('2d');
    const W = cv.width = cv.clientWidth * devicePixelRatio, H = cv.height = cv.clientHeight * devicePixelRatio;
    const sr = this.app.host.ctx.sampleRate, binHz = sr / an.fftSize;
    const f0 = 20, f1 = 4000, lx = (f) => Math.log(f / f0) / Math.log(f1 / f0) * W;
    const css = getComputedStyle(document.documentElement);
    const mint = css.getPropertyValue('--mint').trim(), amber = css.getPropertyValue('--amber').trim(), dim = css.getPropertyValue('--mint-dim').trim(), ink2 = css.getPropertyValue('--ink2').trim();
    ctx.clearRect(0, 0, W, H);
    // order markers
    const rpm = this.app.dsp.rpm || 0;
    const fc = rpm / 60;
    const d = this.app.derived, n = this.app.spec.cyl.length;
    const ford = n * 360 / d.cyc;
    ctx.font = `${9 * devicePixelRatio}px JetBrains Mono, monospace`;
    if (fc > 3) for (let k = 0.5; k <= 16; k += 0.5) {
      const f = k * fc; if (f < f0 || f > f1) continue;
      const x = lx(f);
      const isF = Math.abs(k - ford) < 0.01, whole = k % 1 === 0;
      ctx.strokeStyle = isF ? amber : whole ? mint : dim; ctx.globalAlpha = isF ? 0.9 : whole ? 0.35 : 0.3;
      ctx.setLineDash(whole || isF ? [] : [3, 4]);
      ctx.beginPath(); ctx.moveTo(x, 12 * devicePixelRatio); ctx.lineTo(x, H); ctx.stroke();
      if (isF || (whole && k <= 4)) { ctx.globalAlpha = 1; ctx.fillStyle = isF ? amber : ink2; ctx.fillText(k % 1 ? k.toFixed(1) : String(k), x + 2, 10 * devicePixelRatio); }
    }
    ctx.setLineDash([]); ctx.globalAlpha = 1;
    // spectrum
    ctx.strokeStyle = '#e9f2ef'; ctx.lineWidth = 1.3 * devicePixelRatio; ctx.beginPath();
    let first = true;
    for (let px = 0; px < W; px += 2) {
      const f = f0 * Math.pow(f1 / f0, px / W);
      const bi = Math.round(f / binHz);
      const db = this.fbuf[bi];
      const y = H - (Math.max(-110, Math.min(-10, db)) + 110) / 100 * H;
      if (first) { ctx.moveTo(px, y); first = false; } else ctx.lineTo(px, y);
    }
    ctx.stroke();
    ctx.fillStyle = ink2; ctx.globalAlpha = 0.7;
    [50, 100, 200, 500, 1000, 2000].forEach(f => ctx.fillText(f >= 1000 ? f / 1000 + 'k' : String(f), lx(f) + 2, H - 3));
    ctx.globalAlpha = 1;
  }
}

/** Tiny firing-angle glyph for the garage list. */
function glyph(e) {
  const cyc = e.strokes === 2 ? 360 : 720;
  const banks = [...new Set(e.cyl.map(c => c[1]))].sort();
  const rows = banks.length;
  let s = `<svg viewBox="0 0 92 26" aria-hidden="true"><line x1="2" x2="90" y1="${rows > 1 ? 9 : 16}" y2="${rows > 1 ? 9 : 16}" stroke="currentColor" stroke-opacity=".25"/>`;
  if (rows > 1) s += `<line x1="2" x2="90" y1="21" y2="21" stroke="currentColor" stroke-opacity=".25"/>`;
  e.cyl.forEach(c => {
    const x = 2 + (c[3] % cyc) / cyc * 88;
    const y = rows > 1 ? (c[1] === banks[0] ? 9 : 21) : 16;
    s += `<rect x="${(x - 1).toFixed(1)}" y="${y - 5}" width="2" height="8" rx="0.5" fill="${c[1] === banks[0] ? '#8fd6c8' : '#e9b26a'}"/>`;
  });
  return s + '</svg>';
}
