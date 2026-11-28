# EngineSim · Pulse Lab

A phone-first engine sound lab. Pick an engine, rev it, and **hear** how firing
order, crank layout, cylinder count, headers, mufflers and forced induction shape
the exhaust note. Every sound is synthesized live from a physics model: there are
no samples.

![icon](icons/icon-192.png)

## Run it on your phone

It is a static web app (no build step) that installs like a native app on Android.

**Option A: GitHub Pages (recommended)**
1. In this repo on GitHub: **Settings → Pages → Build and deployment → Source: GitHub Actions**.
2. Push to `main` (or run the **Deploy to GitHub Pages** workflow by hand).
3. Open the Pages URL in Chrome on Android, then **⋮ → Add to Home screen / Install app**.
   It runs full-screen and works offline after the first load.

**Option B: any static server**
```bash
python3 -m http.server 8080      # then open http://<your-pc-ip>:8080 on the phone
```
Audio worklets and service workers need a secure context, so over plain HTTP on a LAN
the app automatically falls back to main-thread audio and skips offline caching.

## What's in it

- **29 engines**, fours first: K20-style I4 with cam crossover, 2.0 turbo, superbike
  I4 in three crank flavours (screamer, crossplane, big bang), boxer-4 UEL vs equal-length,
  air-cooled flat-four, turbo-diesel, two V4s. Also singles (4-stroke and 2-stroke
  with expansion chamber), parallel/V/boxer twins, triples (incl. T-plane),
  I5, I6, V6 even/odd-fire, flat-6, crossplane vs flat-plane V8, V10 and V12.
- **3D model** generated from the actual geometry: crank-pin angles are *derived* from
  firing angles and bank angles, so shared pins, split pins, crossplane and flat cranks
  all come out right. DOHC cams turn at half speed, valves follow the lift curves,
  the timing chain runs, exhaust pulses travel down the runners, flames at the tailpipe.
  The model shakes with its real unbalanced reciprocating forces.
- **Firing timeline** per bank (like an exhaust-event chart), with live stroke chips
  (IN / SQUEEZE / FIRE / OUT). Tap a chip to cut that cylinder's spark and hear the gap.
  With unequal-length headers an extra row shows pulses arriving late at the collector.
- **Modes**: free rev (throttle pad), hold-rpm dyno, educational slow-mo (down to
  12 rpm, where every fire is a separate pop), and a launch-and-pull through the gears.
- **A/B slots** for matched comparisons at the same rpm.
- **Exhaust**: N-into-1, 4-2-1 tri-Y, cast log or open stacks; primary length and
  diameter; unequal-length runner mismatch; collectors per bank / front-rear; Y, true
  dual, X or H pipe; cat, resonator, muffler type, pipe diameter and lengths.
- **Induction**: NA, turbo (boost, lag, vent BOV / recirculating / compressor-surge
  flutter), supercharger whine; airbox, cone filter or individual throttle bodies;
  stock / sport / lumpy race cams.
- **Tune**: hard or soft limiter, pops & bangs, 2-step launch control, anti-lag, flywheel weight.
- **Sound**: listen from the tailpipe, the cabin or the engine bay; open air, garage,
  tunnel or canyon acoustics; mix and character controls.
- **Crank lab**: set each cylinder's firing angle and the crank is rebuilt to match.
- **Learn**: per-engine explainer, live spectrum with engine-order markers, one-cycle
  collector pressure scope, and a primary/secondary balance analysis.

## How the sound is made

`js/audio/engine-dsp.js` runs in an AudioWorklet at 32 kHz (48 kHz optional):

1. **Crank dynamics.** The crank angle is integrated from real gas torque minus friction,
   pumping and load. That gives idle speed wobble, rev response and starter cranking
   with no faking.
2. **In-cylinder pressure** per cylinder from lookup tables: polytropic compression and
   expansion, a Wiebe burn curve (a fast premixed spike for diesel), manifold pressure
   from a throttle/plenum model, plus boost.
3. **Exhaust blowdown.** When the exhaust valve opens, the cylinder discharges through
   a choked-flow-limited orifice, followed by the piston's displacement flow. Turbulent
   noise rides on the flow. Off-throttle, gas flows *back in*.
4. **Digital waveguide exhaust.** Every runner, collector, turbine, cat, chamber,
   pipe and X/H crossover is a pair of delay lines joined by area-weighted scattering
   junctions. Reflections, scavenging waves and crosstalk come out of the physics.
5. **Radiation** at each tailpipe (d/dt of volume velocity plus a near-field body
   term), panned left/right for dual exhausts.
6. Intake roar, valvetrain and block resonances, turbo whistle, BOV and surge,
   supercharger whine, starter, afterfire bangs, then the listener filters and a slow
   program compressor.

Inspired by AngeTheGreat's [engine-sim](https://github.com/ange-yaghi/engine-sim)
and the "physically informed" engine synthesis of Baldan et al. (2015). No code is
taken from either.

## Dev tools

```bash
node tools/render.mjs i4-k20 rev            # offline render to WAV + level/rpm summary
node tools/render.mjs all hold              # every engine (scenarios: start rev hold slow pull sweep)
python3 tools/spectro.py out.png a.wav b.wav # spectrograms (numpy/scipy/matplotlib)
python3 tools/slices.py out.png a.wav 1.5 4  # averaged spectra at given times
```

Keyboard on desktop: **Space / ↑** throttle, **S** start/stop, **1 / 2** slot A/B, **C** crank view.

## License

GPL-3.0 (see `LICENSE`). Bundled three.js is MIT (`vendor/THREE-LICENSE`). Fonts are
Barlow, Barlow Condensed and JetBrains Mono (SIL Open Font License).
