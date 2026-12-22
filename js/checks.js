// 力學與人因檢核。公式簡化為靜力初估，用來在設計階段抓出不合理的尺寸。
import { RAD, rotAbout, rockPeriod, syncSolve, propSolve, reclinerSolve, scissorSolve, foldSolve, dist } from './kinematics.js';
import { resolve, footprint, restPose, fitPose } from './spec.js';

const G = 9.81;
const CHAIR = 14; // 椅重估計 kg

/** 解出目前姿勢下座、背、腿靠的角度與連桿點。 */
export function solveTilt(d, recline) {
  const phi = recline * RAD;
  if (!d.tilt) return { seat: 0, back: 0 };
  if (d.tilt.kind === 'sync') return syncSolve(d.tilt, phi);
  if (d.tilt.kind === 'center') return { seat: phi, back: phi, S2: rotAbout(d.tilt.S2, d.tilt.A, phi) };
  if (d.tilt.kind === 'prop') return propSolve(d.tilt, phi, d.s.tilt.max * RAD);
  return reclinerSolve(d.tilt, phi);
}

/** 人+椅重心 [z, y](相對 mount)。軀幹含頭臂 68%，腿 32%。 */
export function centerOfMass(d, recline) {
  const t = solveTilt(d, recline);
  const hip = [-d.D / 2 + 110, d.seatTop + 80];
  const b = d.lean * RAD + t.back;
  const trunk = [hip[0] - 280 * Math.sin(b), hip[1] + 280 * Math.cos(b)];
  const legs = [hip[0] + 230 + (t.leg ? 120 * Math.sin(t.leg) : 0), hip[1] - 40];
  const m = d.s.person.weight;
  const M = m + CHAIR;
  return { M, trunk, z: (m * (0.68 * trunk[0] + 0.32 * legs[0])) / M, y: (m * (0.68 * trunk[1] + 0.32 * legs[1]) - CHAIR * 60) / M };
}

export function rearEdge(d) {
  if (d.fold) return -foldSolve(d.fold, 0).F2[0];
  return d.rear;
}
export const margin = (d, recline) => centerOfMass(d, recline).z + rearEdge(d);

/** 規格 → 可製作的設計：先解相容性，再把底座加大到最不利姿勢也不會後翻。 */
export function design(input) {
  const d = resolve(input);
  const { s } = d;
  const need = 45;
  if (['rocker', 'fold'].includes(s.base.type)) return d;
  const before = { r: s.base.radius, a: s.base.splay, t: s.tilt.max };
  for (let i = 0; i < 80 && margin(d, s.tilt.max) < need; i++) {
    if (s.base.type === 'legs' && !d.hub) {
      if (s.base.splay < 20) s.base.splay += 1;
      else if (s.tilt.max > 10) s.tilt.max -= 2;
      else break;
    } else if (s.base.radius < 400) s.base.radius += 5;
    else if (s.tilt.max > 10) s.tilt.max -= 2;
    else break;
    footprint(d);
  }
  if (s.base.radius !== before.r) d.notes.push(`後仰到底時重心太靠後，底座半徑由 ${before.r} 加大到 ${s.base.radius} mm。`);
  if (s.base.splay !== before.a) d.notes.push(`後仰到底時重心太靠後，椅腳外張由 ${before.a}° 加到 ${s.base.splay}°。`);
  if (s.tilt.max !== before.t) {
    const again = design(s); // 角度變了，連桿要重新設計
    again.notes = [...d.notes, `底座已到上限，後仰幅度由 ${before.t}° 收到 ${s.tilt.max}°。`];
    return again;
  }
  return d;
}

const n0 = (v) => Math.round(v).toLocaleString('en-US');

