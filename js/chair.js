// 把「設計」變成 3D 椅子，並依姿勢驅動每一個機構零件。
import * as THREE from 'three';
import * as P from './parts.js';
import { RAD, sub, rot, dist, angleOf, foldSolve, scissorSolve, rockSolve } from './kinematics.js';
import { solveTilt } from './checks.js';

const V = (x, y, z) => new THREE.Vector3(x, y, z);
// 透視時會動的零件用這個顏色；背景太接近就換下一個
const ACCENTS = ['#ff4a1c', '#1747ff', '#ffffff'];
const accentFor = (bg) => {
  const b = new THREE.Color(bg);
  const far = (c) => { const k = new THREE.Color(c); return Math.hypot(k.r - b.r, k.g - b.g, k.b - b.b); };
  return ACCENTS.find((c) => far(c) > 0.55) || ACCENTS[2];
};

function materials(s) {
  const m = {};
  const soft = s.mat.soft === 'leather'
    ? { roughness: 0.48, bumpMap: P.tex.leather(), bumpScale: 1.2 }
    : { roughness: 0.95, bumpMap: P.tex.fabric(), bumpScale: 1.6, sheen: 0.25, sheenRoughness: 0.5, sheenColor: new THREE.Color(s.mat.softColor) };
  m.soft = new THREE.MeshPhysicalMaterial({ color: s.mat.softColor, ...soft });
  m.accentSoft = new THREE.MeshPhysicalMaterial({ color: s.mat.accent, ...soft });
  if (soft.sheen) m.accentSoft.sheenColor = new THREE.Color(s.mat.accent);
  const F = { wood: { roughness: 0.55, map: P.tex.wood() }, metal: { roughness: 0.42, metalness: 0.25 }, chrome: { roughness: 0.14, metalness: 1 }, plastic: { roughness: 0.6 } }[s.mat.frame];
  m.frame = new THREE.MeshStandardMaterial({ color: s.mat.frameColor, ...F });
  m.rack = m.frame.clone(); // 本身就是機構的外框：透視時仍看得清楚
  m.ply = s.mat.frame === 'wood' ? m.frame : new THREE.MeshPhysicalMaterial({ color: s.mat.softColor, roughness: 0.38, clearcoat: 0.3 });
  m.shell = new THREE.MeshPhysicalMaterial({ color: s.mat.softColor, roughness: 0.36, clearcoat: 0.35, side: THREE.DoubleSide });
  m.mesh = new THREE.MeshStandardMaterial({ color: s.mat.softColor, roughness: 0.9, alphaMap: P.tex.mesh(), transparent: true, side: THREE.DoubleSide, depthWrite: false });
  m.dark = new THREE.MeshStandardMaterial({ color: '#1b1c1f', roughness: 0.65 });
  m.steel = new THREE.MeshStandardMaterial({ color: '#a9adb1', roughness: 0.3, metalness: 0.9 });
  m.case = new THREE.MeshStandardMaterial({ color: '#2a2c30', roughness: 0.45, metalness: 0.4 });
  m.move = new THREE.MeshStandardMaterial({ color: '#8d9196', roughness: 0.35, metalness: 0.8 });
  m.bronze = new THREE.MeshStandardMaterial({ color: '#b98a45', roughness: 0.35, metalness: 0.85 });
  for (const [k, v] of Object.entries(m)) v.userData = { role: k, color: v.color.clone(), transparent: v.transparent, metalness: v.metalness };
  return m;
}

export class Chair {
  constructor(d) {
    this.d = d;
    this.m = materials(d.s);
    this.group = new THREE.Group(); // mm → m
    this.group.scale.setScalar(0.001);
    this.rocker = this.add(this.group, new THREE.Group());
    this.world = this.add(this.rocker, new THREE.Group());
    this.mount = this.add(this.rocker, new THREE.Group());
    this.anchors = [];
    this.tick = []; // 每次換姿勢要更新的零件
    this.explode = 0;
    this.spread = [];
    this.armX = Math.max(d.W, d.s.back.type === 'none' ? 0 : d.s.back.width) / 2 + 34;

    this.seatBody = this.body(V(0, 150, 0));
    this.seatPad = this.add(this.seatBody, new THREE.Group());
    this.backBody = d.s.back.type === 'shell' ? this.seatBody : this.body(V(0, 210, -170));

    this.part = 'fold';
    if (d.fold) this.buildFold();
    else {
      this.part = d.s.base.type === 'rocker' ? 'rock' : 'lift';
      this.buildBase();
      this.buildLift();
      this.part = 'recline';
      this.buildTilt();
    }
    this.buildSeat();
    if (d.s.back.type !== 'none') this.buildBack();
    if (d.s.arms.type !== 'none') this.buildArms();
    this.group.traverse((o) => { if (o.isMesh) { o.castShadow = o.material !== this.m.mesh; o.receiveShadow = true; } });
  }

  // ── 小工具 ──
  add(parent, child) { parent.add(child); return child; }
  put(parent, geo, mat, x = 0, y = 0, z = 0) {
    const mesh = new THREE.Mesh(geo, this.m[mat]);
    mesh.position.set(x, y, z);
    parent.add(mesh);
    return mesh;
  }
  body(ex, parent = this.mount) { const g = this.add(parent, new THREE.Group()); if (ex) this.spread.push([g, ex]); return g; }
  /** 剛體平面運動：靜止時的點 p0 移到 p，並轉 a(後仰為正) */
  drive(g, p0, p, a) { const q = rot(p0, a); g.rotation.x = -a; g.position.set(0, p[1] - q[1], p[0] - q[0]); }
  pin(parent, [z, y], x0, x1, r = 5, mat = 'steel') { return this.put(parent, P.rod([x0, y, z], [x1, y, z], r), mat); }
  /** 兩點連桿：長度固定，只更新位置與角度 */
  link(parent, len, x, w, t, mat = 'move', hole = 4) { const g = this.put(parent, P.linkPlate(len, w, t, hole), mat, x); g.userData.set = (a, b) => { g.position.set(x, a[1], a[0]); g.rotation.x = -angleOf(a, b); }; return g; }
  coil(parent, a, b, r, wire, turns, x = 0) {
    const L = dist(a, b);
    const g = this.put(parent, P.spring(r, wire, turns, L), 'move', x);
    g.userData.set = (p, q) => { g.position.set(x, p[1], p[0]); g.scale.y = dist(p, q) / L; g.rotation.x = -(angleOf(p, q) - Math.PI / 2); };
    g.userData.set(a, b);
    return g;
  }
  mark(label, obj, x, y, z, key = this.part) { this.anchors.push({ label, obj, key, pos: V(x, y, z) }); }

