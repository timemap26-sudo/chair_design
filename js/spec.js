// 椅子規格：預設值、合法範圍、機構相容性與「做得出來」的自動修正。
import { RAD, syncDesign, centerDesign, propDesign, reclinerDesign, scissorDesign, foldDesign } from './kinematics.js';

export const OPTIONS = {
  'seat.style': { pad: '軟墊', ply: '木質／硬殼', mesh: '網布' },
  'back.type': { none: '無椅背', pad: '軟墊背', mesh: '網背', slats: '橫條背', spindles: '直桿背', shell: '一體殼' },
  'base.type': { star: '星形腳', disc: '圓盤座', legs: '椅腳', rocker: '搖椅弧腳', scissor: '剪刀架', fold: '摺疊架' },
  'base.leg': { round: '圓錐腳', square: '方錐腳', tube: '直管腳' },
  'base.foot': { caster: '輪子', glide: '腳墊' },
  'lift.type': { fixed: '固定高度', gas: '氣壓棒', screw: '梯形螺桿', pins: '伸縮插銷腳', scissor: '剪刀升降' },
  'tilt.type': { fixed: '固定', sync: '同步傾仰', center: '單軸傾仰', prop: '撐桿齒條', recliner: '連動腿靠' },
  'arms.type': { none: '無扶手', loop: '環形扶手', post: '升降扶手', block: '包覆扶手' },
  'mat.soft': { fabric: '織布', leather: '皮革' },
  'mat.frame': { wood: '木', metal: '烤漆金屬', chrome: '鍍鉻', plastic: '尼龍' },
};

// [最小, 最大, 名稱, 單位]
export const RANGES = {
  'seat.height': [300, 760, '座高（最低）', 'mm'],
  'seat.width': [320, 640, '座寬', 'mm'],
  'seat.depth': [320, 600, '座深', 'mm'],
  'seat.thick': [14, 150, '座墊厚', 'mm'],
  'seat.corner': [10, 240, '座面圓角', 'mm'],
  'seat.dish': [0, 26, '座面凹陷', 'mm'],
  'back.height': [160, 860, '背高', 'mm'],
  'back.width': [240, 660, '背寬', 'mm'],
  'back.thick': [10, 130, '背厚', 'mm'],
  'back.lean': [4, 24, '背傾角（起始）', '°'],
  'back.corner': [10, 260, '椅背圓角', 'mm'],
  'back.wrap': [0, 150, '環抱弧度', 'mm'],
  'back.lumbar': [0, 40, '腰部曲線', 'mm'],
  'back.count': [3, 13, '條／桿數', ''],
  'base.count': [3, 6, '腳數', ''],
  'base.radius': [200, 400, '底座半徑', 'mm'],
  'base.splay': [0, 20, '椅腳外張', '°'],
  'base.rockR': [750, 1600, '搖弧半徑', 'mm'],
  'lift.stroke': [0, 220, '升降行程', 'mm'],
  'tilt.max': [0, 45, '後仰幅度', '°'],
  'person.height': [120, 205, '身高', 'cm'],
  'person.weight': [25, 180, '體重', 'kg'],
};

export const DEFAULT = {
  name: '未命名椅子', concept: '', backdrop: '#f2b632',
  seat: { height: 430, width: 490, depth: 460, thick: 60, corner: 90, dish: 8, style: 'pad', outline: [0.9, 1, 1, 1, 0.98, 0.92] },
  back: { type: 'pad', height: 480, width: 440, thick: 45, lean: 10, corner: 90, wrap: 40, lumbar: 16, count: 5, outline: [0.88, 0.96, 1, 1, 0.96, 0.88] },
  base: { type: 'star', count: 5, radius: 330, splay: 8, leg: 'round', foot: 'caster', rockR: 1100 },
  lift: { type: 'gas', stroke: 100 },
  tilt: { type: 'fixed', max: 20 },
  arms: { type: 'none' },
  extras: { headrest: false, lumbar: false, depthSlide: false },
  mat: { soft: 'fabric', softColor: '#2c3a4a', frame: 'metal', frameColor: '#23262a', accent: '#ff5a2b' },
  person: { height: 170, weight: 70 },
};