/** 回傳檢核列:status = ok | warn | bad */
export function checks(d, pose = restPose()) {
  const { s } = d;
  const out = [];
  const row = (title, value, status, why) => out.push({ title, value, status, why });
  const W = s.person.weight * G;

  // 人因
  const { want } = fitPose(d, pose);
  if (s.base.type !== 'rocker') {
    const lo = s.seat.height;
    const hi = lo + d.S;
    const inside = want.seat >= lo - 25 && want.seat <= hi + 25;
    row('座高是否合身', d.S ? `${n0(lo)}–${n0(hi)} mm` : `${n0(lo)} mm`, inside ? 'ok' : 'warn', `身高 ${s.person.height} cm 的膝窩高約 ${n0(want.seat)} mm(含鞋)。${inside ? '調整範圍涵蓋得到。' : want.seat < lo ? '坐起來腳會懸空，建議降低座高或加腳踏。' : '坐起來膝蓋會偏高，建議加高座面。'}`);
  }

  // 穩定
  if (s.base.type === 'rocker') {
    const c = centerOfMass(d, 0);
    const hc = d.mount0 + c.y;
    const T = rockPeriod(s.base.rockR, hc);
    row('搖擺穩定', Number.isFinite(T) ? `週期 ${T.toFixed(1)} 秒` : '不穩定', Number.isFinite(T) ? (T < 1.4 ? 'warn' : 'ok') : 'bad', `重心高 ${n0(hc)} mm，弧半徑 ${n0(s.base.rockR)} mm。重心必須低於弧心才會自己盪回來；半徑越大，盪得越快、越穩。`);
  } else {
    const c = centerOfMass(d, pose.recline);
    const m = c.z + rearEdge(d);
    const top = d.mount0 + pose.lift + d.seatTop + (s.back.type === 'none' ? 0 : s.back.height * 0.9);
    const F = (c.M * G * m) / top;
    row('後翻安全距離', `${n0(m)} mm`, m > 40 ? 'ok' : m > 0 ? 'warn' : 'bad', m > 0 ? `目前姿勢的重心在後方支撐邊內側 ${n0(m)} mm，約要 ${n0(F)} N 的向後推力才會翻。` : '重心已超出後方支撐邊，會往後翻。');
  }

  // 升降
  if (s.lift.type === 'gas') {
    const o = d.Lo - 12 - pose.lift;
    row('氣壓棒導引重疊', `${n0(o)} mm`, o >= 80 ? 'ok' : 'warn', '內管留在外管裡的長度。升到最高時仍要 80 mm 以上，座椅才不會晃。');
  }
  if (s.lift.type === 'screw') {
    const a = Math.atan(d.lead / (Math.PI * 31)) / RAD;
    const f = Math.atan(0.15 / Math.cos(15 * RAD)) / RAD;
    row('螺桿自鎖', `${a.toFixed(1)}° < ${f.toFixed(1)}°`, a < f ? 'ok' : 'bad', `Tr36×10 的導程角小於摩擦角（μ=0.15），坐上去不會自己轉下來。目前轉了 ${(pose.lift / d.lead).toFixed(1)} 圈。`);
  }
  if (s.lift.type === 'pins') {
    const tau = W / 2 / (2 * Math.PI * 16);
    row('插銷剪應力', `${tau.toFixed(1)} MPa`, tau < 140 ? 'ok' : 'bad', '直徑 8 mm 鋼銷、雙剪面，以體重只壓在兩支腳上計算。一般鋼銷容許約 140 MPa。');
  }
  if (d.scissor) {
    const q = scissorSolve(d.scissor, d.mount0 - 65 + pose.lift);
    const F = W / Math.tan(q.th);
    const T = (F * 4) / (2 * Math.PI * 0.35) / 1000;
    row('剪刀臂推力', `${n0(F)} N`, q.th > 25 * RAD ? 'ok' : 'warn', `臂角 ${(q.th / RAD).toFixed(0)}°，導螺桿水平力 = 重量 ÷ tan 臂角；搖把約需 ${T.toFixed(1)} N·m。壓得越低越費力。`);
  }

  // 傾仰
  const t = solveTilt(d, pose.recline);
  const c = centerOfMass(d, pose.recline);
  const Wt = W * 0.68;
  if (s.tilt.type === 'sync' || s.tilt.type === 'center') {
    const M = (Wt * (d.tilt.A[0] - c.trunk[0])) / 1000;
    row('回正彈簧扭矩', `${n0(M)} N·m`, 'ok', `目前後仰 ${pose.recline}° 時，彈簧要提供約這麼多扭矩才能撐住軀幹；體重不同就轉動張力旋鈕調整預壓。`);
    if (s.tilt.type === 'sync') row('座背連動', `背 ${pose.recline}° ／ 座 ${Math.abs(t.seat / RAD).toFixed(1)}°`, 'ok', '由連桿長度算出。座面轉得比椅背慢，上衣比較不會被拉起來。');
  }
  if (s.tilt.type === 'prop') {
    const M = Wt * 280 * Math.sin(d.lean * RAD + t.back);
    const { P } = d.tilt;
    const { Q, T } = t;
    const arm = Math.abs((T[0] - Q[0]) * (P[1] - Q[1]) - (T[1] - Q[1]) * (P[0] - Q[0])) / dist(Q, T);
    const F = M / arm / 2;
    const crit = (Math.PI ** 2 * 205000 * (Math.PI * 12 ** 4) / 64) / d.tilt.L ** 2;
    row('撐桿受力', `每支 ${n0(F)} N`, crit / F > 3 ? 'ok' : 'warn', `直徑 12 mm 鋼桿的挫屈載重約 ${n0(crit)} N，安全係數 ${n0(crit / F)}。`);
  }
  if (s.tilt.type === 'recliner') {
    let mu = 90;
    for (let a = 0; a <= s.tilt.max; a++) mu = Math.min(mu, reclinerSolve(d.tilt, a * RAD).mu / RAD);
    row('腿靠連桿傳力角', `最小 ${n0(mu)}°`, mu >= 35 ? 'ok' : mu >= 20 ? 'warn' : 'bad', `拉桿與曲柄的夾角，低於 30° 左右就會卡。目前腿靠抬起 ${n0(t.leg / RAD)}°。`);
  }
  if (d.fold) {
    const q = foldSolve(d.fold, pose.fold / 100);
    row('摺疊厚度', `腳距 ${n0(q.F1[0] - q.F2[0])} mm`, 'ok', `前端銷在滑槽內移動 ${n0(foldSolve(d.fold, 0).slide - q.slide)} mm;坐下時銷子抵住滑槽前端，體重會讓架子撐得更開而不是合起來。`);
  }

  // 底座強度（動載 2 倍）
  if (s.base.type === 'star' || d.hub) {
    const M = W * (s.base.radius - 45);
    const sig = M / (d.hub ? 5500 : 6300);
    const lim = d.hub && s.mat.frame === 'wood' ? 50 : 160;
    row('腳根部彎曲應力', `${n0(sig)} MPa`, lim / sig > 2.5 ? 'ok' : lim / sig > 1.5 ? 'warn' : 'bad', `以 2 倍體重、集中在兩支腳上計算；${lim === 50 ? '橡木' : '鋁合金'}約可承受 ${lim} MPa，安全係數 ${(lim / sig).toFixed(1)}。`);
  }
  if (s.base.type === 'legs' && !d.hub) {
    const wood = s.mat.frame === 'wood';
    const Z = s.base.leg === 'tube' ? 1330 : 3850;
    const sig = (((W * 2) / 4) * Math.sin(s.base.splay * RAD) * d.mount0) / Z + (W * 2) / 4 / 700;
    const lim = wood ? 50 : 235;
    row('椅腳應力', `${sig.toFixed(1)} MPa`, lim / sig > 3 ? 'ok' : 'warn', `2 倍體重分到四腳，含外張造成的彎曲；${wood ? '橡木' : '鋼'}約可承受 ${lim} MPa，安全係數 ${n0(lim / sig)}。`);
  }
  return out;
}

