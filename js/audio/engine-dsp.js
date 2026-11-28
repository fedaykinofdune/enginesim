/*
 * EngineDSP — physically-informed engine + exhaust synthesizer.
 *
 * Runs inside an AudioWorklet (registered at the bottom of this file) or on the
 * main thread as a ScriptProcessor fallback. No imports, no allocations in the
 * audio loop.
 *
 * Signal chain per audio sample:
 *   crank dynamics ─► per-cylinder pressure (Otto/diesel cycle + Wiebe burn)
 *        │                    │
 *        │            exhaust valve opens → blowdown + piston displacement flow
 *        ▼                    ▼
 *   gas torque         digital-waveguide exhaust network
 *   (idle shake,       (runners, collectors, turbine, cat, mufflers, X/H pipes)
 *    rev response)            ▼
 *                      open-end radiation (d/dt of volume velocity) → L/R
 *   + intake roar, mechanical noise, turbo/supercharger, starter, afterfire bangs
 */

const PORT = 0, JUNC = 1, OPEN = 2, TURB = 3;
const MODE = { free: 0, hold: 1, slow: 2, drive: 3 };
const TAB_RES = 2;                 // lookup-table entries per crank degree
const RAD = Math.PI / 180;
const TWO_PI = Math.PI * 2;
const P_ATM = 1.0;                 // bar

/* ---------------------------------------------------------------- helpers */

let SEED = 0x2545f491;
function rnd() {                     // uniform [0,1)
  SEED ^= SEED << 13; SEED ^= SEED >>> 17; SEED ^= SEED << 5;
  return (SEED >>> 0) / 4294967296;
}
function gauss() { return (rnd() + rnd() + rnd() + rnd() - 2) * 1.732; }
function clamp(x, a, b) { return x < a ? a : x > b ? b : x; }
function onePoleCoef(fc, fs) { return 1 - Math.exp(-TWO_PI * Math.min(fc, fs * 0.45) / fs); }

class Biquad {
  constructor() { this.b0 = 1; this.b1 = 0; this.b2 = 0; this.a1 = 0; this.a2 = 0; this.z1 = 0; this.z2 = 0; }
  set(type, f, q, gainDb, fs) {
    f = Math.min(f, fs * 0.45);
    const w = TWO_PI * f / fs, cw = Math.cos(w), sw = Math.sin(w);
    const alpha = sw / (2 * q), A = Math.pow(10, (gainDb || 0) / 40);
    let b0, b1, b2, a0, a1, a2;
    switch (type) {
      case 'lp': b0 = (1 - cw) / 2; b1 = 1 - cw; b2 = b0; a0 = 1 + alpha; a1 = -2 * cw; a2 = 1 - alpha; break;
      case 'hp': b0 = (1 + cw) / 2; b1 = -(1 + cw); b2 = b0; a0 = 1 + alpha; a1 = -2 * cw; a2 = 1 - alpha; break;
      case 'bp': b0 = alpha; b1 = 0; b2 = -alpha; a0 = 1 + alpha; a1 = -2 * cw; a2 = 1 - alpha; break;
      case 'peak': b0 = 1 + alpha * A; b1 = -2 * cw; b2 = 1 - alpha * A; a0 = 1 + alpha / A; a1 = -2 * cw; a2 = 1 - alpha / A; break;
      default: b0 = 1; b1 = 0; b2 = 0; a0 = 1; a1 = 0; a2 = 0;
    }
    this.b0 = b0 / a0; this.b1 = b1 / a0; this.b2 = b2 / a0; this.a1 = a1 / a0; this.a2 = a2 / a0;
    return this;
  }
  process(x) {
    const y = this.b0 * x + this.z1;
    this.z1 = this.b1 * x - this.a1 * y + this.z2;
    this.z2 = this.b2 * x - this.a2 * y;
    return y;
  }
  reset() { this.z1 = this.z2 = 0; }
}

/* ------------------------------------------------------ exhaust network */

/** Builds the waveguide graph (pipes + nodes) for an exhaust layout. */
class NetBuilder {
  constructor(fs) {
    this.fs = fs; this.nodes = []; this.pipes = [];
  }
  node(type, extra) { const n = Object.assign({ type, conns: [], id: this.nodes.length }, extra || {}); this.nodes.push(n); return n; }
  junction(label) { return this.node(JUNC, { label }); }
  /**
   * Pipe from node a (A end) to node b (B end).
   * c: speed of sound (m/s); fc: HF loss corner (Hz); g: per-pass gain override.
   */
  pipe(a, b, lenM, diaMM, o) {
    o = o || {};
    const c = o.c || 560;
    const len = Math.max(1, Math.round(lenM / c * this.fs));
    const d = diaMM / 1000;
    const area = Math.PI / 4 * d * d;
    const fc = o.fc || 7500 / Math.sqrt(0.4 + lenM) * Math.sqrt(diaMM / 50);
    const g = o.g != null ? o.g : Math.exp(-0.05 * lenM * (50 / diaMM));
    const p = { id: this.pipes.length, len, area, fc, g, lenM, diaMM, a: a.id, b: b.id, role: o.role || '' };
    this.pipes.push(p);
    a.conns.push({ pipe: p.id, end: 0, area });
    b.conns.push({ pipe: p.id, end: 1, area });
    return p;
  }
}

const C_HOT = 590, C_MID = 530, C_COOL = 480;

function addMuffler(nb, from, kind, pipeDia) {
  // returns the node at the muffler outlet
  const out = nb.junction('muffler-out');
  switch (kind) {
    case 'none':          // straight pipe: just more pipe
      nb.pipe(from, out, 0.45, pipeDia, { c: C_COOL });
      break;
    case 'straight': {    // straight-through, perforated core + packing (glasspack style)
      const j = nb.junction('glass-in');
      nb.pipe(from, j, 0.05, pipeDia, { c: C_COOL });
      nb.pipe(j, out, 0.42, pipeDia * 1.05, { c: C_COOL, fc: 1900, g: 0.86, role: 'packing' });
      break;
    }
    case 'chambered': {   // reflective two-chamber box: honk + drone
      const j1 = nb.junction('ch1'), j2 = nb.junction('ch2'), j3 = nb.junction('ch3');
      nb.pipe(from, j1, 0.30, pipeDia * 2.7, { c: C_COOL, fc: 3200, role: 'chamber' });
      nb.pipe(j1, j2, 0.11, pipeDia, { c: C_COOL });
      nb.pipe(j2, j3, 0.22, pipeDia * 2.7, { c: C_COOL, fc: 2600, role: 'chamber' });
      nb.pipe(j3, out, 0.06, pipeDia, { c: C_COOL });
      break;
    }
    default: {            // 'stock': OEM multi-chamber + absorptive, quiet
      const j1 = nb.junction('st1'), j2 = nb.junction('st2'), j3 = nb.junction('st3');
      nb.pipe(from, j1, 0.34, pipeDia * 3.1, { c: C_COOL, fc: 850, g: 0.8, role: 'chamber' });
      nb.pipe(j1, j2, 0.16, pipeDia * 0.8, { c: C_COOL, fc: 2500 });
      nb.pipe(j2, j3, 0.28, pipeDia * 3.1, { c: C_COOL, fc: 650, g: 0.8, role: 'chamber' });
      nb.pipe(j3, out, 0.08, pipeDia * 0.85, { c: C_COOL });
    }
  }
  return out;
}

/**
 * Turn an exhaust spec into a graph. Returns { nb, portNode[cyl], groupCollector[cyl],
 * openEnds: [{node, panL, panR}], collectors: [...] }
 */
