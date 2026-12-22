// 介面、場景與播放器。
import * as THREE from 'three';
import { OrbitControls } from '../vendor/three/OrbitControls.js';
import { RoomEnvironment } from '../vendor/three/RoomEnvironment.js';
import { STLExporter } from '../vendor/three/STLExporter.js';
import { OPTIONS, RANGES, clone, setPath, getPath, joints, restPose, fitPose } from './spec.js';
import { design, checks, bom, solveTilt } from './checks.js';
import { Chair } from './chair.js';
import { Human } from './human.js';
import { buildDemo, sample } from './demo.js';
import { describe, prompt, readJSON } from './describe.js';
import { PRESETS } from './presets.js';
import { widthAt, halfWidth } from './parts.js';

const $ = (id) => document.getElementById(id);
const el = (tag, props = {}, ...kids) => { const e = Object.assign(document.createElement(tag), props); e.append(...kids); return e; };
const calm = matchMedia('(prefers-reduced-motion: reduce)');
const store = { get(k) { try { return JSON.parse(localStorage.getItem(k)); } catch { return null; } }, set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch { /* 無痕模式 */ } } };

// ── 狀態 ──
let d = design(store.get('chair.spec') || PRESETS[0]);
let pose = restPose();
let chair; let human;
const undo = []; const redo = [];
const on = { xray: false, human: false, dims: false, explode: false };
let demo = null; let demoKeys = null; let time = 0; let playing = false; let auto = true;
let xray = 0; let explode = 0; let dirty = true;

// ── 場景 ──
let renderer;
try { renderer = new THREE.WebGLRenderer({ canvas: $('view'), antialias: true, alpha: true }); } catch {
  $('concept').textContent = '這個瀏覽器無法啟動 WebGL，看不到 3D 模型。請換用較新的 Chrome、Safari 或 Firefox。';
  throw new Error('WebGL unavailable');
}
function look(r) {
  r.toneMapping = THREE.ACESFilmicToneMapping;
  r.toneMappingExposure = 0.95;
  r.shadowMap.enabled = true;
  r.shadowMap.type = THREE.PCFSoftShadowMap;
}
look(renderer);
function makeScene(r) {
  const scene = new THREE.Scene();
  const pm = new THREE.PMREMGenerator(r);
  scene.environment = pm.fromScene(new RoomEnvironment(), 0.04).texture;
  scene.environmentIntensity = 0.42;
  const key = new THREE.DirectionalLight('#fff6ea', 1.9);
  key.position.set(1.6, 3.2, 2.1);
  key.castShadow = true;
  key.shadow.mapSize.set(2048, 2048);
  Object.assign(key.shadow.camera, { left: -1.3, right: 1.3, top: 1.5, bottom: -1.1, near: 0.5, far: 8 });
  key.shadow.radius = 5;
  key.shadow.bias = -0.0006;
  key.shadow.normalBias = 0.006;
  scene.add(key);
  const fill = new THREE.DirectionalLight('#dfe8ff', 0.7);
  fill.position.set(-2.4, 1.4, -1);
  scene.add(fill);
  const floor = new THREE.Mesh(new THREE.PlaneGeometry(14, 14).rotateX(-Math.PI / 2), new THREE.ShadowMaterial({ opacity: 0.26 }));
  floor.receiveShadow = true;
  scene.add(floor);
  return scene;
}
const scene = makeScene(renderer);
const camera = new THREE.PerspectiveCamera(26, 1, 0.05, 30);
const orbit = new OrbitControls(camera, $('view'));
Object.assign(orbit, { enableDamping: true, dampingFactor: 0.09, minDistance: 0.5, maxDistance: 7, maxPolarAngle: Math.PI * 0.53, enablePan: true });
orbit.addEventListener('change', () => { dirty = true; });
orbit.addEventListener('start', () => { auto = false; cam = null; });

