/*
 * Engine catalog.
 *
 * Each engine lists its cylinders as [label, bank, position-along-crank, firing angle].
 * Firing angle = crank degrees (0..720 for 4-strokes, 0..360 for 2-strokes) at which that
 * cylinder reaches firing TDC. Crank-pin angles are DERIVED from these + the bank angle
 * (see engine-config.js), so the 3D crank, the sound and the timeline can never disagree.
 */

export const CAMS = {
  stock: { label: 'Stock', evo: 48, evc: 8, ivo: 8, ivc: 42, lope: 0 },
  sport: { label: 'Sport', evo: 58, evc: 18, ivo: 18, ivc: 52, lope: 0.22 },
  race: { label: 'Race (lumpy)', evo: 72, evc: 36, ivo: 36, ivc: 68, lope: 0.65 }
};

const CAR = { gears: [3.3, 2.1, 1.55, 1.2, 0.98, 0.82], finalDrive: 4.1, vehicleMass: 1350 };
const BIKE = { gears: [2.65, 2.0, 1.65, 1.42, 1.27, 1.15], finalDrive: 6.4, vehicleMass: 280 };
const TRUCK = { gears: [3.6, 2.2, 1.5, 1.15, 0.9, 0.72], finalDrive: 3.9, vehicleMass: 1700 };

const ex = (o) => Object.assign({
  group: 'all', header: 'nto1', primaryLen: 0.6, primaryDia: 40, collectorLen: 0.22, merge: 'y',
  cat: true, resonator: false, muffler: 'stock', pipeDia: 57, midLen: 1.8, tailLen: 0.45, uel: 0
}, o);
const ind = (o) => Object.assign({ type: 'na', boost: 1.0, lag: 0.7, bov: 'vent', intake: 'airbox' }, o);
const tune = (o) => Object.assign({ limiterType: 'hard', pops: 0, als: false, twoStep: false, launchRpm: 4500 }, o);

export const GROUPS = [
  { id: 'four', label: 'Fours', note: 'The main event' },
  { id: 'small', label: 'Singles, twins & triples' },
  { id: 'mid', label: 'Fives & sixes' },
  { id: 'big', label: 'V8 and up' }
];

