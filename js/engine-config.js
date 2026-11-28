/*
 * Turns a catalog engine + user modifications into
 *   1) the numeric spec the DSP consumes, and
 *   2) derived geometry for the UI (crank-pin angles, firing order, intervals per bank).
 */
import { CAMS } from './engine-data.js';

const mod = (a, m) => ((a % m) + m) % m;

/** Cylinder axis angle (deg) in the plane perpendicular to the crank, 0 = straight up. */
export function axisAngle(engine, bank) {
  if (engine.layout === 'boxer') return bank ? 90 : -90;
  if (engine.layout === 'v') return (bank ? 1 : -1) * engine.vAngle / 2;
  return 0;
}

export function cycleOf(engine) { return engine.strokes === 2 ? 360 : 720; }

export function defaultMods() {
  return { cam: null, exhaust: {}, induction: {}, tune: {}, sound: {}, fires: null };
}

export function resolveCam(engine, mods) {
  if (mods.cam && CAMS[mods.cam]) return { ...CAMS[mods.cam], key: mods.cam };
  if (typeof engine.cam === 'string') return { ...CAMS[engine.cam], key: engine.cam };
  return { ...engine.cam, key: 'custom' };
}

/** Which cylinders get the "unequal length" extra runner length. */
function uelMask(engine) {
  const flagged = engine.cyl.map(c => !!c[4]);
  if (flagged.some(Boolean)) return flagged;
  const banks = new Set(engine.cyl.map(c => c[1]));
  if (banks.size > 1) return engine.cyl.map(c => c[1] === 1);
  return engine.cyl.map((c, i) => i % 2 === 1);
}

export function resolveSpec(engine, mods) {
  mods = mods || defaultMods();
  const cam = resolveCam(engine, mods);
  const exhaust = { ...engine.exhaust, ...(mods.exhaust || {}) };
  const induction = { ...engine.induction, ...(mods.induction || {}) };
  const tune = { ...engine.tune, ...(mods.tune || {}) };
  const sound = { ...(engine.sound || {}), ...(mods.sound || {}) };
  const mask = uelMask(engine);
  const cyc = cycleOf(engine);
  if ((engine.strokes || 4) === 2) exhaust.header = exhaust.header === 'open' ? 'open' : 'expansion';
  else if (exhaust.header === 'expansion') exhaust.header = 'nto1';
  const cyl = engine.cyl.map((c, i) => ({
    label: c[0], bank: c[1], pos: c[2],
    fire: mod(mods.fires ? mods.fires[i] : c[3], cyc),
    extra: mask[i] ? (exhaust.uel || 0) : 0
  }));
  return {
    id: engine.id,
    strokes: engine.strokes || 4,
    cyl,
    bore: engine.bore, stroke: engine.stroke, rod: engine.rod, cr: engine.cr,
    idle: engine.idle + (cam.lope || 0) * 250, redline: engine.redline, limiter: mods.limiter || engine.limiter,
    inertia: engine.inertia * (mods.flywheel || 1),
    torquePeak: engine.torquePeak,
    cam: { evo: cam.evo, evc: cam.evc, ivo: cam.ivo, ivc: cam.ivc }, lope: cam.lope || 0,
    fuel: engine.fuel || 'gasoline', carb: !!engine.carb,
    vtec: induction.type === 'na' && engine.vtec && mods.vtec !== false ? engine.vtec : 0,
    exhaust, induction, tune, sound,
    gears: engine.gears, finalDrive: engine.finalDrive, vehicleMass: engine.vehicleMass
  };
}

/** Derived geometry and timing for display. */
export function derive(engine, spec) {
  const cyc = spec.strokes === 2 ? 360 : 720;
  const n = spec.cyl.length;
  const cyl = spec.cyl.map((c, i) => {
    const axis = axisAngle(engine, c.bank);
    return { ...c, index: i, axis, throw: mod(axis - c.fire, 360) };
  });
  const order = cyl.slice().sort((a, b) => a.fire - b.fire || a.index - b.index);
  // rotate so the sequence starts at the cylinder labelled "1" when there is one
  let start = order.findIndex(c => c.label === '1');
  if (start < 0) start = 0;
  const seq = order.slice(start).concat(order.slice(0, start));
  const firingOrder = seq.map(c => c.label).join('-');
  const intervals = seq.map((c, k) => mod(seq[(k + 1) % n].fire - c.fire, cyc) || (n === 1 ? cyc : 0));
  const banks = [...new Set(cyl.map(c => c.bank))].sort();
  const bankRows = banks.map(b => {
    const cs = cyl.filter(c => c.bank === b).sort((x, y) => x.fire - y.fire);
    const iv = cs.map((c, k) => mod(cs[(k + 1) % cs.length].fire - c.fire, cyc) || (cs.length === 1 ? cyc : 0));
    return { bank: b, cyl: cs, intervals: iv };
  });
  const even = intervals.every(v => Math.abs(v - cyc / n) < 0.5);
  const throwsUnique = [...new Set(cyl.map(c => Math.round(c.throw)))];
  const firesPerRev = n / (cyc / 360);
  return { cyc, cyl, order: seq, firingOrder, intervals, bankRows, even, throwsUnique, firesPerRev };
}

export function intervalsLabel(iv) {
  return iv.map(v => Math.round(v)).join('-');
}

/** Firing events per second at a given rpm. */
export function firingsPerSecond(spec, rpm) {
  const cyc = spec.strokes === 2 ? 360 : 720;
  return rpm / 60 * spec.cyl.length * 360 / cyc;
}
