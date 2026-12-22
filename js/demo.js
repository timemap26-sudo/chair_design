// 示範動畫：每個關節拆成「操作 → 動作 → 鎖定」的分鏡，時間軸可以任意拖曳。
import { rockPeriod } from './kinematics.js';
import { joints, restPose } from './spec.js';
import { centerOfMass } from './checks.js';

const ease = (t) => (t < 0.5 ? 4 * t ** 3 : 1 - (-2 * t + 2) ** 3 / 2);
const linear = (t) => t;

function shots(d, j) {
  const { s } = d;
  const S = [];
  const a = (dur, to, cap, o = {}) => S.push({ dur, to, cap, key: j.key, ...o });
  const kind = s.lift.type;
  if (j.key === 'lift' && kind === 'gas') {
    a(0.7, { actLift: 1 }, '扳起右側拉桿，頂針壓下，氣閥打開');
    a(2.2, { lift: j.max }, `人離開座面，氮氣推著內管上升 ${j.max} mm`);
    a(0.8, { actLift: 0 }, '放開拉桿，氣閥關閉，高度鎖住');
    a(0.6, { actLift: 1 }, '坐著再扳一次拉桿');
    a(1.8, { lift: j.max * 0.35 }, '體重把內管壓回外管，座椅下降');
    a(0.7, { actLift: 0 }, '到位就放開');
  } else if (j.key === 'lift' && kind === 'pins') {
    for (let h = d.pitch; h <= j.max; h += d.pitch) {
      a(0.45, { actLift: 1 }, '按入彈簧銷');
      a(0.7, { lift: h }, `拉出內管一格，座高 +${h} mm`);
      a(0.35, { actLift: 0 }, '銷子彈進下一個孔，鎖定');
    }
  } else if (j.key === 'lift') {
    const cap = kind === 'screw' ? (s.back.type === 'none' ? '旋轉座面' : '轉動手輪') : '搖動搖把，導螺桿把滑塊往後拉';
    const turns = kind === 'screw' ? `,每圈 ${d.lead} mm，共 ${(j.max / d.lead).toFixed(0)} 圈` : ',剪刀臂立起，座面水平上升';
    a(5, { lift: j.max }, cap + turns, { ease: linear });
    a(0.8, {}, '停手就停住，螺紋自鎖，不需要另外上鎖');
    a(3, { lift: j.max * 0.35 }, '反轉就下降', { ease: linear });
  } else if (j.key === 'recline' && s.tilt.type === 'prop') {
    for (let i = 1; i <= 4; i++) a(0.9, { recline: j.step * i }, `提起撐桿，越過齒尖，卡進第 ${i + 1} 段(後仰 ${Math.round(j.step * i)}°)`);
    a(0.8, {}, '體重把撐桿往齒槽壁壓，越靠越緊');
    a(1.8, { recline: 0 }, '扶起椅背，撐桿逐齒滑回第一段');
  } else if (j.key === 'recline') {
    const c = { sync: ['背往後靠，椅背架繞主軸 A 旋轉', '座後銷 B 被帶低，前端滾輪 C 沿滑槽走，座角約為背角的一半'], center: ['身體往後靠，座與背一起繞膝側主軸轉', '後方彈簧被壓縮，儲存回正的力'], recliner: ['椅背往後躺，搖臂推動拉桿', '拉桿轉動曲柄，腿靠同步抬起'] }[s.tilt.type];
    a(1.7, { recline: j.max * 0.5 }, c[0], { ease: linear });
    a(1.7, { recline: j.max }, c[1], { ease: linear });
    a(0.8, {}, `到底：後仰 ${j.max}°`);
    a(1.9, { recline: 0 }, s.tilt.type === 'recliner' ? '坐起來，腿靠跟著收回' : '身體往前，彈簧把椅背推回來');
  } else if (j.key === 'rock') {
    const c = centerOfMass(d, 0);
    const T = rockPeriod(s.base.rockR, d.mount0 + c.y);
    a(1.1, { rock: j.max * 0.8 }, '往後推一下，弧腳在地面滾動');
    a(T * 4, {}, `放手後自己盪，週期約 ${T.toFixed(1)} 秒`, { fn: (t, from) => ({ rock: from.rock * Math.exp(-t * 2.2) * Math.cos(t * 4 * 2 * Math.PI) }), end: { rock: 0 } });
  } else if (j.key === 'fold') {
    a(0.8, {}, '展開時，體重把滑槽銷 B 壓在滑槽前端');
    a(2.8, { fold: 100 }, '提起座板前緣，前後腳繞交叉軸合攏，B 沿滑槽往後走');
    a(1, {}, '收平，可以立著靠牆');
    a(2.4, { fold: 0 }, '前後腳拉開，座板落回水平');
  } else if (j.key === 'arm') {
    a(0.5, { actArm: 1 }, '按住扶手外側按鈕，齒條脫開');
    a(1.3, { arm: j.max }, '扶手往上拉，每格 10 mm');
    a(0.4, { actArm: 0 }, '放開按鈕，卡進最近一格');
    a(1.2, { arm: j.max * 0.5, actArm: 1 }, '按住往下放到手肘高度');
    a(0.4, { actArm: 0 }, '放開鎖定');
  } else if (j.key === 'depth') {
    a(0.5, { actDepth: 1 }, '扳起座側卡榫');
    a(1.2, { depth: j.max }, '座墊沿滑軌往前滑，大腿支撐變長');
    a(0.4, { actDepth: 0 }, '放開卡榫，鎖進最近的孔');
    a(1, { depth: j.max / 2, actDepth: 1 }, '腿短的人往回收，膝窩留 2–3 指寬');
    a(0.4, { actDepth: 0 }, '放開鎖定');
  } else if (j.key === 'lumbar') {
    a(1.4, { lumbar: j.max }, '兩手把腰靠往上推，棘爪逐格卡住');
    a(0.9, { lumbar: j.max * 0.4 }, '推到頂後放下歸零，再推到腰窩高度');
  } else if (j.key === 'head') {
    a(1.2, { head: j.max }, '頭枕直接往上拉，鋼珠逐格定位');
    a(0.8, { head: j.max * 0.4 }, '壓下來到後腦的高度');
  } else if (j.key === 'headTilt') {
    a(1, { headTilt: j.max }, '翻轉頭枕，摩擦片保持角度');
    a(0.8, { headTilt: 10 }, '調到貼住後頸');
  } else if (j.key === 'swivel') {
    a(2, { swivel: 150 }, '腳輕推，座椅在軸承上旋轉');
    a(2, { swivel: 0 }, '轉回正面');
  }
  return S;
}