function buildExhaust(spec, fs) {
  const ex = spec.exhaust;
  const nb = new NetBuilder(fs);
  const cyls = spec.cyl;
  const n = cyls.length;
  const pd = ex.primaryDia, L = ex.primaryLen, pipeDia = ex.pipeDia;
  const portNode = new Array(n);
  const collectorOf = new Array(n);
  const openEnds = [];
  const collectors = [];

  // ---- group cylinders into collectors
  let groups = [];
  if (ex.group === 'bank') {
    const banks = [...new Set(cyls.map(c => c.bank))].sort();
    groups = banks.map(b => cyls.map((c, i) => i).filter(i => cyls[i].bank === b));
  } else if (ex.group === 'half') {
    const byPos = cyls.map((c, i) => i).sort((a, b) => cyls[a].pos - cyls[b].pos);
    const h = Math.ceil(n / 2);
    groups = [byPos.slice(0, h), byPos.slice(h)].filter(g => g.length);
  } else {
    groups = [cyls.map((c, i) => i)];
  }

  // ---- 2-stroke expansion chamber: one per cylinder, each to its own outlet
  if (ex.header === 'expansion') {
    cyls.forEach((c, i) => {
      const port = nb.node(PORT, { cyl: i }); portNode[i] = port;
      const segs = [[0.10, 1.0], [0.09, 1.25], [0.09, 1.7], [0.09, 2.3], [0.16, 2.6], [0.08, 2.1], [0.07, 1.5], [0.06, 0.95]];
      let prev = port;
      const head = nb.junction('ec-head'); collectorOf[i] = head.id; collectors.push(head.id);
      nb.pipe(prev, head, 0.06, pd, { c: C_HOT }); prev = head;
      segs.forEach(([len, k]) => { const j = nb.junction('ec'); nb.pipe(prev, j, len, pd * k, { c: C_HOT }); prev = j; });
      const stOut = nb.junction('stinger');
      nb.pipe(prev, stOut, 0.20, pd * 0.62, { c: C_MID });
      const sil = addMuffler(nb, stOut, ex.muffler === 'none' ? 'none' : 'straight', pd * 1.3);
      const tail = nb.node(OPEN, {});
      nb.pipe(sil, tail, ex.tailLen, pd * 0.9, { c: C_COOL });
      const pan = n > 1 ? (i / (n - 1)) * 2 - 1 : 0;
      openEnds.push({ node: tail.id, pan: pan * 0.6, dia: pd * 0.9 });
    });
    return { nb, portNode, collectorOf, openEnds, collectors };
  }

  // ---- headers per group
  const groupEnds = [];
  groups.forEach((g, gi) => {
    const runnerLen = i => Math.max(0.05, L + (cyls[i].extra || 0));
    if (ex.header === 'open') {
      g.forEach(i => {
        const port = nb.node(PORT, { cyl: i }); portNode[i] = port;
        const end = nb.node(OPEN, {});
        nb.pipe(port, end, runnerLen(i), pd, { c: C_HOT, role: 'runner' });
        collectorOf[i] = end.id;
        const pan = n > 1 ? ((cyls[i].bank % 2 ? 1 : -1) * 0.35 + ((cyls[i].pos / Math.max(1, n - 1)) - 0.5) * 0.5) : 0;
        openEnds.push({ node: end.id, pan, dia: pd });
      });
      return;
    }
    const col = nb.junction('collector');
    collectors.push(col.id);
    if (ex.header === 'log') {
      const order = g.slice().sort((a, b) => cyls[a].pos - cyls[b].pos);
      let prev = null;
      order.forEach((i, k) => {
        const port = nb.node(PORT, { cyl: i }); portNode[i] = port;
        const lj = k === order.length - 1 ? col : nb.junction('log');
        nb.pipe(port, lj, 0.09 + (cyls[i].extra || 0), pd * 1.05, { c: C_HOT, role: 'runner' });
        if (prev) nb.pipe(prev, lj, 0.105, pd * 1.35, { c: C_HOT, role: 'log' });
        prev = lj; collectorOf[i] = col.id;
      });
    } else if (ex.header === 'triy' && g.length >= 4 && g.length % 2 === 0) {
      // pair cylinders that fire furthest apart (best scavenging): sort by fire, pair k with k+n/2
      const byFire = g.slice().sort((a, b) => cyls[a].fire - cyls[b].fire);
      const h = byFire.length / 2;
      for (let k = 0; k < h; k++) {
        const pair = [byFire[k], byFire[k + h]];
        const j2 = nb.junction('secondary');
        pair.forEach(i => {
          const port = nb.node(PORT, { cyl: i }); portNode[i] = port; collectorOf[i] = col.id;
          nb.pipe(port, j2, runnerLen(i) * 0.55, pd, { c: C_HOT, role: 'runner' });
        });
        nb.pipe(j2, col, L * 0.5, pd * 1.25, { c: C_HOT, role: 'secondary' });
      }
    } else {
      g.forEach(i => {
        const port = nb.node(PORT, { cyl: i }); portNode[i] = port; collectorOf[i] = col.id;
        nb.pipe(port, col, runnerLen(i), pd, { c: C_HOT, role: 'runner' });
      });
    }
    // collector outlet -> (turbo) -> downpipe -> cat -> group end
    let cur = col;
    const colDia = Math.min(pipeDia * 1.1, pd * Math.sqrt(g.length) * 0.95);
    const cOut = nb.junction('collector-out');
    nb.pipe(cur, cOut, ex.collectorLen, colDia, { c: C_HOT }); cur = cOut;
    if (spec.induction.type === 'turbo') {
      const t = nb.node(TURB, { label: 'turbine' });
      nb.pipe(cur, t, 0.12, colDia, { c: C_HOT });
      const tOut = nb.junction('downpipe');
      nb.pipe(t, tOut, 0.55, pipeDia * 1.1, { c: C_MID });
      cur = tOut;
    }
    if (ex.cat) {
      const cIn = nb.junction('cat-in'), cO = nb.junction('cat-out');
      nb.pipe(cur, cIn, 0.25, pipeDia, { c: C_MID });
      nb.pipe(cIn, cO, 0.16, pipeDia * 1.9, { c: C_MID, fc: 3200, g: 0.84, role: 'cat' });
      cur = cO;
    }
    groupEnds.push(cur);
  });
  if (ex.header === 'open') return { nb, portNode, collectorOf, openEnds, collectors };

  const tailOut = (from, pan, dia) => {
    let cur = from;
    if (ex.resonator) {
      const r = nb.junction('resonator');
      nb.pipe(cur, r, 0.5, pipeDia, { c: C_MID });
      const rO = nb.junction('res-out');
      nb.pipe(r, rO, 0.38, pipeDia * 1.9, { c: C_MID, fc: 2400, g: 0.88, role: 'resonator' });
      cur = rO;
    }
    const mIn = nb.junction('mid');
    nb.pipe(cur, mIn, ex.midLen, dia, { c: C_MID, role: 'mid' });
    const mOut = addMuffler(nb, mIn, ex.muffler, dia);
    const end = nb.node(OPEN, {});
    nb.pipe(mOut, end, ex.tailLen, dia, { c: C_COOL, role: 'tail' });
    openEnds.push({ node: end.id, pan, dia });
  };

  if (groupEnds.length === 1) {
    tailOut(groupEnds[0], 0, pipeDia);
  } else {
    const merge = ex.merge;
    if (merge === 'y') {
      const y = nb.junction('y-merge');
      groupEnds.forEach(g => nb.pipe(g, y, 0.6, pipeDia * 0.85, { c: C_MID }));
      tailOut(y, 0, pipeDia * 1.15);
    } else if (merge === 'x') {
      const x = nb.junction('x-pipe');
      groupEnds.forEach(g => nb.pipe(g, x, 0.7, pipeDia, { c: C_MID }));
      groupEnds.forEach((g, k) => {
        const o = nb.junction('x-out');
        nb.pipe(x, o, 0.25, pipeDia, { c: C_MID });
        tailOut(o, k ? 0.7 : -0.7, pipeDia);
      });
    } else if (merge === 'h') {
      const hs = groupEnds.map(g => { const h = nb.junction('h'); nb.pipe(g, h, 0.7, pipeDia, { c: C_MID }); return h; });
      nb.pipe(hs[0], hs[1], 0.3, pipeDia * 0.9, { c: C_MID, role: 'crossover' });
      hs.forEach((h, k) => tailOut(h, k ? 0.7 : -0.7, pipeDia));
    } else { // true dual
      groupEnds.forEach((g, k) => tailOut(g, k ? 0.75 : -0.75, pipeDia));
    }
  }
  return { nb, portNode, collectorOf, openEnds, collectors };
}

/* ---------------------------------------------------------------- engine */

export class EngineDSP {
  constructor(fs) {
    this.fs = fs; this.dt = 1 / fs;
    this.post = null;              // set by host: (msg) => void
    this.ctrl = {
      throttle: 0, mode: 'free', targetRpm: 3000, ignition: false,
      master: 0.9, launch: false
    };
    this.st = {
      omega: 0, theta: 0, running: false, cranking: 0, starterT: 0, fuelOn: false,
      thr: 0, map: 1.0, idleI: 0.01, idleAir: 0.01, holdI: 0,
      turboN: 0, boost: 0, prevThr: 0, thrPeak: 0, bovEnv: 0, bovKind: 0, flutterPh: 0, bovBoost: 0,
      limCut: false, coldFlare: 0, gear: 0, speed: 0, clutch: 1, shiftT: 0, slip: 0,
      runTime: 0, stall: 0, vtecOn: false, lastTorque: 0
    };
    this.killed = new Uint8Array(16);   // per-cylinder spark cut (reset on reconfigure)
    this.fade = 0; this.fadeTarget = 1;
    this.events = [];
    this.postCounter = 0;
    this.spec = null;
  }

