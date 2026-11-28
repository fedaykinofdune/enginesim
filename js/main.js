/*
 * EngineSim Pulse Lab — app shell.
 * State lives here; audio runs in the worklet; visuals follow a "visual clock" that tracks the
 * real crank angle at slow speeds and runs strobe-slowed at high rpm so you can still see it move.
 */
import { ENGINES, engineById } from './engine-data.js';
import { resolveSpec, derive, defaultMods, firingsPerSecond, cycleOf } from './engine-config.js';
import { analyzeBalance } from './balance.js';
import { AudioHost } from './audio/audio-host.js';
import { Engine3D } from './viz/engine3d.js';
import { Timeline } from './ui/timeline.js';
import { Panels } from './ui/panels.js';
import { Pedal } from './ui/pedal.js';

const $ = (id) => document.getElementById(id);
const STORE_KEY = 'enginesim.pulselab.v1';

const DEFAULT_SETTINGS = {
  listener: 'rear', env: 'garage', volume: 0.85,
  exh: 1, intake: 1, mech: 1, turbo: 1, rasp: 0.35, noise: 0.45, variation: 1, comp: 0.7,
  shake: 0.6, realVis: false, hq: false
};

const app = {
  state: {
    active: 'A',
    slots: { A: { engine: 'i4-k20', mods: defaultMods() }, B: { engine: 'boxer4-uel', mods: defaultMods() } },
    mode: 'free', holdRpm: 3000, slowRpm: 48, holdLoad: 0.5
  },
  settings: { ...DEFAULT_SETTINGS },
  engine: null, spec: null, derived: null, balance: null,
  killed: [],
  dsp: { rpm: 0, theta: 0, t: 0, thr: 0, map: 1, boost: 0, running: false, cranking: false },
  vis: { theta: 0, rpm: 0 },
  trace: null,
  ignition: false,
  throttle: 0,
  launch: false
};
window.__app = app;   // handy for debugging from the console

/* ------------------------------------------------------------ persistence */
function load() {
  try {
    const raw = localStorage.getItem(STORE_KEY);
    if (!raw) return;
    const s = JSON.parse(raw);
    if (s.state && s.state.slots) {
      for (const k of ['A', 'B']) {
        const sl = s.state.slots[k];
        if (sl && ENGINES.some(e => e.id === sl.engine)) app.state.slots[k] = { engine: sl.engine, mods: Object.assign(defaultMods(), sl.mods || {}) };
      }
      app.state.active = s.state.active === 'B' ? 'B' : 'A';
      ['mode', 'holdRpm', 'slowRpm', 'holdLoad'].forEach(k => { if (s.state[k] != null) app.state[k] = s.state[k]; });
      if (app.state.mode === 'drive') app.state.mode = 'free';
    }
    if (s.settings) app.settings = { ...DEFAULT_SETTINGS, ...s.settings };
  } catch (e) { /* storage unavailable: run with defaults */ }
}
let saveTimer = 0;
function save() {
  clearTimeout(saveTimer);
  saveTimer = setTimeout(() => {
    try { localStorage.setItem(STORE_KEY, JSON.stringify({ state: app.state, settings: app.settings })); } catch (e) { /* ignore */ }
  }, 250);
}

/* ------------------------------------------------------------------ audio */
const host = new AudioHost({
  onState: (m) => {
    m.t = performance.now();
    app.dsp = m;
    if (m.ev) for (let i = 0; i < m.ev.length; i += 2) if (m.ev[i + 1] === 2) app.flameKick = Math.max(app.flameKick || 0, 1.3);
    if (m.stall) toast('Stalled. Tap START to restart.');
  },
  onTrace: (m) => { app.trace = m; panels.onTrace(m); }
});
app.host = host;

let audioStarting = null;
async function ensureAudio() {
  if (host.ready) { await host.resume(); return; }
  if (!audioStarting) audioStarting = (async () => {
    await host.init({ hq: app.settings.hq });
    host.setEnvironment(app.settings.env);
    host.setVolume(app.settings.volume);
    sendConfig(); sendCtrl();
    await host.resume();
  })();
  return audioStarting;
}

