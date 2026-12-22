// 幾何積木：軟墊、曲面板、管件、連桿板、彈簧、螺桿。單位 mm。
import * as THREE from 'three';

const V3 = THREE.Vector3;
export const lerp = (a, b, t) => a + (b - a) * t;

/** 6 個控制點 → 平滑的半寬曲線 */
export function widthAt(ctrl, v) {
  const n = ctrl.length - 1;
  const x = Math.min(0.99999, Math.max(0, v)) * n;
  const i = Math.floor(x);
  const t = x - i;
  const p = (k) => ctrl[Math.min(n, Math.max(0, k))];
  const [a, b, c, d] = [p(i - 1), p(i), p(i + 1), p(i + 2)];
  return 0.5 * (2 * b + (c - a) * t + (2 * a - 5 * b + 4 * c - d) * t * t + (3 * b - a - 3 * c + d) * t ** 3);
}
/** 加上兩端圓角後的半寬（mm）;y 從 0 到 len */
export function halfWidth(ctrl, W, len, corner, y) {
  const hw = (W / 2) * widthAt(ctrl, y / len);
  const e = Math.min(y, len - y);
  const r = Math.min(corner, len / 2, hw);
  if (e >= r) return hw;
  return hw - r + Math.sqrt(Math.max(0, r * r - (r - Math.max(0, e)) ** 2));
}
/** 封閉外輪廓，等弧長取樣。y 從 0 到 len */
export function outline(ctrl, W, len, corner, count = 112) {
  const right = [];
  const N = 140;
  for (let i = 0; i <= N; i++) {
    const y = (len * (1 - Math.cos((Math.PI * i) / N))) / 2;
    right.push(new THREE.Vector2(halfWidth(ctrl, W, len, corner, y), y));
  }
  const pts = [new THREE.Vector2(0, 0), ...right, new THREE.Vector2(0, len), ...right.slice().reverse().map((p) => new THREE.Vector2(-p.x, p.y))];
  const s = [0];
  for (let i = 1; i <= pts.length; i++) s.push(s[i - 1] + pts[i % pts.length].distanceTo(pts[i - 1]));
  const total = s.at(-1);
  const out = [];
  let j = 0;
  for (let i = 0; i < count; i++) {
    const t = (total * i) / count;
    while (s[j + 1] < t) j++;
    out.push(pts[j].clone().lerp(pts[(j + 1) % pts.length], (t - s[j]) / (s[j + 1] - s[j] || 1)));
  }
  return out;
}

/**
 * 軟墊／薄板：輪廓在 xy 平面、厚度沿 z，邊緣倒圓，再經過 bend(x,y) → z 位移。
 * dome 讓正面鼓起,dish 讓正面凹下。
 */