  /* ---------------------------------------------- messages from main thread */
  handle(msg) {
    switch (msg.type) {
      case 'config':
        if (this.spec && this.fade > 0.01) { this.pending = msg.spec; this.fadeTarget = 0; }
        else this.configure(msg.spec);
        break;
      case 'ctrl': {
        const wasSlow = this.ctrl.mode === 'slow';
        Object.assign(this.ctrl, msg.ctrl);
        if (msg.ctrl.ignition !== undefined) this._ignition(msg.ctrl.ignition);
        // leaving slow-mo: hand the crank back to the physics at idle speed
        if (wasSlow && this.ctrl.mode !== 'slow' && this.st.running && this.spec) this.st.omega = Math.max(this.st.omega, this.spec.idle / 9.549);
        break;
      }
      case 'kill': this.killed[msg.cyl] = msg.on ? 1 : 0; break;
      case 'sound': this._setSound(msg.sound); break;
      case 'tune': if (this.spec) { Object.assign(this.spec.tune, msg.tune); } break;
      case 'reset-drive': this.st.gear = 1; this.st.speed = 0; this.st.clutch = 0; this.st.slip = 1; break;
    }
  }

  _ignition(on) {
    const st = this.st;
    if (on && !st.running && !st.cranking) {
      st.cranking = 1; st.starterT = 0; st.fuelOn = false; st.coldFlare = 1; st.runTime = 0;
      this._clunk = 1;
    } else if (!on) {
      st.cranking = 0; st.running = false; st.fuelOn = false;
    }
  }

  /* --------------------------------------------------------- configuration */
  configure(spec) {
    const fs = this.fs;
    const prevSpec = this.spec;
    this.spec = JSON.parse(JSON.stringify(spec));
    spec = this.spec;
    this.killed.fill(0);
    const n = spec.cyl.length;
    this.nc = n;
    this.cycle = spec.strokes === 2 ? 360 : 720;
    const cyc = this.cycle, NT = cyc * TAB_RES;
    this.NT = NT;

    // --- geometry
    const boreM = spec.bore / 1000, strokeM = spec.stroke / 1000, rodM = spec.rod / 1000;
    const r = strokeM / 2, l = rodM;
    const Ap = Math.PI / 4 * boreM * boreM, Vd = Ap * strokeM, Vc = Vd / (spec.cr - 1), Vbdc = Vd + Vc;
    this.Ap = Ap; this.Vd = Vd; this.Vbdc = Vbdc; this.strokeM = strokeM;
    this.dispTotal = Vd * n;                                     // m^3

    // --- cam / port events (crank deg, 0 = firing TDC)
    const cam = spec.cam;
    let evoA, evcA, ivoA, ivcA, closeA;
    if (spec.strokes === 2) {
      evoA = 180 - cam.evo; evcA = 180 + cam.evo; ivoA = 200; ivcA = 340; closeA = evcA;
    } else {
      evoA = 180 - cam.evo; evcA = 360 + cam.evc; ivoA = 360 - cam.ivo; ivcA = 540 + cam.ivc; closeA = ivcA;
    }
    Object.assign(this, { evoA, evcA, ivoA, ivcA, closeA });

    // --- lookup tables over one cycle
    this.prT = new Float32Array(NT + 1);   // (Vbdc/V)^n
    this.xbT = new Float32Array(NT + 1);   // burned fraction
    this.dsT = new Float32Array(NT + 1);   // ds/dtheta (m/rad)
    this.exT = new Float32Array(NT + 1);   // exhaust open mask (for displacement flow)
    this.inT = new Float32Array(NT + 1);   // intake lift
    const diesel = spec.fuel === 'diesel';
    const wiebe = (s, s0, dur, m) => s <= s0 ? 0 : 1 - Math.exp(-5 * Math.pow((s - s0) / dur, m + 1));
    for (let k = 0; k <= NT; k++) {
      const a = (k % NT) / TAB_RES;
      const b = (a % 360) * RAD, sb = Math.sin(b), cb = Math.cos(b);
      const root = Math.sqrt(l * l - r * r * sb * sb);
      const s = r * (1 - cb) + l - root;
      const ds = r * sb * (1 + r * cb / root);
      const V = Vc + Ap * s;
      this.prT[k] = Math.pow(Vbdc / V, 1.3);
      this.dsT[k] = ds;
      const sg = a > cyc / 2 ? a - cyc : a;
      this.xbT[k] = diesel ? (0.35 * wiebe(sg, -4, 9, 1) + 0.65 * wiebe(sg, -1, 52, 1.4)) : wiebe(sg, -15, 56, 2);
      const lift = (a0, a1) => (a >= a0 && a <= a1) ? Math.pow(Math.sin(Math.PI * (a - a0) / (a1 - a0)), 2) : 0;
      this.exT[k] = Math.min(1, lift(evoA, evcA) * 3);
      this.inT[k] = lift(ivoA, ivcA);
    }
    this.evoIdx = Math.round(evoA * TAB_RES);

    // --- cylinders
    this.phi = new Float32Array(n); this.prevA = new Float32Array(n);
    this.pIVC = new Float32Array(n).fill(1); this.Q = new Float32Array(n); this.Qprev = new Float32Array(n).fill(1);
    this.blowP = new Float32Array(n).fill(1); this.blowL = new Float32Array(n); this.blowAct = new Uint8Array(n);
    this.after = new Float32Array(n);     // afterfire chance for this cycle (unburnt fuel)
    if (this.st.running) {                // hot swap (A/B): keep it firing instead of stalling for a cycle
      this.pIVC.fill(Math.max(0.3, this.st.map)); this.Q.fill(2.6);
      this.st.omega = Math.max(this.st.omega, spec.idle / 9.549);
      this.st.idleI = 0.012;
    }
    this.portSrc = new Float32Array(n);
    this.cylP = new Float32Array(n);
    spec.cyl.forEach((c, i) => {
      this.phi[i] = ((c.fire % cyc) + cyc) % cyc;
      let a = this.st.theta - this.phi[i]; if (a < 0) a += cyc; this.prevA[i] = a;
    });

    // --- exhaust network
    this._buildNetwork(spec);

    // --- choked-flow & blowdown constants
    this.qChoke = 0.55 * Math.pow(spec.bore / 86, 2) * (spec.strokes === 2 ? 1.6 : 1);
    this.tauB = 1.4e-3 * Math.sqrt(strokeM / 0.086);
    this.rampDeg = spec.strokes === 2 ? 14 : 42;

    // --- intake & mechanical resonators
    this._setupFilters(spec);
    this._setSound(spec.sound || {});

    // inertia, friction
    this.J = spec.inertia;
    // starter sized from one cylinder's peak compression torque
    this.starterMax = Ap * r * 1e5 * Math.pow(spec.cr, 1.3) * 0.62 + spec.inertia * 250 + 8;
    this.rpmLimit = spec.limiter;
    this.ve0 = spec.strokes === 2 ? 0.75 : 0.93;

    // fade in after a rebuild (prevents clicks on A/B swaps)
    this.fade = prevSpec ? 0 : this.fade;
    this.fadeTarget = 1;
    this.trace = { bins: 240, g0: new Float32Array(240), g1: new Float32Array(240), out: new Float32Array(240), cnt: new Uint16Array(240), last: 0 };
    if (this.post) this.post({ type: 'configured', nets: this.netInfo });
  }