function buildSpec(engine, mods) {
  const spec = resolveSpec(engine, mods);
  const g = app.settings, es = engine.sound || {};
  spec.sound = {
    listener: g.listener, exh: g.exh, intake: g.intake * (es.intake || 1), mech: g.mech * (es.mech || 1),
    turbo: g.turbo, rasp: g.rasp, noise: g.noise, variation: g.variation, comp: g.comp
  };
  return spec;
}

function sendConfig() { host.send({ type: 'config', spec: app.spec }); app.killed.forEach((k, i) => k && host.send({ type: 'kill', cyl: i, on: true })); }
function sendCtrl() {
  const s = app.state;
  const target = s.mode === 'slow' ? s.slowRpm : s.holdRpm;
  host.send({ type: 'ctrl', ctrl: { throttle: app.throttle, mode: s.mode, targetRpm: target, launch: app.launch } });
}

/* ------------------------------------------------------------------ apply */
function apply(kind = 'config') {
  const slot = app.state.slots[app.state.active];
  app.engine = engineById(slot.engine);
  app.spec = buildSpec(app.engine, slot.mods);
  app.derived = derive(app.engine, app.spec);
  app.balance = analyzeBalance(app.derived, app.spec);
  if (kind === 'config') {
    app.killed = new Array(app.spec.cyl.length).fill(false);
    viz.build(app.engine, app.spec, app.derived);
    timeline.build(app.engine, app.spec, app.derived);
    renderHero();
    sendConfig();
  } else if (kind === 'sound') host.send({ type: 'sound', sound: app.spec.sound });
  else if (kind === 'tune') host.send({ type: 'tune', tune: app.spec.tune });
  renderSlots();
  panels.refresh();
  save();
}
app.apply = apply;
app.save = save;
app.ensureAudio = ensureAudio;
app.setMode = setMode;
app.sendCtrl = sendCtrl;
app.toast = toast;

function renderHero() {
  const e = app.engine;
  $('eyebrow').textContent = e.tag;
  $('example').textContent = e.example;
  const custom = app.state.slots[app.state.active].mods.fires;
  if (custom) {
    $('h1a').textContent = 'Custom crank.';
    $('h1b').textContent = app.derived.even ? 'Even fire.' : app.derived.intervals.map(Math.round).join('-') + '.';
    $('sub').textContent = 'Your firing angles from the Lab. Pin angles are recomputed to match.';
  } else {
    $('h1a').textContent = e.headline[0];
    $('h1b').textContent = e.headline[1];
    $('sub').textContent = e.sub;
  }
  document.title = `${e.name} · EngineSim Pulse Lab`;
}

function renderSlots() {
  ['A', 'B'].forEach(k => {
    const btn = $('slot' + k);
    btn.setAttribute('aria-pressed', String(app.state.active === k));
    const e = engineById(app.state.slots[k].engine);
    $('slot' + k + 'Name').textContent = e.name.replace('Inline-', 'I').replace(' · ', ' ');
  });
}

/* ------------------------------------------------------------------- mode */
function setMode(mode) {
  app.state.mode = mode;
  document.querySelectorAll('.modes button').forEach(b => b.setAttribute('aria-pressed', String(b.dataset.mode === mode)));
  $('modeLbl').textContent = { free: 'FREE REV', hold: 'HOLD RPM · DYNO', slow: 'EDUCATIONAL SLOW SPEED', drive: 'PULL · IN GEAR' }[mode];
  pedal.setSticky(mode === 'hold' || mode === 'slow');
  if (mode === 'hold' || mode === 'slow') pedal.set(app.state.holdLoad); else pedal.set(0);
  app.launch = false;
  if (mode === 'drive') host.send({ type: 'reset-drive' });
  renderModeCtl();
  sendCtrl();
  save();
}