/** 零件表 */
export function bom(d) {
  const { s } = d;
  const F = { wood: '橡木', metal: '烤漆鋼', chrome: '鍍鉻鋼', plastic: '玻纖尼龍' }[s.mat.frame];
  const soft = { fabric: '織布包覆', leather: '皮革包覆' }[s.mat.soft];
  const r = [];
  const add = (name, qty, size, mat) => r.push({ name, qty, size, mat });
  const b = s.base;
  if (s.back.type === 'shell') add('一體座背殼', 1, `${s.seat.width} × ${s.seat.depth} × 高 ${s.back.height}`, '9 mm 模壓成型');
  else add('座面', 1, `${s.seat.width} × ${s.seat.depth} × ${s.seat.thick}`, { pad: soft + '+高密度泡棉', ply: '模壓合板', mesh: '彈性網布+框' }[s.seat.style]);
  if (s.back.type === 'pad') add('椅背', 1, `${s.back.width} × ${s.back.height} × ${s.back.thick}`, soft + '+泡棉');
  if (s.back.type === 'mesh') add('網背框', 1, `${s.back.width} × ${s.back.height}`, '尼龍框+彈性網布');
  if (s.back.type === 'slats') add('椅背橫條', s.back.count, `寬 ${s.back.width}`, F);
  if (s.back.type === 'spindles') { add('椅背直桿', s.back.count, `Ø12 × ${s.back.height}`, F); add('椅背彎框', 1, `Ø22，寬 ${s.back.width}`, F); }
  if (b.type === 'star') { add(`${b.count} 爪底座`, 1, `半徑 ${b.radius}`, F); add(b.foot === 'caster' ? '雙輪腳輪' : '調整腳墊', b.count, b.foot === 'caster' ? 'Ø60，插銷 Ø11' : 'Ø40,M8', '尼龍/PU'); }
  if (b.type === 'disc') add('圓盤底座', 1, `Ø${b.radius * 2} × 12`, F);
  if (b.type === 'legs') add(d.hub ? '輻射椅腳' : s.lift.type === 'pins' ? '椅腳外管' : '椅腳', d.hub ? b.count : 4, `外張 ${b.splay}°`, F);
  if (b.type === 'rocker') { add('椅腳', 4, `長約 ${Math.round(d.mount0 - 40)}`, F); add('弧形搖腳', 2, `半徑 ${b.rockR}`, F); }
  if (b.type === 'scissor') { add('剪刀臂', 4, `孔距 ${Math.round(d.scissor.L)}`, '鋼 30 × 8'); add('導螺桿+搖把', 1, 'Tr20×4', '鋼/黃銅螺帽'); add('滑塊', 4, '配 24 mm 滑軌', 'POM'); }
  if (b.type === 'fold') { add('前腳/椅背桿', 2, `交叉孔距座銷 ${Math.round(d.fold.a)}`, F); add('後腳桿', 2, `交叉孔距滑銷 ${Math.round(d.fold.b)}`, F); add('座下滑槽', 2, `行程 ${Math.round(foldSolve(d.fold, 0).slide - foldSolve(d.fold, 1).slide)}`, '鋼'); add('交叉鉚釘', 2, 'Ø8', '鋼'); }
  if (s.lift.type === 'gas') { add('氣壓棒', 1, `行程 ${d.S}，外管 Ø50 × ${Math.round(d.Lo)}`, '鋼/氮氣'); add('升降拉桿', 1, 'Ø8', '鋼'); }
  if (s.lift.type === 'screw') { add('梯形螺桿', 1, `Tr36×10 × ${d.S + 70}`, '鋼'); add('螺帽座', 1, '咬合 60', '青銅'); }
  if (s.lift.type === 'pins') { add('椅腳內管', 4, `每 ${d.pitch} 一孔`, '鋼'); add('彈簧銷', 4, 'Ø8', '鋼'); }
  if (s.tilt.type === 'sync') { add('同步傾仰底盤', 1, `B–C 孔距 ${Math.round(d.tilt.L)}`, '鋼板 3 mm'); add('主軸/座後銷/滾輪', 3, 'Ø14/Ø10/Ø12', '鋼'); add('壓縮彈簧', 1, `長 ${Math.round(dist(d.tilt.S1, d.tilt.S2))}`, '彈簧鋼'); }
  if (s.tilt.type === 'center') { add('膝側傾仰底盤', 1, `上限 ${s.tilt.max}°`, '鋼板 3 mm'); add('主軸', 1, 'Ø16', '鋼'); add('壓縮彈簧', 1, '長 66', '彈簧鋼'); }
  if (s.tilt.type === 'prop') { add('撐桿', 2, `Ø12 × ${Math.round(d.tilt.L)}`, '鋼'); add('齒條', 2, `${d.tilt.steps} 齒`, F); add('椅背樞軸', 2, 'Ø10', '鋼'); }
  if (s.tilt.type === 'recliner') { add('連動拉桿', 2, `孔距 ${Math.round(d.tilt.rod)}`, '鋼 20 × 5'); add('腿靠曲柄', 2, `孔距 ${Math.round(d.tilt.r)}`, '鋼 5 mm'); add('腿靠', 1, `${s.seat.width - 40} × ${Math.round(d.legLen)}`, soft); }
  if (s.arms.type !== 'none') add({ loop: '環形扶手', post: '升降扶手', block: '包覆扶手' }[s.arms.type], 2, s.arms.type === 'post' ? '行程 100（10 段）' : '', s.arms.type === 'block' ? soft : F);
  if (s.extras.lumbar) add('棘輪腰靠', 1, '行程 80', 'PU');
  if (s.extras.headrest) add('頭枕', 1, '行程 70，翻轉 45°', soft);
  if (s.extras.depthSlide) add('座深滑軌', 2, '行程 60（7 段）', '鋼');
  return r;
}