  _buildNetwork(spec) {
    const fs = this.fs;
    const { nb, portNode, collectorOf, openEnds, collectors } = buildExhaust(spec, fs);
    const P = nb.pipes.length, N = nb.nodes.length;
    this.np = P; this.nn = N;
    // pipes
    this.pLen = new Int32Array(P); this.pOff = new Int32Array(P); this.pIdx = new Int32Array(P);
    this.pA = new Float32Array(P); this.pG = new Float32Array(P);
    this.lpA = new Float32Array(P); this.lpB = new Float32Array(P);
    this.inA = new Float32Array(P); this.inB = new Float32Array(P);
    this.outA = new Float32Array(P); this.outB = new Float32Array(P);
    let tot = 0;
    nb.pipes.forEach((p, i) => {
      this.pLen[i] = p.len; this.pOff[i] = tot; tot += p.len;
      this.pA[i] = onePoleCoef(p.fc, fs); this.pG[i] = p.g;
    });
    this.F = new Float32Array(tot); this.B = new Float32Array(tot);
    // nodes
    this.nType = new Uint8Array(N); this.nCs = new Int32Array(N); this.nCc = new Int32Array(N);
    this.nInv2 = new Float32Array(N); this.nCyl = new Int32Array(N).fill(-1);
    this.nP0 = new Int32Array(N); this.nP1 = new Int32Array(N);
    this.inj = new Float32Array(N); this.jP = new Float32Array(N);
    this.rad = new Float32Array(N); this.uPrev = new Float32Array(N); this.oLp = new Float32Array(N); this.oA = new Float32Array(N);
    this.oScale = new Float32Array(N); this.panL = new Float32Array(N); this.panR = new Float32Array(N);
    this.tLp = new Float32Array(N); this.oHp = new Float32Array(N);
    this.nfK = TWO_PI * 85 / fs;
    let cc = 0; nb.nodes.forEach(n => cc += n.conns.length);
    this.cP = new Int32Array(cc); this.cEnd = new Uint8Array(cc); this.cAr = new Float32Array(cc);
    let ci = 0;
    nb.nodes.forEach((n, i) => {
      this.nType[i] = n.type; this.nCs[i] = ci; this.nCc[i] = n.conns.length;
      let sa = 0;
      n.conns.forEach(c => { this.cP[ci] = c.pipe; this.cEnd[ci] = c.end; this.cAr[ci] = c.area; sa += c.area; ci++; });
      this.nInv2[i] = sa > 0 ? 2 / sa : 0;
      if (n.type === PORT) { this.nCyl[i] = n.cyl; this.nP0[i] = n.conns[0].pipe; }
      if (n.type === OPEN) { this.nP0[i] = n.conns[0].pipe; }
      if (n.type === TURB) {
        const up = n.conns.find(c => c.end === 1), dn = n.conns.find(c => c.end === 0);
        this.nP0[i] = up.pipe; this.nP1[i] = dn.pipe;
      }
    });
    this.portArea = 0;
    portNode.forEach(pn => { if (pn) this.portArea = nb.pipes[pn.conns[0].pipe].area; });
    openEnds.forEach(o => {
      const d = o.dia / 1000;
      // reflection lowpass ~ where ka = 1
      this.oA[o.node] = onePoleCoef(Math.min(4000, 530 / (TWO_PI * d / 2) * 0.55), fs);
      // far-field radiation scale: A/(4 pi r c) * fs (per-sample derivative) * 1e5 (bar->Pa)
      this.oScale[o.node] = (Math.PI / 4 * d * d) / (4 * Math.PI * 1.5 * C_COOL) * fs * 1e5;
      const pan = clamp(o.pan, -1, 1);
      this.panL[o.node] = Math.cos((pan + 1) * Math.PI / 4) * 1.414;
      this.panR[o.node] = Math.sin((pan + 1) * Math.PI / 4) * 1.414;
    });
    this.openList = Int32Array.from(openEnds.map(o => o.node));
    this.collectorOf = Int32Array.from(collectorOf.map(x => x == null ? 0 : x));
    this.collectors = Int32Array.from(collectors);
    // which collector index each cylinder belongs to (for UI traces)
    this.cylGroup = new Int32Array(spec.cyl.length);
    spec.cyl.forEach((c, i) => { this.cylGroup[i] = Math.max(0, collectors.indexOf(collectorOf[i])); });
    this.netInfo = {
      pipes: nb.pipes.map(p => ({ len: p.lenM, dia: p.diaMM, role: p.role })),
      collectors: collectors.length, outlets: openEnds.length
    };
    // port wave impedance factor: p+ (bar) = rho*c / A / 1e5 * Q (m^3/s)
    this.kPort = (0.42 * C_HOT) / (this.portArea * 1e5);
    // bangs
    this.bang = { node: new Int32Array(8), t: new Float32Array(8), amp: new Float32Array(8), tau: new Float32Array(8), delay: new Float32Array(8), on: new Uint8Array(8) };
    // static network gain → partial loudness normalization between exhaust layouts
    this.netNorm = 1;
    this.netNorm = this._measureNetGain();
  }

  _measureNetGain() {
    // pulse every port with a 1 ms raised-cosine and measure radiated energy (500 Hz LP-ish)
    const len = Math.round(this.fs * 0.25);
    let e = 0;
    const save = this.portSrc;
    this.portSrc = new Float32Array(this.nc);
    const pulseLen = Math.round(this.fs * 0.0015);
    for (let s = 0; s < len; s++) {
      for (let i = 0; i < this.nc; i++) this.portSrc[i] = s < pulseLen ? 0.5 - 0.5 * Math.cos(TWO_PI * s / pulseLen) : 0;
      this._netStep();
      for (let k = 0; k < this.openList.length; k++) { const o = this.openList[k]; const v = this.rad[o] * this.oScale[o]; e += v * v; }
    }
    this.portSrc = save;
    // clear state
    this.F.fill(0); this.B.fill(0); this.lpA.fill(0); this.lpB.fill(0); this.uPrev.fill(0); this.oLp.fill(0); this.tLp.fill(0); this.oHp.fill(0);
    const rms = Math.sqrt(e / len / this.nc) + 1e-9;
    const ref = 0.9;   // calibrated against the default 4-1 / chambered I4
    return Math.pow(ref / rms, 0.55);
  }

  _setupFilters(spec) {
    const fs = this.fs;
    const ind = spec.induction;
    this.inAirbox = new Biquad(); this.inRunner = new Biquad(); this.inHiss = new Biquad(); this.inDc = 0;
    const itb = ind.intake === 'itb', cone = ind.intake === 'cone';
    this.inAirbox.set('bp', itb ? 260 : cone ? 210 : 165, itb ? 1.2 : 1.8, 0, fs);
    this.inRunner.set('bp', itb ? 820 : cone ? 560 : 430, itb ? 3.5 : 4, 0, fs);
    this.inHiss.set('bp', itb ? 3200 : 2400, 0.9, 0, fs);
    this.inGain = itb ? 2.8 : cone ? 1.7 : 1.0;
    this.inAirMix = itb ? 0.35 : 1.0;
    // block / combustion resonators
    const diesel = spec.fuel === 'diesel';
    const big = Math.pow(spec.bore / 86, 0.5);
    this.blockRes = [
      new Biquad().set('bp', 180 / big, 6, 0, fs), new Biquad().set('bp', 640 / big, 9, 0, fs),
      new Biquad().set('bp', 1450 / big, 12, 0, fs), new Biquad().set('bp', diesel ? 2900 : 2300, 14, 0, fs)
    ];
    this.blockW = diesel ? [0.5, 0.9, 1.4, 1.6] : [1.0, 0.6, 0.35, 0.15];
    this.valveRes = [new Biquad().set('bp', 3300, 28, 0, fs), new Biquad().set('bp', 5600, 34, 0, fs)];
    this.starterRes = new Biquad().set('bp', 900, 2.5, 0, fs);
    this.turboBp = new Biquad().set('bp', 3000, 3, 0, fs);
    this.bovHp = new Biquad().set('hp', 1400, 0.7, 0, fs);
    this.bovLp = new Biquad().set('lp', 7500, 0.7, 0, fs);
    this.flutBp = new Biquad().set('bp', 1100, 1.4, 0, fs);
    this.mechHp = new Biquad().set('bp', 2200, 0.8, 0, fs);
    this.turbPh = 0; this.scPh = 0; this.starterPh = 0;
    this.mechImp = 0; this.valveImp = 0;
    this.dcL = 0; this.dcR = 0; this.dcxL = 0; this.dcxR = 0;
  }

  _setSound(snd) {
    const fs = this.fs;
    const s = Object.assign({ listener: 'rear', exh: 1, intake: 1, mech: 1, turbo: 1, rasp: 0.35, noise: 0.45, variation: 1, comp: 0.7 }, snd || {});
    this.snd = s;
    this.exL = new Biquad(); this.exR = new Biquad(); this.exL2 = new Biquad(); this.exR2 = new Biquad();
    this.frLp = new Biquad(); this.boomL = new Biquad(); this.boomR = new Biquad();
    if (s.listener === 'cabin') {
      this.exL.set('lp', 420, 0.75, 0, fs); this.exR.set('lp', 420, 0.75, 0, fs);
      this.exL2.set('lp', 900, 0.6, 0, fs); this.exR2.set('lp', 900, 0.6, 0, fs);
      this.frLp.set('lp', 700, 0.7, 0, fs);
      this.boomL.set('peak', 72, 1.6, 7, fs); this.boomR.set('peak', 72, 1.6, 7, fs);
      this.busExh = 1.6; this.busFront = 0.55; this.cabin = true;
    } else if (s.listener === 'bay') {
      this.exL.set('lp', 2600, 0.7, 0, fs); this.exR.set('lp', 2600, 0.7, 0, fs);
      this.exL2.set('lp', 9000, 0.7, 0, fs); this.exR2.set('lp', 9000, 0.7, 0, fs);
      this.frLp.set('lp', 14000, 0.7, 0, fs);
      this.boomL.set('none'); this.boomR.set('none');
      this.busExh = 0.35; this.busFront = 1.35; this.cabin = false;
    } else {
      this.exL.set('lp', 15000, 0.7, 0, fs); this.exR.set('lp', 15000, 0.7, 0, fs);
      this.exL2.set('lp', 15000, 0.7, 0, fs); this.exR2.set('lp', 15000, 0.7, 0, fs);
      this.frLp.set('lp', 6000, 0.7, 0, fs);
      this.boomL.set('none'); this.boomR.set('none');
      this.busExh = 1.0; this.busFront = 0.3; this.cabin = false;
    }
  }