function renderModeCtl() {
  const el = $('modectl');
  const s = app.state, e = app.engine;
  el.innerHTML = '';
  const slider = (label, min, max, step, val, fmt, on) => {
    const wrap = document.createElement('div'); wrap.className = 'slider';
    wrap.innerHTML = `<span class="k">${label}</span><input type="range" min="${min}" max="${max}" step="${step}" value="${val}" aria-label="${label}"><span class="v"></span>`;
    const inp = wrap.querySelector('input'), v = wrap.querySelector('.v');
    const upd = () => { v.textContent = fmt(+inp.value); inp.style.setProperty('--pct', ((inp.value - min) / (max - min) * 100) + '%'); };
    inp.addEventListener('input', () => { on(+inp.value); upd(); });
    upd(); el.appendChild(wrap);
  };
  if (s.mode === 'free') {
    el.innerHTML = '<span class="hint">Drag the throttle pad. Release to lift.</span>';
    const blip = document.createElement('button'); blip.className = 'btn'; blip.textContent = 'BLIP';
    blip.addEventListener('pointerdown', () => { ensureAudio(); pedal.pulse(1, 0.18); });
    const wot = document.createElement('button'); wot.className = 'btn'; wot.textContent = 'LIMITER';
    wot.addEventListener('pointerdown', () => { ensureAudio(); pedal.pulse(1, 1.6); });
    el.append(blip, wot);
  } else if (s.mode === 'hold') {
    s.holdRpm = Math.min(Math.max(s.holdRpm, e.idle), e.redline);
    slider('RPM', Math.round(e.idle / 100) * 100, e.redline, 50, s.holdRpm, v => v.toLocaleString(), v => { s.holdRpm = v; sendCtrl(); save(); });
  } else if (s.mode === 'slow') {
    slider('RPM', 12, 300, 1, s.slowRpm, v => v, v => { s.slowRpm = v; sendCtrl(); save(); });
  } else if (s.mode === 'drive') {
    const go = document.createElement('button'); go.className = 'btn primary'; go.textContent = 'LAUNCH';
    go.addEventListener('click', () => { ensureAudio(); app.launch = true; pedal.set(1); pedal.hold = true; sendCtrl(); });
    const reset = document.createElement('button'); reset.className = 'btn'; reset.textContent = 'BACK TO LINE';
    reset.addEventListener('click', () => { app.launch = false; pedal.hold = false; pedal.set(0); host.send({ type: 'reset-drive' }); sendCtrl(); });
    const hint = document.createElement('span'); hint.className = 'hint'; hint.textContent = 'Hold throttle, then launch. Shifts itself.';
    el.append(go, reset, hint);
  }
}

/* --------------------------------------------------------------- ignition */
async function toggleIgnition() {
  await ensureAudio();
  const d = app.dsp;
  const on = !(d.running || d.cranking);
  host.send({ type: 'ctrl', ctrl: { ignition: on } });
  if (on && app.state.mode === 'slow') host.send({ type: 'ctrl', ctrl: { ignition: true } });
  app.ignition = on;
}

/* ------------------------------------------------------------------- toast */
let toastEl = null, toastTimer = 0;
function toast(msg) {
  if (!toastEl) { toastEl = document.createElement('div'); toastEl.className = 'toast'; document.body.appendChild(toastEl); }
  toastEl.textContent = msg; toastEl.hidden = false;
  clearTimeout(toastTimer); toastTimer = setTimeout(() => { toastEl.hidden = true; }, 2600);
}