// ── 鏡頭 ──
let cam = null;
const bounds = { h: 1, r: 0.6 };
function measure() {
  chair.group.updateWorldMatrix(true, true);
  const b = new THREE.Box3().setFromObject(chair.group);
  bounds.h = b.max.y;
  bounds.r = Math.max(b.max.x, -b.min.x, b.max.z, -b.min.z);
}
/** 被標題、按鈕與播放列蓋住的上下邊距（px） */
function safe() {
  const phone = $('stage').clientWidth <= 500;
  return { top: phone ? 100 : 22, bottom: ($('player').hidden ? 0 : $('player').offsetHeight) + 28 };
}
function frameFor(view) {
  const w = $('stage').clientWidth; const h = $('stage').clientHeight;
  const pad = safe();
  const free = (h - pad.top - pad.bottom) / h; // 標題與播放列之間可用的高度
  const tall = (Math.max(bounds.h, 0.62) + bounds.r * 0.34) * 1.02; // 俯角會讓底座往下多佔一點
  const t = Math.tan((camera.fov * Math.PI) / 360);
  const fit = Math.max(tall / (2 * t * Math.max(0.42, free)), (bounds.r * 2.35) / (2 * t * camera.aspect));
  const m = d.mount0 / 1000;
  const V = {
    all: [34, 11, [0, bounds.h * 0.48, 0], fit],
    explode: [40, 10, [0, bounds.h * 0.56, 0], fit * 1.42],
    side: [88, 3, [0, bounds.h * 0.47, 0], fit * 1.02],
    mech: [78, 5, [0, m * 0.72, 0], Math.min(fit, fit * 0.62)],
    lever: [-48, 9, [0, m * 0.85, 0], fit * 0.66],
    legs: [52, 6, [0, m * 0.62, 0], fit * 0.62],
    arm: [58, 14, [0.12, m + 0.24, 0.05], fit * 0.52],
    seat: [62, 18, [0, m + 0.06, 0], fit * 0.62],
    head: [48, 8, [0, bounds.h - 0.12, -0.12], fit * 0.5],
    back: [d.s.back.type === 'mesh' ? 142 : 40, 8, [0, bounds.h * 0.6, -0.1], fit * 0.62],
  };
  const [az, e, c, dist] = V[view] || V.all;
  return { az: az * Math.PI / 180, el: e * Math.PI / 180, dist, c: new THREE.Vector3(...c) };
}
function readCam() {
  const o = camera.position.clone().sub(orbit.target);
  const dist = o.length() || 1;
  return { az: Math.atan2(o.x, o.z), el: Math.asin(o.y / dist), dist, c: orbit.target.clone() };
}
function placeCam(v) {
  orbit.target.copy(v.c);
  camera.position.set(Math.sin(v.az) * Math.cos(v.el), Math.sin(v.el), Math.cos(v.az) * Math.cos(v.el)).multiplyScalar(v.dist).add(v.c);
  camera.lookAt(v.c);
  dirty = true;
}
function moveCam(view, dur = 1) {
  const to = frameFor(view);
  if (calm.matches || !dur) { cam = null; placeCam(to); return; }
  const from = readCam();
  let da = to.az - from.az;
  da = Math.atan2(Math.sin(da), Math.cos(da));
  cam = { from, to, da, t: 0, dur, view };
}
function viewOf(key) {
  if (!key) return 'all';
  if (key === 'lift') return { gas: 'lever', screw: 'legs', pins: 'legs', scissor: 'mech' }[d.s.lift.type];
  if (key === 'recline') return d.s.tilt.type === 'recliner' || d.s.tilt.type === 'prop' ? 'side' : 'mech';
  return { rock: 'side', fold: 'side', depth: 'seat', arm: 'arm', lumbar: 'back', head: 'head', headTilt: 'head', swivel: 'all' }[key] || 'all';
}

// ── 建立椅子 ──
function rebuild() {
  human?.dispose();
  chair?.dispose();
  chair = new Chair(d);
  scene.add(chair.group);
  const lim = Object.fromEntries(joints(d).map((j) => [j.key, j]));
  for (const k of Object.keys(pose)) if (!k.startsWith('act')) { const j = lim[k]; pose[k] = j ? Math.min(j.max, Math.max(j.min, pose[k])) : 0; }
  chair.setPose(pose);
  human = null;
  if (on.human) seat();
  measure();
  if (explode) chair.setExplode(explode);
  if (xray) { chair.setXray(xray); human?.setGhost(xray); }
  dirty = true;
}
function seat() {
  human = new Human(chair);
  human.update(chair.pose);
  human.setGhost(xray);
}
function setPose(p) {
  chair.setPose(p);
  human?.update(p);
  dirty = true;
}

function apply(spec, { keep = false, view = false, notes = true } = {}) {
  if (!keep) { undo.push(clone(d.s)); if (undo.length > 60) undo.shift(); redo.length = 0; }
  stop();
  d = design(spec);
  if (notes) lastNotes = d.notes;
  rebuild();
  store.set('chair.spec', d.s);
  paint();
  if (view) moveCam('all');
}
let lastNotes = [];
/** 滑桿拖曳：先即時預覽，放開才記入復原 */
let before = null;
let queued = null;
function live(path, value) {
  before ??= clone(d.s);
  const s = clone(d.s);
  setPath(s, path, value);
  if (!queued) requestAnimationFrame(() => { const q = queued; queued = null; if (!q) return; stop(); d = design(q); lastNotes = d.notes; rebuild(); paintStage(); paintShapes(); paintNotes(); });
  queued = s;
}
function commit() {
  if (queued) { d = design(queued); lastNotes = d.notes; queued = null; rebuild(); }
  if (before) { undo.push(before); redo.length = 0; before = null; }
  store.set('chair.spec', d.s);
  paint();
}

// ── 播放器 ──
function start(keys = null) {
  demoKeys = keys;
  demo = buildDemo(d, pose, keys);
  time = 0;
  play();
}
function play() {
  if (!demo) { start(null); return; }
  if (time >= demo.total) time = 0;
  playing = true;
  auto = true;
  lastSeg = null;
  if (on.explode) toggle('explode', false);
  paintPlayer();
}
function pause() { playing = false; paintPlayer(); }
function stop() {
  if (!demo) return;
  playing = false; demo = null; time = 0; demoKeys = null;
  pose.actLift = pose.actArm = pose.actDepth = pose.actTilt = 0;
  setPose(pose);
  paintPlayer();
}
let lastSeg = null;
function showAt(t) {
  const { pose: p, seg } = sample(demo, t);
  setPose(p);
  if (seg !== lastSeg) {
    if (auto && seg.key !== lastSeg?.key) moveCam(viewOf(seg.key), 1.1);
    lastSeg = seg;
    $('caption').textContent = seg.cap;
    [...$('chapters').children].forEach((b) => b.setAttribute('aria-current', b.dataset.key === seg.key));
    $('chapters').querySelector('[aria-current=true]')?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
  }
  $('time').value = t / demo.total;
  fillRange($('time'));
  paintReadouts(p);
}
const mechanical = (key) => key === 'lift' || key === 'recline' || key === 'depth' || key === 'fold';

