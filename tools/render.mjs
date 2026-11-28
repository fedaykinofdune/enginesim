#!/usr/bin/env node
// Offline renderer for testing the DSP without a browser.
//   node tools/render.mjs <engineId|all> [scenario] [outDir] [--fs 32000] [--mods '{"exhaust":{"muffler":"none"}}']
// Scenarios: start | rev | hold | slow | pull | sweep
import { EngineDSP } from '../js/audio/engine-dsp.js';
import { ENGINES, engineById } from '../js/engine-data.js';
import { resolveSpec, defaultMods } from '../js/engine-config.js';
import { writeFileSync, mkdirSync } from 'node:fs';

const args = process.argv.slice(2);
const flag = (k, d) => { const i = args.indexOf(k); return i >= 0 ? args.splice(i, 2)[1] : d; };
const fs = +flag('--fs', 32000);
const modsJson = flag('--mods', null);
const [which = 'i4-k20', scenario = 'rev', outDir = '/tmp/enginesim-out'] = args;
mkdirSync(outDir, { recursive: true });

const SCEN = {
  start: [[0, { ignition: true }], [3.0, {}]],
  rev: [[0, { ignition: true, mode: 'free' }], [2.0, { throttle: 0.35 }], [2.6, { throttle: 0 }], [3.6, { throttle: 1 }], [4.4, { throttle: 0 }], [6.0, { throttle: 1 }], [7.5, { throttle: 0 }], [9.5, {}]],
  hold: [[0, { ignition: true, mode: 'free' }], [1.6, { mode: 'hold', targetRpm: 3000, throttle: 0.6 }], [4.5, { throttle: 0.05 }], [6, {}]],
  slow: [[0, { ignition: true, mode: 'slow', targetRpm: 48 }], [6, {}]],
  pull: [[0, { ignition: true, mode: 'free' }], [1.5, { mode: 'drive', throttle: 1, launch: false }], [3.0, { launch: true }], [13, { throttle: 0 }], [15, {}]],
  sweep: [[0, { ignition: true, mode: 'free' }], [1.5, { mode: 'hold', targetRpm: 1000, throttle: 0.8 }], [11.5, {}]]
};

function wav(path, L, R, sr) {
  const n = L.length, buf = Buffer.alloc(44 + n * 4);
  buf.write('RIFF', 0); buf.writeUInt32LE(36 + n * 4, 4); buf.write('WAVE', 8); buf.write('fmt ', 12);
  buf.writeUInt32LE(16, 16); buf.writeUInt16LE(1, 20); buf.writeUInt16LE(2, 22); buf.writeUInt32LE(sr, 24);
  buf.writeUInt32LE(sr * 4, 28); buf.writeUInt16LE(4, 32); buf.writeUInt16LE(16, 34); buf.write('data', 36); buf.writeUInt32LE(n * 4, 40);
  for (let i = 0; i < n; i++) {
    buf.writeInt16LE(Math.max(-32767, Math.min(32767, Math.round(L[i] * 32767))), 44 + i * 4);
    buf.writeInt16LE(Math.max(-32767, Math.min(32767, Math.round(R[i] * 32767))), 46 + i * 4);
  }
  writeFileSync(path, buf);
}

function render(engine, scen) {
  const mods = Object.assign(defaultMods(), modsJson ? JSON.parse(modsJson) : {});
  const spec = resolveSpec(engine, mods);
  const dsp = new EngineDSP(fs);
  const log = [];
  dsp.post = (m) => { if (m.type === 'state') log.push(m); };
  dsp.configure(spec);
  const tl = SCEN[scen];
  const dur = tl[tl.length - 1][0];
  const N = Math.round(dur * fs), B = 128;
  const L = new Float32Array(N), R = new Float32Array(N);
  let ti = 0, t0 = performance.now();
  const sweep = scen === 'sweep';
  for (let i = 0; i < N; i += B) {
    const t = i / fs;
    while (ti < tl.length && tl[ti][0] <= t) { dsp.handle({ type: 'ctrl', ctrl: tl[ti][1] }); ti++; }
    if (sweep && t > 1.5) dsp.handle({ type: 'ctrl', ctrl: { targetRpm: 1000 + (t - 1.5) / 10 * (engine.redline - 1200) } });
    const n = Math.min(B, N - i);
    dsp.process(L.subarray(i, i + n), R.subarray(i, i + n), n);
  }
  const ms = performance.now() - t0;
  let peak = 0, sum = 0, nan = 0;
  for (let i = 0; i < N; i++) { const v = L[i]; if (!Number.isFinite(v)) nan++; peak = Math.max(peak, Math.abs(v)); sum += v * v; }
  return { L, R, ms, dur, peak, rms: Math.sqrt(sum / N), nan, log, spec, dsp };
}

const list = which === 'all' ? ENGINES : [engineById(which)];
for (const e of list) {
  const r = render(e, scenario);
  const out = `${outDir}/${e.id}-${scenario}.wav`;
  wav(out, r.L, r.R, fs);
  // rpm summary at 0.5s steps
  const rpms = [];
  for (let k = 0; k < r.log.length; k += Math.max(1, Math.round(0.5 * fs / 512))) rpms.push(Math.round(r.log[k].rpm));
  // windowed rms per 0.5 s
  const w = Math.round(fs * 0.5), lv = [];
  for (let i = 0; i + w <= r.L.length; i += w) { let s = 0; for (let j = i; j < i + w; j++) s += r.L[j] * r.L[j]; lv.push((20 * Math.log10(Math.sqrt(s / w) + 1e-9)).toFixed(0)); }
  console.log(`${e.id.padEnd(15)} cpu ${(r.ms / (r.dur * 1000) * 100).toFixed(1).padStart(5)}%  peak ${r.peak.toFixed(2)}  rms ${r.rms.toFixed(3)}  nan ${r.nan}  pipes ${r.dsp.np} nodes ${r.dsp.nn} norm ${r.dsp.netNorm.toFixed(2)}`);
  console.log('   rpm:', rpms.join(' '));
  console.log('   dB :', lv.join(' '));
}