  // ── 底座 ──
  buildBase() {
    const { d } = this;
    const { s } = d;
    const b = s.base;
    const W = this.world;
    const top = d.mount0;
    this.baseBody = this.body(V(0, 0, 0), W);
    const base = this.baseBody;
    if (b.type === 'star') {
      const caster = b.foot === 'caster';
      const R = b.radius;
      const y = caster ? 0 : -46;
      for (let i = 0; i < b.count; i++) {
        const a = (i / b.count) * Math.PI * 2 + (b.count % 2 ? 0 : Math.PI / 4);
        const g = this.add(base, new THREE.Group());
        g.rotation.y = a;
        const arm = P.profile([[14, 62 + y], [R * 0.6, 60 + y], [R, 56 + y], [R + 13, 60 + y], [R + 13, 70 + y], [R, 74 + y], [R * 0.55, 90 + y], [14, 114 + y]], 52, 5);
        const pos = arm.attributes.position;
        for (let k = 0; k < pos.count; k++) pos.setX(k, pos.getX(k) * P.lerp(1, 0.56, Math.max(0, pos.getZ(k)) / R));
        arm.computeVertexNormals();
        this.put(g, arm, 'frame');
        if (caster) this.caster(g, R, i);
        else { this.put(g, P.lathe([[0, 0], [20, 0], [20, 7], [7, 10], [7, 16], [0, 16]], 24), 'dark', 0, 0, R); }
      }
      this.put(base, P.lathe([[25.5, 50 + y], [34, 50 + y], [36, 100 + y], [32, 122 + y], [25.5, 122 + y]]), 'frame');
    }
    if (b.type === 'disc') this.put(base, P.lathe([[0, 0], [b.radius, 0], [b.radius, 5], [b.radius - 4, 11], [70, 17], [36, 34], [29, 62], [25.5, 62], [0, 62]], 96), 'frame');
    if (d.hub) {
      const hubTop = top - 34;
      const n = b.count;
      for (let i = 0; i < n; i++) {
        const a = (i / n) * Math.PI * 2 + (n % 2 ? 0 : Math.PI / 4);
        const [sx, cz] = [Math.sin(a), Math.cos(a)];
        const r = b.leg === 'tube' ? [11, 11] : [11, 19];
        this.put(base, P.rod([sx * b.radius, 6, cz * b.radius], [sx * 26, hubTop - 46, cz * 26], r[0], r[1], b.leg === 'square' ? 4 : 24), 'frame');
        this.put(base, P.lathe([[0, 0], [13, 0], [13, 8], [0, 8]], 20), 'dark', sx * b.radius, 0, cz * b.radius);
      }
      this.put(base, P.lathe([[25.5, hubTop - 92], [40, hubTop - 90], [52, hubTop - 60], [52, hubTop - 24], [40, hubTop], [25.5, hubTop]]), 'frame');
    } else if (b.type === 'legs' || b.type === 'rocker') this.buildLegs();
    if (b.type === 'scissor') this.buildScissor();
  }
  caster(g, R, i) {
    const c = this.add(g, new THREE.Group());
    c.position.set(0, 0, R);
    c.rotation.y = i * 2.1 + 0.6;
    this.put(c, P.rod([0, 34, 0], [0, 62, 0], 6), 'steel');
    for (const x of [-14, 14]) {
      this.put(c, new THREE.CylinderGeometry(28, 28, 17, 32).rotateZ(Math.PI / 2), 'dark', x, 28, -14);
      this.put(c, new THREE.CylinderGeometry(15, 15, 18.5, 24).rotateZ(Math.PI / 2), 'case', x, 28, -14);
    }
    this.put(c, new THREE.CylinderGeometry(31, 31, 9, 32, 1, false, 0, Math.PI).rotateZ(Math.PI / 2), 'case', 0, 28, -14);
    this.put(c, P.box(20, 14, 30, 5), 'case', 0, 44, -4);
  }
  buildLegs() {
    const { d } = this;
    const { s } = d;
    const b = s.base;
    const g = this.add(this.mount, new THREE.Group());
    this.legGroup = g;
    const [lx, lz] = d.legTop;
    const t = d.legOut;
    const k = 1 / Math.hypot(1, t, t);
    const rocker = b.type === 'rocker';
    const pins = s.lift.type === 'pins';
    const sides = b.leg === 'square' ? 4 : 24;
    const big = b.leg === 'tube' ? 13 : 18;
    const small = b.leg === 'tube' ? 13 : 11;
    const Lg = d.mount0 / k;
    this.inner = [];
    for (const sx of [-1, 1]) for (const sz of [-1, 1]) {
      const u = [sx * t * k, -k, sz * t * k];
      const at = (l) => [sx * lx + u[0] * l, u[1] * l, sz * lz + u[2] * l];
      if (pins) {
        this.put(g, P.rod(at(Lg - 48), at(-8), 15, 18), 'frame');
        this.put(g, P.rod(at(Lg - 52), at(Lg - 36), 17.5), 'case');
        const inner = this.add(g, new THREE.Group());
        inner.userData.u = u;
        this.put(inner, P.rod(at(Lg - 40 - d.S - 60), at(Lg - 6), 11.5), 'move');
        this.put(inner, P.rod(at(Lg - 12), at(Lg), 15), 'dark');
        for (let h = 0; h <= d.S / d.pitch; h++) { const c = at(Lg - 62 - h * d.pitch); this.put(inner, P.rod([c[0] + sx * 9, c[1], c[2]], [c[0] + sx * 12.2, c[1], c[2]], 4), 'dark'); }
        this.inner.push(inner);
        const c = at(Lg - 62);
        const btn = this.put(g, P.rod([c[0] + sx * 6, c[1], c[2]], [c[0] + sx * 21, c[1], c[2]], 4), 'bronze');
        btn.userData.sx = sx;
        (this.buttons ??= []).push(btn);
        if (sx > 0 && sz > 0) { this.mark('彈簧銷 Ø8', g, c[0] + 22, c[1], c[2]); this.mark('伸縮內管', inner, ...at(Lg - 20)); }
      } else {
        let end = Lg - 6;
        if (rocker) { const f = at(Lg); end = (d.mount0 - (b.rockR - Math.sqrt(b.rockR ** 2 - f[2] ** 2)) - 22) / k; }
        this.put(g, P.rod(at(end), at(-8), small, big, sides), 'frame');
        if (!rocker) this.put(g, P.rod(at(Lg), at(Lg - 8), small + 1, small + 1), 'dark');
      }
    }
    if (rocker) {
      const R = b.rockR;
      const x = lx + t * d.mount0 * 0.96;
      const pts = [];
      const a0 = -0.42; const a1 = 0.36;
      for (let i = 0; i <= 30; i++) { const a = a0 + ((a1 - a0) * i) / 30; pts.push([Math.sin(a) * R, R - Math.cos(a) * R]); }
      for (let i = 30; i >= 0; i--) { const a = a0 + ((a1 - a0) * i) / 30; pts.push([Math.sin(a) * (R - 26), R - Math.cos(a) * (R - 26)]); }
      for (const sx of [-1, 1]) this.put(this.world, P.profile(pts, 26, 3), 'rack', sx * x);
      // 前後橫撐
      for (const z of [-1, 1]) { const f = 0.55; const p = [lx + t * d.mount0 * f, d.mount0 * (1 - f), z * (lz + t * d.mount0 * f)]; this.put(this.world, P.rod([-p[0], p[1], p[2]], p, 9), 'frame'); }
      this.mark(`弧半徑 ${R}`, this.world, x + 14, 40, Math.sin(a1) * R);
    }
    // 座框：傾仰底盤在中間時只留側框，避免後緣下沉撞到
    const open = ['sync', 'center'].includes(s.tilt.type);
    const h = open ? 20 : 34;
    const y = open ? -11 : -h / 2 + 18;
    for (const sx of [-1, 1]) this.put(g, P.box(20, h, lz * 2, 2), 'frame', sx * lx, y, 0);
    if (open) this.put(g, P.box(lx * 2, 18, 90, 2), 'frame', 0, -10, 20);
    else for (const sz of [-1, 1]) this.put(g, P.box(lx * 2, h, 20, 2), 'frame', 0, y, sz * lz);
  }
  buildScissor() {
    const { d } = this;
    const W = this.world;
    const X = d.W / 2 - 50;
    const m = d.scissor;
    const y0 = 40;
    const low = scissorSolve(m, d.mount0 - 65);
    const far = low.b[0] + 26;
    for (const sx of [-1, 1]) {
      this.put(W, P.box(26, 24, d.rail * 2, 4), 'frame', sx * X, 22, 0);
      this.put(W, P.box(8, 26, far - m.z0 + 40, 2), 'case', sx * (X - 15), y0, (far + m.z0) / 2 + 4);
      this.put(this.mount, P.box(8, 26, far - m.z0 + 40, 2), 'case', sx * (X - 15), -25, (far + m.z0) / 2 + 4);
      this.put(this.mount, P.box(26, 14, far - m.z0 + 40, 3), 'frame', sx * X, -8, (far + m.z0) / 2 + 4);
    }
    for (const z of [-d.rail + 14, d.rail - 14]) {
      this.put(W, P.box(X * 2 + 90, 20, 30, 5), 'frame', 0, 18, z);
      for (const sx of [-1, 1]) this.put(W, P.lathe([[0, 0], [16, 0], [16, 8], [0, 8]], 20), 'dark', sx * (X + 34), 0, z);
    }
    const arms = [];
    for (const sx of [-1, 1]) { arms.push([this.link(W, m.L, sx * (X - 26), 30, 8, 'move', 5), 0]); arms.push([this.link(W, m.L, sx * (X - 36), 30, 8, 'steel', 5), 1]); }
    const cross = ['a', 'b', 'c', 'd'].map((k) => [k, this.pin(W, [0, 0], -X + 8, X - 8, 7)]);
    const mid = this.pin(W, [0, 0], -X + 16, X - 16, 9, 'steel');
    const nut = this.put(W, P.box(40, 32, 30, 4), 'bronze');
    const front = d.rail + 6;
    const len = front - (scissorSolve(m, d.mount0 - 65 + d.S).b[0] - 30);
    const sc = this.add(W, new THREE.Group());
    sc.position.set(0, y0, front);
    this.put(sc, P.screw(7.5, 10, 4, len).rotateX(-Math.PI / 2), 'steel');
    this.put(sc, P.linkPlate(70, 18, 6, 3).rotateY(-Math.PI / 2).rotateX(0), 'frame', 0, 0, 16);
    const knob = this.put(sc, P.rod([0, 0, 0], [0, 0, 46], 9), 'dark');
    this.put(W, P.box(34, 40, 14, 3), 'case', 0, 34, d.rail - 14);
    // linkPlate 沿 +z，轉成沿 −x 的搖臂，手柄接在末端
    knob.position.set(-70, 0, 18);
    this.tick.push((p) => {
      const h = d.mount0 - 65 + p.lift;
      const r = scissorSolve(m, h);
      const up = (q) => [q[0], q[1] + y0];
      for (const [l, k] of arms) k ? l.userData.set(up(r.c), up(r.b)) : l.userData.set(up(r.a), up(r.d));
      for (const [k, o] of cross) o.position.set(0, up(r[k])[1], r[k][0]);
      mid.position.set(0, y0 + h / 2, m.z0 + r.x / 2);
      nut.position.set(0, y0, r.b[0]);
      sc.rotation.z = ((low.x - r.x) / 4) * Math.PI * 2;
    });
    this.mark('X 剪刀臂', arms[0][0], 6, 0, m.L * 0.72);
    this.mark('導螺桿 Tr20×4', sc, 0, 0, -30);
    this.mark('搖把', sc, -70, 0, 60);
    this.mark('滑塊螺帽', nut, 0, 16, 0);
  }