  /* ------------------------------------------------------- engine maths */
  _ve(rpm) {
    const sp = this.spec, rl = sp.redline;
    let pk = sp.torquePeak || rl * 0.62;
    let lowLoss = 0;
    const lope = sp.lope || 0;
    pk += lope * rl * 0.12; lowLoss = lope * 0.18;
    const st = this.st;
    if (sp.vtec && st.vtecOn) pk = rl * 0.84;
    const x = (rpm - pk) / rl;
    let ve = this.ve0 * (1 - (x > 0 ? 1.9 : 0.85) * x * x) - lowLoss * Math.max(0, 1 - rpm / pk);
    if (sp.vtec && !st.vtecOn && rpm > sp.vtec) ve -= 0.06 * (rpm - sp.vtec) / 1000;
    return clamp(ve, 0.35, 1.05);
  }

  /** Decide combustion for cylinder i (called at intake-valve close). */
  _onClose(i) {
    const st = this.st, sp = this.spec, tune = sp.tune;
    const rpm = st.omega * 9.549;
    const diesel = sp.fuel === 'diesel';
    const twoT = sp.strokes === 2;
    this.pIVC[i] = diesel ? st.map : twoT ? (st.pExh || 1.05) * (0.92 + 0.08 * st.map) : st.map * this._ve(rpm) / this.ve0;
    let Q = 0, after = 0;
    const fuel = st.fuelOn && st.cut !== 1 && !(st.dfco && !tune.pops);
    const spark = !this.killed[i];
    if (fuel) {
      if (diesel) Q = 3.4 * clamp(st.fuelCmd, 0.04, 1);
      else if (twoT) Q = 3.05 * clamp(st.map * this._ve(rpm) / this.ve0, 0.1, 1.3);
      else Q = 3.05 * (0.42 + 0.58 * clamp((st.map - 0.12) / 0.5, 0, 1));   // idle spark retard + slow low-load burn
      // cycle-to-cycle variation (+ cam overlap lope at low rpm)
      const lope = sp.lope || 0;
      const idleF = clamp(1 - (rpm - 600) / 2400, 0, 1);
      const sigma = (0.035 + lope * 0.30 * idleF) * this.snd.variation;
      let v = 1 + sigma * gauss();
      if (lope > 0) v -= lope * idleF * 0.45 * (this.Qprev[i] - 1);    // residual-gas coupling
      if (sp.strokes === 2 && rpm < 3200 && st.thr < 0.35 && rnd() < 0.45) v *= 0.15;  // 4-stroking
      if (lope > 0 && rnd() < lope * idleF * 0.07) v *= 0.3;               // partial burn
      if (st.leanMiss && rnd() < st.leanMiss) { v = 0; after = 0.5; }      // carb on overrun: lean misfire
      Q *= clamp(v, 0.05, 1.6);
      this.Qprev[i] = clamp(v, 0.3, 1.7);
      // spark cut / retard for soft limiter, 2-step, anti-lag and overrun pops
      if (st.cut === 2) { if (rnd() < 0.6) { after = 0.95; Q = 0; } else { Q *= 0.4; after = 0.55; } }
      if (st.retard > 0) { Q *= 1 - 0.6 * st.retard; after = Math.max(after, st.retard); }
      if (st.dfco && tune.pops) { Q *= 0.12; after = 0.3 + 0.6 * tune.pops; }
      if (!spark) { after = Q > 0 ? 0.6 : after; Q = 0; }
    }
    this.Q[i] = Q; this.after[i] = after;
  }

  _onTDC(i) {
    const Q = this.Q[i];
    if (Q > 0) {
      const diesel = this.spec.fuel === 'diesel';
      this.mechImp += Q * this.pIVC[i] * (diesel ? 1.5 : 0.18) * Math.pow(this.spec.bore / 86, 1.5);
    }
    this.events.push(i, Q > 0 ? 1 : 0);
  }

  _onEVO(i) {
    const k = this.evoIdx;
    this.blowP[i] = this.pIVC[i] * this.prT[k] * (1 + this.Q[i] * this.xbT[k]);
    this.blowL[i] = 0; this.blowAct[i] = 1;
    const af = this.after[i];
    if (af > 0 && rnd() < af * this.st.popProb) {
      // afterfire: unburnt mixture lights off in the runner/collector
      const rpm = this.st.omega * 9.549;
      const delay = (0.002 + rnd() * 0.012) * (1 + 2000 / (rpm + 800));
      const big = rnd() < 0.18 ? 2.2 : 1;
      this._bang(this.collectorOf[i], (0.18 + rnd() * 0.55) * (0.5 + af) * big, 0.002 + rnd() * 0.004, delay);
    }
  }

  _bang(node, amp, tau, delay) {
    const b = this.bang;
    for (let k = 0; k < 8; k++) {
      if (!b.on[k]) { b.on[k] = 1; b.node[k] = node; b.amp[k] = amp; b.tau[k] = tau; b.t[k] = -delay; this.events.push(-1, 2); return; }
    }
  }

  /* ----------------------------------------------- block-rate control */
  _control(blockDt) {
    const st = this.st, sp = this.spec, c = this.ctrl, tune = sp.tune;
    const rpm = st.omega * 9.549;
    const mode = MODE[c.mode] || 0;
    st.mode = mode;
    const diesel = sp.fuel === 'diesel';

    // ignition / starter state machine
    if (st.cranking) {
      st.starterT += blockDt;
      if (st.starterT > 0.35) st.fuelOn = true;
      if (st.fuelOn && rpm > sp.idle * 0.62) { st.running = true; }
      if (st.running && rpm > sp.idle * 0.85) { st.cranking = 0; }
      if (st.starterT > 6) { st.cranking = 0; }
    }
    if (mode === MODE.slow && c.ignition) { st.running = true; st.fuelOn = true; st.cranking = 0; }
    if (st.running) {
      st.runTime += blockDt;
      if (!st.cranking && mode !== MODE.slow && rpm < sp.idle * 0.25 && st.runTime > 1.5) { st.running = false; st.fuelOn = false; st.stall = 1; }
    }
    st.coldFlare = Math.max(0, st.coldFlare - blockDt / 4);

    // throttle (drive-by-wire smoothing). Gear shifts force a lift.
    let thrCmd = clamp(c.throttle, 0, 1);
    if (mode === MODE.drive && st.shiftT > 0) thrCmd = 0;
    st.thr += (thrCmd - st.thr) * (1 - Math.exp(-blockDt / 0.035));
    const thr = st.thr;

    // VTEC-style cam crossover
    st.vtecOn = !!sp.vtec && rpm > sp.vtec && thr > 0.55;

    // idle control (air for petrol, fuel for diesel)
    const idleTarget = sp.idle * (1 + 0.35 * st.coldFlare);
    if (st.running) {
      const err = (idleTarget - rpm) / idleTarget;
      const inControl = thr < 0.05 && rpm < idleTarget * 1.6;
      if (inControl || err > 0) st.idleI = clamp(st.idleI + err * blockDt * 0.08, 0.002, 0.05);
      // dashpot: hold some air open while the revs fall back, so it lands on idle without stumbling
      const dash = rpm > idleTarget * 1.15 ? 0.012 * clamp((rpm - idleTarget) / idleTarget, 0, 1) : 0;
      st.idleAir = clamp(err * 0.05 + st.idleI + dash, 0, 0.08);
    }

    // rev limiter / 2-step
    const twoStep = tune.twoStep && thr > 0.85 && (mode === MODE.free || (mode === MODE.drive && !c.launch && st.speed < 0.5));
    const lim = twoStep ? tune.launchRpm : sp.limiter;
    if (rpm > lim) st.limCut = true;
    else if (rpm < lim - (tune.limiterType === 'soft' ? 60 : 160)) st.limCut = false;
    st.retard = 0;
    st.cut = st.limCut ? ((tune.limiterType === 'soft' || twoStep) ? 2 : 1) : 0;
    st.limActive = rpm > lim - 150;

    // decel fuel cut on overrun; anti-lag keeps firing late
    const overrun = thr < 0.04 && rpm > Math.max(1700, sp.idle * 1.9) && st.running;
    st.dfco = !diesel && !sp.carb && overrun;
    st.leanMiss = sp.carb && overrun ? clamp((rpm - 2000) / 4000, 0, 0.45) : 0;
    // afterfire likelihood: strongest right after lift-off, fades as the exhaust cools
    st.liftT = thr < 0.05 ? (st.liftT || 0) + blockDt : 0;
    st.popProb = (st.cut === 2 ? 0.16 : 0.11 * Math.exp(-st.liftT / 1.6) + 0.015) * (rpm > 1800 ? 1 : 0.3);
    if (sp.induction.type === 'turbo' && tune.als && thr < 0.15 && rpm > 2500 && st.running) { st.retard = Math.max(st.retard, 0.85); st.dfco = false; }

    // manifold pressure
    const ind = sp.induction;
    let boostAvail = 0;
    if (ind.type === 'turbo') {
      const flow = (rpm / sp.redline) * st.map * (st.fuelOn ? 1 : 0.3) * (0.4 + 0.6 * thr);
      let target = clamp(flow * 1.9, 0, 1.12);
      if (tune.als && st.retard > 0.5 && rpm > 2500) target = Math.max(target, 0.85);
      if (twoStep && st.retard) target = Math.max(target, 0.7);
      const tau = target > st.turboN ? (ind.lag || 0.7) : 1.6;
      st.turboN += (target - st.turboN) * (1 - Math.exp(-blockDt / tau));
      boostAvail = (ind.boost || 1) * clamp((st.turboN - 0.3) / 0.55, 0, 1);
    } else if (ind.type === 'sc') {
      boostAvail = (ind.boost || 0.6) * clamp(rpm / (sp.redline * 0.55), 0, 1);
    }
    const area = thr * thr * (2 - thr) + (st.running || st.cranking ? st.idleAir : 0);
    if (diesel) {
      st.fuelCmd = Math.max(thr, st.running ? clamp((idleTarget - rpm) / idleTarget * 0.6 + 0.09, 0.02, 0.4) : 0.2);
      if (st.dfco) st.fuelCmd = 0;
    }
    const demand = Math.max(rpm, 60) / 1000;
    let mapT = diesel ? 1 : clamp(area * 60 / (area * 60 + demand), 0.1, 0.97);
    const boostNow = boostAvail * (diesel ? clamp(thr * 1.4, 0.1, 1) : clamp((area - 0.1) / 0.6, 0, 1));
    mapT *= 1 + boostNow;
    const tauM = 0.02 + 0.06 / (1 + rpm / 1500);
    st.map += (mapT - st.map) * (1 - Math.exp(-blockDt / tauM));
    st.boost = Math.max(0, st.map - 1);

    // blow-off valve / compressor surge on a sharp lift
    if (ind.type === 'turbo') {
      st.thrPeak = Math.max(st.thrPeak * Math.exp(-blockDt / 0.18), thr);
      if (st.thrPeak - thr > 0.45 && st.bovEnv < 0.2 && boostAvail > 0.25 && st.turboN > 0.5) {
        st.bovEnv = 1; st.bovBoost = boostAvail * st.turboN; st.flutterPh = 0;
        st.bovKind = ind.bov === 'none' ? 2 : ind.bov === 'recirc' ? 1 : 0;
        st.thrPeak = thr;
        if (st.bovKind === 2) st.turboN *= 0.97;
      }
    }

    // exhaust backpressure seen by the cylinder
    st.pExh = P_ATM + 0.09 * (rpm / sp.redline) * st.map + (ind.type === 'turbo' ? 0.55 * boostAvail * st.turboN : 0);

    // ---- loads
    st.loadT = 0;
    if (mode === MODE.hold && st.running) {
      const wt = c.targetRpm / 9.549;
      const e = st.omega - wt;
      st.holdI = clamp(st.holdI + e * this.J * 160 * blockDt, -400, 1500);
      st.loadT = clamp(st.holdI + e * this.J * 26, -400, 1800);
    } else st.holdI *= 0.99;

    // drive: vehicle coupled through gearbox / clutch
    st.driveJ = 0; st.driveT = 0;
    if (mode === MODE.drive) this._drive(blockDt, rpm);
    else { st.gear = 0; st.speed = 0; }

    if (!this.pending) this.fadeTarget = 1;
  }

