#!/usr/bin/env python3
"""usage: slices.py out.png file.wav t1 t2 ... — averaged spectra at given times (dev tool)"""
import sys, wave, numpy as np
import matplotlib; matplotlib.use('Agg')
import matplotlib.pyplot as plt
from scipy import signal
out, f, *ts = sys.argv[1:]
w = wave.open(f); sr = w.getframerate(); n = w.getnframes()
x = np.frombuffer(w.readframes(n), dtype=np.int16).reshape(-1, 2)[:, 0] / 32768.0
plt.figure(figsize=(10, 4))
for t in map(float, ts):
    a = int(t * sr); seg = x[a:a + int(0.25 * sr)]
    fr, P = signal.welch(seg, sr, nperseg=4096)
    plt.semilogx(fr, 10 * np.log10(P + 1e-14), lw=0.8, label=f't={t}')
plt.xlim(20, sr / 2); plt.ylim(-130, -10); plt.grid(alpha=.3); plt.legend(fontsize=8)
plt.title(f.split('/')[-1]); plt.tight_layout(); plt.savefig(out, dpi=72); print('wrote', out)