  // ── 升降 ──
  buildLift() {
    const { d } = this;
    const { s } = d;
    const base = this.baseBody;
    const y0 = d.tubeY;
    if (s.lift.type === 'gas') {
      this.put(base, P.hollow(25, 16, d.Lo), 'case', 0, y0, 0);
      this.put(base, P.hollow(16, 14.2, 60), 'dark', 0, y0 + d.Lo - 60, 0);
      this.put(base, P.rod([0, y0 + 4, 0], [0, y0 + d.S + 46, 0], 5), 'steel');
      this.put(base, P.rod([0, y0 + d.S + 34, 0], [0, y0 + d.S + 50, 0], 11.5), 'bronze');
      this.gasInner = this.put(this.mount, P.hollow(14, 12, d.Lo + 8), 'move', 0, -d.Lo - 8 + 2, 0);
      const pinM = this.put(this.mount, P.rod([0, 2, 0], [0, 15, 0], 4), 'bronze');
      const lever = this.add(this.mount, new THREE.Group());
      lever.position.set(-22, 17, 20);
      this.put(lever, P.tube([[18, 0, -20], [-20, 0, 0], [-d.W / 2 + 40, -6, 10], [-d.W / 2 - 8, -4, 10]], 4.5, 20, 40), 'steel');
      this.put(lever, P.box(58, 9, 24, 4), 'dark', -d.W / 2 - 4, -4, 10);
      this.tick.push((p) => { lever.rotation.z = -0.13 * p.actLift; pinM.position.y = -4 * p.actLift; });
      this.mark('升降拉桿', lever, -d.W / 2 - 20, 0, 10);
      this.mark('氣閥頂針', pinM, 0, 14, 0);
      this.mark(`內管 Ø28`, this.mount, 14, -16, 0);
      this.mark(`外管 Ø50`, base, 25, y0 + d.Lo * 0.62, 0);
      this.mark('活塞桿', base, 5, y0 + 40, 0);
    }
    if (s.lift.type === 'screw') {
      const top = d.mount0 - 26;
      const len = d.S + 70;
      const spin = s.back.type === 'none';
      this.put(base, P.hollow(25, 19, top - 60 - y0), d.hub ? 'case' : 'frame', 0, y0, 0);
      this.screwM = this.put(this.mount, P.screw(13, 18, d.lead, len), 'move', 0, -len, 0);
      const nut = this.add(base, new THREE.Group());
      nut.position.y = top - 60;
      this.put(nut, P.hollow(25, 18.4, 60), 'bronze');
      if (!spin) {
        this.put(nut, new THREE.TorusGeometry(86, 9, 14, 64).rotateX(Math.PI / 2), 'dark', 0, 46, 0);
        for (let i = 0; i < 3; i++) { const a = (i / 3) * Math.PI * 2; this.put(nut, P.rod([Math.sin(a) * 24, 46, Math.cos(a) * 24], [Math.sin(a) * 84, 46, Math.cos(a) * 84], 5), 'steel'); }
        this.mark('升降手輪', nut, 90, 46, 0);
      }
      this.tick.push((p) => { const a = (p.lift / d.lead) * Math.PI * 2; if (spin) this.screwYaw = a; else nut.rotation.y = -a; });
      this.mark(`梯形螺桿 Tr36×${d.lead}`, this.mount, 18, -20, 0);
      this.mark('青銅螺帽', nut, 25, 20, 0);
    }
    if (s.lift.type === 'fixed' && ['star', 'disc'].includes(s.base.type)) this.put(base, P.rod([0, y0, 0], [0, d.mount0, 0], 24, 20), 'frame');
  }