export function pad(pts, thick, { edge = thick * 0.48, dome = 0, dish = 0, bend = () => 0, grain = 'y' } = {}) {
  const c = new THREE.Box2().setFromPoints(pts).getCenter(new THREE.Vector2());
  const size = new THREE.Box2().setFromPoints(pts).getSize(new THREE.Vector2());
  const min = Math.min(size.x, size.y) / 2;
  const e = Math.min(edge, thick / 2, min * 0.5);
  const inset = e / min;
  const rings = [];
  const flat = 9;
  const face = (s) => dome * (1 - s * s) - dish * (1 - s * s) ** 1.5;
  for (let i = 1; i <= flat; i++) { const s = (i / flat) * (1 - inset); rings.push([s, thick / 2 + face(s)]); }
  const f0 = face(1 - inset);
  for (let i = 1; i <= 6; i++) { const a = (i / 6) * (Math.PI / 2); rings.push([1 - inset + inset * Math.sin(a), thick / 2 - e + (e + f0) * Math.cos(a)]); }
  for (let i = 0; i <= 6; i++) { const a = (i / 6) * (Math.PI / 2); rings.push([1 - inset + inset * Math.cos(a), -thick / 2 + e - e * Math.sin(a)]); }
  for (let i = flat - 1; i >= 1; i--) rings.push([(i / flat) * (1 - inset), -thick / 2]);
  const n = pts.length;
  const pos = [];
  const uv = [];
  const idx = [];
  const put = (x, y, z) => { pos.push(x, y, z + bend(x, y)); grain === 'x' ? uv.push(y / 100, x / 300) : uv.push(x / 100, y / 300); };
  put(c.x, c.y, thick / 2 + face(0));
  for (const [s, z] of rings) for (const p of pts) put(c.x + (p.x - c.x) * s, c.y + (p.y - c.y) * s, z);
  put(c.x, c.y, -thick / 2);
  const last = pos.length / 3 - 1;
  for (let i = 0; i < n; i++) {
    const k = (i + 1) % n;
    idx.push(0, 1 + i, 1 + k);
    for (let r = 0; r < rings.length - 1; r++) {
      const a = 1 + r * n;
      const b = a + n;
      idx.push(a + i, b + i, a + k, a + k, b + i, b + k);
    }
    const a = 1 + (rings.length - 1) * n;
    idx.push(a + i, last, a + k);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(idx);
  g.computeVertexNormals();
  return g;
}

/** 有厚度的曲面:fn(u,v) → Vector3,u,v ∈ [0,1] */
export function sheet(fn, thick, nu = 64, nv = 28) {
  const P = [];
  for (let i = 0; i <= nu; i++) for (let j = 0; j <= nv; j++) P.push(fn(i / nu, j / nv));
  const at = (i, j) => P[Math.min(nu, Math.max(0, i)) * (nv + 1) + Math.min(nv, Math.max(0, j))];
  const pos = [];
  const uv = [];
  const idx = [];
  const N = [];
  for (let i = 0; i <= nu; i++) for (let j = 0; j <= nv; j++) {
    const n = at(i + 1, j).clone().sub(at(i - 1, j)).cross(at(i, j + 1).clone().sub(at(i, j - 1)));
    N.push(n.lengthSq() > 1e-9 ? n.normalize() : new V3(0, 1, 0));
  }
  for (const side of [0.5, -0.5]) P.forEach((p, k) => {
    pos.push(p.x + N[k].x * thick * side, p.y + N[k].y * thick * side, p.z + N[k].z * thick * side);
    uv.push(p.x / 100, k / (nv + 1) / 12);
  });
  const M = P.length;
  const id = (i, j) => i * (nv + 1) + j;
  for (let i = 0; i < nu; i++) for (let j = 0; j < nv; j++) {
    const [a, b, c, d] = [id(i, j), id(i + 1, j), id(i, j + 1), id(i + 1, j + 1)];
    idx.push(a, b, c, c, b, d, a + M, c + M, b + M, c + M, d + M, b + M);
  }
  const rim = [];
  for (let i = 0; i < nu; i++) rim.push(id(i, 0));
  for (let j = 0; j < nv; j++) rim.push(id(nu, j));
  for (let i = nu; i > 0; i--) rim.push(id(i, nv));
  for (let j = nv; j > 0; j--) rim.push(id(0, j));
  rim.forEach((a, k) => { const b = rim[(k + 1) % rim.length]; idx.push(a, a + M, b, b, a + M, b + M); });
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(idx);
  g.computeVertexNormals();
  return g;
}

/** 轉角倒圓的折線路徑 */
export function roundPath(points, r, closed = false) {
  const p = points.map((q) => new V3(...q));
  const path = new THREE.CurvePath();
  let from = p[0];
  for (let i = 1; i < p.length - 1; i++) {
    const a = p[i - 1].clone().sub(p[i]);
    const b = p[i + 1].clone().sub(p[i]);
    const k = Math.min(r, a.length() * 0.48, b.length() * 0.48);
    const s = p[i].clone().add(a.setLength(k));
    const e = p[i].clone().add(b.setLength(k));
    path.add(new THREE.LineCurve3(from, s));
    path.add(new THREE.QuadraticBezierCurve3(s, p[i].clone(), e));
    from = e;
  }
  path.add(new THREE.LineCurve3(from, p.at(-1)));
  return path;
}
export function tube(points, radius, r = 40, seg = 72) {
  const path = roundPath(points, r);
  const g = along(new THREE.TubeGeometry(path, seg, radius, 14, false), path);
  return capEnds(g, path, radius);
}
export function spline(points, radius, closed = false, seg = 160) {
  const c = new THREE.CatmullRomCurve3(points, closed, 'centripetal');
  const g = along(new THREE.TubeGeometry(c, seg, radius, 12, closed), c);
  return closed ? g : capEnds(g, c, radius);
}
/** 木紋沿著管件走 */
function along(g, path) {
  const uv = g.attributes.uv;
  const k = path.getLength() / 300;
  for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getY(i), uv.getX(i) * k);
  return g;
}
function capEnds(g, path, radius) {
  const parts = [g];
  for (const t of [0, 1]) { const s = new THREE.SphereGeometry(radius, 14, 10); const p = path.getPoint(t); s.translate(p.x, p.y, p.z); parts.push(s); }
  return join(parts);
}
export function join(list) {
  const out = new THREE.BufferGeometry();
  const pos = []; const nor = []; const uv = []; const idx = [];
  let base = 0;
  for (const g of list) {
    const p = g.attributes.position;
    for (let i = 0; i < p.count * 3; i++) { pos.push(p.array[i]); nor.push(g.attributes.normal.array[i]); }
    for (let i = 0; i < p.count * 2; i++) uv.push(g.attributes.uv ? g.attributes.uv.array[i] : 0);
    if (g.index) for (const k of g.index.array) idx.push(k + base);
    else for (let k = 0; k < p.count; k++) idx.push(k + base);
    base += p.count;
    g.dispose();
  }
  out.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  out.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
  out.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  out.setIndex(idx);
  return out;
}