let prev = performance.now();
function frame(now) {
  requestAnimationFrame(frame);
  const dt = Math.min(0.05, (now - prev) / 1000);
  prev = now;
  if (playing && demo) {
    time = Math.min(demo.total, time + dt);
    showAt(time);
    if (time >= demo.total) { playing = false; demo = null; lastSeg = null; setPose(pose); moveCam('all'); paintPlayer('示範完畢，可以自己拉「調整」裡的滑桿'); paintReadouts(pose); }
  }
  // 示範機構時自動透視
  const want = on.xray || (demo && lastSeg && mechanical(lastSeg.key)) ? 1 : 0;
  const ease = (a, b) => (calm.matches || Math.abs(a - b) < 0.012 ? b : a + (b - a) * Math.min(1, dt * 6));
  if (xray !== want) { xray = ease(xray, want); chair.setXray(xray); human?.setGhost(xray); dirty = true; }
  const ex = on.explode ? 1 : 0;
  if (explode !== ex) { explode = ease(explode, ex); chair.setExplode(explode); dirty = true; }
  if (cam) {
    cam.t = Math.min(1, cam.t + dt / cam.dur);
    const k = cam.t * cam.t * (3 - 2 * cam.t);
    const { from: a, to: b } = cam;
    placeCam({ az: a.az + cam.da * k, el: a.el + (b.el - a.el) * k, dist: a.dist + (b.dist - a.dist) * k, c: a.c.clone().lerp(b.c, k) });
    if (cam.t >= 1) cam = null;
  } else orbit.update();
  if (dirty) { dirty = false; renderer.render(scene, camera); overlay(); }
}

// ── 標籤與尺寸線 ──
const v3 = new THREE.Vector3();
function project(p) { v3.copy(p).project(camera); const s = $('stage'); return [(v3.x + 1) / 2 * s.clientWidth, (1 - v3.y) / 2 * s.clientHeight]; }
function overlay() {
  const w = $('stage').clientWidth; const h = $('stage').clientHeight;
  const lines = []; const tags = [];
  if (xray > 0.6 && !on.explode) {
    const key = demo && lastSeg?.key;
    const list = chair.anchors.filter((a) => (key ? a.key === key : ['lift', 'recline', 'fold', 'rock'].includes(a.key)));
    const pts = list.map((a) => ({ ...a, p: project(a.obj.localToWorld(a.pos.clone())) })).filter((a) => a.p[0] > 0 && a.p[0] < w && a.p[1] > 0 && a.p[1] < h);
    if (pts.length) {
      const xs = pts.map((a) => a.p[0]);
      const mid = (Math.min(...xs) + Math.max(...xs)) / 2;
      const sides = [pts.filter((a) => a.p[0] <= mid), pts.filter((a) => a.p[0] > mid)];
      // 兩側數量盡量平均
      while (Math.abs(sides[0].length - sides[1].length) > 1) { const [f, t] = sides[0].length > sides[1].length ? [0, 1] : [1, 0]; sides[f].sort((a, b) => (f ? a.p[0] - b.p[0] : b.p[0] - a.p[0])); sides[t].push(sides[f].shift()); }
      const span = Math.max(70, Math.min(w * 0.3, (Math.max(...xs) - Math.min(...xs)) / 2 + 70));
      sides.forEach((side, i) => {
        side.sort((a, b) => a.p[1] - b.p[1]);
        const gap = 27;
        const cy = side.reduce((s, a) => s + a.p[1], 0) / (side.length || 1);
        const lo = w <= 500 ? 112 : 120; const hi = h - 130;
        let y = Math.max(lo, Math.min(hi - (side.length - 1) * gap, cy - ((side.length - 1) * gap) / 2));
        for (const a of side) {
          const width = a.label.length * 13 + 20;
          const x = i ? Math.min(w - width - (w < 620 ? 8 : 130), mid + span) : Math.max(width + 8, mid - span);
          lines.push(['line', x, y, a.p[0], a.p[1]], ['dot', a.p[0], a.p[1]]);
          tags.push([a.label, x, y, i ? 0 : -100, '']);
          y += gap;
        }
      });
    }
  }
  if (on.dims && !explode) {
    const b = new THREE.Box3().setFromObject(chair.group);
    const P = (x, y, z) => project(new THREE.Vector3(x, y, z));
    const seatH = (chair.seatHeight()) / 1000;
    const dim = (p, q, label, dx, dy) => { lines.push(['line', ...p, ...q], ['dot', ...p], ['dot', ...q]); tags.push([label, (p[0] + q[0]) / 2 + dx, (p[1] + q[1]) / 2 + dy, dx < 0 ? -100 : dx ? 0 : -50, 'dim']); };
    const x0 = b.min.x - 0.1; const x1 = b.max.x + 0.1; const z1 = b.max.z + 0.08;
    const mm = (m) => Math.round(m * 1000);
    dim(P(x0, 0, b.max.z), P(x0, seatH, b.max.z), `座高 ${mm(seatH)}`, -10, 0);
    dim(P(x1, 0, b.min.z), P(x1, b.max.y, b.min.z), `總高 ${mm(b.max.y)}`, 10, 0);
    dim(P(b.min.x, 0, z1), P(b.max.x, 0, z1), `寬 ${mm(b.max.x - b.min.x)}`, 0, 16);
    dim(P(x1, 0, b.min.z), P(x1, 0, b.max.z), `深 ${mm(b.max.z - b.min.z)}`, 10, 12);
  }
  $('lines').innerHTML = lines.map((l) => (l[0] === 'line' ? `<line x1="${l[1].toFixed(1)}" y1="${l[2].toFixed(1)}" x2="${l[3].toFixed(1)}" y2="${l[4].toFixed(1)}"/>` : `<circle cx="${l[1].toFixed(1)}" cy="${l[2].toFixed(1)}" r="3"/>`)).join('');
  const box = $('labels');
  while (box.children.length < tags.length) box.append(el('span'));
  [...box.children].forEach((s, i) => {
    const t = tags[i];
    s.hidden = !t;
    if (!t) return;
    if (s.textContent !== t[0]) s.textContent = t[0];
    s.className = t[4];
    s.style.transform = `translate(${t[1].toFixed(1)}px,${t[2].toFixed(1)}px) translate(${t[3]}%,-50%)`;
  });
}