  _drive(dt, rpm) {
    const st = this.st, sp = this.spec, c = this.ctrl;
    const gears = sp.gears || [3.3, 2.1, 1.55, 1.2, 0.98, 0.82];
    const fd = sp.finalDrive || 4.1, rw = 0.31, m = sp.vehicleMass || 1300;
    if (!st.gear) { st.gear = 1; st.speed = 0; st.clutch = 0; st.slip = 1; }
    const ratio = gears[st.gear - 1] * fd;
    const wheelW = st.speed / rw;
    const engFromV = wheelW * ratio;                     // rad/s engine if locked
    const road = 180 + 0.42 * st.speed * st.speed + m * 9.81 * 0.012;
    if (st.shiftT > 0) {                                 // clutch in, throttle lifted
      st.shiftT -= dt;
      st.speed = Math.max(0, st.speed - road / m * dt);
      if (st.shiftT <= 0) { st.clutch = 0; st.slip = 1; }
      return;
    }
    // launch: hold at the line while ctrl.launch is false and speed ~0
    if (!c.launch && st.speed < 0.5 && st.gear === 1) { st.clutch = 0; st.slip = 1; st.speed = 0; return; }
    const lockT = Math.abs(st.omega - engFromV) < 15 || st.clutch >= 1;
    if (!lockT) {
      // slipping clutch: transmit limited torque
      const capT = 420 * Math.min(1, 0.35 + st.slip);
      const tc = Math.sign(st.omega - engFromV) * capT;
      st.driveT = tc;
      const accel = (tc * ratio / rw - road) / m;
      st.speed = Math.max(0, st.speed + accel * dt);
      st.slip = Math.min(1, st.slip + dt * 1.5);
      if (Math.abs(st.omega - engFromV) < 15) st.clutch = 1;
    } else {
      st.clutch = 1;
      const Jveh = m * (rw / ratio) * (rw / ratio);
      st.driveJ = Jveh;
      st.driveT = road * rw / ratio;
      st.speed = st.omega / ratio * rw;
    }
    // auto upshift near the limiter
    if (st.clutch >= 1 && rpm > sp.limiter - 250 && st.gear < gears.length && c.throttle > 0.5) {
      st.gear++; st.shiftT = 0.22;
    }
  }

  /* --------------------------------------------------------- audio loop */
  _netStep() {
    const np = this.np, nn = this.nn;
    const F = this.F, B = this.B, pOff = this.pOff, pIdx = this.pIdx, pLen = this.pLen, pA = this.pA, pG = this.pG;
    const lpA = this.lpA, lpB = this.lpB, inA = this.inA, inB = this.inB, outA = this.outA, outB = this.outB;
    for (let p = 0; p < np; p++) {
      const o = pOff[p] + pIdx[p];
      const a = pA[p];
      const xb = F[o], xa = B[o];
      const sb = lpB[p] + a * (xb - lpB[p]); lpB[p] = sb;
      const sa = lpA[p] + a * (xa - lpA[p]); lpA[p] = sa;
      inB[p] = sb * pG[p]; inA[p] = sa * pG[p];
    }
    const nType = this.nType, nCs = this.nCs, nCc = this.nCc, cP = this.cP, cEnd = this.cEnd, cAr = this.cAr;
    const nInv2 = this.nInv2, inj = this.inj, jP = this.jP, portSrc = this.portSrc, nCyl = this.nCyl, nP0 = this.nP0;
    const rPort = 0.8;
    for (let n = 0; n < nn; n++) {
      const t = nType[n];
      if (t === PORT) {
        const p = nP0[n];
        outA[p] = portSrc[nCyl[n]] + rPort * inA[p];
      } else if (t === JUNC) {
        const s = nCs[n], e = s + nCc[n];
        let num = 0;
        for (let c = s; c < e; c++) { const p = cP[c]; num += cAr[c] * (cEnd[c] ? inB[p] : inA[p]); }
        const PJ = num * nInv2[n] + inj[n];
        jP[n] = PJ;
        for (let c = s; c < e; c++) { const p = cP[c]; if (cEnd[c]) outB[p] = PJ - inB[p]; else outA[p] = PJ - inA[p]; }
      } else if (t === OPEN) {
        const p = nP0[n];
        const x = inB[p] + inj[n];
        const lp = this.oLp[n] + this.oA[n] * (x - this.oLp[n]); this.oLp[n] = lp;
        const refl = -0.97 * lp;
        outB[p] = refl;
        const u = x - refl;
        const du = u - this.uPrev[n]; this.uPrev[n] = u;
        const hp = this.oHp[n] = 0.996 * (this.oHp[n] + du);      // u, high-passed at ~20 Hz
        this.rad[n] = du + this.nfK * hp;                          // far-field d/dt + near-field/jet body
        jP[n] = x;
      } else {   // turbine: restrictive, smears the pulses
        const pu = nP0[n], pd = this.nP1[n];
        const xu = inB[pu], xd = inA[pd];
        const lp = this.tLp[n] + 0.16 * (xu - this.tLp[n]); this.tLp[n] = lp;
        outB[pu] = 0.42 * xu + 0.18 * xd;
        outA[pd] = 0.62 * lp + 0.45 * xd + inj[n];
        jP[n] = xu;
      }
    }
    for (let p = 0; p < np; p++) {
      const i = pIdx[p], o = pOff[p] + i;
      F[o] = outA[p]; B[o] = outB[p];
      pIdx[p] = i + 1 === pLen[p] ? 0 : i + 1;
    }
  }

