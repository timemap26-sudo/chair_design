// 機構運動學：純函式，不依賴 three.js，可在 node 裡直接測試。
// 所有機構都在側視平面求解，點寫成 [z, y](z 朝前、y 朝上)，單位 mm、弧度。
// 角度正值 = 後仰（前端抬起）。

export const RAD = Math.PI / 180;
export const add = (a, b) => [a[0] + b[0], a[1] + b[1]];
export const sub = (a, b) => [a[0] - b[0], a[1] - b[1]];
export const dist = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]);
export const rot = ([z, y], a) => [z * Math.cos(a) - y * Math.sin(a), y * Math.cos(a) + z * Math.sin(a)];
export const rotAbout = (p, c, a) => add(c, rot(sub(p, c), a));
export const angleOf = (a, b) => Math.atan2(b[1] - a[1], b[0] - a[0]);

/** 兩圓交點;near 用來選連續的那一支。無解回傳 null(機構拆開了)。 */
export function circles(c1, r1, c2, r2, near) {
  const d = dist(c1, c2);
  if (d > r1 + r2 || d < Math.abs(r1 - r2) || d === 0) return null;
  const a = (r1 * r1 - r2 * r2 + d * d) / (2 * d);
  const h = Math.sqrt(Math.max(0, r1 * r1 - a * a));
  const u = [(c2[0] - c1[0]) / d, (c2[1] - c1[1]) / d];
  const m = [c1[0] + u[0] * a, c1[1] + u[1] * a];
  const p = [m[0] - u[1] * h, m[1] + u[0] * h];
  const q = [m[0] + u[1] * h, m[1] - u[0] * h];
  return dist(p, near) <= dist(q, near) ? p : q;
}

const wrap = (a) => Math.atan2(Math.sin(a), Math.cos(a));

// ── 同步傾仰：椅背繞底盤主軸 A 轉；座墊後端銷接在椅背架 B，前端滾輪 C 走底盤滑槽 ──
export function syncDesign({ depth, hm, ratio }) {
  const A = [25, 28];
  const cz = Math.min(depth / 2 - 60, 165);
  const d = (ratio * (cz - A[0])) / (1 - ratio);
  const B0 = [A[0] - d, hm - 14];
  const C0 = [cz, hm - 16];
  const slot = 12 * RAD; // 滑槽往後上斜，讓後仰時前緣幾乎不抬
  return { kind: 'sync', A, B0, C0, L: dist(B0, C0), u: [-Math.cos(slot), Math.sin(slot)], S1: [cz - 26, 10], S2: [A[0], A[1] - 18] };
}
export function syncSolve(m, phi) {
  const B = rotAbout(m.B0, m.A, phi);
  // |C0 + s·u − B| = L
  const w = sub(m.C0, B);
  const b = w[0] * m.u[0] + w[1] * m.u[1];
  const c = w[0] * w[0] + w[1] * w[1] - m.L * m.L;
  const disc = b * b - c;
  if (disc < 0) return null;
  const r = Math.sqrt(disc);
  const s = Math.abs(-b + r) < Math.abs(-b - r) ? -b + r : -b - r;
  const C = [m.C0[0] + s * m.u[0], m.C0[1] + s * m.u[1]];
  return { B, C, s, seat: wrap(angleOf(B, C) - angleOf(m.B0, m.C0)), back: phi, S2: rotAbout(m.S2, m.A, phi) };
}

// ── 單軸傾仰：座與背一起繞膝側的單一主軸 ──
export function centerDesign() {
  const A = [70, 34];
  return { kind: 'center', A, S1: [-48, 4], S2: [-48, 70] };
}
export const centerSolve = (m, phi) => ({ seat: phi, back: phi, S2: rotAbout(m.S2, m.A, phi) });

// ── 撐桿齒條（莫里斯躺椅）:椅背繞 P 轉，撐桿 Q–T 的尾端卡進座框後方的齒槽 ──
export function propDesign({ depth, hm, thick, lean, max, steps }) {
  const P = [-depth / 2, hm + thick - 8];
  const q = 235;
  const railY = 8;
  const v = (b) => q * Math.cos(b) + P[1] - railY;
  const L = v(lean * RAD) * 1.04;
  const m = { kind: 'prop', P, q, railY, L, lean: lean * RAD, steps };
  m.notches = Array.from({ length: steps }, (_, i) => propTip(m, ((max * i) / (steps - 1)) * RAD, 0)[0]);
  return m;
}
const propQ = (m, phi) => add(m.P, [-m.q * Math.sin(m.lean + phi), m.q * Math.cos(m.lean + phi)]);
function propTip(m, phi, lift) {
  const Q = propQ(m, phi);
  const dy = Q[1] - m.railY - lift;
  return [Q[0] - Math.sqrt(Math.max(0, m.L * m.L - dy * dy)), m.railY + lift];
}
export function propSolve(m, phi, max) {
  const f = (phi / (max || 1)) * (m.steps - 1);
  const lift = 11 * Math.abs(Math.sin(Math.PI * f)); // 換齒時尾端越過齒尖
  return { Q: propQ(m, phi), T: propTip(m, phi, lift), back: phi, seat: 0, notch: Math.round(f) };
}