// ── 面板 ──
const fillRange = (r) => r.style.setProperty('--f', `${((r.value - r.min) / (r.max - r.min || 1)) * 100}%`);
const lum = (c) => { const n = parseInt(c.slice(1), 16); const f = (v) => { v /= 255; return v <= 0.04 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; }; return 0.2126 * f(n >> 16) + 0.7152 * f((n >> 8) & 255) + 0.0722 * f(n & 255); };

function paintStage() {
  const st = $('stage').style;
  st.setProperty('--stage', d.s.backdrop);
  st.setProperty('--on', lum(d.s.backdrop) > 0.2 ? '#191a1c' : '#ffffff');
  $('name').textContent = d.s.name;
  $('concept').textContent = d.s.concept;
}
function paintNotes() {
  const box = $('reply');
  box.querySelector('.fix')?.remove();
  if (!lastNotes.length) { if (!box.children.length) box.hidden = true; return; }
  box.append(el('ul', { className: 'fix' }, ...lastNotes.map((n) => el('li', { textContent: n }))));
  box.hidden = false;
}
function paint() {
  paintStage();
  paintNotes();
  $('undo').disabled = !undo.length;
  $('redo').disabled = !redo.length;
  [...$('presets').children].forEach((b) => b.setAttribute('aria-pressed', b.dataset.name === d.s.name));
  paintShapes();
  paintFields();
  paintJoints();
  paintChecks(pose);
  $('bom').replaceChildren(...bom(d).map((r) => el('tr', {}, ...[r.name, r.qty, r.size, r.mat].map((c) => el('td', { textContent: c })))));
  if (document.activeElement !== $('ph')) $('ph').value = d.s.person.height;
  if (document.activeElement !== $('pw')) $('pw').value = d.s.person.weight;
  paintPlayer();
}

