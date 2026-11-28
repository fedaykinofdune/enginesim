/*
 * Procedural 3D engine model (three.js). Everything is generated from the
 * derived geometry: crank-pin angles, bank angles, positions along the crank.
 * Units: 1 = 100 mm. X runs along the crank (front -X, flywheel +X), Y up.
 */
import * as THREE from '../../vendor/three.module.min.js';
import { OrbitControls } from '../../vendor/OrbitControls.js';
import { RoomEnvironment } from '../../vendor/RoomEnvironment.js';
import { shakeAt } from '../balance.js';

const RAD = Math.PI / 180;
const STROKE_COLORS = { in: 0x6cc4e4, sq: 0xa98cf0, fire: 0xffb347, out: 0xe8705f };

function glowTexture() {
  const c = document.createElement('canvas'); c.width = c.height = 64;
  const g = c.getContext('2d');
  const grd = g.createRadialGradient(32, 32, 0, 32, 32, 32);
  grd.addColorStop(0, 'rgba(255,255,255,1)'); grd.addColorStop(0.25, 'rgba(255,220,160,0.8)');
  grd.addColorStop(0.6, 'rgba(255,140,60,0.25)'); grd.addColorStop(1, 'rgba(255,100,40,0)');
  g.fillStyle = grd; g.fillRect(0, 0, 64, 64);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; return t;
}

function floorTexture() {
  const c = document.createElement('canvas'); c.width = c.height = 1024;
  const g = c.getContext('2d');
  g.clearRect(0, 0, 1024, 1024);
  g.strokeStyle = 'rgba(150,220,210,0.10)'; g.lineWidth = 2;
  for (let i = 0; i <= 1024; i += 64) { g.beginPath(); g.moveTo(i, 0); g.lineTo(i, 1024); g.stroke(); g.beginPath(); g.moveTo(0, i); g.lineTo(1024, i); g.stroke(); }
  g.fillStyle = 'rgba(150,220,210,0.16)';
  g.font = '600 22px "JetBrains Mono", monospace'; g.textAlign = 'center'; g.textBaseline = 'middle';
  const marks = ['0°', '90°', '180°', '270°', '360°', '450°', '540°', '630°'];
  for (let y = 32, r = 0; y < 1024; y += 128, r++) for (let x = 32, k = r; x < 1024; x += 128, k++) g.fillText(marks[k % 8], x, y);
  const t = new THREE.CanvasTexture(c); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.repeat.set(4, 4);
  t.anisotropy = 4; t.colorSpace = THREE.SRGBColorSpace; return t;
}

