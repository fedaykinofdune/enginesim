#!/usr/bin/env python3
"""Spectrogram + waveform snapshot of rendered WAVs (dev tool).
usage: python3 tools/spectro.py out.png file1.wav [file2.wav ...] [--t 3.0]  (t = waveform snapshot time)
"""
import sys, wave, numpy as np
import matplotlib; matplotlib.use('Agg')
import matplotlib.pyplot as plt
from scipy import signal

args = sys.argv[1:]
t_snap = None
if '--t' in args:
    i = args.index('--t'); t_snap = float(args[i + 1]); del args[i:i + 2]
out, files = args[0], args[1:]
fig, axes = plt.subplots(len(files), 2, figsize=(14, 3.2 * len(files)), squeeze=False,
                         gridspec_kw={'width_ratios': [3, 1.4]})
for row, f in enumerate(files):
    w = wave.open(f)
    sr = w.getframerate(); n = w.getnframes()
    x = np.frombuffer(w.readframes(n), dtype=np.int16).reshape(-1, 2)[:, 0] / 32768.0
    ax = axes[row][0]
    fr, tt, S = signal.spectrogram(x, sr, nperseg=2048, noverlap=1792)
    ax.pcolormesh(tt, fr, 10 * np.log10(S + 1e-12), shading='auto', vmin=-110, vmax=-30, cmap='magma')
    ax.set_yscale('symlog', linthresh=200); ax.set_ylim(20, sr / 2)
    ax.set_title(f.split('/')[-1], fontsize=9)
    ax2 = axes[row][1]
    ts = t_snap if t_snap is not None else len(x) / sr * 0.5
    a = int(ts * sr); seg = x[a:a + int(0.12 * sr)]
    ax2.plot(np.arange(len(seg)) / sr * 1000, seg, lw=0.7)
    ax2.set_title(f't={ts:.2f}s (120 ms)', fontsize=9); ax2.set_xlabel('ms')
plt.tight_layout(); plt.savefig(out, dpi=72)
print('wrote', out)