  process(outL, outR, nFrames) {
    if (!this.spec) { outL.fill(0); if (outR !== outL) outR.fill(0); return; }
    const fs = this.fs, dt = this.dt;
    const st = this.st, sp = this.spec, snd = this.snd;
    this._control(nFrames * dt);

    const nc = this.nc, cyc = this.cycle;
    const phi = this.phi, prevA = this.prevA, prT = this.prT, xbT = this.xbT, dsT = this.dsT, exT = this.exT, inT = this.inT;
    const pIVC = this.pIVC, Qa = this.Q, blowP = this.blowP, blowL = this.blowL, blowAct = this.blowAct, portSrc = this.portSrc;
    const evoA = this.evoA, evcA = this.evcA, ivoA = this.ivoA, ivcA = this.ivcA, closeA = this.closeA;
    const twoStroke = sp.strokes === 2;
    const Ap = this.Ap, Vbdc = this.Vbdc, kPort = this.kPort, qChoke = this.qChoke;
    const J = this.J + (st.driveJ || 0);
    const mode = st.mode;
    const fricBase = this.dispTotal * 1e5 / (twoStroke ? TWO_PI : 2 * TWO_PI);   // MEP(bar) -> N·m
    const tauB = this.tauB;
    const noiseAmt = snd.noise;
    const openList = this.openList, nOpen = openList.length, rad = this.rad, oScale = this.oScale, panL = this.panL, panR = this.panR;
    const netNorm = this.netNorm * 0.16;
    const inj = this.inj, bang = this.bang;
    const ind = sp.induction;
    const trace = this.trace, tBins = trace.bins;
    const g0 = this.collectors.length ? this.collectors[0] : this.openList[0];
    const g1 = this.collectors.length > 1 ? this.collectors[1] : -1;
    const master = this.ctrl.master;
    const diesel = sp.fuel === 'diesel';
    const raspK = snd.rasp;

    let omega = st.omega, theta = st.theta;
    const pExh = st.pExh || 1.05, map = st.map;
    const rpmNow = omega * 9.549;
    const rpmEff = Math.max(rpmNow, 650);
    const rampInc = dt * 6 * rpmEff / this.rampDeg;
    const kBlow = 1 / tauB;
    const lockOmega = mode === MODE.slow ? (this.ctrl.targetRpm / 9.549) : -1;
    // friction MEP (bar): Heywood-ish
    const kr = rpmNow / 1000;
    const fmep = (twoStroke ? 0.7 : 0.95) + 0.13 * kr + 0.045 * kr * kr;
    const fricT = fmep * fricBase + 3;
    let starterT = 0;
    if (st.cranking) starterT = this.starterMax * Math.max(0, 1 - rpmNow / 340);
    const loadT = (st.loadT || 0) + (st.driveT || 0);
    const intakeCouple = (0.12 + 0.88 * Math.sqrt(clamp(st.thr + st.idleAir, 0, 1))) * this.inGain;
    const exhGain = snd.exh * this.busExh, frontGain = this.busFront;
    const vtecBoost = st.vtecOn ? 2.1 : 1;

    // turbo / SC audio params (block rate)
    const turboN = st.turboN;
    const whistleF = 1800 + 11000 * turboN;
    const whistleA = ind.type === 'turbo' ? 0.0035 * turboN * turboN * (0.3 + 0.7 * st.thr) * snd.turbo : 0;
    const spoolA = ind.type === 'turbo' ? 0.010 * turboN * (0.2 + st.thr) * snd.turbo : 0;
    this.turboBp.set('bp', 1500 + 5000 * turboN, 2.2, 0, fs);
    const scF = ind.type === 'sc' ? rpmNow / 60 * 2.6 * 4 : 0;
    const scA = ind.type === 'sc' ? 0.006 * clamp(rpmNow / sp.redline, 0, 1) * (0.35 + 0.65 * st.thr) * snd.turbo : 0;
    const bovEnv0 = st.bovEnv, bovKind = st.bovKind, bovAmp = 0.12 * st.bovBoost * snd.turbo * (bovKind === 1 ? 0.35 : 1);
    if (bovKind === 2) this.flutBp.set('bp', 900 + 700 * bovEnv0, 1.6, 0, fs);
    const bovDec = Math.exp(-dt / (bovKind === 2 ? 0.45 : 0.32 + 0.25 * st.bovBoost));
    let bovE = bovEnv0;
    const flutF = 13 + 12 * (1 - bovEnv0);

    let seed = SEED;
    let mechImp = this.mechImp; this.mechImp = 0;
    let valveImp = 0;
    const clunk = this._clunk || 0; this._clunk = 0;

    const fadeStep = 1 / (0.04 * fs);
    let compEnv = this.compEnv || 1e-4, compG = this.compG || 1;
    const compAtt = 1 - Math.exp(-dt / 0.15), compRel = 1 - Math.exp(-dt / 0.6);
    const compK = 0.5 * (snd.comp != null ? snd.comp : 0.7);
    const compTarget = clamp(Math.pow(compEnv / 0.01, -compK * 0.5), 0.45, 8);
    const compStep = (compTarget - compG) / nFrames;
    let fade = this.fade;
    const blockRes = this.blockRes, blockW = this.blockW, valveRes = this.valveRes;
    const pistonVelScale = omega;   // rad/s
    let cylP0 = 0;
    const mechGain = snd.mech;
    const starterOn = st.cranking > 0;
    const dieselMech = diesel ? 1 : 0;

    for (let s = 0; s < nFrames; s++) {
      // ---------------- crank kinematics
      theta += omega * dt * 57.29578;
      if (theta >= cyc) theta -= cyc;
      const binF = theta / cyc * tBins;

      // ---------------- cylinders
      let torque = 0, intakeQ = 0;
      for (let i = 0; i < nc; i++) {
        let a = theta - phi[i]; if (a < 0) a += cyc;
        const pa = prevA[i]; prevA[i] = a;
        const wrapped = a < pa;
        if (wrapped) this._onTDC(i);
        if ((pa < closeA && a >= closeA) || (wrapped && pa < closeA)) this._onClose(i);
        if ((pa < evoA && a >= evoA) || (wrapped && a >= evoA)) this._onEVO(i);
        if ((pa < evcA && a >= evcA)) { blowAct[i] = 0; valveImp += 1; }
        if ((pa < ivcA && a >= ivcA) && !twoStroke) valveImp += 0.7;

        const fi = a * TAB_RES; const k = fi | 0; const fr = fi - k;
        let p, src = 0;
        if (a >= closeA || a < evoA) {
          p = pIVC[i] * prT[k] * (1 + Qa[i] * xbT[k]);
        } else if (blowAct[i]) {
          let L = blowL[i] + rampInc; if (L > 1) L = 1; blowL[i] = L;
          const area = L * L * (3 - 2 * L);
          const dp = blowP[i] - pExh;                                  // < 0 on overrun: exhaust rushes back in
          let qv = Vbdc * dp * area * kBlow / (1.35 * pExh);          // m^3/s
          qv = qv / (1 + (qv < 0 ? -qv : qv) / qChoke);                // choked-flow limit
          blowP[i] -= qv * 1.35 * pExh / Vbdc * dt;
          src = qv;
          p = blowP[i];
          if (!twoStroke && a > ivoA) p = (p + map) * 0.5;
        } else {
          p = (a < ivcA && a > ivoA) ? map : pExh;
        }
        if (twoStroke && a > ivoA && a < ivcA) intakeQ += 0.5 * (-(dsT[k])) * Ap * pistonVelScale;
        // piston pushing gas out during exhaust stroke
        const ds = dsT[k] + fr * (dsT[k + 1] - dsT[k]);
        if (!twoStroke) {
          if (a > 180 && a < evcA && ds < 0) src += -ds * Ap * pistonVelScale * (exT[k] + fr * (exT[k + 1] - exT[k]));
          if (a > ivoA && a < ivcA && ds > 0) intakeQ += ds * Ap * pistonVelScale * (inT[k] + fr * (inT[k + 1] - inT[k]));
        }
        torque += (p - P_ATM) * 1e5 * Ap * ds;
        // turbulence noise rides on the flow
        seed ^= seed << 13; seed ^= seed >>> 17; seed ^= seed << 5;
        const nz = (seed | 0) * 4.656612e-10;
        const turb = src * src / ((src < 0 ? -src : src) + 0.08);
        portSrc[i] = kPort * (src + noiseAmt * turb * nz * 0.9);
        if (i === 0) cylP0 = p;
      }
      this.cylP[0] = cylP0;

      // ---------------- crank dynamics
      if (lockOmega >= 0) omega = lockOmega;
      else {
        const fr = omega > 0.5 ? fricT : fricT * omega * 2;
        omega += (torque + starterT - fr - loadT) / J * dt;
        if (omega < 0) omega = 0;
      }

      // ---------------- afterfire bangs (injected at collectors)
      let anyBang = 0;
      for (let b = 0; b < 8; b++) {
        if (!bang.on[b]) continue;
        const t = bang.t[b] += dt;
        if (t < 0) continue;
        seed ^= seed << 13; seed ^= seed >>> 17; seed ^= seed << 5;
        const nz = (seed | 0) * 4.656612e-10;
        const env = Math.exp(-t / bang.tau[b]);
        const atk = t < 0.0004 ? t / 0.0004 : 1;
        inj[bang.node[b]] += bang.amp[b] * env * atk * (0.65 + 0.7 * nz);
        anyBang = 1;
        if (env < 0.003) bang.on[b] = 0;
      }

      // ---------------- exhaust network
      this._netStep();
      if (anyBang) inj.fill(0);

      // nonlinear steepening at high amplitude ("rasp") + output mix
      let eL = 0, eR = 0, mono = 0;
      for (let k = 0; k < nOpen; k++) {
        const o = openList[k];
        let v = rad[o] * oScale[o] * netNorm;
        v = v + raspK * v * Math.abs(v) * 1.2;
        eL += v * panL[o]; eR += v * panR[o]; mono += v;
      }

      // ---------------- intake
      seed ^= seed << 13; seed ^= seed >>> 17; seed ^= seed << 5;
      const nzI = (seed | 0) * 4.656612e-10;
      const qi = intakeQ * 22 * intakeCouple * vtecBoost;
      this.inDc += 0.002 * (qi - this.inDc);
      const xi = qi - this.inDc;
      let intake = this.inAirbox.process(xi) * this.inAirMix + this.inRunner.process(xi) * 0.8 * (st.vtecOn ? 1.6 : 1);
      intake += this.inHiss.process(nzI) * (0.04 * Math.sqrt(qi > 0 ? qi : 0) + 0.02 * (1 - map) * (rpmNow / sp.redline)) * snd.intake;
      intake *= snd.intake * 0.5;

      // ---------------- mechanical
      let mech = 0;
      const exc = (s === 0 ? mechImp : 0);
      const vexc = valveImp > 0 ? valveImp * 0.022 * Math.sqrt(rpmNow / 3000 + 0.2) : 0; valveImp = 0;
      if (exc > 0) for (let r = 0; r < 4; r++) mech += blockRes[r].process(exc * blockW[r] * (0.7 + 0.6 * rnd()));
      else for (let r = 0; r < 4; r++) mech += blockRes[r].process(0);
      mech += valveRes[0].process(vexc) + valveRes[1].process(vexc * 0.6);
      mech += this.mechHp.process(nzI) * 0.0025 * (rpmNow / 3000) * (1 + dieselMech);
      if (s === 0 && clunk) mech += blockRes[0].process(0.8);
      mech *= mechGain;

      // ---------------- forced induction & starter
      let front = 0;
      if (whistleA > 0 || spoolA > 0) {
        this.turbPh += whistleF / fs; if (this.turbPh > 1) this.turbPh -= 1;
        front += whistleA * (Math.sin(TWO_PI * this.turbPh) + 0.25 * Math.sin(2 * TWO_PI * this.turbPh));
        front += this.turboBp.process(nzI) * spoolA;
      }
      if (bovE > 0.002) {
        bovE *= bovDec;
        if (bovKind === 2) {
          st.flutterPh += flutF / fs; if (st.flutterPh > 1) st.flutterPh -= 1;
          const fl = Math.exp(-st.flutterPh * 7);
          front += this.flutBp.process(nzI) * bovAmp * 1.6 * bovE * fl;
        } else {
          const atk = Math.min(1, (1 - bovE) * 40 + 0.05);
          front += this.bovLp.process(this.bovHp.process(nzI)) * bovAmp * bovE * atk;
        }
      }
      if (scA > 0) {
        this.scPh += scF / fs; if (this.scPh > 1) this.scPh -= 1;
        front += scA * (Math.sin(TWO_PI * this.scPh) + 0.4 * Math.sin(2 * TWO_PI * this.scPh) + 0.15 * nzI);
      }
      if (starterOn) {
        const sf = (rpmNow / 60) * 13 * 9 + 60;
        this.starterPh += sf / fs; if (this.starterPh > 1) this.starterPh -= 1;
        const sw = Math.sin(TWO_PI * this.starterPh) + 0.5 * Math.sin(2 * TWO_PI * this.starterPh) + 0.3 * Math.sin(3 * TWO_PI * this.starterPh);
        front += 0.018 * sw + this.starterRes.process(nzI) * 0.02;
      }

      // ---------------- mix
      const fr = this.frLp.process(front + intake + mech) * frontGain;
      let L = this.exL2.process(this.exL.process(eL)) * exhGain + fr;
      let R = this.exR2.process(this.exR.process(eR)) * exhGain + fr;
      if (this.cabin) { L = this.boomL.process(L); R = this.boomR.process(R); }
      // DC block
      const yL = L - this.dcxL + 0.9985 * this.dcL; this.dcxL = L; this.dcL = yL;
      const yR = R - this.dcxR + 0.9985 * this.dcR; this.dcxR = R; this.dcR = yR;
      // program compressor (slow RMS, keeps idle audible on a phone speaker)
      const ms = (yL * yL + yR * yR) * 0.5;
      compEnv += (ms > compEnv ? compAtt : compRel) * (ms - compEnv);
      compG += compStep;
      // fade + soft clip
      if (fade < this.fadeTarget) fade = Math.min(this.fadeTarget, fade + fadeStep);
      else if (fade > this.fadeTarget) fade = Math.max(this.fadeTarget, fade - fadeStep);
      let oL = yL * master * fade * compG, oR = yR * master * fade * compG;
      oL = oL < -3 ? -1 : oL > 3 ? 1 : oL * (27 + oL * oL) / (27 + 9 * oL * oL);
      oR = oR < -3 ? -1 : oR > 3 ? 1 : oR * (27 + oR * oR) / (27 + 9 * oR * oR);
      outL[s] = oL; if (outR !== outL) outR[s] = oR;

      // ---------------- cycle trace for the UI
      const bi = binF | 0;
      trace.g0[bi] += this.jP[g0];
      if (g1 >= 0) trace.g1[bi] += this.jP[g1];
      trace.out[bi] += mono; trace.cnt[bi]++;
    }
    SEED = seed;
    // wrap / save
    const prevTheta = st.theta;
    st.omega = omega; st.theta = theta; this.fade = fade; this.compEnv = compEnv; this.compG = compG;
    if (bovE <= 0.002) st.bovEnv = 0; else st.bovEnv = bovE;
    st.lastTorque = 0;

    // ---------------- posts to UI
    this.postCounter += nFrames;
    const wrappedCycle = theta < prevTheta;
    if (wrappedCycle && this.post) {
      const now = (this.frames || 0);
      if (now - trace.last > fs * 0.07) {
        trace.last = now;
        const out = { type: 'trace', g0: new Float32Array(tBins), g1: g1 >= 0 ? new Float32Array(tBins) : null, out: new Float32Array(tBins) };
        for (let b = 0; b < tBins; b++) {
          const c = trace.cnt[b] || 1;
          out.g0[b] = trace.g0[b] / c; out.out[b] = trace.out[b] / c;
          if (out.g1) out.g1[b] = trace.g1[b] / c;
        }
        this.post(out);
      }
      trace.g0.fill(0); trace.g1.fill(0); trace.out.fill(0); trace.cnt.fill(0);
    }
    this.frames = (this.frames || 0) + nFrames;
    if (this.postCounter >= 512 && this.post) {
      this.postCounter = 0;
      this.post({
        type: 'state', rpm: omega * 9.549, theta, thr: st.thr, map: st.map, boost: st.boost, turbo: st.turboN,
        running: st.running, cranking: !!st.cranking, lim: !!st.limActive, gear: st.gear, kph: st.speed * 3.6,
        vtec: st.vtecOn, bov: st.bovEnv, ev: this.events.length ? this.events.slice() : null,
        frame: this.frames, p0: cylP0, stall: st.stall
      });
      st.stall = 0;
      this.events.length = 0;
    }
    if (this.events.length > 256) this.events.length = 0;
    if (this.pending && this.fade <= 0) { const p = this.pending; this.pending = null; this.configure(p); }
  }
}

/* ------------------------------------------------------- worklet glue */
if (typeof AudioWorkletProcessor !== 'undefined' && typeof registerProcessor === 'function') {
  class EngineProcessor extends AudioWorkletProcessor {
    constructor() {
      super();
      // eslint-disable-next-line no-undef
      this.dsp = new EngineDSP(sampleRate);
      this.dsp.post = (m) => this.port.postMessage(m);
      this.port.onmessage = (e) => this.dsp.handle(e.data);
    }
    process(inputs, outputs) {
      const out = outputs[0];
      if (out && out[0]) this.dsp.process(out[0], out[1] || out[0], out[0].length);
      return true;
    }
  }
  registerProcessor('engine-dsp', EngineProcessor);
}