/** 兩點間的桿件（可上下不同粗細） */
export function rod(a, b, r1, r2 = r1, sides = 20) {
  const A = new V3(...a);
  const B = new V3(...b);
  const g = new THREE.CylinderGeometry(r2, r1, A.distanceTo(B), sides, 1);
  if (sides === 4) g.rotateY(Math.PI / 4);
  g.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(new V3(0, 1, 0), B.clone().sub(A).normalize()));
  const m = A.add(B).multiplyScalar(0.5);
  g.translate(m.x, m.y, m.z);
  return g;
}
export function box(w, h, d, r = 3) {
  const s = new THREE.Shape();
  const k = Math.min(r, w / 2.01, h / 2.01, d / 2.01);
  const [x, y] = [w / 2 - k, h / 2 - k];
  s.moveTo(-x, -y - 0); s.lineTo(x, -y); s.lineTo(x, y); s.lineTo(-x, y); s.closePath();
  const g = new THREE.ExtrudeGeometry(s, { depth: d - 2 * k, bevelEnabled: true, bevelSize: k, bevelThickness: k, bevelSegments: 3 });
  g.translate(0, 0, -(d - 2 * k) / 2);
  return g;
}
/** 帶孔的連桿板：從原點沿 +z 長 len，板厚沿 x */
export function linkPlate(len, w, t, hole = 4) {
  const s = new THREE.Shape();
  const r = w / 2;
  s.absarc(0, 0, r, Math.PI / 2, -Math.PI / 2, false);
  s.absarc(-len, 0, r, -Math.PI / 2, -Math.PI * 1.5, true);
  const s2 = new THREE.Shape();
  s2.moveTo(0, -r); s2.lineTo(len, -r); s2.absarc(len, 0, r, -Math.PI / 2, Math.PI / 2, false); s2.lineTo(0, r); s2.absarc(0, 0, r, Math.PI / 2, Math.PI * 1.5, false);
  for (const x of [0, len]) { const h = new THREE.Path(); h.absarc(x, 0, hole, 0, Math.PI * 2, true); s2.holes.push(h); }
  const g = new THREE.ExtrudeGeometry(s2, { depth: t, bevelEnabled: false, curveSegments: 16 });
  g.translate(0, 0, -t / 2);
  g.rotateY(-Math.PI / 2);
  return g;
}
/** 側視輪廓 [z,y][] 擠出成寬 w 的實體 */
export function profile(pts, w, bevel = 2) {
  const s = new THREE.Shape(pts.map(([z, y]) => new THREE.Vector2(z, y)));
  const g = new THREE.ExtrudeGeometry(s, { depth: w - bevel * 2, bevelEnabled: bevel > 0, bevelSize: bevel, bevelThickness: bevel, bevelSegments: 2, curveSegments: 12 });
  g.translate(0, 0, -(w - bevel * 2) / 2);
  g.rotateY(-Math.PI / 2);
  return g;
}
/** 沿 +y、單位長度 1 的彈簧；用 scale.y 表現壓縮 */
export function spring(radius, wire, turns, len) {
  class C extends THREE.Curve {
    getPoint(t, o = new V3()) { const a = t * turns * Math.PI * 2; return o.set(Math.cos(a) * radius, t * len, Math.sin(a) * radius); }
  }
  return new THREE.TubeGeometry(new C(), turns * 18, wire, 8, false);
}
/** 梯形螺紋：牙形用沿軸向的半徑起伏做成旋轉曲面 */
export function screw(root, major, pitch, len) {
  const nA = 28;
  const nY = Math.ceil((len / pitch) * 8);
  const pos = []; const idx = [];
  for (let i = 0; i <= nY; i++) for (let j = 0; j <= nA; j++) {
    const a = (j / nA) * Math.PI * 2;
    const y = (i / nY) * len;
    const f = (((y / pitch + j / nA) % 1) + 1) % 1;
    const k = f < 0.15 ? f / 0.15 : f < 0.42 ? 1 : f < 0.57 ? (0.57 - f) / 0.15 : 0;
    const r = root + (major - root) * k;
    pos.push(Math.cos(a) * r, y, Math.sin(a) * r);
  }
  const w = nA + 1;
  for (let i = 0; i < nY; i++) for (let j = 0; j < nA; j++) { const a = i * w + j; idx.push(a, a + w, a + 1, a + 1, a + w, a + w + 1); }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setIndex(idx);
  g.computeVertexNormals();
  return g;
}
export function lathe(pts, seg = 48) { return new THREE.LatheGeometry(pts.map(([r, y]) => new THREE.Vector2(r, y)), seg); }
export function hollow(ro, ri, h, seg = 36) { return lathe([[ri, 0], [ro, 0], [ro, h], [ri, h], [ri, 0]], seg); }