/* ------------------------------------------------------------------ setup */
load();
const viz = new Engine3D($('stage'), $('labels'));
viz.setAutoRotate(true);
const timeline = new Timeline($('timeline'), {
  onKill: (i) => {
    ensureAudio();
    app.killed[i] = !app.killed[i];
    host.send({ type: 'kill', cyl: i, on: app.killed[i] });
    toast(app.killed[i] ? `Cylinder ${app.derived.cyl[i].label}: spark cut. Hear the hole in the rhythm.` : `Cylinder ${app.derived.cyl[i].label} back on.`);
  }
});
const pedal = new Pedal($('pedal'), $('pedalFill'), $('pedalPct'), (v) => {
  app.throttle = v;
  if (app.state.mode === 'hold' || app.state.mode === 'slow') { app.state.holdLoad = v; save(); }
  sendCtrl();
}, () => ensureAudio());
const panels = new Panels($('sheet'), $('sheetTitle'), $('sheetBody'), app);
app.panels = panels;

$('slotA').addEventListener('click', () => { if (app.state.active !== 'A') { app.state.active = 'A'; apply(); } });
$('slotB').addEventListener('click', () => { if (app.state.active !== 'B') { app.state.active = 'B'; apply(); } });
$('keyBtn').addEventListener('click', toggleIgnition);
$('startBig').addEventListener('click', async () => {
  $('startOverlay').hidden = true;
  await ensureAudio();
  host.send({ type: 'ctrl', ctrl: { ignition: true } });
  app.ignition = true;
});
document.querySelectorAll('.modes button').forEach(b => b.addEventListener('click', () => { ensureAudio(); setMode(b.dataset.mode); }));
document.querySelectorAll('#tabs button').forEach(b => b.addEventListener('click', () => panels.toggle(b.dataset.panel)));
$('sheetClose').addEventListener('click', () => panels.close());
$('viewBtn').addEventListener('click', () => {
  const crank = viz.view !== 'crank';
  viz.setView(crank ? 'crank' : 'full', true);
  $('viewBtn').setAttribute('aria-pressed', String(crank));
});
$('spinBtn').addEventListener('click', () => {
  const on = !viz.controls.autoRotate; viz.setAutoRotate(on);
  $('spinBtn').setAttribute('aria-pressed', String(on));
});

// keyboard (desktop): space/up = throttle, S = start/stop, 1/2 = A/B, C = crank view
const keysDown = new Set();
window.addEventListener('keydown', (e) => {
  if (e.target.tagName === 'INPUT') return;
  if ((e.code === 'Space' || e.code === 'ArrowUp') && !keysDown.has(e.code)) { keysDown.add(e.code); ensureAudio(); pedal.set(1, true); e.preventDefault(); }
  else if (e.code === 'KeyS') toggleIgnition();
  else if (e.code === 'Digit1') $('slotA').click();
  else if (e.code === 'Digit2') $('slotB').click();
  else if (e.code === 'KeyC') $('viewBtn').click();
});
window.addEventListener('keyup', (e) => {
  if (e.code === 'Space' || e.code === 'ArrowUp') { keysDown.delete(e.code); if (!pedal.sticky) pedal.set(0, true); }
});
window.addEventListener('resize', () => { if (panels.current) panels.dock(); });
document.addEventListener('visibilitychange', () => { if (document.hidden) host.suspend(); else if (app.ignition) host.resume(); });

apply('config');
setMode(app.state.mode);