const get = (o, p) => p.split('.').reduce((a, k) => a?.[k], o);
export { get as getPath };
export function setPath(o, p, v) {
  const k = p.split('.');
  const last = k.pop();
  let t = o;
  for (const s of k) t = t[s] ??= {};
  t[last] = v;
  return o;
}
export const clone = (o) => JSON.parse(JSON.stringify(o));
export function merge(base, patch) {
  const out = clone(base);
  const walk = (o, p) => {
    for (const k of Object.keys(o)) {
      if (!p || p[k] === undefined || p[k] === null) continue;
      if (o[k] && typeof o[k] === 'object' && !Array.isArray(o[k])) {
        if (typeof p[k] === 'object') walk(o[k], p[k]);
      } else o[k] = p[k];
    }
  };
  walk(out, patch);
  return out;
}
const hex = (v, d) => (/^#[0-9a-f]{6}$/i.test(v) ? v : d);

/** 把任何來源（AI、匯入檔、滑桿）的資料收斂成合法規格。未知欄位直接丟掉。 */
export function clean(input) {
  const s = merge(DEFAULT, input && typeof input === 'object' ? input : {});
  for (const [p, [lo, hi]] of Object.entries(RANGES)) {
    const v = Number(get(s, p));
    setPath(s, p, Number.isFinite(v) ? Math.min(hi, Math.max(lo, Math.round(v))) : get(DEFAULT, p));
  }
  for (const [p, opts] of Object.entries(OPTIONS)) if (!Object.hasOwn(opts, get(s, p))) setPath(s, p, get(DEFAULT, p));
  for (const part of ['seat', 'back']) {
    const o = s[part].outline;
    s[part].outline = Array.isArray(o) && o.length === 6 && o.every((n) => Number.isFinite(Number(n)))
      ? o.map((n) => Math.min(1.15, Math.max(0.25, Number(n)))) : DEFAULT[part].outline.slice();
  }
  for (const k of Object.keys(s.extras)) s.extras[k] = s.extras[k] === true;
  s.name = String(s.name).slice(0, 40) || DEFAULT.name;
  s.concept = String(s.concept).slice(0, 300);
  s.backdrop = hex(s.backdrop, DEFAULT.backdrop);
  for (const k of ['softColor', 'frameColor', 'accent']) s.mat[k] = hex(s.mat[k], DEFAULT.mat[k]);
  return s;
}

/**
 * 解析規格 → 尺寸與機構。衝突的組合在這裡改成做得出來的版本，並記錄原因。
 * 座標:mount = 座椅下方安裝面；機構點都相對於 mount。
 */
export function resolve(input) {
  const s = clean(input);
  const notes = [];
  const fix = (msg) => notes.push(msg);
  const L = (p) => OPTIONS[p][get(s, p)];

  // 1. 底座與升降的相容性
  const allowed = { star: ['gas', 'fixed', 'screw'], disc: ['gas', 'fixed', 'screw'], legs: ['fixed', 'pins', 'screw', 'gas'], rocker: ['fixed'], scissor: ['scissor'], fold: ['fixed'] };
  if (s.lift.type === 'scissor' && s.base.type !== 'scissor') { fix(`剪刀升降需要自己的底架，底座由「${L('base.type')}」改為剪刀架。`); s.base.type = 'scissor'; }
  if (s.lift.type === 'pins' && s.base.type !== 'legs') { fix(`插銷升降要靠伸縮椅腳，底座由「${L('base.type')}」改為椅腳。`); s.base.type = 'legs'; }
  if (!allowed[s.base.type].includes(s.lift.type)) {
    const to = allowed[s.base.type][0];
    if (s.lift.type !== 'fixed') fix(`${L('base.type')}裝不下「${L('lift.type')}」，升降改為「${OPTIONS['lift.type'][to]}」。`);
    s.lift.type = to;
  }
  if (s.lift.type === 'fixed') s.lift.stroke = 0;
  else if (s.lift.stroke < 30) s.lift.stroke = 30;
  const hub = s.base.type === 'legs' && (s.lift.type === 'gas' || s.lift.type === 'screw');

  // 2. 椅背與傾仰的相容性
  if (s.base.type === 'fold') {
    if (s.tilt.type !== 'fixed') fix('摺疊架的椅背就是前腳桿的延伸，不能再另外後仰。');
    s.tilt.type = 'fixed'; s.arms.type = 'none'; s.extras.headrest = s.extras.depthSlide = s.extras.lumbar = false;
    if (s.back.type === 'shell' || s.back.type === 'none') s.back.type = 'pad';
    if (s.seat.thick > 40) { fix('摺疊後要收平，座墊厚度限制在 40 mm。'); s.seat.thick = 40; }
    s.back.thick = Math.min(s.back.thick, 30);
    s.seat.height = Math.max(s.seat.height, 400);
  }
  if (s.base.type === 'rocker' && s.tilt.type !== 'fixed') { fix('搖椅本身就在擺動，再加傾仰會讓重心跑出弧腳，椅背改為固定。'); s.tilt.type = 'fixed'; }
  if (s.back.type === 'none') {
    if (s.tilt.type !== 'fixed') fix('沒有椅背就沒有傾仰機構。');
    s.tilt.type = 'fixed'; s.extras.headrest = s.extras.lumbar = false;
  }
  if (s.back.type === 'shell') {
    if (!['fixed', 'center'].includes(s.tilt.type)) { fix(`一體殼的座與背是同一片，不能用「${L('tilt.type')}」拉開角度，改為單軸傾仰。`); s.tilt.type = 'center'; }
    s.extras.depthSlide = s.extras.lumbar = false;
    s.seat.thick = Math.min(s.seat.thick, 30);
  }
  if (['prop', 'recliner'].includes(s.tilt.type)) {
    if (s.seat.thick < 60) s.seat.thick = 60; // 樞軸和連桿要藏在座框高度內
    s.extras.depthSlide = false;
  }
  if (s.tilt.type === 'fixed') s.tilt.max = 0;
  const cap = { fixed: 0, sync: 28, center: 18, prop: 36, recliner: 45 }[s.tilt.type];
  if (s.tilt.max > cap) { fix(`${L('tilt.type')}的幾何上限是 ${cap}°，後仰幅度已收回。`); s.tilt.max = cap; }
  const low = { sync: 16, center: 11 }[s.tilt.type];
  if (low && ((s.base.type === 'legs' && !hub) || s.base.type === 'scissor') && s.tilt.max > low) { fix(`座面後緣下沉會碰到${L('base.type')}，後仰幅度收到 ${low}°。`); s.tilt.max = low; }
  if (s.tilt.type !== 'fixed') s.tilt.max = Math.max(8, s.tilt.max);
  if (s.lift.type === 'screw' && s.back.type === 'none') s.arms.type = 'none';

  // 3. 高度疊加：地面 → 底座 → 升降 → 機構 → 座墊
  const D = s.seat.depth;
  const hm = ({ sync: 68, center: 78 }[s.tilt.type] ?? 24) + (s.extras.depthSlide ? 14 : 0);
  const T = s.seat.thick;
  const S = s.lift.stroke;
  const under = hm + T;
  const tubeY = s.base.type === 'star' ? (s.base.foot === 'caster' ? 48 : 20) : hub ? 60 : 16;
  let need = 0;
  let why = '';
  if (s.lift.type === 'gas') { need = tubeY + S + 95 + 24; why = `氣壓棒行程 ${S} mm 需要 ${S + 95} mm 的外管（含導套與閥）`; }
  if (s.lift.type === 'screw') { need = tubeY + S + 70 + 26; why = `螺桿行程 ${S} mm 加上 60 mm 以上的螺牙咬合`; }
  if (s.lift.type === 'scissor') { need = 65 + (S + 60) * 0.95; why = `剪刀臂壓到最低仍要保持 25° 以上`; }
  if (s.lift.type === 'pins') { need = S + 130; why = `伸縮腳行程 ${S} mm 加上 80 mm 的套管重疊`; }
  if (s.tilt.type === 'recliner') { if (need < 250) { need = 250; why = '腿靠垂下時要離地'; } }
  if (s.base.type === 'star') need = Math.max(need, tubeY + 90);
  let mount0 = s.seat.height - under;
  if (mount0 < need) {
    const was = s.seat.height;
    mount0 = need;
    s.seat.height = Math.round(mount0 + under);
    fix(`最低座高由 ${was} 提高到 ${s.seat.height} mm:${why || '底座本身需要高度'}。`);
  }

  // 4. 機構尺寸
  const d = { s, notes, hub, hm, T, D, W: s.seat.width, S, mount0, tubeY, seatTop: under, lean: s.back.lean };
  if (s.tilt.type === 'sync') d.tilt = syncDesign({ depth: D, hm: hm - (s.extras.depthSlide ? 14 : 0), ratio: 0.48 });
  if (s.tilt.type === 'center') d.tilt = centerDesign();
  if (s.tilt.type === 'prop') d.tilt = propDesign({ depth: D, hm, thick: T, lean: s.back.lean, max: s.tilt.max, steps: 5 });
  if (s.tilt.type === 'recliner') { d.tilt = reclinerDesign({ depth: D, hm, thick: T, max: s.tilt.max }); d.legLen = Math.min(400, mount0 + 46 - 45); }
  if (s.lift.type === 'scissor') d.scissor = scissorDesign({ low: mount0 - 65, high: mount0 - 65 + S });
  if (s.base.type === 'fold') d.fold = foldDesign({ under: s.seat.height - T - 8, depth: D });
  if (s.lift.type === 'screw') d.lead = 10;
  if (s.lift.type === 'pins') { d.pitch = 25; d.S = Math.floor(S / 25) * 25 || 25; s.lift.stroke = d.S; }

  d.Lo = mount0 - tubeY - 24; // 氣壓棒外管長

  // 5. 支撐範圍；不夠穩就加大底座（由 checks 在最不利姿勢算出）
  footprint(d);
  return d;
}

/** 地面支撐多邊形:rear/front 是最近的翻倒邊到中心的距離。 */
export function footprint(d) {
  const { s } = d;
  const b = s.base;
  const lean = b.splay * RAD;
  d.legTop = [d.W / 2 - 38, d.D / 2 - 38];
  d.legOut = Math.tan(lean) * 0.8;
  if (b.type === 'star' || d.hub) d.rear = d.front = b.radius * Math.cos(Math.PI / b.count);
  else if (b.type === 'disc') d.rear = d.front = b.radius;
  else if (b.type === 'legs') d.rear = d.front = d.legTop[1] + d.mount0 * d.legOut;
  else if (b.type === 'rocker') d.rear = d.front = 60;
  else if (b.type === 'scissor') { d.rail = Math.max(d.scissor.L * 0.5 + 60, b.radius); d.rear = d.front = d.rail; }
  else { d.rear = null; }
  return d;
}

/** 目前設計有哪些可以調整的關節。UI、動畫、測試都讀這張表。 */
export function joints(d) {
  const { s } = d;
  const j = [];
  const push = (key, label, min, max, step, unit, how) => j.push({ key, label, min, max, step, unit, how });
  if (s.lift.type === 'gas') push('lift', '座椅高度', 0, d.S, 1, 'mm', '扳起右側拉桿頂開氣閥，高壓氮氣把內管推高；放開拉桿，閥門關閉就鎖住。');
  if (s.lift.type === 'screw') push('lift', '座椅高度', 0, d.S, 1, 'mm', s.back.type === 'none' ? `旋轉座面，Tr36×10 螺桿每轉一圈上升 ${d.lead} mm;導程角小，坐著不會自己下滑。` : `轉動手輪帶動螺帽，每圈上升 ${d.lead} mm;螺桿有鍵槽，座椅不會跟著轉。`);
  if (s.lift.type === 'pins') push('lift', '座椅高度', 0, d.S, d.pitch, 'mm', `逐腳按入彈簧銷、拉出內管，到下一個孔位銷子會彈出卡住，每格 ${d.pitch} mm。`);
  if (s.lift.type === 'scissor') push('lift', '座椅高度', 0, d.S, 1, 'mm', '搖動前方搖把轉導螺桿，把前端滑塊往後拉，X 臂立起來座面就上升。');
  if (s.tilt.type === 'sync') push('recline', '椅背後仰', 0, s.tilt.max, 1, '°', '背往後靠，椅背架繞主軸旋轉並把座墊後端往下帶；座墊前端沿滑槽走，座角約為背角的一半。');
  if (s.tilt.type === 'center') push('recline', '整椅後仰', 0, s.tilt.max, 1, '°', '座與背一起繞膝側主軸後仰，底盤彈簧提供回正力，膝蓋幾乎不會被抬高。');
  if (s.tilt.type === 'prop') push('recline', '椅背後仰', 0, s.tilt.max, s.tilt.max / 4, '°', '扶住椅背、提起撐桿，讓尾端越過齒尖卡進下一個齒槽，共五段。');
  if (s.tilt.type === 'recliner') push('recline', '後仰與腿靠', 0, s.tilt.max, 1, '°', '椅背往後躺，下方搖臂把拉桿往前推，拉桿轉動曲柄，腿靠同步抬起。');
  if (s.base.type === 'rocker') push('rock', '前後搖動', -12, 14, 1, '°', '弧腳在地面滾動、不打滑，重心低於弧心，推開後會自己盪回來。');
  if (s.base.type === 'fold') push('fold', '摺疊', 0, 100, 1, '%', '提起座板前緣，前後腳桿繞交叉軸合攏，前端銷沿座板下的滑槽往後走。');
  if (s.extras.depthSlide) push('depth', '座墊深度', 0, 60, 10, 'mm', '扳開座側卡榫，座墊沿滑軌前後移動，每格 10 mm。');
  if (s.arms.type === 'post') push('arm', '扶手高度', 0, 100, 10, 'mm', '按住扶手外側按鈕，齒條脫開後上下滑動，每格 10 mm。');
  if (s.extras.lumbar) push('lumbar', '腰靠高度', 0, 80, 10, 'mm', '兩手扶住腰靠往上推，棘爪逐格卡住；推到頂再放下會歸零。');
  if (s.extras.headrest) {
    push('head', '頭枕高度', 0, 70, 10, 'mm', '直接往上拉，立柱上的凹槽由彈簧鋼珠逐格定位。');
    push('headTilt', '頭枕角度', -10, 35, 5, '°', '頭枕繞轉軸翻轉，摩擦片保持角度。');
  }
  if (['star', 'disc'].includes(s.base.type) || d.hub) if (!(s.lift.type === 'screw' && s.back.type === 'none')) push('swivel', '旋轉', -180, 180, 1, '°', s.lift.type === 'gas' ? '內管在外管的導套裡自由旋轉。' : '安裝座下的止推軸承讓座椅自由旋轉。');
  return j;
}

export const restPose = () => ({ lift: 0, recline: 0, rock: 0, fold: 0, depth: 0, arm: 0, lumbar: 0, head: 0, headTilt: 0, swivel: 0, actLift: 0, actTilt: 0, actArm: 0, actDepth: 0 });

/** 依身高推估合適的關節值（人體比例係數，平均值）。 */
export function fitPose(d, pose) {
  const H = d.s.person.height * 10;
  const p = { ...pose, rock: 0, fold: 0 };
  const seat0 = d.s.seat.height;
  const want = { seat: 0.246 * H + 25, elbow: 0.14 * H, depth: 0.28 * H - 55, lumbar: 0.115 * H, head: 0.45 * H };
  const snap = (key, v) => {
    const j = joints(d).find((x) => x.key === key);
    if (!j) return;
    p[key] = Math.min(j.max, Math.max(j.min, Math.round((v - j.min) / j.step) * j.step + j.min));
  };
  const k = d.s.lift.type === 'pins' ? Math.cos(Math.atan(d.legOut * Math.SQRT2)) : 1;
  snap('lift', (want.seat - seat0) / k);
  snap('arm', want.elbow - 190);
  snap('depth', want.depth - (d.D - 30));
  snap('lumbar', want.lumbar - 150);
  snap('head', want.head - (d.s.back.height + 40));
  snap('headTilt', 10);
  return { pose: p, want };
}