// 選單、顏色、勾選
const FIELDS = {
  structure: [['base.type', '底座'], ['lift.type', '升降機構'], ['tilt.type', '傾仰機構'], ['back.type', '椅背'], ['seat.style', '座面'], ['arms.type', '扶手'], ['base.leg', '椅腳造型'], ['base.foot', '接地']],
  material: [['mat.soft', '面料'], ['mat.softColor', '面料顏色'], ['mat.frame', '框架'], ['mat.frameColor', '框架顏色'], ['mat.accent', '點綴顏色'], ['backdrop', '背景顏色']],
};
const inputs = {};
function makeFields() {
  for (const [box, list] of Object.entries(FIELDS)) for (const [path, label] of list) {
    const id = 'f-' + path.replace('.', '-');
    let i;
    if (OPTIONS[path]) {
      i = el('select', { id }, ...Object.entries(OPTIONS[path]).map(([v, t]) => el('option', { value: v, textContent: t })));
      i.onchange = () => { const s = clone(d.s); setPath(s, path, i.value); prepare(s, path); apply(s, { view: true }); };
    } else {
      i = el('input', { id, type: 'color' });
      i.oninput = () => live(path, i.value);
      i.onchange = commit;
    }
    inputs[path] = i;
    $(box).append(el('label', { htmlFor: id }, label, i));
  }
  const c = el('div', { className: 'checks' });
  for (const [k, label] of [['headrest', '頭枕'], ['lumbar', '可調腰靠'], ['depthSlide', '座深滑軌']]) {
    const i = el('input', { type: 'checkbox', id: 'f-x-' + k });
    i.onchange = () => { const s = clone(d.s); s.extras[k] = i.checked; apply(s); };
    inputs['extras.' + k] = i;
    c.append(el('label', { htmlFor: i.id }, i, label));
  }
  $('structure').append(c);
  const groups = { 座面: 'seat', 椅背: 'back', 底座: 'base', 機構行程: 'lift|tilt' };
  for (const [name, re] of Object.entries(groups)) {
    const box = el('details', { open: name === '座面' }, el('summary', { textContent: name }));
    for (const [path, [lo, hi, label, unit]] of Object.entries(RANGES)) {
      if (!new RegExp(`^(${re})\\.`).test(path)) continue;
      const id = 'f-' + path.replace('.', '-');
      const i = el('input', { id, type: 'range', min: lo, max: hi, step: 1 });
      const o = el('output', { htmlFor: id });
      const show = () => { o.textContent = `${i.value}${unit === '°' ? '°' : unit ? ' ' + unit : ''}`; fillRange(i); };
      i.oninput = () => { show(); live(path, Number(i.value)); };
      i.onchange = commit;
      inputs[path] = i;
      i.show = show;
      box.append(el('div', { className: 'slide' }, el('label', { htmlFor: id, textContent: label }), o, i));
    }
    $('sizes').append(box);
  }
}
/** 切換機構時順手給它合理的起始值與搭配的底座 */
function prepare(s, path) {
  const v = getPath(s, path);
  if (path === 'lift.type') {
    if (v !== 'fixed' && s.lift.stroke < 60) s.lift.stroke = 100;
    if (['gas', 'screw'].includes(v) && ['scissor', 'rocker', 'fold'].includes(s.base.type)) s.base.type = v === 'gas' ? 'star' : 'legs';
    if (v === 'fixed' && s.base.type === 'scissor') s.base.type = 'legs';
  }
  if (path === 'tilt.type') {
    if (v !== 'fixed') { s.tilt.max = { sync: 22, center: 14, prop: 32, recliner: 38 }[v]; if (s.back.type === 'none') s.back.type = 'pad'; if (['rocker', 'fold'].includes(s.base.type)) s.base.type = 'legs'; }
    if (!['fixed', 'center'].includes(v) && s.back.type === 'shell') s.back.type = 'pad';
  }
  if (path === 'back.type') { if (v === 'shell' && !['fixed', 'center'].includes(s.tilt.type)) { s.tilt.type = 'center'; s.tilt.max = 14; } if (v === 'none') s.tilt.type = 'fixed'; }
  if (path === 'base.type') { if (v === 'scissor') { s.lift.type = 'scissor'; s.lift.stroke = Math.max(100, s.lift.stroke); } else if (['rocker', 'fold'].includes(v)) { s.lift.type = 'fixed'; s.tilt.type = 'fixed'; if (s.back.type === 'none') s.back.type = 'pad'; } else if (['scissor', 'pins'].includes(s.lift.type)) s.lift.type = v === 'legs' ? 'pins' : 'gas'; }
}
function paintFields() {
  for (const [path, i] of Object.entries(inputs)) {
    const v = getPath(d.s, path);
    if (i.type === 'checkbox') i.checked = v; else i.value = v;
    i.show?.();
  }
  const dis = (p, off) => { const w = inputs[p].closest('label,.slide'); w.hidden = off; };
  dis('base.radius', !(['star', 'disc', 'scissor'].includes(d.s.base.type) || d.hub));
  dis('base.count', !(d.s.base.type === 'star' || d.hub));
  dis('base.splay', !['legs', 'rocker'].includes(d.s.base.type) || d.hub);
  dis('base.rockR', d.s.base.type !== 'rocker');
  dis('base.leg', !['legs', 'rocker'].includes(d.s.base.type));
  dis('base.foot', d.s.base.type !== 'star');
  dis('lift.stroke', d.s.lift.type === 'fixed');
  dis('tilt.max', d.s.tilt.type === 'fixed');
  dis('back.count', !['slats', 'spindles'].includes(d.s.back.type));
  for (const g of $('sizes').children) g.hidden = ![...g.querySelectorAll('.slide')].some((x) => !x.hidden);
}

// 輪廓編輯
function paintShapes() {
  for (const part of ['back', 'seat']) {
    const s = d.s[part];
    const len = part === 'back' ? s.height : s.depth;
    const svg = $('o-' + part);
    const k = Math.min(140 / len, 128 / (s.width * 1.1));
    const y0 = part === 'back' ? 85 + (len * k) / 2 : 85 - (len * k) / 2;
    const dir = part === 'back' ? -1 : 1;
    const pt = [];
    for (let i = 0; i <= 60; i++) { const y = (len * (1 - Math.cos((Math.PI * i) / 60))) / 2; pt.push([halfWidth(s.outline, s.width, len, s.corner, y) * k, y0 + dir * y * k]); }
    const path = 'M' + [...pt.map(([x, y]) => `${(80 + x).toFixed(1)},${y.toFixed(1)}`), ...pt.slice().reverse().map(([x, y]) => `${(80 - x).toFixed(1)},${y.toFixed(1)}`)].join('L') + 'Z';
    if (!svg.firstChild) {
      svg.innerHTML = '<line x1="80" x2="80" y1="6" y2="164"/><path/>' + s.outline.map((_, i) => `<circle r="7" tabindex="0" role="slider" data-i="${i}" aria-valuemin="25" aria-valuemax="115"/>`).join('');
      const setAt = (i, v) => { const o = d.s[part].outline.slice(); o[i] = Math.round(Math.min(1.15, Math.max(0.25, v)) * 100) / 100; live(`${part}.outline`, o); };
      let hold = -1;
      svg.onpointerdown = (e) => { const c = e.target.closest('circle'); if (!c) return; hold = +c.dataset.i; svg.setPointerCapture(e.pointerId); e.preventDefault(); c.focus(); };
      svg.onpointermove = (e) => { if (hold < 0) return; const r = svg.getBoundingClientRect(); const x = Math.abs(((e.clientX - r.left) / r.width) * 160 - 80); setAt(hold, x / svg.k / (d.s[part].width / 2)); };
      svg.onpointerup = svg.onpointercancel = () => { if (hold >= 0) { hold = -1; commit(); } };
      svg.onkeydown = (e) => { const i = e.target.dataset?.i; const step = { ArrowRight: 0.03, ArrowUp: 0.03, ArrowLeft: -0.03, ArrowDown: -0.03 }[e.key]; if (i === undefined || !step) return; e.preventDefault(); setAt(+i, d.s[part].outline[+i] + step); };
      svg.onkeyup = () => before && commit();
    }
    svg.k = k;
    svg.querySelector('path').setAttribute('d', path);
    svg.querySelectorAll('circle').forEach((c, i) => {
      const v = i / 5;
      c.setAttribute('cx', 80 + (s.width / 2) * widthAt(s.outline, v) * k);
      c.setAttribute('cy', y0 + dir * v * len * k);
      c.setAttribute('aria-valuenow', Math.round(s.outline[i] * 100));
      c.setAttribute('aria-label', `${part === 'back' ? '椅背' : '座面'}第 ${i + 1} 段寬度`);
    });
  }
}