  // ── 傾仰 ──
  buildTilt() {
    const { d } = this;
    const { s } = d;
    const M = this.mount;
    const t = d.tilt;
    const slide = s.extras.depthSlide ? 14 : 0;
    const pan = d.hm - slide - 4;
    const legs = ['legs', 'rocker'].includes(s.base.type) && !d.hub;
    const seat = this.seatBody;
    if (!t || t.kind === 'prop' || t.kind === 'recliner') {
      if (!legs) {
        const scis = s.base.type === 'scissor';
        if (!scis) this.put(M, P.lathe([[0, -2], [32, -2], [70, 5], [70, 10], [0, 10]], 40), 'frame');
        this.put(seat, P.box(d.W * 0.62, 8, d.D * 0.62, 3), 'case', 0, pan, 0);
        this.put(seat, P.box(110, 12, 110, 3), 'case', 0, pan - 8, 0);
      }
    }
    if (slide) this.buildSlide(pan);

    if (t?.kind === 'sync') {
      const [cz, cy] = t.C0;
      for (const x of [-44, 44]) {
        // 側板前端開斜滑槽
        const sh = new THREE.Shape([[-28, 2], [cz + 16, 2], [cz + 16, cy + 8], [cz - 34, cy + 11], [30, 42], [8, 40], [-28, 22]].map(([a, b]) => new THREE.Vector2(a, b)));
        const [ux, uy] = t.u;
        const slot = new THREE.Path();
        const c = Math.atan2(uy, ux);
        slot.absarc(cz + 2, cy, 5.4, c + Math.PI / 2, c - Math.PI / 2, true);
        slot.absarc(cz + 2 + ux * 24, cy + uy * 24, 5.4, c - Math.PI / 2, c + Math.PI / 2, true);
        sh.holes.push(slot);
        this.put(M, new THREE.ExtrudeGeometry(sh, { depth: 4, bevelEnabled: false }).rotateY(-Math.PI / 2), 'case', x + 2);
      }
      this.put(M, P.box(88, 5, cz + 40, 2), 'case', 0, 3, (cz - 12) / 2);
      this.pin(M, t.A, -52, 52, 7);
      const back = this.backBody;
      const mid = [(t.A[0] + t.B0[0]) / 2, 0];
      const la = angleOf(t.A, t.B0);
      for (const x of [-34, 34]) { const l = this.put(back, P.linkPlate(dist(t.A, t.B0), 24, 6, 6), 'move', x, t.A[1], t.A[0]); l.rotation.x = -la; }
      const lv = this.put(back, P.linkPlate(dist(t.A, t.S2), 18, 14, 4), 'move', 0, t.A[1], t.A[0]);
      lv.rotation.x = -angleOf(t.A, t.S2);
      this.pin(back, t.B0, -46, 46, 5);
      for (const x of [-42, 42]) {
        this.put(seat, P.box(5, 28, 26, 2), 'steel', x, pan - 9, t.B0[0]);
        this.put(seat, P.box(5, 26, 26, 2), 'steel', x * 0.88, pan - 9, cz);
      }
      this.pin(seat, t.C0, -50, 50, 5, 'move');
      this.put(seat, P.box(d.W * 0.6, 5, d.D * 0.62, 2), 'case', 0, pan, 0);
      const sp = this.coil(M, t.S1, t.S2, 9, 2.2, 9);
      const knob = this.put(M, P.rod([0, t.S1[1], cz - 26], [0, t.S1[1], cz + 34], 5), 'steel');
      this.put(M, P.rod([0, t.S1[1], cz + 26], [0, t.S1[1], cz + 52], 17, 17, 10), 'dark');
      this.tick.push((p) => {
        const r = solveTilt(d, p.recline);
        this.drive(back, t.A, t.A, r.back);
        this.drive(seat, t.B0, r.B, r.seat);
        sp.userData.set(t.S1, r.S2);
      });
      this.mark('主軸 A', M, 52, t.A[1], t.A[0]);
      this.mark('座後銷 B', back, 46, t.B0[1], t.B0[0]);
      this.mark('滾輪滑槽 C', seat, 50, cy, cz);
      this.mark('回正彈簧', sp, 9, 40, 0);
      this.mark('張力旋鈕', knob, 0, t.S1[1], cz + 52);
      void mid;
    }
    if (t?.kind === 'center') {
      this.put(M, P.profile([[-76, 0], [88, 0], [90, 42], [56, 42], [30, 20], [-76, 16]], 92, 3), 'case');
      this.pin(M, t.A, -56, 56, 8);
      for (const x of [-52, 52]) this.put(seat, P.profile([[50, pan], [90, pan], [82, 24], [58, 24]], 6, 1), 'move', x);
      this.put(seat, P.box(d.W * 0.52, 6, d.D * 0.6, 2), 'case', 0, pan + 1, 0);
      const sp = this.coil(M, t.S1, t.S2, 15, 3, 6);
      const move = (g, a) => this.drive(g, t.A, t.A, a);
      this.tick.push((p) => {
        const r = solveTilt(d, p.recline);
        move(seat, r.seat);
        if (this.backBody !== seat) move(this.backBody, r.back);
        sp.userData.set(t.S1, r.S2);
      });
      this.mark('膝側主軸', M, 56, t.A[1], t.A[0]);
      this.mark('回正彈簧', sp, 15, 30, 0);
    }
    if (t?.kind === 'prop' || t?.kind === 'recliner') {
      const y = t.kind === 'prop' ? 235 : 150;
      this.sideX = Math.max(d.W / 2, P.halfWidth(s.back.outline, s.back.width, s.back.height, s.back.corner, Math.min(y, s.back.height * 0.8))) + 14;
      this.armX = Math.max(this.armX, this.sideX + 34);
    }
    if (t?.kind === 'prop') {
      const X = this.sideX;
      const end = t.notches.at(-1) - 40;
      const z1 = -d.D / 2 + 70;
      const ry = t.railY;
      const back = this.backBody;
      const rods = [];
      for (const sx of [-1, 1]) {
        // 齒條：每個齒槽前壁垂直，擋住撐桿往前滑
        const pts = [[z1, ry - 24], [z1, ry + 6]];
        for (const n of t.notches) pts.push([n + 9, ry + 10], [n + 7, ry - 5], [n - 5, ry - 5], [n - 16, ry + 5]);
        pts.push([end, ry + 5], [end, ry - 24]);
        this.put(M, P.profile(pts, 18, 1), 'rack', sx * X);
        this.put(M, P.box(X - d.W / 2 + 60, 16, 26, 2), 'frame', sx * (X + d.W / 2 - 60) / 2, ry - 14, z1 - 16);
        const l = this.link(M, t.L, sx * (X + 0), 14, 7, 'move', 3.5);
        rods.push(l);
        const Q0 = solveTilt(d, 0).Q;
        this.pin(back, Q0, sx * (X - 60), sx * (X + 8), 5);
        this.pin(back, t.P, sx * (X - 70), sx * (X - 2), 6);
        this.put(M, P.linkPlate(t.P[1] - ry + 6, 26, 6, 5).rotateX(-Math.PI / 2), 'case', sx * (X - 8), ry - 6, t.P[0]);
      }
      const tail = this.pin(M, [0, 0], -X - 8, X + 8, 5, 'move');
      this.tick.push((p) => {
        const r = solveTilt(d, p.recline);
        this.drive(back, t.P, t.P, r.back);
        rods.forEach((l) => l.userData.set(r.Q, r.T));
        tail.position.set(0, r.T[1], r.T[0]);
      });
      this.mark('椅背樞軸 P', M, X, t.P[1], t.P[0]);
      this.mark('撐桿', rods[1], 6, 0, t.L * 0.45);
      this.mark('五段齒條', M, X + 9, ry, end + 30);
    }
    if (t?.kind === 'recliner') this.buildRecliner();
  }
  buildRecliner() {
    const { d } = this;
    const t = d.tilt;
    const M = this.mount;
    const X = this.sideX;
    const back = this.backBody;
    const leg = this.body(V(0, 0, 170));
    const rods = [];
    const [, sy] = t.S;
    for (const sx of [-1, 1]) {
      const lv = this.put(back, P.linkPlate(dist(t.P, t.Q0), 26, 6, 5), 'move', sx * X, t.P[1], t.P[0]);
      lv.rotation.x = -angleOf(t.P, t.Q0);
      const up = this.put(back, P.linkPlate(150, 26, 6, 5), 'move', sx * X, t.P[1], t.P[0]);
      up.rotation.x = -(Math.PI / 2 + d.lean * RAD);
      const bw = Math.min(d.s.back.width / 2, X) - 110;
      this.pin(back, t.P, sx * bw, sx * (X + 8), 6);
      const o = rot([0, 150], d.lean * RAD);
      this.pin(back, [t.P[0] + o[0], t.P[1] + o[1]], sx * bw, sx * (X + 5), 5);
      const cr = this.put(leg, P.linkPlate(t.r, 24, 6, 5), 'move', sx * (X - 8), sy, t.S[0]);
      cr.rotation.x = -angleOf(t.S, t.R0);
      this.pin(leg, t.S, sx * (d.W / 2 - 40), sx * (X + 2), 6);
      this.pin(leg, t.R0, sx * (X - 14), sx * (X + 6), 4);
      this.put(leg, P.box(8, d.legLen * 0.7, 24, 2), 'steel', sx * (d.W / 2 - 36), sy - d.legLen * 0.35, t.S[0] + 6);
      rods.push(this.link(M, t.rod, sx * X, 18, 5, 'steel', 4));
      // 樞軸座：座框側板
      this.put(M, P.profile([[t.P[0] - 14, t.P[1] - 4], [t.P[0] - 14, t.P[1] + 14], [t.P[0] + 14, t.P[1] + 14], [t.P[0] + 40, 40], [t.S[0] - 30, 40], [t.S[0] + 12, sy + 14], [t.S[0] + 12, sy - 14], [t.S[0] - 30, 18], [t.P[0] + 10, 18]], 5, 0.5), 'case', sx * (X - 16));
      this.put(M, P.box(X - d.W * 0.28, 10, 34, 2), 'case', sx * (X - 16 + d.W * 0.28) / 2, 20, 30);
    }
    const lw = d.W - 60;
    const ll = d.legLen - 24;
    const g = P.pad(P.outline([1, 1, 1, 1, 1, 1], lw, ll, 60), 58, { dome: 6 });
    this.put(leg, g, 'soft', 0, sy - d.legLen + 4, t.S[0] + 64);
    this.tick.push((p) => {
      const r = solveTilt(d, p.recline);
      this.drive(back, t.P, t.P, r.back);
      this.drive(leg, t.S, t.S, r.leg);
      rods.forEach((l) => l.userData.set(r.Q, r.R));
    });
    this.legBody = leg;
    this.mark('椅背樞軸 P', M, X, t.P[1], t.P[0]);
    this.mark('搖臂', back, X + 3, (t.P[1] + t.Q0[1]) / 2, (t.P[0] + t.Q0[0]) / 2);
    this.mark('連動拉桿', rods[1], 3, 0, t.rod * 0.5);
    this.mark('腿靠曲柄', leg, X, (sy + t.R0[1]) / 2, (t.S[0] + t.R0[0]) / 2);
  }
  buildSlide(pan) {
    const { d } = this;
    for (const x of [-d.W * 0.24, d.W * 0.24]) {
      this.put(this.seatBody, P.box(26, 8, d.D * 0.66, 1.5), 'steel', x, pan + 6, 0);
      this.put(this.seatPad, P.box(18, 8, d.D * 0.6, 1.5), 'move', x, pan + 11, 0);
      for (let i = 0; i < 7; i++) this.put(this.seatBody, P.rod([x + 13, pan + 6, i * 10 - 30], [x + 15, pan + 6, i * 10 - 30], 2.6), 'dark');
    }
    const lv = this.add(this.seatPad, new THREE.Group());
    lv.position.set(d.W * 0.24, pan + 12, 0);
    this.put(lv, P.tube([[0, 0, 0], [d.W * 0.2, -4, 0], [d.W * 0.26 + 10, -4, 0]], 4, 10, 20), 'steel');
    this.put(lv, P.box(44, 8, 34, 3), 'dark', d.W * 0.26 + 6, -4, 0);
    this.tick.push((p) => { this.seatPad.position.z = p.depth; lv.rotation.z = 0.12 * p.actDepth; });
    this.mark('座深滑軌', this.seatBody, d.W * 0.24 + 13, pan + 6, d.D * 0.3, 'depth');
    this.mark('座深卡榫', lv, d.W * 0.26 + 20, 0, 0, 'depth');
  }

