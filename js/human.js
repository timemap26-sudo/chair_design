// 坐姿人偶：依身高比例生成，跟著座面、椅背、腿靠一起動。
import * as THREE from 'three';
import { RAD } from './kinematics.js';
import { solveTilt } from './checks.js';

const V = (x, y, z) => new THREE.Vector3(x, y, z);
const UP = V(0, 1, 0);

export class Human {
  constructor(chair) {
    const d = chair.d;
    this.chair = chair;
    this.H = d.s.person.height * 10;
    this.build = Math.sqrt(d.s.person.weight / (22 * (d.s.person.height / 100) ** 2)); // 胖瘦
    this.mat = new THREE.MeshStandardMaterial({ color: '#ece7df', roughness: 0.75 });
    this.group = new THREE.Group();
    chair.rocker.add(this.group);
    const { H, build: k } = this;
    const limb = (r1, r2, len) => {
      const g = new THREE.Group();
      const m = new THREE.Mesh(new THREE.CylinderGeometry(r2, r1, len, 20, 1), this.mat);
      m.position.y = len / 2;
      g.add(m);
      for (const [r, y] of [[r1, 0], [r2, len]]) { const s = new THREE.Mesh(new THREE.SphereGeometry(r, 20, 14), this.mat); s.position.y = y; g.add(s); }
      this.group.add(g);
      return g;
    };
    this.L = { thigh: H * 0.245, shin: H * 0.207, trunk: H * 0.285, upper: H * 0.172, fore: H * 0.155 };
    this.trunk = new THREE.Group();
    const tr = new THREE.Mesh(new THREE.CapsuleGeometry(H * 0.07, this.L.trunk - H * 0.1, 8, 28), this.mat);
    tr.scale.set(1.32 * k, 1, 0.92 * k);
    tr.position.y = this.L.trunk * 0.5;
    const pelvis = new THREE.Mesh(new THREE.SphereGeometry(H * 0.075, 24, 18), this.mat);
    pelvis.scale.set(1.3 * k, 0.85, 1.05 * k);
    const chest = new THREE.Mesh(new THREE.SphereGeometry(H * 0.078, 24, 18), this.mat);
    chest.scale.set(1.42 * k, 1.1, 0.95 * k);
    chest.position.y = this.L.trunk * 0.78;
    this.trunk.add(tr, pelvis, chest);
    this.group.add(this.trunk);
    this.head = new THREE.Group();
    const neck = new THREE.Mesh(new THREE.CylinderGeometry(H * 0.028, H * 0.034, H * 0.07, 18), this.mat);
    neck.position.y = H * 0.02;
    const skull = new THREE.Mesh(new THREE.SphereGeometry(H * 0.058, 28, 22), this.mat);
    skull.scale.set(0.82, 1.15, 0.98);
    skull.position.set(0, H * 0.105, H * 0.012);
    this.head.add(neck, skull);
    this.group.add(this.head);
    this.legs = [-1, 1].map((sx) => ({ sx, thigh: limb(H * 0.046 * k, H * 0.032 * k, this.L.thigh), shin: limb(H * 0.031 * k, H * 0.021, this.L.shin), foot: this.foot() }));
    this.arms = [-1, 1].map((sx) => ({ sx, upper: limb(H * 0.028 * k, H * 0.021 * k, this.L.upper), fore: limb(H * 0.021 * k, H * 0.015, this.L.fore), hand: this.hand() }));
    this.group.traverse((o) => { if (o.isMesh) { o.castShadow = true; o.receiveShadow = true; } });
  }
  foot() {
    const H = this.H;
    const m = new THREE.Mesh(new THREE.CapsuleGeometry(H * 0.024, H * 0.095, 6, 16).rotateX(Math.PI / 2).translate(0, -H * 0.016, H * 0.045), this.mat);
    this.group.add(m);
    return m;
  }
  hand() {
    const H = this.H;
    const m = new THREE.Mesh(new THREE.SphereGeometry(H * 0.026, 16, 12), this.mat);
    m.scale.set(0.75, 0.5, 1.5);
    this.group.add(m);
    return m;
  }
  aim(g, a, b) { g.position.copy(a); g.quaternion.setFromUnitVectors(UP, b.clone().sub(a).normalize()); }
  update(p) {
    const { chair, H, L } = this;
    const { d } = chair;
    const { s } = d;
    this.group.rotation.y = p.swivel * RAD;
    const t = solveTilt(d, p.recline);
    const my = d.fold ? 0 : chair.mount.position.y;
    const onSeat = (z, y) => V(0, y, z).applyEuler(chair.seatBody.rotation).add(chair.seatBody.position).add(V(0, my, 0));
    const top = (chair.seatY ?? d.hm) + d.T;
    const none = s.back.type === 'none';
    const b = none ? 0 : d.lean * RAD + t.back;
    // 臀部位置：讓軀幹剛好貼到椅背表面
    const gap = H * 0.066 * this.build + s.back.lumbar * 0.6 + (['slats', 'spindles'].includes(s.back.type) ? 30 : 6);
    const hy = H * 0.038;
    const zh = none ? -10 : -d.D / 2 + (gap - hy * Math.sin(b - t.seat)) / Math.cos(b - t.seat);
    const hip = onSeat(zh, top + hy);
    const along = V(0, Math.cos(b), -Math.sin(b));
    this.trunk.position.copy(hip);
    this.trunk.rotation.x = -b;
    const neck = hip.clone().addScaledVector(along, L.trunk);
    this.head.position.copy(neck);
    this.head.rotation.x = -b * (s.extras.headrest ? 0.8 : 0.55);

    const ankleMin = H * 0.045;
    for (const l of this.legs) {
      const a = t.seat * 0.6;
      const h = hip.clone().add(V(l.sx * H * 0.05, 0, 0));
      const knee = h.clone().add(V(l.sx * H * 0.02, Math.sin(a) * L.thigh, Math.cos(a) * L.thigh));
      const dy = knee.y - ankleMin;
      const floor = dy >= L.shin ? 0.05 : Math.acos(Math.max(0, dy / L.shin));
      const k = t.leg ? THREE.MathUtils.smoothstep(t.leg, 0, 0.5) : 0;
      const q = floor + ((t.leg || 0) - floor) * k;
      const ankle = knee.clone().add(V(0, -Math.cos(q) * L.shin, Math.sin(q) * L.shin));
      this.aim(l.thigh, h, knee);
      this.aim(l.shin, knee, ankle);
      l.foot.position.copy(ankle);
      l.foot.rotation.x = -(t.leg || 0) * k * 0.95;
    }
    const armTop = { none: 0, post: 190 + p.arm, loop: 224, block: 186 }[s.arms.type];
    for (const a of this.arms) {
      const sh = neck.clone().addScaledVector(along, -H * 0.035).add(V(a.sx * H * 0.112 * this.build, 0, 0));
      const hand = armTop ? onSeat(zh + H * 0.17, top + armTop + H * 0.018).add(V(a.sx * chair.armX, 0, 0)) : onSeat(zh + L.thigh * 0.72, top + H * 0.09).add(V(a.sx * H * 0.075, 0, 0));
      const dir = hand.clone().sub(sh);
      const D = Math.min(dir.length(), (L.upper + L.fore) * 0.985);
      dir.normalize();
      const c = (L.upper ** 2 + D * D - L.fore ** 2) / (2 * D);
      const h = Math.sqrt(Math.max(0, L.upper ** 2 - c * c));
      const pole = V(a.sx * 0.35, -0.5, -1);
      pole.addScaledVector(dir, -pole.dot(dir)).normalize();
      const el = sh.clone().addScaledVector(dir, c).addScaledVector(pole, h);
      const end = sh.clone().addScaledVector(dir, D);
      this.aim(a.upper, sh, el);
      this.aim(a.fore, el, end);
      a.hand.position.copy(end).add(V(0, 0, H * 0.03));
    }
  }
  setGhost(k) { this.mat.transparent = k > 0.01; this.mat.opacity = 1 - 0.78 * k; this.mat.depthWrite = k < 0.01; this.mat.needsUpdate = true; this.group.traverse((o) => { if (o.isMesh) o.castShadow = k < 0.5; }); }
  dispose() { this.group.traverse((o) => o.geometry?.dispose()); this.mat.dispose(); this.group.removeFromParent(); }
}