// 關節
const value = (j, p) => {
  if (j.key === 'lift') return `${Math.round(d.s.seat.height + (d.s.lift.type === 'pins' ? p.lift / Math.hypot(1, d.legOut, d.legOut) : p.lift))} mm`;
  if (j.key === 'recline') { const t = solveTilt(d, p.recline); return `${Math.round(p.recline)}°${d.tilt.kind === 'recliner' ? `/腿 ${Math.round((t.leg * 180) / Math.PI)}°` : ''}`; }
  if (j.key === 'arm') return `${Math.round(190 + p.arm)} mm`;
  return `${Math.round(p[j.key])}${j.unit === '°' ? '°' : ' ' + j.unit}`;
};
let rows = [];
function paintJoints() {
  rows = joints(d).map((j) => {
    const id = 'j-' + j.key;
    const i = el('input', { id, type: 'range', min: j.min, max: j.max, step: j.step, value: pose[j.key] });
    const o = el('output', { htmlFor: id });
    i.oninput = () => { if (demo) stop(); pose[j.key] = Number(i.value); setPose(pose); paintReadouts(pose); };
    const b = el('button', { textContent: '示範' });
    b.setAttribute('aria-label', `示範${j.label}`);
    b.onclick = () => { stop(); start([j.key]); };
    const box = el('section', { className: 'joint' }, el('div', {}, el('h3', {}, el('label', { htmlFor: id, textContent: j.label })), o, b), i, el('p', { textContent: j.how }));
    return { j, i, o, box };
  });
  $('joints').replaceChildren(...(rows.length ? rows.map((r) => r.box) : [el('p', { textContent: '這張椅子沒有可調的機構。到「設計」選一種升降或傾仰機構，或用描述加上「可以調高低」。' })]));
  paintReadouts(pose);
}
let lastCheck = 0;
function paintReadouts(p) {
  for (const { j, i, o } of rows) { o.textContent = value(j, p); if (document.activeElement !== i || demo) i.value = p[j.key]; fillRange(i); }
  const now = performance.now();
  if (!$('p-check').hidden && (now - lastCheck > 120 || !playing)) { lastCheck = now; paintChecks(p); }
}
const ICON = { ok: 'M5 12.5l4.5 4.5L19 7.5', warn: 'M12 5v9M12 18.5v.1', bad: 'M6 6l12 12M18 6L6 18' };
const WORD = { ok: '通過', warn: '注意', bad: '不合格' };
function paintChecks(p) {
  $('checks').replaceChildren(...checks(d, p).map((c) => {
    const li = el('li', { className: c.status });
    li.innerHTML = `<svg viewBox="0 0 24 24" role="img" aria-label="${WORD[c.status]}"><path d="${ICON[c.status]}"/></svg>`;
    li.append(el('h3', { textContent: c.title }), el('strong', { textContent: c.value }), el('p', { textContent: c.why }));
    return li;
  }));
}
function paintPlayer(msg) {
  const has = joints(d).length > 0;
  $('player').hidden = !has;
  $('play-icon').setAttribute('d', playing ? 'M6 4h4v16H6zM14 4h4v16h-4z' : 'M7 4l13 8-13 8z');
  $('play').setAttribute('aria-label', playing ? '暫停示範' : '播放調整示範');
  if (!demo) { $('caption').textContent = msg || '播放示範，看這張椅子怎麼調整'; $('time').value = 0; fillRange($('time')); }
  const chips = joints(d);
  $('chapters').replaceChildren(...chips.map((j) => { const b = el('button', { textContent: j.label }); b.dataset.key = j.key; b.setAttribute('aria-current', !!(demo && lastSeg?.key === j.key)); b.onclick = () => { stop(); start([j.key]); }; return b; }));
}

function toggle(k, v = !on[k]) {
  on[k] = v;
  $('t-' + k).setAttribute('aria-pressed', v);
  if (k === 'human') { human?.dispose(); human = null; if (v) { seat(); } measure(); if (auto || v) moveCam(demo ? viewOf(lastSeg?.key) : 'all', 0.8); }
  if (k === 'explode') { if (v) stop(); if (v || !demo) moveCam(v ? 'explode' : 'all'); }
  dirty = true;
}