/** keys = null 表示示範全部 */
export function buildDemo(d, start, keys = null) {
  const list = joints(d).filter((j) => !keys || keys.includes(j.key));
  const rest = { ...start, actLift: 0, actTilt: 0, actArm: 0, actDepth: 0, rock: 0 };
  let from = { ...rest };
  let t = 0;
  const segs = [];
  const push = (s) => { const to = { ...from, ...s.to }; segs.push({ ...s, t0: t, from, to, ease: s.ease || ease }); t += s.dur; from = s.end ? { ...to, ...s.end } : to; };
  for (const j of list) {
    const zero = { ...restPose() };
    if (Math.abs(from[j.key] - zero[j.key]) > 0.01 && !['headTilt'].includes(j.key)) push({ dur: 0.6, to: { [j.key]: zero[j.key] }, cap: `先回到${j.label}的起點`, key: j.key });
    for (const s of shots(d, j)) push(s);
  }
  push({ dur: 0.9, to: rest, cap: '回到原本的設定', key: null });
  const chapters = list.map((j) => ({ key: j.key, label: j.label, t: segs.find((s) => s.key === j.key).t0 }));
  return { segs, total: t, chapters };
}
export function sample(demo, t) {
  const s = demo.segs.find((x) => t < x.t0 + x.dur) || demo.segs.at(-1);
  const u = Math.min(1, Math.max(0, (t - s.t0) / s.dur));
  const k = s.ease(u);
  const pose = {};
  for (const key of Object.keys(s.from)) pose[key] = s.from[key] + (s.to[key] - s.from[key]) * k;
  if (s.fn) Object.assign(pose, s.fn(u, s.from));
  return { pose, seg: s };
}