  // ── 摺疊 ──
  buildFold() {
    const { d } = this;
    const { s } = d;
    const M = this.world;
    const o = foldSolve(d.fold, 0);
    const r = s.mat.frame === 'wood' ? 12 : 10.5;
    const X1 = d.W / 2 + 14;
    const X2 = d.W / 2 - 28;
    this.mount.position.y = 0;
    M.add(this.seatBody, this.backBody);
    const f1 = this.backBody;
    const f2 = this.body(V(0, 0, -160), M);
    const lean = d.lean * RAD;
    const H = 128 + s.back.height;
    const up = (y) => { const q = rot([0, y], lean); return [o.A[0] + q[0], o.A[1] + q[1]]; };
    for (const sx of [-1, 1]) {
      const T = up(H - 14);
      this.put(f1, P.tube([[sx * X1, 8, o.F1[0]], [sx * X1, o.A[1], o.A[0]], [sx * X1, T[1], T[0]]], r, 90, 90), 'rack');
      this.put(f1, P.rod([sx * X1, 0, o.F1[0]], [sx * X1, 14, o.F1[0] - 8], r + 3), 'dark');
      this.put(f2, P.rod([sx * X2, 8, o.F2[0]], [sx * X2, o.B[1], o.B[0]], r), 'rack');
      this.put(f2, P.rod([sx * X2, 0, o.F2[0]], [sx * X2, 14, o.F2[0] + 8], r + 3), 'dark');
      this.pin(f1, o.X, sx * (X2 - 14), sx * (X1 + 14), 5, 'bronze');
      this.pin(f1, o.A, sx * (X2 - 8), sx * (X1 + 13), 5, 'bronze');
      this.pin(f2, o.B, sx * (X2 - 14), sx * (X2 + 18), 5, 'move');
      // 滑槽固定在座板下
      const zs = o.A[0] + foldSolve(d.fold, 1).slide - 14;
      this.put(this.seatBody, P.box(5, 18, o.B[0] - zs + 22, 1.5), 'steel', sx * (X2 + 15), o.B[1], (o.B[0] + zs) / 2 + 4);
      this.put(this.seatBody, P.box(6, 24, 26, 2), 'steel', sx * (X1 - 14), o.A[1], o.A[0]);
    }
    this.put(f1, P.rod([-X1, 70, o.F1[0] - 60 * Math.tan(o.p)], [X1, 70, o.F1[0] - 60 * Math.tan(o.p)], 7), 'frame');
    this.put(f2, P.rod([-X2, 70, o.F2[0] + 62 * Math.tan(o.q)], [X2, 70, o.F2[0] + 62 * Math.tan(o.q)], 7), 'frame');
    this.tick.push((p) => {
      const q = foldSolve(d.fold, p.fold / 100);
      this.drive(f1, o.X, q.X, q.p - o.p);
      this.drive(f2, o.X, q.X, o.q - q.q);
      this.drive(this.seatBody, o.A, q.A, q.seat);
    });
    this.mark('交叉軸 X', f1, X1 + 14, o.X[1], o.X[0]);
    this.mark('座後銷 A', f1, X1 + 13, o.A[1], o.A[0]);
    this.mark('滑槽銷 B', f2, X2 + 18, o.B[1], o.B[0]);
    this.foldBack = { O: o.A, y0: 128, X: X1 };
    this.seatY = o.A[1] + 8;
  }

