/*
 * AudioHost — owns the AudioContext, runs EngineDSP in an AudioWorklet
 * (falls back to a ScriptProcessor on the main thread), adds a synthetic
 * convolution "space" and exposes an analyser for the spectrum view.
 */
import { EngineDSP } from './engine-dsp.js';

const ENVIRONMENTS = {
  open: { label: 'Open air', wet: 0.0 },
  garage: { label: 'Garage', wet: 0.32, rt: 0.85, early: [0.006, 0.011, 0.017, 0.023, 0.031], bright: 0.55 },
  tunnel: { label: 'Tunnel', wet: 0.55, rt: 2.6, early: [0.012, 0.024, 0.036, 0.048], flutter: 0.024, bright: 0.4 },
  canyon: { label: 'Canyon road', wet: 0.3, rt: 1.4, echoes: [0.21, 0.37, 0.58], bright: 0.3 }
};
export { ENVIRONMENTS };

function makeIR(ctx, env) {
  const sr = ctx.sampleRate;
  const len = Math.max(1, Math.round(sr * Math.min(3.2, (env.rt || 0.1) * 1.15)));
  const buf = ctx.createBuffer(2, len, sr);
  for (let ch = 0; ch < 2; ch++) {
    const d = buf.getChannelData(ch);
    let lp = 0;
    const decay = 6.9 / (env.rt * sr);           // -60 dB at rt
    for (let i = 0; i < len; i++) {
      const t = i / sr;
      const n = Math.random() * 2 - 1;
      // darken as it decays
      const a = env.bright * Math.exp(-t * 3) + 0.05;
      lp += a * (n - lp);
      let v = lp * Math.exp(-decay * i) * (t < 0.004 ? t / 0.004 : 1);
      if (env.flutter) v *= 1 + 0.6 * Math.max(0, Math.cos(2 * Math.PI * t / env.flutter)) ** 8;
      d[i] = v * 0.6;
    }
    (env.early || []).forEach((tt, k) => {
      const i = Math.round((tt + (ch ? 0.0013 * (k + 1) : 0)) * sr);
      if (i < len) d[i] += (k % 2 ? -1 : 1) * 0.55 / (k + 1);
    });
    (env.echoes || []).forEach((tt, k) => {
      const i0 = Math.round((tt + (ch ? 0.009 : 0)) * sr);
      for (let j = 0; j < 400 && i0 + j < len; j++) d[i0 + j] += (Math.random() * 2 - 1) * 0.5 / (k + 1.5) * Math.exp(-j / 120);
    });
  }
  return buf;
}

export class AudioHost {
  constructor({ onState, onTrace, onConfigured } = {}) {
    this.onState = onState; this.onTrace = onTrace; this.onConfigured = onConfigured;
    this.ctx = null; this.node = null; this.mode = 'none';
    this.queue = [];
  }

  get ready() { return !!this.ctx; }

  async init({ hq = false } = {}) {
    if (this.ctx) return;
    const AC = window.AudioContext || window.webkitAudioContext;
    let ctx;
    try { ctx = new AC({ latencyHint: 'interactive', sampleRate: hq ? 48000 : 32000 }); }
    catch (e) { ctx = new AC({ latencyHint: 'interactive' }); }
    this.ctx = ctx;
    const onMsg = (m) => {
      if (m.type === 'state') this.onState && this.onState(m);
      else if (m.type === 'trace') this.onTrace && this.onTrace(m);
      else if (m.type === 'configured') this.onConfigured && this.onConfigured(m);
    };
    try {
      if (!ctx.audioWorklet) throw new Error('no worklet');
      await ctx.audioWorklet.addModule(new URL('./engine-dsp.js', import.meta.url));
      this.node = new AudioWorkletNode(ctx, 'engine-dsp', { numberOfInputs: 0, numberOfOutputs: 1, outputChannelCount: [2] });
      this.node.port.onmessage = (e) => onMsg(e.data);
      this.send = (msg) => this.node.port.postMessage(msg);
      this.mode = 'worklet';
    } catch (err) {
      // Fallback: run the same DSP on the main thread.
      const dsp = new EngineDSP(ctx.sampleRate);
      dsp.post = (m) => onMsg(m);
      const sp = ctx.createScriptProcessor(1024, 0, 2);
      sp.onaudioprocess = (e) => {
        const L = e.outputBuffer.getChannelData(0), R = e.outputBuffer.getChannelData(1);
        for (let i = 0; i < L.length; i += 128) dsp.process(L.subarray(i, i + 128), R.subarray(i, i + 128), Math.min(128, L.length - i));
      };
      this.node = sp; this.dsp = dsp;
      this.send = (msg) => dsp.handle(msg);
      this.mode = 'script';
    }
    // graph: engine -> dry + convolver -> master -> limiter-ish compressor -> analyser -> out
    this.dry = ctx.createGain();
    this.wet = ctx.createGain(); this.wet.gain.value = 0;
    this.conv = ctx.createConvolver();
    this.master = ctx.createGain(); this.master.gain.value = 0.85;
    this.limiter = ctx.createDynamicsCompressor();
    this.limiter.threshold.value = -6; this.limiter.knee.value = 6; this.limiter.ratio.value = 8;
    this.limiter.attack.value = 0.003; this.limiter.release.value = 0.12;
    this.analyser = ctx.createAnalyser(); this.analyser.fftSize = 8192; this.analyser.smoothingTimeConstant = 0.55;
    this.node.connect(this.dry); this.node.connect(this.conv);
    this.conv.connect(this.wet);
    this.dry.connect(this.master); this.wet.connect(this.master);
    this.master.connect(this.limiter); this.limiter.connect(this.analyser); this.analyser.connect(ctx.destination);
    this.queue.forEach(m => this.send(m)); this.queue = [];
    if (this._env) this.setEnvironment(this._env);
    if (this._vol != null) this.setVolume(this._vol);
  }

  send(msg) { this.queue.push(msg); }   // replaced once initialised

  setEnvironment(key) {
    this._env = key;
    if (!this.ctx) return;
    const env = ENVIRONMENTS[key] || ENVIRONMENTS.open;
    const t = this.ctx.currentTime;
    if (env.wet > 0) {
      this.conv.buffer = makeIR(this.ctx, env);
      this.wet.gain.setTargetAtTime(env.wet, t, 0.05);
      this.dry.gain.setTargetAtTime(1 - env.wet * 0.35, t, 0.05);
    } else {
      this.wet.gain.setTargetAtTime(0, t, 0.05);
      this.dry.gain.setTargetAtTime(1, t, 0.05);
    }
  }

  setVolume(v) {
    this._vol = v;
    if (this.ctx) this.master.gain.setTargetAtTime(v, this.ctx.currentTime, 0.03);
  }

  async resume() { if (this.ctx && this.ctx.state !== 'running') await this.ctx.resume(); }
  async suspend() { if (this.ctx && this.ctx.state === 'running') await this.ctx.suspend(); }
}