// ── 連動腿靠（四連桿）:椅背下方搖臂 P–Q → 拉桿 Q–R → 腿靠曲柄 R–S ──
export function reclinerDesign({ depth, hm, thick, max, swing = 76 }) {
  const P = [-depth / 2, hm + thick - 8];
  const S = [depth / 2 - 6, 46];
  const l = P[1] - 4;
  const m = max * RAD;
  const Q0 = add(P, rot([0, -l], -m / 2));
  const make = (r) => {
    const R0 = add(S, rot([0, -r], (-swing / 2) * RAD));
    return { kind: 'recliner', P, S, Q0, R0, r, rod: dist(Q0, R0) };
  };
  // 二分搜尋曲柄長度，讓椅背躺到底時腿靠剛好抬到 swing
  let lo = 18;
  let hi = 260;
  for (let i = 0; i < 40; i++) {
    const r = (lo + hi) / 2;
    const s = reclinerSolve(make(r), m);
    if (!s || s.leg > swing * RAD) lo = r;
    else hi = r;
  }
  return make(hi);
}
export function reclinerSolve(m, phi) {
  let R = m.R0;
  let Q = m.Q0;
  const n = Math.max(1, Math.ceil(Math.abs(phi) / 0.03));
  for (let i = 1; i <= n; i++) {
    // 小步追蹤，避免跳到另一支解
    Q = rotAbout(m.Q0, m.P, (phi * i) / n);
    const next = circles(Q, m.rod, m.S, m.r, R);
    if (!next) return null;
    R = next;
  }
  const mu = Math.abs(wrap(angleOf(R, Q) - angleOf(R, m.S)));
  return { Q, R, back: phi, seat: 0, leg: wrap(angleOf(m.S, R) - angleOf(m.S, m.R0)), mu: Math.min(mu, Math.PI - mu) };
}

// ── 剪刀升降：後端銷固定、前端在滑軌走，導螺桿拉近兩端就升高 ──
export function scissorDesign({ low, high }) {
  const L = high / Math.sin(66 * RAD);
  const z0 = -(L * Math.cos(Math.asin(low / L))) / 2;
  return { kind: 'scissor', L, z0 };
}
export function scissorSolve(m, h) {
  const th = Math.asin(h / m.L);
  const x = m.L * Math.cos(th);
  return { th, x, a: [m.z0, 0], b: [m.z0 + x, 0], c: [m.z0, h], d: [m.z0 + x, h] };
}

// ── 摺疊：前腳桿與後腳桿交叉於 X，座板後端銷在前腳桿 A，前端在座下滑槽 B ──
export function foldDesign({ under, depth }) {
  const up = under * 0.44;
  const X = under - up;
  const sum = (depth - 80) / up;
  const t1 = sum * 0.41;
  const t2 = sum * 0.59;
  const s1 = Math.hypot(1, t1);
  const s2 = Math.hypot(1, t2);
  const m = { kind: 'fold', a: up * s1, b: up * s2, f1: X * s1, f2: X * s2, open: Math.atan(t1) + Math.atan(t2), min: 9 * RAD };
  const o = foldSolve(m, 0);
  m.shift = -(o.A[0] + o.B[0]) / 2; // 打開時座面置中
  return m;
}
export function foldSolve(m, k) {
  const g = m.open + (m.min - m.open) * k;
  // 前腳桿與鉛垂夾 p、後腳桿夾 g−p，兩腳都要踩地:f1 cos p = f2 cos(g−p)
  const p = Math.atan2(m.f1 - m.f2 * Math.cos(g), m.f2 * Math.sin(g));
  const q = g - p;
  const h = m.f1 * Math.cos(p);
  const s = m.shift || 0;
  const X = [s, h];
  const A = [s - m.a * Math.sin(p), h + m.a * Math.cos(p)];
  const B = [s + m.b * Math.sin(q), h + m.b * Math.cos(q)];
  return { g, p, q, X, A, B, F1: [s + m.f1 * Math.sin(p), 0], F2: [s - m.f2 * Math.sin(q), 0], seat: angleOf(A, B), slide: dist(A, B) };
}

// ── 搖椅：圓弧滾動、不打滑 ──
export const rockSolve = (R, a) => ({ c: [-R * a, R], a });
/** 小角度滾動週期（秒）。hc 重心高、R 弧半徑，單位 mm;重心高過弧心則不穩定。 */
export function rockPeriod(R, hc, k = 260) {
  if (R <= hc) return Infinity;
  return (2 * Math.PI * Math.sqrt((k * k + hc * hc) / (9810 * (R - hc))));
}