  // ── 座面 ──
  buildSeat() {
    const { d } = this;
    const { s } = d;
    if (s.back.type === 'shell') return this.buildShell();
    const { W, D, T } = d;
    const y = (this.seatY ?? d.hm) + T / 2;
    const pts = P.outline(s.seat.outline.slice().reverse(), W, D, s.seat.corner);
    const fall = Math.min(22, T * 0.5);
    const bend = (x, v) => -fall * Math.max(0, 1 - v / 90) ** 2;
    const place = (g) => g.rotateX(-Math.PI / 2).translate(0, y, D / 2);
    if (s.seat.style === 'mesh') {
      const ring = pts.map((p) => V(p.x * 0.97, p.y * 0.97 + D * 0.015, bend(p.x, p.y)));
      this.put(this.seatPad, place(P.spline(ring, 11, true)), 'frame');
      this.put(this.seatPad, place(P.pad(pts.map((p) => new THREE.Vector2(p.x * 0.96, p.y * 0.96 + D * 0.02)), 2, { dish: s.seat.dish + 6, bend })), 'mesh');
    } else {
      const ply = s.seat.style === 'ply';
      const g = P.pad(pts, T, { dish: s.seat.dish, dome: ply ? 0 : Math.min(8, T * 0.1), bend, edge: ply ? Math.min(9, T / 2) : T * 0.48 });
      this.put(this.seatPad, place(g), ply ? 'ply' : 'soft');
      if (!ply && T > 40) {
        // 滾邊
        const e = pts.map((p) => V(p.x * 1.002, p.y * 1.002, bend(p.x, p.y) + T * 0.02));
        this.put(this.seatPad, place(P.spline(e, 2.6, true, 200)), 'soft');
      }
    }
  }
  buildShell() {
    const { d } = this;
    const { s } = d;
    const lean = d.lean * RAD;
    const r = 95;
    const y0 = d.hm + s.seat.dish + 7;
    const zr = -d.D / 2;
    const path = new THREE.CurvePath();
    const v2 = (z, y) => V(0, y, z);
    const turn = Math.PI / 2 - lean;
    const k = r * Math.tan(turn / 2);
    const dir = [-Math.sin(lean), Math.cos(lean)];
    const H = s.back.height;
    path.add(new THREE.QuadraticBezierCurve3(v2(d.D / 2, y0 - 16), v2(d.D / 2 - 40, y0 + 6), v2(d.D / 2 - 100, y0)));
    path.add(new THREE.LineCurve3(v2(d.D / 2 - 100, y0), v2(zr + k, y0 - 4)));
    path.add(new THREE.CubicBezierCurve3(v2(zr + k, y0 - 4), v2(zr + k * 0.4, y0 - 6), v2(zr + dir[0] * k * 0.4, y0 + dir[1] * k * 0.4), v2(zr + dir[0] * k, y0 + dir[1] * k)));
    path.add(new THREE.LineCurve3(v2(zr + dir[0] * k, y0 + dir[1] * k), v2(zr + dir[0] * H, y0 + dir[1] * H + 10)));
    const total = path.getLength();
    const seatL = d.D - 30;
    const fn = (u, v) => {
      const l = u * total;
      const p = path.getPointAt(Math.min(0.9999, Math.max(0.0001, u)));
      const t = path.getTangentAt(Math.min(0.9999, Math.max(0.0001, u)));
      const f = l / total;
      const sf = Math.min(1, l / seatL);
      const bf = Math.min(1, Math.max(0, (l - seatL) / (total - seatL)));
      const mix = THREE.MathUtils.smoothstep(l, seatL - 90, seatL + 90);
      const w = P.lerp(d.W / 2 * P.widthAt(s.seat.outline.slice().reverse(), sf), s.back.width / 2 * P.widthAt(s.back.outline, bf), mix);
      const e = Math.min(l * (s.back.corner / s.seat.corner), total - l);
      const c = Math.min(s.back.corner, w * 0.95);
      const hw = Math.max(2, e < c ? w - c + Math.sqrt(Math.max(0, c * c - (c - e) ** 2)) : w);
      const x = (v * 2 - 1);
      const n = [t.z === 0 ? 0 : t.y, -t.z]; // 朝坐的人那一側:[z, y]
      const curl = (P.lerp(0.28, 1, mix) * s.back.wrap + 6) * Math.abs(x) ** 2.4 * Math.min(1, hw / w);
      const lum = s.back.lumbar * Math.exp(-(((l - seatL - 150) / 90) ** 2));
      const off = curl + lum - s.seat.dish * (1 - x * x) * (1 - mix);
      return V(x * hw, p.y + n[1] * off, p.z + n[0] * off);
    };
    this.put(this.seatPad, P.sheet(fn, 9, 110, 36), 'shell');
    this.shellLean = lean;
    this.backLocal = this.add(this.backBody, new THREE.Group());
    this.backLocal.position.set(0, y0, zr);
    this.backLocal.rotation.x = -lean;
    if (s.extras.headrest) this.buildHead(H + 20, 0);
  }