/* ------------------------------------------------------------- render loop */
let lastT = performance.now();
let rpmShown = 0;
let flame = 0, heat = 0;
const statusEl = $('status');
let statusKey = '';
function frame(now) {
  const dt = Math.min(0.1, (now - lastT) / 1000); lastT = now;
  const spec = app.spec, cyc = cycleOf(app.engine);
  const d = app.dsp;
  const live = host.ready && (d.running || d.cranking || d.rpm > 1);
  const rpm = live ? d.rpm : 0;
  // visual clock
  const realVis = app.settings.realVis;
  const visRpm = realVis || rpm <= 150 ? rpm : 150 * Math.pow(rpm / 150, 0.33);
  const prev = app.vis.theta;
  if (live && rpm <= 150 && d.t) {
    app.vis.theta = ((d.theta + rpm * 6 * (now - d.t) / 1000) % cyc + cyc) % cyc;
  } else {
    app.vis.theta = (app.vis.theta + visRpm * 6 * dt) % cyc;
  }
  app.vis.rpm = visRpm;
  // readouts
  rpmShown += (rpm - rpmShown) * Math.min(1, dt * 12);
  $('rpm').textContent = Math.round(rpmShown).toLocaleString();
  $('fps').textContent = firingsPerSecond(spec, rpmShown).toFixed(1);
  // flames & header heat
  const load = Math.min(1, (d.map || 0.3) / (1 + (d.boost || 0)) * (d.thr > 0.05 ? 1 : 0.3));
  const crossed = timeline.update(app.vis.theta, prev, rpm, app.killed, cyc);
  if (crossed && live) flame = Math.max(flame, 0.25 + 0.7 * load * Math.min(1, rpm / 3000 + 0.3));
  if (app.flameKick) { flame = Math.max(flame, app.flameKick); app.flameKick = 0; }
  flame *= Math.exp(-dt * (rpm > 150 ? 7 : 4));
  heat += ((live ? Math.min(1, rpm / app.engine.redline) * (0.25 + 0.75 * load) : 0) - heat) * Math.min(1, dt * 0.5);
  viz.update(dt, app.vis.theta, {
    killed: app.killed, load, heat: Math.max(0, heat - 0.2) * 1.2, flame,
    shake: live ? app.settings.shake * Math.min(1.5, 0.35 + rpm / 4000) : 0
  });
  // gauges & status
  const g = [];
  g.push(`THR <b>${Math.round((d.thr || 0) * 100)}%</b>`);
  if (spec.induction.type !== 'na') g.push(`BOOST <b>${Math.max(0, d.boost || 0).toFixed(2)}</b> bar`);
  else g.push(`MAP <b>${(d.map || 1).toFixed(2)}</b> bar`);
  if (app.state.mode === 'drive') g.push(`GEAR <b>${d.gear || 1}</b>`, `<b>${Math.round(d.kph || 0)}</b> km/h`);
  if (rpm > 150 && !realVis) g.push(`VISUALS <b>1/${Math.round(rpm / visRpm)}</b> speed`);
  const gh = g.join(' &nbsp; ');
  if (gh !== app._gh) { $('gauges').innerHTML = gh; app._gh = gh; }
  const pills = [];
  if (d.cranking) pills.push(['CRANKING', 'hot']);
  if (d.lim) pills.push([app.spec.tune.twoStep && app.state.mode !== 'hold' && d.thr > 0.8 && rpm < app.spec.limiter - 300 ? '2-STEP' : 'REV LIMITER', 'red']);
  if (d.vtec) pills.push(['HIGH CAM', 'hot']);
  if ((d.boost || 0) > 0.15) pills.push([`+${d.boost.toFixed(1)} BAR`, '']);
  if (d.bov > 0.2) pills.push([spec.induction.bov === 'none' ? 'COMPRESSOR SURGE' : 'BLOW-OFF', '']);
  if (app.killed.some(Boolean)) pills.push([`${app.killed.filter(Boolean).length} CYL CUT`, 'red']);
  const key = pills.map(p => p.join(':')).join('|');
  if (key !== statusKey) { statusEl.innerHTML = pills.map(([t, c]) => `<span class="pill ${c}">${t}</span>`).join(''); statusKey = key; }
  const kb = $('keyBtn');
  kb.classList.toggle('on', !!d.running && live);
  kb.classList.toggle('crank', !!d.cranking);
  $('keyLbl').textContent = d.cranking ? 'CRANK' : (d.running && live ? 'STOP' : 'START');
  pedal.tick(dt);
  panels.tick(dt);
  requestAnimationFrame(frame);
}
requestAnimationFrame(frame);

// PWA: offline cache (ignored where service workers are unavailable)
if ('serviceWorker' in navigator && location.protocol === 'https:' && window.self === window.top) {
  navigator.serviceWorker.register('sw.js').catch(() => {});
}
