/*
 * Reciprocating balance analysis from the derived crank geometry.
 * Piston acceleration along its axis (unit r·ω², slider-crank, 2 terms):
 *   a(β) = cos β + λ cos 2β,   β = crank angle measured from that cylinder's TDC
 * Summed as vectors in the plane perpendicular to the crank (forces) and as
 * moments about the engine's centre (rocking couples).
 */
const RAD = Math.PI / 180;

export function analyzeBalance(derived, spec) {
  const lam = (spec.stroke / 2) / spec.rod;
  const cyl = derived.cyl;
  const xs = cyl.map(c => c.pos);
  const xc = (Math.min(...xs) + Math.max(...xs)) / 2;
  const res = { pf: 0, pc: 0, sf: 0, sc: 0 };
  for (let t = 0; t < 360; t += 2) {
    let f1y = 0, f1z = 0, f2y = 0, f2z = 0, m1y = 0, m1z = 0, m2y = 0, m2z = 0;
    for (const c of cyl) {
      const b = (t + c.throw - c.axis) * RAD;
      const ay = Math.cos(c.axis * RAD), az = Math.sin(c.axis * RAD);
      const p = Math.cos(b), s = lam * Math.cos(2 * b);
      const dx = c.pos - xc;
      f1y += p * ay; f1z += p * az; f2y += s * ay; f2z += s * az;
      // moment of a force (0, Fy, Fz) at (dx, 0, 0) -> (0, -dx*Fz, dx*Fy)
      m1y += -dx * p * az; m1z += dx * p * ay; m2y += -dx * s * az; m2z += dx * s * ay;
    }
    res.pf = Math.max(res.pf, Math.hypot(f1y, f1z));
    res.sf = Math.max(res.sf, Math.hypot(f2y, f2z) / lam);
    res.pc = Math.max(res.pc, Math.hypot(m1y, m1z));
    res.sc = Math.max(res.sc, Math.hypot(m2y, m2z) / lam);
  }
  const clean = (v) => v < 0.02 ? 0 : v;
  res.pf = clean(res.pf); res.pc = clean(res.pc); res.sf = clean(res.sf); res.sc = clean(res.sc);
  res.lambda = lam;
  res.summary = summarize(res, derived, spec);
  return res;
}

function summarize(b, d, spec) {
  const parts = [];
  const n = spec.cyl.length;
  if (!b.pf && !b.pc && !b.sf && !b.sc) parts.push('Perfect reciprocating balance: primary and secondary forces and couples all cancel.');
  else {
    if (b.pf) parts.push(`Primary force ${b.pf.toFixed(1)}× one cylinder's. It shakes at crank speed, so the crank counterweights or a balance shaft have to fight it.`);
    if (b.pc) parts.push(`Primary rocking couple. The ends of the engine see-saw once per revolution.`);
    if (b.sf) parts.push(`Secondary force ${b.sf.toFixed(1)}× one cylinder's, at twice crank speed. That's the inline-4 buzz, and why big fours carry twin balance shafts.`);
    if (b.sc) parts.push(`Secondary rocking couple at twice crank speed.`);
  }
  const iv = d.intervals.map(Math.round);
  if (d.even) parts.push(`Even firing: a fire every ${Math.round(d.cyc / n)}°.`);
  else parts.push(`Uneven firing (${iv.join('-')}). Torque arrives in a lumpy rhythm, and so do the exhaust pulses.`);
  return parts;
}

/** Instantaneous normalised shaking force & couple for the 3D wobble. */
export function shakeAt(derived, spec, thetaDeg) {
  const lam = (spec.stroke / 2) / spec.rod;
  const cyl = derived.cyl;
  const xs = cyl.map(c => c.pos);
  const xc = (Math.min(...xs) + Math.max(...xs)) / 2;
  let fy = 0, fz = 0, my = 0, mz = 0;
  for (const c of cyl) {
    const b = (thetaDeg + c.throw - c.axis) * RAD;
    const a = Math.cos(b) + lam * Math.cos(2 * b);
    const ay = Math.cos(c.axis * RAD), az = Math.sin(c.axis * RAD);
    const dx = c.pos - xc;
    fy += a * ay; fz += a * az; my += -dx * a * az; mz += dx * a * ay;
  }
  return { fy, fz, my, mz };
}