  // ── 椅背 ──
  buildBack() {
    const { d } = this;
    const { s } = d;
    const b = s.back;
    if (b.type === 'shell') return;
    const own = ['slats', 'spindles'].includes(b.type);
    const T = own || b.type === 'mesh' ? 20 : b.thick;
    const H = b.height;
    const y0 = this.foldBack ? this.foldBack.y0 : own ? 10 : 14;
    const O = this.foldBack ? this.foldBack.O : [-d.D / 2 + (own && !['prop', 'recliner'].includes(s.tilt.type) ? 20 : 0), d.hm + d.T - 8];
    const L = this.add(this.backBody, new THREE.Group());
    this.backLocal = L;
    L.position.set(0, O[1], O[0]);
    L.rotation.x = -d.lean * RAD;
    const cz = own ? 0 : -T / 2 + 8;
    const hw = b.width / 2;
    const bend = (x, y) => cz + b.wrap * Math.min(1.4, (x / hw) ** 2) * (0.3 + 0.7 * THREE.MathUtils.smoothstep(y, 0, 220)) + b.lumbar * Math.exp(-(((y - 150) / 95) ** 2)) - b.lumbar * 0.3;
    this.bend = bend;
    const pts = P.outline(b.outline, b.width, H, b.corner);
    const at = (g) => g.translate(0, y0, 0);
    const frame = this.d.s.mat.frame;
    if (b.type === 'pad') {
      this.put(L, at(P.pad(pts, T, { dome: Math.min(12, T * 0.16), bend })), 'soft');
      if (T > 40) this.put(L, at(P.spline(pts.map((p) => V(p.x * 1.002, p.y, bend(p.x, p.y))), 2.6, true, 200)), 'soft');
    }
    if (b.type === 'mesh') {
      this.put(L, at(P.spline(pts.map((p) => V(p.x * 0.97, p.y, bend(p.x, p.y))), 11, true, 220)), 'frame');
      this.put(L, at(P.pad(pts.map((p) => new THREE.Vector2(p.x * 0.97, p.y)), 1.6, { bend })), 'mesh');
    }
    const half = (y) => P.halfWidth(b.outline, b.width, H, b.corner, y);
    const root = -(d.T + 8 + (['prop', 'recliner'].includes(s.tilt.type) ? -d.T : 14));
    if (b.type === 'slats') {
      const top = H - Math.min(b.corner, 40) * 0.6;
      for (const sx of [-1, 1]) {
        const line = [];
        for (let i = 0; i <= 14; i++) { const y = P.lerp(this.foldBack ? 0 : root - y0, top, i / 14); const x = Math.max(half(Math.min(H * 0.8, Math.max(H * 0.12, y))) - 14, 40); line.push(V(sx * x, y, bend(x, Math.max(0, y)) - 6)); }
        this.put(L, at(P.spline(line, frame === 'wood' ? 14 : 11, false, 80)), 'frame');
      }
      const n = b.count;
      const gap = (H - 40) / n;
      const h = Math.min(gap * 0.66, 78);
      for (let i = 0; i < n; i++) {
        const y = 34 + gap * (i + 0.5);
        const w = 2 * (half(Math.min(H * 0.85, y)) - 14);
        const last = i === n - 1;
        const hh = last ? h * 1.15 : h;
        const o = P.outline([1, 1, 1, 1, 1, 1], w + (last ? 26 : 0), hh, last ? hh * 0.45 : 8, 96).map((p) => new THREE.Vector2(p.x, p.y + y - hh / 2));
        this.put(L, at(P.pad(o, 13, { edge: 4, grain: 'x', bend: (x, v) => bend(x, v) + 6 })), 'frame');
      }
    }
    if (b.type === 'spindles') {
      const hoop = [];
      const right = pts.filter((p) => p.x > 0 && p.y > 2).sort((p, q) => p.y - q.y || q.x - p.x);
      const side = right.filter((p) => p.x > 6);
      hoop.push(V(side[0].x * 0.96, root - y0, bend(side[0].x, 0)));
      for (const p of side) hoop.push(V(p.x, Math.max(6, p.y), bend(p.x, p.y)));
      const full = [...hoop, ...hoop.slice().reverse().map((p) => V(-p.x, p.y, p.z))];
      this.put(L, at(P.spline(full, 12.5, false, 220)), 'frame');
      for (let i = 0; i < b.count; i++) {
        const f = (i / (b.count - 1)) * 2 - 1;
        const xt = f * half(H * 0.55) * 0.8;
        const xb = xt * 0.78;
        let yt = H;
        while (yt > H * 0.4 && half(yt) < Math.abs(xt)) yt -= 2;
        const line = [];
        for (let k = 0; k <= 8; k++) { const y = P.lerp(root - y0, yt - 4, k / 8); const x = P.lerp(xb, xt, k / 8); line.push(V(x, y, P.lerp(bend(0, 0), bend(xt, yt), Math.max(0, y) / yt))); }
        this.put(L, at(P.spline(line, 6.5, false, 40)), 'frame');
      }
    }
    this.buildSpine(L, y0, H, T, bend, own);
    if (s.extras.lumbar) {
      const w = b.width * 0.66;
      const front = b.type === 'mesh' ? -13 : T / 2 + 6;
      const g = this.add(L, new THREE.Group());
      const o = P.outline([0.86, 1, 1, 1, 1, 0.86], w, 96, 44, 80).map((p) => new THREE.Vector2(p.x, p.y - 48));
      this.put(g, P.pad(o, 20, { dome: 6, bend: (x, y) => bend(x, 150) + front + (y * 0 - 0) }), b.type === 'mesh' ? 'dark' : 'accentSoft');
      if (b.type === 'mesh') this.put(L, P.box(26, 220, 10, 3), 'case', 0, y0 + 190, bend(0, 150) - 32);
      this.tick.push((p) => { g.position.y = y0 + 132 + p.lumbar; });
      this.mark('棘輪腰靠', g, w / 2 - 10, 0, bend(w / 2, 150) + front, 'lumbar');
    }
    if (s.extras.headrest) this.buildHead(y0 + H, bend(0, H));
  }
  /** 椅背支撐:J 形脊、後柱或側板，依機構而定 */
  buildSpine(L, y0, H, T, bend, own) {
    const { d } = this;
    const { s } = d;
    const kind = s.tilt.type;
    if (this.foldBack) {
      const { X } = this.foldBack;
      for (const f of own ? [0.2, 0.85] : [0.25, 0.8]) this.put(L, P.rod([-X, y0 + H * f, -T / 2 - 4], [X, y0 + H * f, -T / 2 - 4], 6), 'frame');
      return;
    }
    if (kind === 'recliner' || kind === 'prop') {
      if (own) return;
      const x = this.sideX;
      for (const y of kind === 'prop' ? [0, 235] : [0, 150]) this.put(L, P.rod([-x, y, 0], [x, y, 0], 7), 'steel');
      return;
    }
    if (own && kind === 'fixed') return;
    // 背後的接點，換回機構座標
    const h = Math.min(H * 0.5, 270) + y0;
    const back = L.position;
    const lean = d.lean * RAD;
    const world = (z, y) => { const q = rot([z, y], lean); return [back.z + q[0], back.y + q[1]]; };
    const zb = bend(0, h - y0) - T / 2 - 14;
    const top = world(zb, h);
    const low = world(zb - 12, -10);
    const legs = ['legs', 'rocker'].includes(s.base.type) && !d.hub;
    const start = d.tilt?.kind === 'sync' ? [d.tilt.B0[0] + 4, d.tilt.B0[1] - 2] : [kind === 'center' ? -60 : legs ? -d.legTop[1] : -40, d.hm - 12 - (s.extras.depthSlide ? 14 : 0)];
    const single = (x, r, flat) => {
      const g = P.tube([[0, start[1], start[0]], [0, start[1], low[0] - 6], [0, top[1], top[0]]], r, 70, 80);
      g.scale(flat, 1, 1);
      this.put(this.backBody, g, 'frame', x);
    };
    if (legs && kind === 'fixed') { for (const sx of [-1, 1]) single(sx * s.back.width * 0.28, 10, 1); this.put(L, P.rod([-s.back.width * 0.28, h, zb], [s.back.width * 0.28, h, zb], 8), 'frame'); } else single(0, 13, 2.3);
    this.put(L, P.box(own ? s.back.width - 40 : 150, 70, 10, 4), 'frame', 0, h - 20, zb + 10);
  }
  buildHead(y, z) {
    const { d } = this;
    const g = this.add(this.backLocal, new THREE.Group());
    for (const x of [-36, 36]) {
      this.put(g, P.rod([x, -120, 0], [x, 46, 0], 5), 'steel', 0, 0, 0);
      this.put(this.backLocal, P.rod([x, y - 36, z - 14], [x, y + 4, z - 14], 9), 'dark');
      for (let i = 0; i < 7; i++) this.put(g, P.rod([x, -20 - i * 10, 0], [x, -18 - i * 10, 0], 5.4), 'dark');
    }
    const h = this.add(g, new THREE.Group());
    h.position.set(0, 46, 0);
    this.put(h, P.rod([-52, 0, 0], [52, 0, 0], 7), 'steel');
    const w = Math.min(300, d.s.back.width * 0.68);
    const o = P.outline([0.9, 1, 1, 1, 1, 0.9], w, 130, 56).map((p) => new THREE.Vector2(p.x, p.y - 50));
    this.put(h, P.pad(o, 46, { dome: 5, bend: (x) => 26 + 34 * (x / (w / 2)) ** 2 }), 'soft');
    this.tick.push((p) => { g.position.set(0, y + 28 + p.head, z - 14); h.rotation.x = p.headTilt * RAD; });
    this.mark('頭枕轉軸', h, 52, 0, 0, 'head');
    this.headTop = y + 180;
  }