export class Engine3D {
  constructor(container, labelLayer) {
    this.container = container; this.labelLayer = labelLayer;
    const r = this.renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true, powerPreference: 'high-performance' });
    r.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    r.toneMapping = THREE.ACESFilmicToneMapping; r.toneMappingExposure = 1.05;
    container.appendChild(r.domElement);
    this.scene = new THREE.Scene();
    this.camera = new THREE.PerspectiveCamera(34, 1, 0.05, 100);
    const pm = new THREE.PMREMGenerator(r);
    this.scene.environment = pm.fromScene(new RoomEnvironment(), 0.04).texture;
    this.scene.add(new THREE.HemisphereLight(0xbfe8e0, 0x0b1a1e, 0.6));
    const key = new THREE.DirectionalLight(0xffffff, 1.6); key.position.set(3, 6, 4); this.scene.add(key);
    const rim = new THREE.DirectionalLight(0x7fd6c8, 0.9); rim.position.set(-5, 2, -4); this.scene.add(rim);
    // floor
    const floor = new THREE.Mesh(new THREE.PlaneGeometry(40, 40), new THREE.MeshBasicMaterial({ map: floorTexture(), transparent: true, depthWrite: false }));
    floor.rotation.x = -Math.PI / 2; floor.position.y = -0.01;
    this.floor = floor; this.scene.add(floor);
    this.controls = new OrbitControls(this.camera, r.domElement);
    this.controls.enableDamping = true; this.controls.dampingFactor = 0.08;
    this.controls.autoRotate = true; this.controls.autoRotateSpeed = 0.35;
    this.controls.enablePan = false;
    this.controls.minDistance = 1.2; this.controls.maxDistance = 22;
    this.controls.maxPolarAngle = Math.PI * 0.49;
    this.glowTex = glowTexture();
    this.view = 'full';
    this.root = null;
    this.labels = [];
    this.flameLevel = 0;
    this.resize();
    window.addEventListener('resize', () => this.resize());
  }

  resize() {
    const w = this.container.clientWidth || 1, h = this.container.clientHeight || 1;
    const changed = Math.abs(w / h - (this.camera.aspect || 0)) > 0.05;
    this.renderer.setSize(w, h, false);
    this.camera.aspect = w / h; this.camera.updateProjectionMatrix();
    this.w = w; this.h = h;
    if (changed && this.root) this._frame(true);
  }

  /* ------------------------------------------------------------------ build */
  build(engine, spec, derived) {
    if (this.root) { this.scene.remove(this.root); this._dispose(this.root); }
    this.labels.forEach(l => l.el.remove()); this.labels = [];
    this.engine = engine; this.spec = spec; this.derived = derived;
    const twoT = spec.strokes === 2;
    const b = spec.bore / 100, s = spec.stroke / 100, r = s / 2, l = spec.rod / 100;
    const pitch = b * 1.16 + 0.12;
    const n = spec.cyl.length;
    const poss = spec.cyl.map(c => c.pos);
    const pMin = Math.min(...poss), pMax = Math.max(...poss);
    const xOf = (p) => (p - (pMin + pMax) / 2) * pitch;
    const half = ((pMax - pMin) / 2) * pitch;
    const jr = 0.2 * Math.sqrt(b / 0.86) * 0.9, pinR = jr * 0.85;
    const ph = 0.55 * b, pr = b / 2 * 0.96;
    const deckTop = l + r + ph * 0.55 + 0.02;
    const headH = twoT ? 0.32 * b : 0.62 * b;
    const geo = { b, s, r, l, pitch, xOf, half, jr, pinR, ph, pr, deckTop, headH };
    this.geo = geo;

    const M = {
      steel: new THREE.MeshStandardMaterial({ color: 0xc8d2d4, metalness: 0.85, roughness: 0.28 }),
      dark: new THREE.MeshStandardMaterial({ color: 0x161d20, metalness: 0.5, roughness: 0.45 }),
      piston: new THREE.MeshStandardMaterial({ color: 0xe0e6e7, metalness: 0.7, roughness: 0.32 }),
      rod: new THREE.MeshStandardMaterial({ color: 0x9fb0b3, metalness: 0.8, roughness: 0.3 }),
      glass: new THREE.MeshStandardMaterial({ color: 0xa8e6dc, metalness: 0.1, roughness: 0.1, transparent: true, opacity: 0.1, depthWrite: false, side: THREE.DoubleSide }),
      head: new THREE.MeshStandardMaterial({ color: 0x3d8f86, metalness: 0.2, roughness: 0.5, transparent: true, opacity: 0.22, depthWrite: false }),
      frame: new THREE.MeshStandardMaterial({ color: 0x2f7d74, metalness: 0.4, roughness: 0.45 }),
      base: new THREE.MeshStandardMaterial({ color: 0x1f5a55, metalness: 0.2, roughness: 0.7 }),
      pipe: new THREE.MeshStandardMaterial({ color: 0xb9c5c8, metalness: 0.9, roughness: 0.25, emissive: 0x000000 }),
      gold: new THREE.MeshStandardMaterial({ color: 0xb48a55, metalness: 0.85, roughness: 0.3 }),
      spring: new THREE.MeshStandardMaterial({ color: 0x8fd6c8, metalness: 0.6, roughness: 0.35 })
    };
    this.M = M;
    const root = new THREE.Group(); this.root = root;
    const engineG = new THREE.Group(); root.add(engineG); this.engineG = engineG;
    const tilt = (engine.tilt || 0) * RAD;
    const engInner = new THREE.Group(); engineG.add(engInner); engInner.rotation.x = tilt; this.engInner = engInner;

    // ---------------------------------------------------------- crankshaft
    const crank = new THREE.Group(); engInner.add(crank); this.crank = crank;
    this.crankParts = [];
    const cyl = derived.cyl.slice().sort((a, b2) => a.pos - b2.pos);
    const groups = [];
    cyl.forEach(c => {
      const g = groups[groups.length - 1];
      if (g && Math.abs(c.pos - g.pos1) < 0.6 && Math.abs(((c.throw - g.throw + 540) % 360) - 180) < 1) { g.pos1 = c.pos; g.cyl.push(c); }
      else groups.push({ pos0: c.pos, pos1: c.pos, throw: c.throw, cyl: [c] });
    });
    // merge consecutive groups that share a throw position (split pins) into "throw sets" for main journals
    const webT = 0.06 + 0.02 * b, rodW = 0.08 + 0.06 * b;
    let lastX = xOf(pMin) - pitch * 0.5;
    const journals = [];
    groups.forEach((g, gi) => {
      const x0 = xOf(g.pos0) - rodW * 0.75, x1 = xOf(g.pos1) + rodW * 0.75;
      const ang = g.throw * RAD;
      // pin
      const pin = new THREE.Mesh(new THREE.CylinderGeometry(pinR, pinR, x1 - x0, 20), M.steel);
      pin.rotation.z = Math.PI / 2;
      const pinHolder = new THREE.Group(); pinHolder.rotation.x = ang; crank.add(pinHolder);
      pin.position.set((x0 + x1) / 2, r, 0); pinHolder.add(pin);
      g.pinMesh = pin; g.x0 = x0; g.x1 = x1;
      // webs + counterweights
      const prevShare = gi > 0 && Math.abs(xOf(groups[gi - 1].pos1) - xOf(g.pos0)) < pitch * 0.55;
      [x0 - webT / 2, x1 + webT / 2].forEach((wx, k) => {
        if (k === 0 && prevShare) {
          // split-pin web between two pins: a plate joining both throws
          const pg = groups[gi - 1];
          const a0 = pg.throw * RAD, a1 = ang;
          const mid = new THREE.Group(); crank.add(mid);
          const p0 = new THREE.Vector2(Math.cos(a0) * r, Math.sin(a0) * r), p1 = new THREE.Vector2(Math.cos(a1) * r, Math.sin(a1) * r);
          const len = p0.distanceTo(p1) + pinR * 2.2;
          const web = new THREE.Mesh(new THREE.BoxGeometry(webT * 1.2, pinR * 2.4, len), M.frame);
          web.position.set(wx, (p0.x + p1.x) / 2, (p0.y + p1.y) / 2);
          web.rotation.x = Math.atan2(p1.y - p0.y, p1.x - p0.x) - Math.PI / 2;
          mid.add(web);
          return;
        }
        const wg = new THREE.Group(); wg.rotation.x = ang; crank.add(wg);
        const web = new THREE.Mesh(new THREE.BoxGeometry(webT, r + jr * 1.6, jr * 2.3), M.frame);
        web.position.set(wx, (r - jr * 0.2) / 2 + jr * 0.1, 0); wg.add(web);
        const cw = new THREE.Mesh(new THREE.CylinderGeometry(r * 1.15 + jr * 0.4, r * 1.15 + jr * 0.4, webT, 28, 1, false, 0, Math.PI), M.dark);
        cw.rotation.z = Math.PI / 2; cw.rotation.x = Math.PI / 2; cw.position.set(wx, 0, 0);
        const cwG = new THREE.Group(); cwG.add(cw); cwG.rotation.x = Math.PI; wg.add(cwG);
      });
      // main journal before this throw
      const nextX = x0 - webT;
      if (!prevShare) journals.push([lastX, nextX]);
      lastX = x1 + webT;
    });
    journals.push([lastX, xOf(pMax) + pitch * 0.55]);
    journals.forEach(([a, c]) => {
      if (c - a < 0.01) return;
      const j = new THREE.Mesh(new THREE.CylinderGeometry(jr, jr, c - a, 24), M.steel);
      j.rotation.z = Math.PI / 2; j.position.x = (a + c) / 2; crank.add(j);
    });
    const xFront = xOf(pMin) - pitch * 0.55, xRear = xOf(pMax) + pitch * 0.55;
    this.xFront = xFront; this.xRear = xRear;
    // snout + pulley, flywheel
    const snout = new THREE.Mesh(new THREE.CylinderGeometry(jr * 0.8, jr * 0.8, 0.35, 20), M.steel);
    snout.rotation.z = Math.PI / 2; snout.position.x = xFront - 0.17; crank.add(snout);
    const sprR = 0.12 + 0.08 * b;
    const crankSpr = new THREE.Mesh(new THREE.CylinderGeometry(sprR, sprR, 0.05, 28), M.dark);
    crankSpr.rotation.z = Math.PI / 2; crankSpr.position.x = xFront - 0.12; crank.add(crankSpr);
    const pul = new THREE.Mesh(new THREE.CylinderGeometry(0.3 * b + 0.14, 0.3 * b + 0.14, 0.07, 32), M.dark);
    pul.rotation.z = Math.PI / 2; pul.position.x = xFront - 0.3; crank.add(pul);
    const fwR = Math.max(0.5, b * 0.66 + r * 0.55);
    const fw = new THREE.Mesh(new THREE.CylinderGeometry(fwR, fwR, 0.12, 48), M.steel);
    fw.rotation.z = Math.PI / 2; fw.position.x = xRear + 0.1; crank.add(fw);
    const ring = new THREE.Mesh(new THREE.TorusGeometry(fwR, 0.035, 8, 64), M.frame);
    ring.rotation.y = Math.PI / 2; ring.position.x = xRear + 0.1; crank.add(ring);
    const face = new THREE.Mesh(new THREE.CylinderGeometry(fwR * 0.55, fwR * 0.55, 0.125, 36), M.frame);
    face.rotation.z = Math.PI / 2; face.position.x = xRear + 0.1; crank.add(face);
    for (let k = 0; k < 8; k++) {
      const bolt = new THREE.Mesh(new THREE.CylinderGeometry(0.03, 0.03, 0.14, 10), new THREE.MeshStandardMaterial({ color: 0xffc86b, emissive: 0x553300, metalness: 0.6, roughness: 0.3 }));
      bolt.rotation.z = Math.PI / 2;
      const a = k / 8 * Math.PI * 2;
      bolt.position.set(xRear + 0.11, Math.cos(a) * fwR * 0.38, Math.sin(a) * fwR * 0.38); crank.add(bolt);
    }
    this.flywheelX = xRear + 0.1; this.fwR = fwR;
    this.crankGroups = groups;
    this.journalX = journals.length ? (journals[Math.min(1, journals.length - 1)][0] + journals[Math.min(1, journals.length - 1)][1]) / 2 : 0;

    // ---------------------------------------------------------- cylinders
    this.cyls = [];
    const banks = [...new Set(derived.cyl.map(c => c.bank))].sort();
    derived.cyl.forEach((c) => {
      const frame = new THREE.Group(); frame.position.x = xOf(c.pos); frame.rotation.x = c.axis * RAD; engInner.add(frame);
      const piston = new THREE.Group(); frame.add(piston);
      const pBody = new THREE.Mesh(new THREE.CylinderGeometry(pr, pr, ph, 28), M.piston); pBody.position.y = ph * 0.2; piston.add(pBody);
      for (let k = 0; k < 2; k++) {
        const ringM = new THREE.Mesh(new THREE.CylinderGeometry(pr * 1.005, pr * 1.005, 0.012, 28), M.dark);
        ringM.position.y = ph * (0.55 - k * 0.09); piston.add(ringM);
      }
      const rod = new THREE.Mesh(new THREE.BoxGeometry(0.06 + 0.04 * b, 1, 0.05 + 0.03 * b), M.rod); frame.add(rod);
      const bigEnd = new THREE.Mesh(new THREE.CylinderGeometry(pinR * 1.35, pinR * 1.35, rodW, 18), M.rod); bigEnd.rotation.z = Math.PI / 2; frame.add(bigEnd);
      const boreLen = s + ph * 1.2 + 0.05;
      const bore = new THREE.Mesh(new THREE.CylinderGeometry(b / 2, b / 2, boreLen, 32, 1, true), M.glass);
      bore.position.y = deckTop - boreLen / 2; frame.add(bore);
      // chamber glow
      const glowMat = new THREE.SpriteMaterial({ map: this.glowTex, color: 0xffb347, transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false });
      const glow = new THREE.Sprite(glowMat); glow.scale.set(b * 1.6, b * 1.6, 1); glow.position.y = deckTop - 0.02; frame.add(glow);
      const ringMat = new THREE.MeshBasicMaterial({ color: 0x6cc4e4, transparent: true, opacity: 0.35, depthWrite: false, side: THREE.DoubleSide });
      const stateRing = new THREE.Mesh(new THREE.TorusGeometry(b / 2 + 0.01, 0.012, 6, 40), ringMat);
      stateRing.rotation.x = Math.PI / 2; stateRing.position.y = deckTop; frame.add(stateRing);
      // valves (4-stroke)
      const valves = [];
      if (!twoT) {
        [-1, 1].forEach(side => {
          const vg = new THREE.Group(); vg.position.set(0, deckTop + 0.02, side * b * 0.2); frame.add(vg);
          const head = new THREE.Mesh(new THREE.CylinderGeometry(b * 0.15, b * 0.11, 0.025, 16), M.steel); vg.add(head);
          const stem = new THREE.Mesh(new THREE.CylinderGeometry(0.012, 0.012, headH * 0.7, 6), M.steel); stem.position.y = headH * 0.35; vg.add(stem);
          const spr = new THREE.Mesh(new THREE.CylinderGeometry(0.04, 0.04, headH * 0.28, 8, 1, true), M.spring); spr.position.y = headH * 0.45; vg.add(spr);
          valves.push({ g: vg, side, y0: deckTop + 0.02 });
        });
      }
      this.cyls.push({ c, frame, piston, rod, bigEnd, glow, stateRing, ringMat, valves, rodW, exSide: engine.layout !== 'inline' && c.bank ? 1 : -1 });
    });

    // ---------------------------------------------------------- heads, cams, chain
    this.cams = [];
    this.chainPaths = [];
    banks.forEach((bk) => {
      const bc = derived.cyl.filter(c => c.bank === bk);
      const xs = bc.map(c => xOf(c.pos));
      const x0 = Math.min(...xs) - pitch * 0.5, x1 = Math.max(...xs) + pitch * 0.5;
      const axis = bc[0].axis;
      const bf = new THREE.Group(); bf.rotation.x = axis * RAD; engInner.add(bf);
      const head = new THREE.Mesh(new THREE.BoxGeometry(x1 - x0, headH, b * 1.25), M.head);
      head.position.set((x0 + x1) / 2, deckTop + headH / 2, 0); bf.add(head);
      const edges = new THREE.LineSegments(new THREE.EdgesGeometry(head.geometry), new THREE.LineBasicMaterial({ color: 0x7fd6c8, transparent: true, opacity: 0.35 }));
      edges.position.copy(head.position); bf.add(edges);
      this._label(`BANK ${bk + 1} / ${bc.slice().sort((a, c2) => a.pos - c2.pos).map(c => c.label).join('-')}`, bf, new THREE.Vector3(x0, deckTop + headH, 0), 'bank');
      if (twoT) return;
      const camY = deckTop + headH * 0.92, camR = 0.035 + 0.02 * b;
      [-1, 1].forEach(side => {   // -1 intake side, +1 exhaust side (local z)
        const camG = new THREE.Group(); camG.position.set(0, camY, side * b * 0.2); bf.add(camG);
        const shaft = new THREE.Mesh(new THREE.CylinderGeometry(camR, camR, x1 - x0 + 0.35, 12), M.steel);
        shaft.rotation.z = Math.PI / 2; shaft.position.x = (x0 + x1) / 2 - 0.17; camG.add(shaft);
        const spr = new THREE.Mesh(new THREE.CylinderGeometry(sprR * 1.9, sprR * 1.9, 0.05, 28), M.dark);
        spr.rotation.z = Math.PI / 2; spr.position.x = xFront - 0.12; camG.add(spr);
        const exSide = engine.layout !== 'inline' && bk ? 1 : -1;
        const isEx = side === exSide;
        const mid = isEx ? (180 - spec.cam.evo + 360 + spec.cam.evc) / 2 : (360 - spec.cam.ivo + 540 + spec.cam.ivc) / 2;
        bc.forEach(c => {
          const lobe = new THREE.Group(); lobe.position.x = xOf(c.pos) + (isEx ? 0.06 : -0.06);
          const base = new THREE.Mesh(new THREE.CylinderGeometry(camR * 2.1, camR * 2.1, 0.05, 20), M.dark); base.rotation.z = Math.PI / 2; lobe.add(base);
          const nose = new THREE.Mesh(new THREE.CylinderGeometry(camR * 1.2, camR * 1.2, 0.05, 16), M.dark); nose.rotation.z = Math.PI / 2; nose.position.y = camR * 1.5; lobe.add(nose);
          // lobe nose points down (-Y local) when that cylinder's valve is at max lift
          lobe.rotation.x = (180 - (c.fire + mid) / 2) * RAD;
          camG.add(lobe);
        });
        this.cams.push(camG);
        // chain path in bank frame -> world points around crank & cam sprockets
        this.chainPaths.push({ bf, camLocal: new THREE.Vector3(xFront - 0.12, camY, side * b * 0.2), rCam: sprR * 1.9 });
      });
    });
    this._buildChain(sprR);

    // ---------------------------------------------------------- block / stand
    const allY = []; derived.cyl.forEach(c => { allY.push(Math.cos(c.axis * RAD) * (deckTop + headH)); });
    const lowY = Math.min(-r - jr * 2.2, ...derived.cyl.map(c => Math.cos(c.axis * RAD) * deckTop));
    const width = Math.max(b * 1.4, ...derived.cyl.map(c => Math.abs(Math.sin(c.axis * RAD)) * (deckTop + headH) * 2 + b));
    const caseM = new THREE.Mesh(new THREE.BoxGeometry(xRear - xFront, r * 2 + jr * 2.6, Math.min(width, b * 1.8)), M.head);
    caseM.position.set((xFront + xRear) / 2, -jr * 0.4, 0); engInner.add(caseM); this.crankcase = caseM;
    const baseY = lowY - 0.55;
    const stand = new THREE.Mesh(new THREE.BoxGeometry(xRear - xFront + 1.2, 0.12, Math.max(width, 1.4) + 0.6), M.base);
    stand.position.set((xFront + xRear) / 2, baseY, 0); engineG.add(stand);
    [-1, 1].forEach(sx => [-1, 1].forEach(sz => {
      const post = new THREE.Mesh(new THREE.CylinderGeometry(0.04, 0.05, -baseY - r * 0.5, 8), M.frame);
      post.position.set((xFront + xRear) / 2 + sx * (xRear - xFront) * 0.35, baseY / 2 - r * 0.25, sz * b * 0.55); engineG.add(post);
    }));
    const lip = new THREE.LineSegments(new THREE.EdgesGeometry(stand.geometry), new THREE.LineBasicMaterial({ color: 0x8fd6c8, transparent: true, opacity: 0.5 }));
    lip.position.copy(stand.position); engineG.add(lip);
    this.stand = stand; this.baseY = baseY;

    // ---------------------------------------------------------- exhaust
    this._buildExhaust(spec, derived, engine);

    // place on floor
    root.position.y = -baseY + 0.06;
    this.floor.position.y = 0;
    this.scene.add(root);
    this.center = new THREE.Vector3((xFront + xRear) / 2 + 0.45, -baseY * 0.5, 0);
    this.span = Math.max(xRear - xFront + 2.5, width + 1.5, 3.2);
    this.setView(this.view, true);
  }

  _buildChain(sprR) {
    // a loop of instanced links around the crank sprocket and every cam sprocket (front of engine)
    const pts = [];
    const crankPt = new THREE.Vector3(this.xFront - 0.12, 0, 0);
    const camPts = this.chainPaths.map(p => p.camLocal.clone().applyMatrix4(new THREE.Matrix4().makeRotationX(p.bf.rotation.x)));
    if (!camPts.length) { this.chain = null; return; }
    // order cam points by angle around crank
    const ring = [{ p: crankPt, r: sprR }].concat(camPts.map((p, i) => ({ p, r: this.chainPaths[i].rCam })));
    ring.sort((a, b) => Math.atan2(a.p.z, a.p.y) - Math.atan2(b.p.z, b.p.y));
    const cy = ring.reduce((s, q) => s + q.p.y, 0) / ring.length, cz = ring.reduce((s, q) => s + q.p.z, 0) / ring.length;
    ring.forEach(q => {
      const a0 = Math.atan2(q.p.z - cz, q.p.y - cy);
      for (let k = -2; k <= 2; k++) {
        const a = a0 + k * 0.35;
        pts.push(new THREE.Vector3(q.p.x, q.p.y + Math.cos(a) * q.r * 1.1, q.p.z + Math.sin(a) * q.r * 1.1));
      }
    });
    const curve = new THREE.CatmullRomCurve3(pts, true, 'centripetal');
    const len = curve.getLength();
    const count = Math.max(30, Math.min(140, Math.round(len / 0.05)));
    const inst = new THREE.InstancedMesh(new THREE.SphereGeometry(0.018, 6, 4), this.M.dark, count);
    this.engInner.add(inst);
    this.chain = { curve, inst, count, len };
    const line = new THREE.Line(new THREE.BufferGeometry().setFromPoints(curve.getSpacedPoints(200)), new THREE.LineBasicMaterial({ color: 0x8fa9ad, transparent: true, opacity: 0.6 }));
    this.engInner.add(line);
  }

  _buildExhaust(spec, derived, engine) {
    const { b, xOf, deckTop, headH, pitch } = this.geo;
    const M = this.M;
    const ex = spec.exhaust;
    const twoT = spec.strokes === 2;
    const tilt = (engine.tilt || 0) * RAD;
    const rot = new THREE.Matrix4().makeRotationX(tilt);
    this.runners = [];
    const pipeR = Math.max(0.035, ex.primaryDia / 2000 * 1.1);
    const mainR = Math.max(0.045, ex.pipeDia / 2000 * 1.1);
    const lowY = this.baseY + 0.32;
    const banks = [...new Set(derived.cyl.map(c => c.bank))];
    const layout = engine.layout;
    // collector groups mirror the DSP's grouping
    let groups;
    if (ex.group === 'bank') groups = banks.sort().map(bk => derived.cyl.filter(c => c.bank === bk));
    else if (ex.group === 'half') {
      const byPos = derived.cyl.slice().sort((a, c) => a.pos - c.pos); const h = Math.ceil(byPos.length / 2);
      groups = [byPos.slice(0, h), byPos.slice(h)];
    } else groups = [derived.cyl.slice()];
    const sideOf = (c) => {
      // exhaust side in world Z for this cylinder
      if (layout === 'inline') return -1;
      return Math.sin(c.axis * RAD) >= 0 ? 1 : -1;
    };
    const colPts = [];
    groups.forEach((g, gi) => {
      const zs = g.map(sideOf);
      let zSide = zs.reduce((a, c) => a + c, 0) / zs.length;
      if (Math.abs(zSide) < 0.3) zSide = 0;
      const xs = g.map(c => xOf(c.pos));
      const colX = Math.max(...xs) + pitch * 0.9;
      const colZ = groups.length > 1 && zSide === 0 ? (gi ? 0.35 : -0.35) : zSide * (b * 0.9 + 0.25);
      const col = new THREE.Vector3(colX, lowY + 0.05, colZ);
      colPts.push(col);
      g.forEach((c) => {
        // port: on the head, exhaust side (local +z), slightly below the cam
        const portLocal = new THREE.Vector3(xOf(c.pos), deckTop + headH * (twoT ? 0.1 : 0.35), (layout === 'inline' ? -1 : (c.bank ? 1 : -1)) * (b * 0.62));
        if (twoT) portLocal.set(xOf(c.pos), deckTop - (spec.stroke / 100) * 0.65, -b * 0.55);
        const port = portLocal.clone().applyMatrix4(new THREE.Matrix4().makeRotationX(c.axis * RAD)).applyMatrix4(rot);
        if (layout === 'inline' && !twoT) port.z = Math.min(port.z, -b * 0.62);
        const outward = new THREE.Vector3(0, 0, Math.sign(port.z || 1));
        const pts = [port.clone(), port.clone().add(outward.clone().multiplyScalar(0.32)).add(new THREE.Vector3(0, -0.05, 0))];
        const drop = port.clone().add(outward.clone().multiplyScalar(0.45));
        drop.y = (port.y + lowY) / 2;
        pts.push(drop);
        if (c.extra > 0.05) {
          // unequal-length runner: loops under the engine before reaching the collector
          pts.push(new THREE.Vector3(drop.x - 0.25, lowY - 0.05, drop.z * 0.2));
          pts.push(new THREE.Vector3((drop.x + col.x) / 2, lowY - 0.1, -drop.z * 0.25));
        }
        pts.push(new THREE.Vector3((drop.x + col.x) / 2, lowY + 0.08, (drop.z + col.z) / 2));
        pts.push(col.clone());
        const curve = new THREE.CatmullRomCurve3(pts, false, 'centripetal');
        const mat = M.pipe.clone();
        const tube = new THREE.Mesh(new THREE.TubeGeometry(curve, 48, pipeR, 10, false), mat);
        this.root.add(tube);
        const puck = new THREE.Sprite(new THREE.SpriteMaterial({ map: this.glowTex, color: 0xff8a4a, transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false }));
        puck.scale.set(0.28, 0.28, 1); this.root.add(puck);
        this.runners.push({ c, curve, mat, puck, tube });
      });
      if (ex.header !== 'open') {
        const can = new THREE.Mesh(new THREE.SphereGeometry(pipeR * 2.2, 14, 10), M.pipe); can.position.copy(col); this.root.add(can);
        if (gi === 0) this._label(spec.induction.type === 'turbo' ? 'TURBO' : 'COLLECTOR', this.root, col.clone().add(new THREE.Vector3(0, 0.2, 0)), 'part');
        if (spec.induction.type === 'turbo') {
          const tb = new THREE.Mesh(new THREE.TorusGeometry(0.17, 0.08, 10, 24), M.gold); tb.position.copy(col).add(new THREE.Vector3(0.1, 0.12, 0)); tb.rotation.y = Math.PI / 2; this.root.add(tb);
          const tc = new THREE.Mesh(new THREE.TorusGeometry(0.15, 0.07, 10, 24), M.steel); tc.position.copy(col).add(new THREE.Vector3(0.1, 0.12, colZ >= 0 ? 0.24 : -0.24)); tc.rotation.y = Math.PI / 2; this.root.add(tc);
        }
      }
    });
    // downstream pipes
    this.tails = [];
    if (ex.header === 'open') {
      this.runners.forEach(rn => { const end = rn.curve.getPoint(1); this.tails.push({ pos: end.clone(), dir: new THREE.Vector3(1, -0.2, 0).normalize() }); });
    } else {
      const xTail = Math.max(...colPts.map(p => p.x)) + 0.9 + Math.min(0.6, ex.midLen * 0.15);
      const mkPipe = (pts, r, mat) => {
        const curve = new THREE.CatmullRomCurve3(pts, false, 'centripetal');
        const m = new THREE.Mesh(new THREE.TubeGeometry(curve, 40, r, 12, false), mat); this.root.add(m); return curve;
      };
      const tailEnd = (from, z) => {
        const end = new THREE.Vector3(xTail, lowY + 0.02, z);
        const mid = new THREE.Vector3((from.x + xTail) / 2, lowY + 0.02, (from.z + z) / 2);
        mkPipe([from, mid, end], mainR, M.gold);
        if (ex.muffler !== 'none') {
          const can = new THREE.Mesh(new THREE.CylinderGeometry(mainR * (ex.muffler === 'straight' ? 1.7 : 2.6), mainR * (ex.muffler === 'straight' ? 1.7 : 2.6), 0.55, 20), M.steel);
          can.rotation.z = Math.PI / 2; can.position.set(xTail - 0.45, lowY + 0.02, z); this.root.add(can);
        }
        this.tails.push({ pos: end, dir: new THREE.Vector3(1, 0, 0) });
      };
      if (colPts.length === 1) tailEnd(colPts[0], colPts[0].z * 0.3);
      else if (ex.merge === 'y') {
        const m = new THREE.Vector3(Math.max(...colPts.map(p => p.x)) + 0.7, lowY + 0.02, 0);
        colPts.forEach(p => mkPipe([p, new THREE.Vector3((p.x + m.x) / 2, lowY + 0.02, p.z * 0.6), m], mainR * 0.9, M.gold));
        tailEnd(m, 0);
      } else {
        const zs = colPts.map((p, i) => (i ? 1 : -1) * Math.max(0.35, Math.abs(p.z)));
        if (ex.merge === 'x' || ex.merge === 'h') {
          const xm = Math.max(...colPts.map(p => p.x)) + 0.8;
          const a = new THREE.Vector3(xm, lowY + 0.02, zs[0]), c2 = new THREE.Vector3(xm, lowY + 0.02, zs[1]);
          colPts.forEach((p, i) => mkPipe([p, i ? c2 : a], mainR, M.gold));
          if (ex.merge === 'x') { mkPipe([a.clone().add(new THREE.Vector3(-0.25, 0, 0)), new THREE.Vector3(xm, lowY + 0.02, 0), c2.clone().add(new THREE.Vector3(0.25, 0, 0))], mainR * 0.8, M.gold); mkPipe([c2.clone().add(new THREE.Vector3(-0.25, 0, 0)), new THREE.Vector3(xm, lowY + 0.02, 0), a.clone().add(new THREE.Vector3(0.25, 0, 0))], mainR * 0.8, M.gold); }
          else mkPipe([a, new THREE.Vector3(xm, lowY + 0.02, 0), c2], mainR * 0.8, M.gold);
          tailEnd(a, zs[0]); tailEnd(c2, zs[1]);
        } else colPts.forEach((p, i) => tailEnd(p, zs[i]));
      }
    }
    // flames
    this.flames = this.tails.map(t => {
      const f = new THREE.Sprite(new THREE.SpriteMaterial({ map: this.glowTex, color: 0xffb347, transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false }));
      f.position.copy(t.pos).add(t.dir.clone().multiplyScalar(0.25)); f.scale.set(0.6, 0.3, 1); this.root.add(f);
      const core = new THREE.Sprite(new THREE.SpriteMaterial({ map: this.glowTex, color: 0xfff1c9, transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false }));
      core.position.copy(t.pos).add(t.dir.clone().multiplyScalar(0.12)); core.scale.set(0.25, 0.18, 1); this.root.add(core);
      return { f, core, t };
    });
  }

  _label(text, parent, local, kind) {
    const el = document.createElement('div');
    el.className = 'tag tag-' + kind; el.textContent = text;
    this.labelLayer.appendChild(el);
    const anchor = new THREE.Object3D(); anchor.position.copy(local); parent.add(anchor);
    this.labels.push({ el, anchor, kind });
  }

  setView(view, snap) {
    this.view = view;
    const crankOnly = view === 'crank';
    if (!this.root) return;
    const hide = (o, v) => { if (o) o.visible = v; };
    this.root.traverse(o => {
      if (!o.isMesh && !o.isLine && !o.isLineSegments && !o.isSprite && !o.isInstancedMesh) return;
      const m = o.material;
      if (crankOnly) {
        const keep = isDescendant(o, this.crank) || m === this.M.rod || m === this.M.piston || (o.parent && this.cyls.some(c => c.piston === o.parent));
        o.visible = keep;
      } else o.visible = true;
    });
    hide(this.stand, !crankOnly);
    this.labels.forEach(l => { l.el.style.display = (l.kind === 'crank') === crankOnly || l.kind === 'always' ? '' : 'none'; });
    if (crankOnly && !this.labels.some(l => l.kind === 'crank')) this._crankLabels();
    this._frame(snap);
  }

  _crankLabels() {
    const g = this.crankGroups;
    const shared = g.find(x => x.cyl.length > 1);
    const pinG = (shared || g[0]);
    const holder = pinG.pinMesh.parent;
    this._label(shared ? 'SHARED CRANKPIN' : 'CRANKPIN', holder, pinG.pinMesh.position.clone(), 'crank');
    this._label('MAIN JOURNAL', this.crank, new THREE.Vector3(this.journalX, 0, 0), 'crank');
    this._label('FLYWHEEL', this.crank, new THREE.Vector3(this.flywheelX, this.fwR * 0.9, 0), 'crank');
    this.labels.forEach(l => { l.el.style.display = l.kind === 'crank' ? '' : 'none'; });
  }

  _frame(snap) {
    if (!this.center) return;
    const crankOnly = this.view === 'crank';
    this.root.updateMatrixWorld(true);
    const box = new THREE.Box3();
    if (crankOnly) {
      box.setFromObject(this.crank);
      this.cyls.forEach(c => box.expandByObject(c.piston));
    } else box.setFromObject(this.root);
    const sphere = box.getBoundingSphere(new THREE.Sphere());
    const target = sphere.center.clone();
    if (!crankOnly) target.y *= 0.85;
    const vf = this.camera.fov / 2 * RAD, hf = Math.atan(Math.tan(vf) * this.camera.aspect);
    const dist = sphere.radius / Math.sin(Math.min(vf, hf)) * (crankOnly ? 0.9 : 0.86);
    this.controls.maxDistance = dist * 2.2;
    const dir = new THREE.Vector3(-0.32, 0.5, 0.8).normalize();
    this.controls.target.copy(target);
    if (snap || !this._posInit) {
      this.camera.position.copy(target.clone().add(dir.multiplyScalar(dist)));
      this._posInit = true;
    }
    this.controls.update();
  }

  /* ----------------------------------------------------------------- update */
  update(dt, thetaDeg, info) {
    if (!this.root) return;
    const spec = this.spec, cyc = spec.strokes === 2 ? 360 : 720;
    const { r, l, ph } = this.geo;
    this.crank.rotation.x = thetaDeg * RAD;
    const camAng = (spec.strokes === 2 ? thetaDeg : thetaDeg / 2) * RAD;
    this.cams.forEach(c => { c.rotation.x = camAng; });
    // chain
    if (this.chain) {
      const m = new THREE.Matrix4(), q = new THREE.Quaternion(), sc = new THREE.Vector3(1, 1, 1);
      const off = (thetaDeg / 360 * 0.6) % 1;
      for (let i = 0; i < this.chain.count; i++) {
        const u = ((i / this.chain.count) + off) % 1;
        m.compose(this.chain.curve.getPointAt(u), q, sc); this.chain.inst.setMatrixAt(i, m);
      }
      this.chain.inst.instanceMatrix.needsUpdate = true;
    }
    const evoA = 180 - spec.cam.evo, evcA = 360 + spec.cam.evc, ivoA = 360 - spec.cam.ivo, ivcA = 540 + spec.cam.ivc;
    const killed = info.killed || [];
    this.cyls.forEach((cy, i) => {
      const c = cy.c;
      const beta = (thetaDeg + c.throw - c.axis) * RAD;
      const sb = Math.sin(beta), cb = Math.cos(beta);
      const d = r * cb + Math.sqrt(l * l - r * r * sb * sb);
      cy.piston.position.y = d;
      const py = r * cb, pz = r * sb;
      cy.bigEnd.position.set(0, py, pz);
      const vy = d - py, vz = -pz;
      const len = Math.hypot(vy, vz);
      cy.rod.position.set(0, (d + py) / 2, pz / 2);
      cy.rod.scale.y = len;
      cy.rod.rotation.x = Math.atan2(vz, vy);
      let a = ((thetaDeg - c.fire) % cyc + cyc) % cyc;
      // stroke state
      let st, glow = 0;
      if (spec.strokes === 2) { st = a < 95 ? 'fire' : a < 265 ? 'out' : 'sq'; glow = a < 70 ? Math.exp(-a / 25) : 0; }
      else {
        st = a < 180 ? 'fire' : a < 360 ? 'out' : a < 540 ? 'in' : 'sq';
        glow = a < 90 ? Math.exp(-a / 28) : 0;
      }
      if (killed[i]) glow = 0;
      cy.glow.material.opacity = glow * 0.95;
      cy.glow.material.color.setHex(0xffb347);
      cy.ringMat.color.setHex(STROKE_COLORS[st]); cy.ringMat.opacity = killed[i] ? 0.08 : 0.55;
      // valves
      if (cy.valves.length) {
        const lift = (a0, a1) => (a >= a0 && a <= a1) ? Math.sin(Math.PI * (a - a0) / (a1 - a0)) ** 2 : 0;
        const le = lift(evoA, evcA), li = lift(ivoA, ivcA);
        cy.valves.forEach(v => { v.g.position.y = v.y0 - (v.side === cy.exSide ? le : li) * 0.07 * this.geo.b; });
      }
      // exhaust pulse puck travelling down the runner
      const rn = this.runners[i];
      if (rn) {
        let t = (a - evoA) / 150;
        if (spec.strokes === 2) t = (a - (180 - spec.cam.evo)) / 120;
        const on = t >= 0 && t <= 1 && !killed[i];
        rn.puck.material.opacity = on ? (1 - t) * 0.9 * (info.load * 0.7 + 0.3) : 0;
        if (on) rn.puck.position.copy(rn.curve.getPoint(Math.min(1, t)));
        const heat = info.heat || 0;
        rn.mat.emissive.setRGB(heat * 0.9, heat * 0.18, heat * 0.05);
      }
    });
    // flames: pulse-driven flicker, big on afterfire
    const base = (info.flame || 0);
    this.flames.forEach((fl, k) => {
      const flick = 0.6 + 0.4 * Math.random();
      const v = Math.min(1.4, base * flick);
      fl.f.material.opacity = Math.min(1, v); fl.core.material.opacity = Math.min(1, v * 0.9);
      const sx = 0.35 + v * 0.9;
      fl.f.scale.set(sx, 0.18 + v * 0.25, 1);
      fl.f.position.copy(fl.t.pos).add(fl.t.dir.clone().multiplyScalar(0.1 + sx * 0.45));
    });
    // vibration from reciprocating imbalance
    if (info.shake > 0) {
      const sh = shakeAt(this.derived, spec, thetaDeg);
      const k = info.shake * 0.012;
      this.engineG.position.set(0, sh.fy * k, sh.fz * k);
      this.engineG.rotation.set(0, sh.mz * k * 0.25, -sh.my * k * 0.25);
    } else { this.engineG.position.set(0, 0, 0); this.engineG.rotation.set(0, 0, 0); }
    this.controls.update();
    this.renderer.render(this.scene, this.camera);
    // labels
    const v = new THREE.Vector3();
    this.labels.forEach(lb => {
      if (lb.el.style.display === 'none') return;
      lb.anchor.getWorldPosition(v); v.project(this.camera);
      const x = Math.min(Math.max(8, (v.x * 0.5 + 0.5) * this.w), this.w - (lb.el.offsetWidth || 120) - 70);
      const y = Math.min(Math.max(48, (-v.y * 0.5 + 0.5) * this.h), this.h - 8);
      lb.el.style.transform = `translate(${x.toFixed(1)}px, ${y.toFixed(1)}px)`;
      lb.el.style.opacity = v.z < 1 ? '' : '0';
    });
  }

  setAutoRotate(on) { this.controls.autoRotate = on; }

  _dispose(obj) {
    obj.traverse(o => {
      if (o.geometry) o.geometry.dispose();
      if (o.material) (Array.isArray(o.material) ? o.material : [o.material]).forEach(m => m.dispose && m !== this.glowTex && m.dispose());
    });
  }
}

function isDescendant(o, anc) { while (o) { if (o === anc) return true; o = o.parent; } return false; }