export const ENGINES = [
  /* ============================================================ FOURS */
  {
    id: 'i4-k20', group: 'four', name: 'Inline-4 · 2.0 NA', tag: 'I4 / FLAT-PLANE', example: 'K-series-style, high-rev cam crossover',
    layout: 'inline', vAngle: 0,
    cyl: [['1', 0, 0, 0], ['2', 0, 1, 540], ['3', 0, 2, 180], ['4', 0, 3, 360]],
    bore: 86, stroke: 86, rod: 139, cr: 11.5, idle: 780, redline: 8400, limiter: 8600, inertia: 0.11,
    cam: 'stock', vtec: 5800, ...CAR,
    exhaust: ex({ header: 'triy', primaryLen: 0.62, primaryDia: 42, resonator: true, muffler: 'straight', pipeDia: 63, midLen: 1.7 }),
    induction: ind({}), tune: tune({}),
    headline: ['Four throws.', 'One plane.'],
    sub: 'Pins 1 & 4 up, 2 & 3 down. A fire every 180°.',
    learn: 'A flat-plane inline-4 fires every 180° of crank rotation, so the pulses reach the collector evenly spaced. The note is dominated by the 2nd engine order (twice crank speed): a clean, buzzy rasp that turns into a scream near redline. Above 5,800 rpm at full throttle the high-lift cam lobe takes over. Listen for the intake note hardening as it crosses over. The flat crank leaves the 2nd-order piston forces unbalanced, which is why bigger fours carry balance shafts.'
  },
  {
    id: 'i4-turbo', group: 'four', name: 'Inline-4 · 2.0 turbo', tag: 'I4 / TURBO', example: '4G63-style rally motor',
    layout: 'inline', vAngle: 0,
    cyl: [['1', 0, 0, 0], ['2', 0, 1, 540], ['3', 0, 2, 180], ['4', 0, 3, 360]],
    bore: 85, stroke: 88, rod: 150, cr: 8.8, idle: 850, redline: 7200, limiter: 7400, inertia: 0.13,
    cam: 'sport', ...CAR,
    exhaust: ex({ header: 'log', primaryLen: 0.12, primaryDia: 40, collectorLen: 0.1, muffler: 'straight', pipeDia: 76, midLen: 1.8 }),
    induction: ind({ type: 'turbo', boost: 1.3, lag: 0.75, bov: 'none' }), tune: tune({ pops: 0.5 }),
    headline: ['Same four.', 'Turbine in the way.'],
    sub: 'The turbine wheel eats the sharp edges. Boost brings the volume back.',
    learn: 'The turbine sits right after the exhaust manifold, so every pulse has to spin it on the way out. That soaks up the sharp edges, which is why turbo cars sound smoother and quieter than the same engine without one. Lift off under boost and the pressurised intake has nowhere to go. A vent BOV dumps it (pssh); with no BOV the compressor surges against the closed throttle (stu-tu-tu). This one ships with no BOV. Try the anti-lag switch under Tune.'
  },
  {
    id: 'i4-crossplane', group: 'four', name: 'Inline-4 · crossplane 1.0', tag: 'I4 / CROSS-PLANE', example: 'R1-style superbike',
    layout: 'inline', vAngle: 0, tilt: -30,
    cyl: [['1', 0, 0, 0], ['2', 0, 1, 450], ['3', 0, 2, 270], ['4', 0, 3, 540]],
    bore: 79, stroke: 50.9, rod: 100, cr: 13, idle: 1250, redline: 13500, limiter: 14000, inertia: 0.032,
    cam: 'sport', ...BIKE,
    exhaust: ex({ header: 'triy', primaryLen: 0.55, primaryDia: 36, muffler: 'straight', pipeDia: 54, midLen: 0.6, tailLen: 0.35 }),
    induction: ind({ intake: 'itb' }), tune: tune({ pops: 0.2 }),
    headline: ['Four throws.', 'Two planes.'],
    sub: 'Crankpins 90° apart. Fires at 270-180-90-180.',
    learn: 'A crossplane inline-4 sets its crankpins at 90° steps instead of 180°. It is still a four, but the firing intervals become 270-180-90-180, so the pulse train only repeats every 720°. That uneven rhythm puts strong half-orders in the exhaust note. You get V4 and V8 character from an inline engine. Compare it with the Superbike screamer: same bore, stroke and exhaust, different crank.'
  },
  {
    id: 'i4-screamer', group: 'four', name: 'Inline-4 · screamer 1.0', tag: 'I4 / FLAT-PLANE', example: 'Classic 180° superbike',
    layout: 'inline', vAngle: 0, tilt: -30,
    cyl: [['1', 0, 0, 0], ['2', 0, 1, 540], ['3', 0, 2, 180], ['4', 0, 3, 360]],
    bore: 79, stroke: 50.9, rod: 100, cr: 13, idle: 1250, redline: 13500, limiter: 14000, inertia: 0.032,
    cam: 'sport', ...BIKE,
    exhaust: ex({ header: 'triy', primaryLen: 0.55, primaryDia: 36, muffler: 'straight', pipeDia: 54, midLen: 0.6, tailLen: 0.35 }),
    induction: ind({ intake: 'itb' }), tune: tune({}),
    headline: ['Screamer.', '180-180-180-180.'],
    sub: 'The conventional superbike four: perfectly even pulses at 14,000 rpm.',
    learn: 'This is the crossplane bike with a conventional flat crank. Every interval is 180°, so the exhaust is one smooth, even buzz that rises into a howl. Switch between this and the crossplane four in the A/B slots at the same rpm. The difference you hear is the crank alone.'
  },
  {
    id: 'i4-bigbang', group: 'four', name: 'Inline-4 · big bang', tag: 'I4 / BIG BANG', example: 'Bunched-firing race experiment',
    layout: 'inline', vAngle: 0, tilt: -30,
    cyl: [['1', 0, 0, 0], ['2', 0, 1, 90], ['3', 0, 2, 180], ['4', 0, 3, 270]],
    bore: 79, stroke: 50.9, rod: 100, cr: 13, idle: 1250, redline: 13000, limiter: 13500, inertia: 0.032,
    cam: 'sport', ...BIKE,
    exhaust: ex({ header: 'nto1', primaryLen: 0.55, primaryDia: 36, muffler: 'straight', pipeDia: 54, midLen: 0.6, tailLen: 0.35 }),
    induction: ind({ intake: 'itb' }), tune: tune({}),
    headline: ['Big bang.', 'Four fires in 270°.'],
    sub: 'All four fire within 270°, then 450° of silence.',
    learn: 'Grand Prix teams tried bunching the firings so the rear tyre gets a hit, then a rest to regain grip. Acoustically, it turns a four into something that sounds like a big twin: one fat, grouped pulse per cycle and a lot of low-order energy. The opposite approach is the screamer.'
  },
  {
    id: 'boxer4-uel', group: 'four', name: 'Boxer-4 · UEL turbo', tag: 'BOXER-4 / UNEQUAL LENGTH', example: 'EJ25-style rumble',
    layout: 'boxer', vAngle: 180,
    cyl: [['1', 0, 0, 0], ['2', 1, 0.45, 360, 1], ['3', 0, 1.45, 180], ['4', 1, 1.9, 540, 1]],
    bore: 99.5, stroke: 79, rod: 130.5, cr: 8.2, idle: 750, redline: 6700, limiter: 7000, inertia: 0.13,
    cam: 'stock', ...CAR,
    exhaust: ex({ header: 'nto1', primaryLen: 0.5, primaryDia: 40, uel: 0.55, muffler: 'straight', pipeDia: 76, midLen: 1.9 }),
    induction: ind({ type: 'turbo', boost: 1.1, lag: 0.9, bov: 'vent' }), tune: tune({}),
    headline: ['Even fire.', 'Uneven arrival.'],
    sub: 'Bank 2 runners are longer, so its pulses reach the collector late.',
    learn: 'The flat-four fires every 180°, just like an inline-4. The rumble comes from the headers. Runners from one bank loop further to reach the collector, so their pulses arrive late, and the collector sees uneven gaps that repeat every revolution. That puts strong first and half orders into the note: the burble. Drop the runner mismatch to zero under Exhaust and it turns into a plain flat-four.'
  },
  {
    id: 'boxer4-el', group: 'four', name: 'Boxer-4 · 2.0 equal length', tag: 'BOXER-4 / EQUAL LENGTH', example: 'FA20-style NA',
    layout: 'boxer', vAngle: 180,
    cyl: [['1', 0, 0, 0], ['2', 1, 0.45, 360], ['3', 0, 1.45, 180], ['4', 1, 1.9, 540]],
    bore: 86, stroke: 86, rod: 130, cr: 12.5, idle: 750, redline: 7400, limiter: 7500, inertia: 0.12,
    cam: 'stock', ...CAR,
    exhaust: ex({ header: 'nto1', primaryLen: 0.62, primaryDia: 40, muffler: 'stock', pipeDia: 60, resonator: true, midLen: 2.0 }),
    induction: ind({}), tune: tune({}),
    headline: ['Flat four.', 'Equal lengths.'],
    sub: 'Same firing order as the rumbler. Equal runners, so the burble is gone.',
    learn: 'Same flat-four layout and firing order as the UEL boxer, but every runner is the same length. Pulses reach the collector exactly 180° apart and the note collapses to a smooth 2nd order, very close to an inline-4. The flat layout still has an advantage: opposed pistons cancel the primary and secondary forces, leaving only a small rocking couple.'
  },
  {
    id: 'boxer4-vw', group: 'four', name: 'Boxer-4 · air-cooled 1600', tag: 'BOXER-4 / AIR-COOLED', example: 'Beetle-style flat four',
    layout: 'boxer', vAngle: 180, carb: true,
    cyl: [['1', 0, 0, 0], ['3', 1, 0.45, 360], ['2', 0, 1.45, 540], ['4', 1, 1.9, 180]],
    bore: 85.5, stroke: 69, rod: 137, cr: 7.5, idle: 850, redline: 4600, limiter: 5000, inertia: 0.1,
    cam: 'stock', ...CAR,
    exhaust: ex({ header: 'nto1', primaryLen: 0.42, primaryDia: 35, cat: false, muffler: 'chambered', pipeDia: 42, midLen: 0.15, tailLen: 0.3 }),
    induction: ind({}), tune: tune({}), sound: { mech: 2.2 },
    headline: ['Air-cooled.', 'Flat four, no water.'],
    sub: 'Low revs, a box muffler hung off the back, and lots of valvetrain chatter.',
    learn: 'No water jacket means nothing muffles the mechanical noise, so the valvetrain and the fan are part of the sound. The firing order is 1-4-3-2, still even 180° spacing. The short, almost non-existent tailpipe and the chambered box muffler give it that flat, puttering honk.'
  },
  {
    id: 'i4-diesel', group: 'four', name: 'Inline-4 · turbo-diesel', tag: 'I4 / DIESEL', example: 'TDI-style 2.0',
    layout: 'inline', vAngle: 0, fuel: 'diesel',
    cyl: [['1', 0, 0, 0], ['2', 0, 1, 540], ['3', 0, 2, 180], ['4', 0, 3, 360]],
    bore: 81, stroke: 95.5, rod: 144, cr: 16.5, idle: 820, redline: 4500, limiter: 4800, inertia: 0.18,
    cam: 'stock', ...TRUCK,
    exhaust: ex({ header: 'log', primaryLen: 0.1, primaryDia: 38, collectorLen: 0.1, muffler: 'stock', pipeDia: 60, midLen: 2.2 }),
    induction: ind({ type: 'turbo', boost: 1.2, lag: 0.9, bov: 'recirc' }), tune: tune({}), sound: { mech: 1.5 },
    headline: ['Compression ignition.', 'No throttle.'],
    sub: 'Fuel quantity sets the load. The fast first burn rings the block.',
    learn: 'A diesel has no throttle plate. The cylinder always fills with air, and power is set by how much fuel is injected. The first part of each injection burns almost at once, so cylinder pressure jumps and rings the engine block. That is the clatter you hear at idle, mostly from the block rather than the tailpipe. The high compression ratio and long stroke keep revs low.'
  },

  /* ============================================ SINGLES / TWINS / TRIPLES */
  {
    id: 'single-4t', group: 'small', name: 'Single · 650 thumper', tag: 'SINGLE / 4-STROKE', example: 'Big single dual-sport',
    layout: 'inline', vAngle: 0, tilt: -15,
    cyl: [['1', 0, 0, 0]],
    bore: 100, stroke: 83, rod: 145, cr: 10, idle: 1300, redline: 7500, limiter: 7800, inertia: 0.06,
    cam: 'sport', ...BIKE,
    exhaust: ex({ primaryLen: 0.75, primaryDia: 42, cat: false, muffler: 'straight', pipeDia: 48, midLen: 0.5, tailLen: 0.3 }),
    induction: ind({}), tune: tune({ pops: 0.3 }),
    headline: ['One cylinder.', 'One bang every 720°.'],
    sub: 'The longest gap between fires there is. You can hear each one.',
    learn: 'A single fires once every two revolutions. With nothing to fill the gaps, the crank speeds up after each fire and slows on compression, and the exhaust is a string of separate thumps. The firing frequency is half the crank frequency (order 0.5).'
  },
  {
    id: 'single-2t', group: 'small', name: 'Single · 250 two-stroke', tag: 'SINGLE / 2-STROKE', example: 'MX-style expansion chamber',
    layout: 'inline', vAngle: 0, tilt: -10, strokes: 2, carb: true,
    cyl: [['1', 0, 0, 0]],
    bore: 66.4, stroke: 72, rod: 125, cr: 8.2, idle: 1600, redline: 9500, limiter: 10000, inertia: 0.024,
    cam: { evo: 83, evc: 0, ivo: 0, ivc: 0, lope: 0 }, ...BIKE,
    exhaust: ex({ header: 'expansion', primaryLen: 0.1, primaryDia: 40, cat: false, muffler: 'straight', pipeDia: 45, midLen: 0.2, tailLen: 0.18 }),
    induction: ind({}), tune: tune({}),
    headline: ['Two-stroke.', 'Fires every turn.'],
    sub: 'A sharp-edged port plus an expansion chamber that throws the pulse back.',
    learn: 'A two-stroke fires every revolution. Its exhaust port uncovers with a sharp edge, so the blowdown is brutal. The expansion chamber’s diverging cone pulls the cylinder empty, then the converging cone reflects a plug of pressure back to stop fresh charge escaping. At low load it misfires every other turn ("four-stroking"), and that is the ring-ding at idle.'
  },
  {
    id: 'twin-360', group: 'small', name: 'Parallel twin · 360°', tag: 'TWIN / 360°', example: 'Classic British-style',
    layout: 'inline', vAngle: 0, tilt: -15, carb: true,
    cyl: [['1', 0, 0, 0], ['2', 0, 1, 360]],
    bore: 90, stroke: 68, rod: 125, cr: 10.2, idle: 1000, redline: 7500, limiter: 7800, inertia: 0.07,
    cam: 'stock', ...BIKE,
    exhaust: ex({ primaryLen: 0.7, primaryDia: 40, cat: false, muffler: 'straight', pipeDia: 45, midLen: 0.6, tailLen: 0.3, group: 'bank', merge: 'dual' }),
    induction: ind({}), tune: tune({}),
    headline: ['Both pistons rise.', 'Even 360°.'],
    sub: 'The pistons move together and take turns firing. A big single at double rate.',
    learn: 'Both crankpins share the same angle, so both pistons rise and fall together. They fire alternately on each revolution, which gives perfectly even 360° spacing. It sounds like a single running twice as fast. The catch is that nothing cancels the primary shake.'
  },
  {
    id: 'twin-180', group: 'small', name: 'Parallel twin · 180°', tag: 'TWIN / 180°', example: 'Sport twin',
    layout: 'inline', vAngle: 0, tilt: -15,
    cyl: [['1', 0, 0, 0], ['2', 0, 1, 180]],
    bore: 83, stroke: 60, rod: 120, cr: 11.5, idle: 1200, redline: 10500, limiter: 11000, inertia: 0.045,
    cam: 'sport', ...BIKE,
    exhaust: ex({ primaryLen: 0.65, primaryDia: 38, cat: false, muffler: 'straight', pipeDia: 50, midLen: 0.5, tailLen: 0.3 }),
    induction: ind({}), tune: tune({}),
    headline: ['Opposite pistons.', '180-540.'],
    sub: 'Pins opposite each other: better balance, lumpy timing.',
    learn: 'With the pins 180° apart, one piston rises while the other falls, cancelling the primary forces. The cost is uneven firing: 180°, then a 540° gap. That gives a busy, slightly limping beat.'
  },
  {
    id: 'twin-270', group: 'small', name: 'Parallel twin · 270°', tag: 'TWIN / CROSS-PLANE', example: 'CP2 / modern adventure twin',
    layout: 'inline', vAngle: 0, tilt: -15,
    cyl: [['1', 0, 0, 0], ['2', 0, 1, 270]],
    bore: 80, stroke: 68.6, rod: 120, cr: 11.5, idle: 1200, redline: 9500, limiter: 10000, inertia: 0.05,
    cam: 'sport', ...BIKE,
    exhaust: ex({ primaryLen: 0.65, primaryDia: 38, cat: false, muffler: 'straight', pipeDia: 50, midLen: 0.5, tailLen: 0.3 }),
    induction: ind({}), tune: tune({}),
    headline: ['Crossplane twin.', '270-450.'],
    sub: 'Pins 90° apart: the V-twin rhythm without the V.',
    learn: 'Setting the pins 90° apart gives 270°/450° firing, the same spacing as a 90° V-twin. That rumbly, offbeat cadence is why so many modern parallel twins switched to it.'
  },
  {
    id: 'vtwin-45', group: 'small', name: 'V-twin 45° · 1.9', tag: 'V-TWIN / 45°', example: 'American cruiser',
    layout: 'v', vAngle: 45,
    cyl: [['F', 0, 0, 0], ['R', 1, 0.0, 405]],
    bore: 102, stroke: 114, rod: 190, cr: 10.5, idle: 900, redline: 5500, limiter: 5800, inertia: 0.2,
    cam: 'sport', ...BIKE,
    exhaust: ex({ group: 'bank', merge: 'dual', primaryLen: 0.85, primaryDia: 45, cat: false, muffler: 'straight', pipeDia: 50, midLen: 0.6, tailLen: 0.4 }),
    induction: ind({}), tune: tune({ pops: 0.4 }), sound: { mech: 1.3 },
    headline: ['One shared pin.', '315-405.'],
    sub: 'Both rods on one crankpin, 45° apart: the uneven potato-potato.',
    learn: 'Both connecting rods share a single crankpin, and the cylinders are only 45° apart. One cylinder fires, the other follows 405° later, then a 315° gap. Add a heavy flywheel and a low idle and you hear each beat as its own lumpy event. Primary balance is poor, so it shakes too.'
  },
  {
    id: 'vtwin-90', group: 'small', name: 'V-twin 90° · 1.2', tag: 'V-TWIN / 90° (L)', example: 'Italian L-twin',
    layout: 'v', vAngle: 90,
    cyl: [['H', 0, 0, 0], ['V', 1, 0.0, 450]],
    bore: 106, stroke: 67.9, rod: 124, cr: 12.7, idle: 1250, redline: 10500, limiter: 11000, inertia: 0.06,
    cam: 'race', ...BIKE,
    exhaust: ex({ group: 'all', primaryLen: 0.7, primaryDia: 45, cat: false, muffler: 'straight', pipeDia: 54, midLen: 0.4, tailLen: 0.3 }),
    induction: ind({ intake: 'itb' }), tune: tune({}),
    headline: ['90° V-twin.', '270-450.'],
    sub: 'Perfect primary balance and a thundering offbeat.',
    learn: 'At 90° the primary forces of the two pistons cancel, so it runs smoothly for a twin. Firing is 270° then 450°, and with a lumpy race cam the idle hunts and stumbles. The famous dry-clutch rattle is not modelled here, only the engine.'
  },
  {
    id: 'boxer-twin', group: 'small', name: 'Boxer twin · 1.25', tag: 'BOXER TWIN', example: 'Touring flat-twin',
    layout: 'boxer', vAngle: 180,
    cyl: [['L', 1, 0, 360], ['R', 0, 0.4, 0]],
    bore: 102.5, stroke: 76, rod: 125, cr: 12.5, idle: 1000, redline: 8500, limiter: 9000, inertia: 0.08,
    cam: 'stock', ...BIKE,
    exhaust: ex({ primaryLen: 0.75, primaryDia: 42, muffler: 'stock', pipeDia: 50, midLen: 0.5, tailLen: 0.3 }),
    induction: ind({}), tune: tune({}),
    headline: ['Boxer twin.', 'Even 360°.'],
    sub: 'Opposed pistons punch outward together and fire on alternate turns.',
    learn: 'The two pistons move in opposite directions on pins 180° apart, so their primary forces cancel. Firing is evenly spaced at 360°, but the cylinders are offset along the crank, which leaves a small rocking couple. That is why the bike twitches sideways when you blip it.'
  },
  {
    id: 'i3-turbo', group: 'small', name: 'Inline-3 · 1.6 turbo', tag: 'I3 / 240° EVEN', example: 'Rally-homologation triple',
    layout: 'inline', vAngle: 0,
    cyl: [['1', 0, 0, 0], ['2', 0, 1, 240], ['3', 0, 2, 480]],
    bore: 87.5, stroke: 89.7, rod: 145, cr: 10.5, idle: 850, redline: 6900, limiter: 7100, inertia: 0.1,
    cam: 'sport', ...CAR,
    exhaust: ex({ header: 'nto1', primaryLen: 0.3, primaryDia: 40, muffler: 'straight', pipeDia: 70, midLen: 1.8 }),
    induction: ind({ type: 'turbo', boost: 1.6, lag: 0.8, bov: 'vent' }), tune: tune({ pops: 0.5 }),
    headline: ['Three cylinders.', 'Every 240°.'],
    sub: 'Odd count, even spacing. Order 1.5 leads, which gives the warble.',
    learn: 'A triple fires every 240°, so its main note sits at 1.5 times crank speed. Half-orders sound off-beat to the ear, which is where the gravelly triple warble comes from. Primary and secondary forces cancel, but the outer cylinders rock the crank end to end. Try anti-lag under Tune for the rally soundtrack.'
  },
  {
    id: 'i3-tplane', group: 'small', name: 'Inline-3 · T-plane', tag: 'I3 / T-PLANE', example: 'Adventure triple, 180-270-270',
    layout: 'inline', vAngle: 0, tilt: -20,
    cyl: [['1', 0, 0, 0], ['2', 0, 1, 180], ['3', 0, 2, 450]],
    bore: 78, stroke: 61.9, rod: 110, cr: 11.3, idle: 1100, redline: 9500, limiter: 10000, inertia: 0.05,
    cam: 'sport', ...BIKE,
    exhaust: ex({ primaryLen: 0.6, primaryDia: 38, cat: true, muffler: 'straight', pipeDia: 50, midLen: 0.5, tailLen: 0.3 }),
    induction: ind({}), tune: tune({}),
    headline: ['T-plane triple.', '180-270-270.'],
    sub: 'Pins at 0°, 180° and 270° give a twin-like, uneven pulse.',
    learn: 'Rather than three pins 120° apart, the T-plane crank sets them at 0°, 180° and 270°. The firing becomes 180-270-270: lumpy at low revs for traction, still a triple at the top.'
  },

  /* ====================================================== FIVES / SIXES */
  {
    id: 'i5', group: 'mid', name: 'Inline-5 · 2.5 turbo', tag: 'I5 / 144° EVEN', example: 'Five-pot rally icon',
    layout: 'inline', vAngle: 0,
    cyl: [['1', 0, 0, 0], ['2', 0, 1, 144], ['3', 0, 2, 576], ['4', 0, 3, 288], ['5', 0, 4, 432]],
    bore: 82.5, stroke: 92.8, rod: 144, cr: 10, idle: 800, redline: 7000, limiter: 7200, inertia: 0.14,
    cam: 'sport', ...CAR,
    exhaust: ex({ header: 'nto1', primaryLen: 0.45, primaryDia: 40, muffler: 'straight', pipeDia: 76, midLen: 2.0 }),
    induction: ind({ type: 'turbo', boost: 1.4, lag: 0.8, bov: 'vent' }), tune: tune({}),
    headline: ['Five cylinders.', 'Every 144°.'],
    sub: 'Firing order 1-2-4-5-3. Order 2.5: the warble between a four and a six.',
    learn: 'Five cylinders over 720° gives a fire every 144° and a main exhaust order of 2.5. Like the triple, that half-order makes the note warble, and the odd cylinder count means there is no symmetry to cancel it. It is the sound of 1980s rallying.'
  },
  {
    id: 'i6', group: 'mid', name: 'Inline-6 · 3.0 turbo', tag: 'I6 / 120° EVEN', example: '2JZ-style straight six',
    layout: 'inline', vAngle: 0,
    cyl: [['1', 0, 0, 0], ['2', 0, 1, 480], ['3', 0, 2, 240], ['4', 0, 3, 600], ['5', 0, 4, 120], ['6', 0, 5, 360]],
    bore: 86, stroke: 86, rod: 142, cr: 9, idle: 700, redline: 7000, limiter: 7200, inertia: 0.16,
    cam: 'stock', ...CAR,
    exhaust: ex({ header: 'nto1', group: 'half', merge: 'y', primaryLen: 0.5, primaryDia: 40, muffler: 'straight', pipeDia: 76, midLen: 2.0 }),
    induction: ind({ type: 'turbo', boost: 1.2, lag: 1.0, bov: 'vent' }), tune: tune({}),
    headline: ['Inline six.', 'Perfectly balanced.'],
    sub: 'Fires every 120° in the order 1-5-3-6-2-4. Two 3-into-1 collectors.',
    learn: 'An inline-6 is two mirror-image triples, so every primary and secondary force and every rocking couple cancels. Firing every 120° gives a smooth 3rd order, and splitting the exhaust into front and rear 3-into-1 collectors keeps the pulses from treading on each other. The result is the silky, rising straight-six howl.'
  },
  {
    id: 'v6-60', group: 'mid', name: 'V6 60° · 3.5', tag: 'V6 / 60° EVEN', example: 'Even-fire 60° V6',
    layout: 'v', vAngle: 60,
    cyl: [['1', 0, 0, 0], ['3', 0, 1, 240], ['5', 0, 2, 480], ['2', 1, 0.4, 120], ['4', 1, 1.4, 360], ['6', 1, 2.4, 600]],
    bore: 93, stroke: 86, rod: 150, cr: 10.5, idle: 700, redline: 6800, limiter: 7000, inertia: 0.15,
    cam: 'stock', ...CAR,
    exhaust: ex({ group: 'bank', merge: 'y', primaryLen: 0.4, primaryDia: 40, muffler: 'stock', resonator: true, pipeDia: 63, midLen: 2.0 }),
    induction: ind({}), tune: tune({}),
    headline: ['60° V6.', 'Even 120°.'],
    sub: 'Split crankpins give even firing. Each bank fires every 240°.',
    learn: 'With a 60° V each bank is a triple, and split crankpins let the whole engine fire evenly every 120°. Each bank hears pulses every 240°, so a dual exhaust brings out the triple-like 1.5-order growl, while a Y-pipe merge smooths it to the 3rd order.'
  },
  {
    id: 'v6-90odd', group: 'mid', name: 'V6 90° odd-fire', tag: 'V6 / ODD-FIRE', example: 'Shared-pin 90° V6',
    layout: 'v', vAngle: 90,
    cyl: [['1', 0, 0, 0], ['3', 0, 1, 240], ['5', 0, 2, 480], ['2', 1, 0.4, 90], ['4', 1, 1.4, 330], ['6', 1, 2.4, 570]],
    bore: 96.5, stroke: 86, rod: 155, cr: 9, idle: 650, redline: 5500, limiter: 5800, inertia: 0.2,
    cam: 'stock', ...TRUCK,
    exhaust: ex({ group: 'bank', merge: 'y', header: 'log', primaryLen: 0.12, primaryDia: 40, muffler: 'stock', pipeDia: 57, midLen: 2.2 }),
    induction: ind({}), tune: tune({}),
    headline: ['Odd fire.', '90-150-90-150.'],
    sub: 'A V8 block minus two cylinders, with V8-style shared pins.',
    learn: 'Chop two cylinders off a 90° V8 and keep the shared crankpins, and you get firing intervals of 90° and 150°. The note limps with a strong 1.5 order and audible half-orders, and the engine shakes at idle. Later versions moved to split pins to fix it.'
  },
  {
    id: 'boxer6', group: 'mid', name: 'Flat-6 · 4.0 NA', tag: 'FLAT-6 / 120° EVEN', example: 'Rear-engine race flat six',
    layout: 'boxer', vAngle: 180,
    cyl: [['1', 0, 0, 0], ['2', 0, 1.0, 240], ['3', 0, 2.0, 480], ['4', 1, 0.45, 360], ['5', 1, 1.45, 600], ['6', 1, 2.45, 120]],
    bore: 102, stroke: 81.5, rod: 136, cr: 13.3, idle: 850, redline: 9000, limiter: 9200, inertia: 0.11,
    cam: 'sport', ...CAR,
    exhaust: ex({ group: 'bank', merge: 'h', primaryLen: 0.55, primaryDia: 42, muffler: 'straight', pipeDia: 63, midLen: 1.0 }),
    induction: ind({ intake: 'itb' }), tune: tune({}),
    headline: ['Flat six.', 'Every 120°.'],
    sub: 'Firing order 1-6-2-4-3-5. Each bank fires every 240°.',
    learn: 'Two opposed triples. Each bank fires every 240°, an even triple rhythm, and the H-pipe lets the banks talk to each other. Spin it to 9,000 and the 3rd order dominates, giving that hard-edged metallic flat-six wail.'
  },

  /* ========================================================= V8 AND UP */
  {
    id: 'v8-cross', group: 'big', name: 'V8 crossplane · 5.0', tag: 'V8 / CROSS-PLANE', example: 'Mustang GT-style, 1-5-4-8-6-3-7-2',
    layout: 'v', vAngle: 90,
    cyl: [['1', 0, 0, 0], ['2', 0, 1, 630], ['3', 0, 2, 450], ['4', 0, 3, 180],
          ['5', 1, 0.35, 90], ['6', 1, 1.35, 360], ['7', 1, 2.35, 540], ['8', 1, 3.35, 270]],
    bore: 93, stroke: 92.7, rod: 150.7, cr: 12, idle: 650, redline: 7400, limiter: 7500, inertia: 0.22,
    cam: 'sport', ...CAR,
    exhaust: ex({ group: 'bank', merge: 'dual', header: 'nto1', primaryLen: 0.75, primaryDia: 45, muffler: 'chambered', pipeDia: 63, midLen: 2.0 }),
    induction: ind({}), tune: tune({}),
    headline: ['Even overall.', 'Uneven per bank.'],
    sub: 'Pins at 90°. Every bank fires at 90/270/180/180 intervals.',
    learn: 'A crossplane V8 is even-firing as a whole, a fire every 90°. Each bank on its own fires unevenly, though. With a separate exhaust per bank, each pipe hears a lopsided rhythm, and that is the classic muscle-car burble (strong half orders). Switch the merge to an X-pipe and the banks blend, smoothing the burble towards a rasp.'
  },
  {
    id: 'v8-flat', group: 'big', name: 'V8 flat-plane · 5.2', tag: 'V8 / FLAT-PLANE', example: 'GT350-style, 1-5-4-8-3-7-2-6',
    layout: 'v', vAngle: 90,
    cyl: [['1', 0, 0, 0], ['2', 0, 1, 540], ['3', 0, 2, 360], ['4', 0, 3, 180],
          ['5', 1, 0.35, 90], ['6', 1, 1.35, 630], ['7', 1, 2.35, 450], ['8', 1, 3.35, 270]],
    bore: 94, stroke: 93, rod: 150.7, cr: 12, idle: 800, redline: 8250, limiter: 8250, inertia: 0.16,
    cam: 'sport', ...CAR,
    exhaust: ex({ group: 'bank', merge: 'dual', header: 'nto1', primaryLen: 0.75, primaryDia: 45, muffler: 'straight', pipeDia: 63, midLen: 2.0 }),
    induction: ind({}), tune: tune({}),
    headline: ['Each bank:', 'every 180°.'],
    sub: 'Flat crank. Each bank behaves like its own inline-4.',
    learn: 'With every crankpin in one plane, each bank fires every 180°, like two inline-4s sharing a crankcase. Each bank’s exhaust gets perfectly even pulses, so the burble disappears and the note goes high and hard. The trade-off is the inline-4’s unbalanced 2nd-order shake, doubled.'
  },
  {
    id: 'v10', group: 'big', name: 'V10 72° · 4.8', tag: 'V10 / 72° EVEN', example: 'Supercar V10',
    layout: 'v', vAngle: 72,
    cyl: [['1', 0, 0, 0], ['2', 0, 1, 288], ['3', 0, 2, 432], ['4', 0, 3, 576], ['5', 0, 4, 144],
          ['6', 1, 0.35, 72], ['7', 1, 1.35, 360], ['8', 1, 2.35, 504], ['9', 1, 3.35, 648], ['10', 1, 4.35, 216]],
    bore: 88, stroke: 79, rod: 140, cr: 12, idle: 900, redline: 9000, limiter: 9500, inertia: 0.12,
    cam: 'sport', ...CAR,
    exhaust: ex({ group: 'bank', merge: 'x', primaryLen: 0.6, primaryDia: 42, muffler: 'straight', pipeDia: 63, midLen: 1.4 }),
    induction: ind({}), tune: tune({}),
    headline: ['Ten cylinders.', 'Every 72°.'],
    sub: 'Each bank is an inline-5 firing every 144°.',
    learn: 'A 72° V10 is two inline-5s on a shared crank. Overall it fires every 72° (order 5), and each bank carries the 2.5-order five-cylinder warble. The X-pipe merges them into a shrieking, F1-flavoured howl.'
  },
  {
    id: 'v12', group: 'big', name: 'V12 60° · 6.5', tag: 'V12 / 60° EVEN', example: 'Front-engine GT V12',
    layout: 'v', vAngle: 60,
    cyl: [['1', 0, 0, 0], ['2', 0, 1, 480], ['3', 0, 2, 240], ['4', 0, 3, 600], ['5', 0, 4, 120], ['6', 0, 5, 360],
          ['7', 1, 0.35, 60], ['8', 1, 1.35, 540], ['9', 1, 2.35, 300], ['10', 1, 3.35, 660], ['11', 1, 4.35, 180], ['12', 1, 5.35, 420]],
    bore: 94, stroke: 78, rod: 138, cr: 13.5, idle: 950, redline: 8700, limiter: 9000, inertia: 0.13,
    cam: 'sport', ...CAR,
    exhaust: ex({ group: 'bank', merge: 'x', primaryLen: 0.6, primaryDia: 42, muffler: 'straight', pipeDia: 63, midLen: 1.4 }),
    induction: ind({}), tune: tune({}),
    headline: ['Twelve.', 'Every 60°.'],
    sub: 'Two straight-sixes. A fire every 60°, perfectly balanced.',
    learn: 'Two inline-6s on one crank. Twelve fires per cycle means the pulses overlap into an almost continuous stream, so the 6th order dominates. That is the turbine-smooth, operatic V12 note.'
  },
  {
    id: 'v4-vfr', group: 'four', name: 'V4 90° · 0.8', tag: 'V4 / 180° CRANK', example: 'Sport-touring V4, 180-270-180-90',
    layout: 'v', vAngle: 90,
    cyl: [['1', 0, 0, 630], ['3', 0, 1, 450], ['2', 1, 0.0, 0], ['4', 1, 1, 180]],
    bore: 72, stroke: 48, rod: 105, cr: 11.6, idle: 1200, redline: 11500, limiter: 12000, inertia: 0.04,
    cam: 'sport', ...BIKE,
    exhaust: ex({ primaryLen: 0.6, primaryDia: 36, muffler: 'straight', pipeDia: 50, midLen: 0.6, tailLen: 0.3 }),
    induction: ind({}), tune: tune({}),
    headline: ['90° V4.', '180-270-180-90.'],
    sub: 'Two shared pins 180° apart. Firing order 1-2-4-3.',
    learn: 'A 90° V4 with a 180° crank fires at 180-270-180-90. It is a four, but the uneven intervals give it a gruff, V8-like burble at low revs and a distinctive howl up top.'
  },
  {
    id: 'v4-twinpulse', group: 'four', name: 'V4 · twin pulse 1.1', tag: 'V4 / TWIN PULSE', example: 'Desmo-style V4, 90-200-90-340',
    layout: 'v', vAngle: 90, tilt: -42,
    cyl: [['1', 0, 0, 0], ['2', 1, 0, 90], ['3', 0, 1, 290], ['4', 1, 1, 380]],
    bore: 81, stroke: 53.5, rod: 110, cr: 14, idle: 1300, redline: 13000, limiter: 13500, inertia: 0.035,
    cam: 'race', ...BIKE,
    exhaust: ex({ primaryLen: 0.55, primaryDia: 38, muffler: 'straight', pipeDia: 54, midLen: 0.5, tailLen: 0.3 }),
    induction: ind({ intake: 'itb' }), tune: tune({ pops: 0.3 }),
    headline: ['Twin pulse.', '90-200-90-340.'],
    sub: 'Pins 70° apart: two pairs of close fires, then a long gap.',
    learn: 'Each pair of cylinders fires 90° apart, the pairs are 290° apart, and there is a 340° gap to finish. To the ear and to the rear tyre it behaves like a big twin firing two quick double-hits. Pure MotoGP soundtrack.'
  }
];

export const PRESET_ORDER = ENGINES.map(e => e.id);
export function engineById(id) { return ENGINES.find(e => e.id === id) || ENGINES[0]; }