// ── 材質貼圖（程式產生，不需外部圖檔）──
function canvas(n, draw) {
  const c = document.createElement('canvas');
  c.width = c.height = n;
  draw(c.getContext('2d'), n);
  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.anisotropy = 8;
  return t;
}
const iso = (t) => { t.repeat.set(1, 3); return t; }; // 軟墊的 v 以 300 mm 為一單位，補回等比
const cache = {};
export const tex = {
  fabric: () => (cache.fabric ??= iso(canvas(128, (g, n) => {
    g.fillStyle = '#808080'; g.fillRect(0, 0, n, n);
    for (let y = 0; y < n; y += 4) for (let x = 0; x < n; x += 4) { const v = ((x + y) / 4) % 2 ? 150 : 100; const k = v + Math.random() * 30; g.fillStyle = `rgb(${k},${k},${k})`; g.fillRect(x, y, 4, 4); }
  }))),
  leather: () => (cache.leather ??= iso(canvas(256, (g, n) => {
    g.fillStyle = '#909090'; g.fillRect(0, 0, n, n);
    for (let i = 0; i < 2600; i++) { const k = 110 + Math.random() * 70; g.fillStyle = `rgba(${k},${k},${k},.5)`; g.beginPath(); g.arc(Math.random() * n, Math.random() * n, 1 + Math.random() * 4, 0, 7); g.fill(); }
  }))),
  wood: () => (cache.wood ??= (() => {
    const t = canvas(256, (g, n) => {
      g.fillStyle = '#fff'; g.fillRect(0, 0, n, n);
      for (let i = 0; i < 90; i++) { const x = Math.random() * n; g.strokeStyle = `rgba(70,40,20,${0.05 + Math.random() * 0.2})`; g.lineWidth = 0.6 + Math.random() * 2.4; g.beginPath(); g.moveTo(x, 0); g.bezierCurveTo(x + 8 * (Math.random() - 0.5), n / 3, x + 8 * (Math.random() - 0.5), (n * 2) / 3, x, n); g.stroke(); }
    });
    t.colorSpace = THREE.SRGBColorSpace;
    return t;
  })()),
  mesh: () => (cache.mesh ??= iso(canvas(256, (g, n) => {
    g.fillStyle = '#383838'; g.fillRect(0, 0, n, n);
    g.strokeStyle = '#fff'; g.lineWidth = 7;
    for (let i = 0; i <= 16; i++) { const p = (i * n) / 16; g.beginPath(); g.moveTo(p, 0); g.lineTo(p, n); g.moveTo(0, p); g.lineTo(n, p); g.stroke(); }
  }))),
};