  // ── 扶手 ──
  buildArms() {
    const { d } = this;
    const { s } = d;
    const kind = s.arms.type;
    const seat = this.seatBody;
    const pan = d.hm - 10 - (s.extras.depthSlide ? 14 : 0);
    const wood = s.mat.frame === 'wood';
    for (const sx of [-1, 1]) {
      const X = this.armX;
      const g = this.body(V(sx * 170, 0, 0), seat);
      if (kind === 'post') {
        const top = d.seatTop + 190;
        const sleeve = d.seatTop + 62;
        this.put(g, P.box(X - d.W * 0.2, 12, 60, 4), 'frame', sx * (X + d.W * 0.2) / 2, pan, -10);
        this.put(g, P.box(32, sleeve - pan + 6, 58, 8), 'frame', sx * X, (sleeve + pan) / 2 - 3, -10);
        const inner = this.add(g, new THREE.Group());
        this.put(inner, P.box(18, top - pan - 40, 40, 3), 'move', sx * X, (top + pan) / 2 - 2, -10);
        for (let i = 0; i <= 10; i++) this.put(inner, P.box(2, 3, 16, 0.5), 'dark', sx * (X + 9.4), sleeve - 12 - i * 10, -10);
        const o = P.outline([0.9, 1, 1, 1, 1, 0.94], 88, 250, 40, 80);
        this.put(inner, P.pad(o, 26, { dome: 3, edge: 11 }).rotateX(-Math.PI / 2), 'dark', sx * X, top - 13, 115);
        const btn = this.put(g, P.rod([0, 0, 0], [sx * 9, 0, 0], 9), 'bronze', sx * (X + 14), sleeve - 18, -10);
        this.tick.push((p) => { inner.position.y = p.arm; btn.position.x = sx * (X + 14 - 5 * p.actArm); });
        if (sx > 0) { this.mark('扶手按鈕', btn, 9, 0, 0, 'arm'); this.mark('10 段齒條', inner, X + 10, sleeve + 20, -10, 'arm'); }
      } else if (kind === 'loop') {
        const y0 = ['legs', 'rocker'].includes(s.base.type) && !d.hub ? 4 : pan;
        const y1 = d.seatTop + 200;
        const zf = Math.min(170, d.D / 2 - 40);
        const zb = -d.D / 2 + 60;
        const r = wood ? 13 : 11;
        this.put(g, P.tube([[sx * d.W * 0.3, y0, zb + 30], [sx * X, y0, zb + 30], [sx * X, y1, zb], [sx * X, y1, zf + 10], [sx * X, y0, zf - 20], [sx * d.W * 0.3, y0, zf - 20]], r, 46, 140), 'frame');
        const o = P.outline([0.8, 0.95, 1, 1, 1, 0.94], 62, zf - zb + 60, 28, 90);
        this.put(g, P.pad(o, 20, { edge: 8 }).rotateX(-Math.PI / 2), wood ? 'frame' : 'soft', sx * X, y1 + 14, zf + 36);
      } else {
        const h = d.T + 185;
        const o = P.outline([1, 1, 1, 1, 1, 1], d.D + 10, h, 70).map((p) => new THREE.Vector2(p.x, p.y));
        this.put(g, P.pad(o, 92, { dome: 5, edge: 34 }).rotateY(Math.PI / 2), 'soft', sx * (X + 14), d.hm, 5);
      }
    }
  }

  // ── 姿勢 ──
  setPose(p) {
    const { d } = this;
    const { s } = d;
    this.pose = p;
    for (const f of this.tick) f(p);
    let up = p.lift;
    if (s.lift.type === 'pins') {
      const k = 1 / Math.hypot(1, d.legOut, d.legOut);
      up = p.lift * k;
      for (const g of this.inner) g.position.set(...g.userData.u.map((c) => c * p.lift));
      const off = p.lift / d.pitch;
      const free = Math.abs(off - Math.round(off)) > 0.02 ? 1 : p.actLift;
      for (const b of this.buttons) b.position.x = -b.userData.sx * 7 * free;
    }
    if (!d.fold) this.mount.position.y = d.mount0 + up;
    this.up = up;
    this.mount.rotation.y = p.swivel * RAD + (this.screwYaw || 0);
    const r = rockSolve(s.base.rockR, s.base.type === 'rocker' ? p.rock * RAD : 0);
    if (s.base.type === 'rocker') {
      this.rocker.rotation.x = -r.a;
      const q = rot([0, s.base.rockR], r.a);
      this.rocker.position.set(0, r.c[1] - q[1], r.c[0] - q[0]);
    }
    if (this.explode) for (const [g, e] of this.spread) {
      if (g === this.baseBody) continue;
      const base = g.userData.base ??= g.position.clone();
      // drive() 每次都重設位置；沒有被驅動的群組用初始位置
      if (!this.driven?.has(g)) g.position.copy(base);
      g.position.addScaledVector(e, this.explode);
    }
  }
  setExplode(k) {
    if (!this.driven) {
      // 找出會被機構驅動的剛體
      const mark = this.spread.map(([g]) => { g.position.set(1e5, 0, 0); return g; });
      for (const f of this.tick) f(this.pose);
      this.driven = new Set(mark.filter((g) => g.position.x !== 1e5));
      for (const g of mark) if (!this.driven.has(g)) { g.position.set(0, 0, 0); g.userData.base = V(0, 0, 0); }
    }
    this.explode = k;
    if (!k) for (const [g] of this.spread) if (!this.driven.has(g)) g.position.set(0, 0, 0);
    this.setPose(this.pose);
  }
  /** 透視：外觀變透明，會動的零件上色。k = 0…1 */
  setXray(k) {
    const see = { soft: 0.1, accentSoft: 0.12, frame: 0.2, ply: 0.12, rack: 0.72, shell: 0.1, mesh: 0.1, dark: 0.35, case: 0.22 };
    for (const m of new Set(Object.values(this.m))) {
      const u = m.userData;
      if (u.role in see) {
        const on = k > 0.01;
        m.transparent = on || u.transparent;
        m.opacity = 1 + (see[u.role] - 1) * k;
        m.depthWrite = on ? false : !u.transparent;
      }
      if (u.role === 'move') { m.color.copy(u.color).lerp(new THREE.Color(accentFor(this.d.s.backdrop)), k); m.metalness = u.metalness * (1 - 0.8 * k); }
      m.needsUpdate = true;
    }
    this.xray = k;
    this.group.traverse((o) => { if (o.isMesh && o.material !== this.m.mesh) o.castShadow = !(k > 0.5 && o.material.userData.role in see); });
  }
  /** 座面最高點離地（世界座標 mm） */
  seatHeight() { return this.d.s.seat.height + (this.up || 0); }
  dispose() {
    this.group.traverse((o) => o.geometry?.dispose());
    for (const m of new Set(Object.values(this.m))) m.dispose();
    this.group.removeFromParent();
  }
}
void sub;