// ── 描述 ──
const IDEAS = ['胡桃木躺椅，椅背像葉子，墨綠色皮革，可以往後躺', '人體工學辦公椅，座高 42–54 公分，橘色網背，加頭枕和腰靠', '像花瓣的休閒椅，粉紅色絨布，有腿靠', '給小孩的成長椅，黃色，椅腳一格一格拉長', '貝殼形椅背的吧台椅，鍍鉻底座，座高 65 公分', '海軍藍皮革搖椅，椅背高一點，橡木', '露營用折疊椅，橄欖色，座寬 45 公分', '極簡白色一體殼會議椅，不要輪子'];
const EDITS = ['座面高一點', '椅背更寬一點', '換成墨綠色', '加上扶手', '圓潤一點', '後仰更多'];
let sampler = null;
let idea = 0;
function paintIdeas() { $('ideas').replaceChildren(...EDITS.map((t) => el('button', { type: 'button', textContent: t, onclick: () => submit(t) }))); }
function say(text, list = []) {
  const box = $('reply');
  box.replaceChildren(el('p', { textContent: text }), ...(list.length ? [el('ul', {}, ...list.map((t) => el('li', { textContent: t })))] : []));
  box.hidden = false;
  paintNotes();
}
let busy = null;
async function submit(text) {
  text = text.trim();
  if (!text) { $('text').focus(); return; }
  if (busy) { busy.abort(); return; }
  const json = readJSON(text);
  if (json) {
    apply(json.spec, { view: true });
    say(json.reply || `已載入「${d.s.name}」。`);
    $('text').value = '';
    return;
  }
  if (sampler) {
    busy = new AbortController();
    $('go').textContent = '停止';
    say('Claude 正在構思造型與機構…');
    try {
      const r = await sampler(prompt(text, d.s), { signal: busy.signal, cache: false });
      const out = readJSON(r.text);
      if (!out) throw new Error('格式不符');
      apply(out.spec, { view: true });
      say(out.reply || d.s.concept);
      return;
    } catch (e) {
      if (busy.signal.aborted) { say('已停止，椅子沒有變動。'); return; }
      if (e?.code === 'not_granted') sampler = null;
      local(text, 'Claude 這次沒有回應，改用內建規則設計。');
      return;
    } finally { busy = null; $('go').textContent = '設計這張椅子'; }
  }
  local(text);
}
function local(text, lead = '') {
  const r = describe(text, d.s);
  if (!r.understood) { say(`${lead}這段描述裡沒有我認得的椅子特徵，椅子沒有變動。試著說出椅種、材質、顏色、尺寸或要能怎麼調，例如「胡桃木搖椅，座高 42 公分」。`); return; }
  apply(r.spec, { view: true });
  say(lead + (r.fresh ? '照你的描述設計好了：' : '改好了：'), r.said);
}

// ── 匯出 ──
async function copy(text, note, ok) {
  try { await navigator.clipboard.writeText(text); note(ok); } catch { note('瀏覽器不允許複製。'); }
}
async function saveSTL() {
  const note = $('export-note');
  const g = chair.group.clone();
  g.scale.setScalar(1); // STL 用 mm
  g.rotation.x = Math.PI / 2;
  g.updateMatrixWorld(true);
  const data = new STLExporter().parse(g, { binary: true });
  const blob = new Blob([data.buffer], { type: 'model/stl' });
  const filename = `${d.s.name.replace(/[\\/:*?"<>|]/g, '')}.stl`;
  try {
    if (window.claude?.use) {
      const dl = await window.claude.use('downloads');
      if (!dl) { note.textContent = '這個檢視畫面不能下載檔案，請改用複製規格 JSON。'; return; }
      await dl.save({ filename, data: blob });
    } else {
      const a = el('a', { href: URL.createObjectURL(blob), download: filename });
      a.click();
      setTimeout(() => URL.revokeObjectURL(a.href), 5000);
    }
    note.textContent = `已匯出 ${filename}(單位 mm,Z 軸朝上)。`;
  } catch { note.textContent = '沒有存檔。'; }
}

// ── 縮圖 ──
async function thumbs() {
  const r = new THREE.WebGLRenderer({ antialias: true, alpha: true, preserveDrawingBuffer: true });
  look(r);
  r.setSize(232, 232, false);
  const sc = makeScene(r);
  const c = new THREE.PerspectiveCamera(24, 1, 0.1, 20);
  for (const [i, p] of PRESETS.entries()) {
    await new Promise((ok) => setTimeout(ok, 60));
    const ch = new Chair(design(p));
    ch.setPose({ ...restPose(), recline: p.tilt?.type === 'recliner' ? 24 : 0 });
    sc.add(ch.group);
    const b = new THREE.Box3().setFromObject(ch.group);
    const h = Math.max(b.max.y, (b.max.z - b.min.z) * 1.0, b.max.x * 2);
    const dist = h * 2.95;
    c.position.set(Math.sin(0.62) * dist, b.max.y * 0.5 + dist * 0.17, Math.cos(0.62) * dist);
    c.lookAt(0, b.max.y * 0.48, (b.max.z + b.min.z) / 2);
    r.render(sc, c);
    const img = el('img', { src: r.domElement.toDataURL(), alt: '', width: 116, height: 116 });
    img.style.background = p.backdrop;
    $('presets').children[i].firstChild.replaceWith(img);
    ch.dispose();
  }
  r.dispose();
  r.forceContextLoss();
}

// ── 啟動 ──
function resize() {
  const s = $('stage');
  renderer.setPixelRatio(Math.min(2, devicePixelRatio));
  renderer.setSize(s.clientWidth, s.clientHeight, false);
  camera.aspect = s.clientWidth / s.clientHeight;
  const pad = safe();
  camera.setViewOffset(s.clientWidth, s.clientHeight, 0, (pad.bottom - pad.top) / 2, s.clientWidth, s.clientHeight); // 把椅子移到沒被蓋住的範圍正中央
  dirty = true;
}
function wire() {
  makeFields();
  for (const p of PRESETS) {
    const i = el('i'); i.style.background = p.backdrop;
    const b = el('button', { type: 'button', onclick: () => { pose = restPose(); apply(p, { view: true }); $('reply').replaceChildren(); paintNotes(); } }, i, el('b', { textContent: p.name }));
    b.dataset.name = p.name;
    $('presets').append(b);
  }
  paintIdeas();
  const tabs = [...document.querySelectorAll('[role=tab]')];
  const open = (t) => { tabs.forEach((x) => { const sel = x === t; x.setAttribute('aria-selected', sel); x.tabIndex = sel ? 0 : -1; $(x.getAttribute('aria-controls')).hidden = !sel; }); $('panel').scrollTop = 0; paintReadouts(chair.pose); };
  tabs.forEach((t, i) => { t.onclick = () => open(t); t.onkeydown = (e) => { const s = { ArrowRight: 1, ArrowLeft: -1 }[e.key]; if (s) { const n = tabs[(i + s + 4) % 4]; n.focus(); open(n); } }; });
  $('ask').onsubmit = (e) => { e.preventDefault(); submit($('text').value); };
  $('text').onkeydown = (e) => { if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) { e.preventDefault(); submit($('text').value); } };
  $('text').value = store.get('chair.text') || '';
  $('text').oninput = () => store.set('chair.text', $('text').value);
  $('dice').onclick = () => { $('text').value = IDEAS[idea++ % IDEAS.length]; $('text').focus(); };
  const step = (from, to) => { if (!from.length) return; to.push(clone(d.s)); apply(from.pop(), { keep: true, notes: false }); lastNotes = []; paintNotes(); };
  $('undo').onclick = () => step(undo, redo);
  $('redo').onclick = () => step(redo, undo);
  addEventListener('keydown', (e) => { if (!(e.metaKey || e.ctrlKey) || e.key.toLowerCase() !== 'z' || /TEXTAREA|number/.test(e.target.tagName + e.target.type)) return; e.preventDefault(); e.shiftKey ? step(redo, undo) : step(undo, redo); });
  for (const k of Object.keys(on)) $('t-' + k).onclick = () => toggle(k);
  $('t-reset').onclick = () => { auto = true; moveCam('all', 0.7); };
  $('play').onclick = () => (playing ? pause() : play());
  $('time').oninput = () => { const f = Number($('time').value); if (!demo) demo = buildDemo(d, pose, demoKeys); playing = false; time = f * demo.total; showAt(time); $('play-icon').setAttribute('d', 'M7 4l13 8-13 8z'); };
  const person = () => { const s = clone(d.s); s.person = { height: Number($('ph').value) || 170, weight: Number($('pw').value) || 70 }; apply(s); };
  $('ph').onchange = $('pw').onchange = person;
  $('fit').onclick = () => {
    stop();
    if (!on.human) toggle('human', true);
    const { pose: to } = fitPose(d, pose);
    const from = { ...pose };
    const t0 = performance.now();
    const go = (now) => { const k = calm.matches ? 1 : Math.min(1, (now - t0) / 1200); const e = k * k * (3 - 2 * k); for (const j of joints(d)) pose[j.key] = from[j.key] + (to[j.key] - from[j.key]) * e; setPose(pose); paintReadouts(pose); if (k < 1 && !demo) requestAnimationFrame(go); };
    requestAnimationFrame(go);
    moveCam('side', 1.2);
    $('fit-note').textContent = checks(d, to)[0].why;
  };
  $('copy-prompt').onclick = () => copy(prompt($('text').value.trim() || '(請在這裡寫下你想要的椅子)', d.s), (t) => { $('copy-prompt').textContent = t; setTimeout(() => { $('copy-prompt').textContent = '複製提示詞'; }, 2000); }, '已複製');
  $('copy-json').onclick = () => copy(JSON.stringify(d.s, null, 1), (t) => { $('export-note').textContent = t; }, '已複製規格 JSON。');
  $('stl').onclick = saveSTL;
}

wire();
resize();
rebuild();
paint();
placeCam(frameFor('all'));
new ResizeObserver(() => { const wide = camera.aspect; resize(); if (auto || Math.abs(wide - camera.aspect) > 0.3) placeCam(frameFor('all')); }).observe($('stage'));
requestAnimationFrame(frame);
setTimeout(() => thumbs().catch(() => {}), 400);
window.claude?.use?.('sample').then((s) => { sampler = s; if (s) $('other-ai').hidden = true; }).catch(() => {});
window.__chair = { get d() { return d; }, get chair() { return chair; }, start, moveCam, toggle, seek(t) { $('time').value = t; $('time').oninput(); }, apply, setPose(p) { Object.assign(pose, p); setPose(pose); } };
