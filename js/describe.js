// 描述 → 規格。兩條路：本機規則（離線可用）與 AI 提示詞（回傳同一份 JSON）。
import { DEFAULT, OPTIONS, RANGES, clone, merge, getPath, setPath } from './spec.js';
import { PRESETS } from './presets.js';

const COLORS = [
  ['酒紅', '#7a1f33'], ['磚紅', '#b0462f'], ['橘紅', '#e2512b'], ['粉紅|粉色|櫻花', '#e9a3ae'], ['紅色|紅', '#c5282f'], ['橘色|橙色|橘|橙', '#ec7a2a'],
  ['芥末黃|芥黃', '#d2a02c'], ['米黃|奶油|米色|米白|象牙', '#ece2cd'], ['黃色|黃', '#f2c230'], ['墨綠|森林綠|深綠', '#24483a'], ['薄荷', '#a5d8c4'], ['橄欖', '#6f7340'], ['抹茶|草綠|綠色|綠', '#5f9a5b'],
  ['湖水綠|藍綠|孔雀', '#1f7f83'], ['海軍藍|深藍|藏青', '#1f2f55'], ['天藍|淺藍|水藍', '#8fc1e3'], ['藍色|藍', '#2f62b5'], ['薰衣草|淺紫', '#b7a4d8'], ['紫色|紫', '#6a4391'],
  ['深灰|炭灰|鐵灰', '#3b3e43'], ['淺灰|銀灰', '#c3c6c8'], ['灰色|灰', '#85898d'], ['焦糖|駝色|棕色|咖啡|褐', '#8a5a34'], ['黑色|黑|全黑', '#1b1c1e'], ['白色|純白|白', '#f1efea'],
];
const WOODS = [['胡桃', '#5b3a26'], ['黑檀|深色木', '#33241b'], ['柚木', '#9a6a3a'], ['櫻桃木', '#9b5434'], ['橡木', '#c49a66'], ['櫸木|山毛櫸', '#d8b07c'], ['竹', '#d9c07f'], ['松木|淺色木|原木|白蠟', '#dcbf92']];
const SHAPES = [
  ['花瓣|花朵|鬱金香', '花瓣輪廓', [0.6, 0.84, 1, 1.05, 0.96, 0.66], 240], ['貝殼|扇形|扇子', '上寬下窄的扇形', [0.55, 0.72, 0.86, 0.98, 1.08, 1.1], 170], ['蛋|橢圓|水滴', '蛋形', [0.7, 0.94, 1.06, 1.02, 0.86, 0.58], 260],
  ['梯形|倒三角', '上寬下窄', [0.66, 0.74, 0.82, 0.9, 0.98, 1.06], 40], ['葫蘆|沙漏|小提琴|吉他|蝴蝶', '收腰曲線', [1, 0.98, 0.72, 0.74, 1.04, 0.92], 170], ['葉子|葉片|樹葉', '葉形', [0.5, 0.86, 1.06, 0.98, 0.72, 0.4], 200],
  ['盾牌|盾形', '盾形', [0.5, 0.78, 0.96, 1.04, 1.06, 1], 60], ['雲朵|雲', '圓潤的雲形', [0.9, 1.08, 1, 1.1, 1.02, 0.84], 260], ['方正|方形|四方|極簡|簡約|幾何', '方正輪廓', [1, 1, 1, 1, 1, 1], 26], ['圓形椅背|圓背|圓形', '圓形', [0.8, 1, 1.04, 1.04, 1, 0.8], 260],
];
// 先比對特徵明確的
const KINDS = [
  ['搖椅|搖搖', '溫莎搖椅'], ['折疊|摺疊|收納椅|露營', '輕便摺疊椅'], ['琴凳|鋼琴|圓凳', '螺桿琴凳'], ['剪刀|X ?型升降|工作凳', '剪刀工作凳'], ['兒童|小孩|孩子|成長|國小|學童', '孩子成長椅'],
  ['莫里斯|撐桿|齒條|木躺椅', '莫里斯木躺椅'], ['躺椅|沙發|休閒椅|懶人|單椅|腳靠|腿靠|美甲|美容', '花瓣躺椅'], ['辦公|電腦椅|人體工學|工作椅|電競|久坐', '網背工作椅'],
  ['一體|蛋殼|殼椅|貝殼椅|會議', '一體殼旋轉椅'], ['吧台|吧檯|高腳', '__bar'], ['餐椅|書桌椅|木椅|椅子', '__dining'], ['凳', '螺桿琴凳'],
];
const EXTRA = {
  __bar: { name: '吧台椅', concept: '高座面的轉椅，一扳就升降。', backdrop: '#d98a5b', seat: { height: 620, width: 420, depth: 400, thick: 50, corner: 150 }, back: { type: 'pad', height: 220, width: 400, thick: 32, corner: 100, wrap: 70, lean: 8 }, base: { type: 'disc', radius: 225 }, lift: { type: 'gas', stroke: 140 }, mat: { frame: 'chrome', frameColor: '#d5d7d9', softColor: '#23262a' } },
  __dining: { name: '木餐椅', concept: '四腳木椅，橫條背。', backdrop: '#e2b04a', seat: { height: 445, width: 460, depth: 440, thick: 34, corner: 70 }, back: { type: 'slats', height: 400, width: 420, count: 4, corner: 50, wrap: 44, lean: 11, lumbar: 10 }, base: { type: 'legs', splay: 6, leg: 'round' }, lift: { type: 'fixed' }, mat: { frame: 'wood', frameColor: '#c49a66', softColor: '#2f3b36' } },
};
const NOUN = { __bar: '吧台椅', __dining: '木餐椅', 網背工作椅: '工作椅', 花瓣躺椅: '休閒椅', 莫里斯木躺椅: '躺椅', 螺桿琴凳: '圓凳', 剪刀工作凳: '升降凳', 孩子成長椅: '成長椅', 溫莎搖椅: '搖椅', 輕便摺疊椅: '摺疊椅', 一體殼旋轉椅: '殼椅' };
const SHORT = ['花瓣', '貝殼', '蛋形', '梯形', '曲線', '葉形', '盾形', '雲朵', '方正', '圓背'];
const BACKDROPS = PRESETS.map((p) => p.backdrop);
const rgb = (h) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16));
const far = (a, b) => Math.hypot(...rgb(a).map((v, i) => v - rgb(b)[i]));
const NO = /不要|沒有|無|去掉|拿掉|移除|不用|不需要|取消/;
const has = (t, r) => new RegExp(r, 'i').test(t);

export function describe(text, current) {
  const said = [];
  const t = text.replace(/[\uff10-\uff19\uff21-\uff5a]/g, (c) => c.normalize('NFKC'));
  // 「把扶手拿掉」這類是修改；「做一張…」或直接講椅種是新設計
  const kind = KINDS.find(([r]) => has(t.replace(/椅子的?|這張椅子|椅背|椅腳/g, (m) => (m.startsWith('椅子') && /一（張|把|個|款）/.test(t) ? m : '')), r));
  const fresh = !!kind && (/(設計|做|想要|我要|需要|來|給我|生成|畫|換成?|改成)?.{0,8}(一|1)(張|把|個|款|組)|重新|新的/.test(t) || !/(改|換|再|更|一點|一些|加上|拿掉|去掉|不要)/.test(t));
  let s = clone(current);
  if (fresh) {
    const p = EXTRA[kind[1]] || PRESETS.find((x) => x.name === kind[1]);
    s = merge(DEFAULT, p);
    s.person = clone(current.person);
    if (p.person) s.person = clone(p.person);
    said.push(`以「${p.name}」的結構起稿`);
    s.name = p.name;
    s.concept = text.trim().slice(0, 120);
  }
  const set = (p, v, msg) => { if (getPath(s, p) !== v || fresh) { setPath(s, p, v); if (msg) said.push(msg); } };
  const bump = (p, dv, msg) => { const [lo, hi] = RANGES[p]; const v = Math.min(hi, Math.max(lo, getPath(s, p) + dv)); setPath(s, p, v); said.push(`${msg}(${v}${RANGES[p][3] === 'mm' ? ' mm' : RANGES[p][3]})`); };
  const parts = t.split(/[,;!\uff0c\u3002\uff1b\u3001\uff01\n]|然後|而且|並且|還有|但是?/).map((x) => x.trim()).filter(Boolean);

  for (const c of parts) {
    const no = NO.test(c);
    // 機構
    if (has(c, '扶手')) {
      if (no) set('arms.type', 'none', '拿掉扶手');
      else if (has(c, '升降|可調|調整|調高|高度')) set('arms.type', 'post', '升降扶手');
      else if (has(c, '包覆|沙發|軟')) set('arms.type', 'block', '包覆扶手');
      else if (s.arms.type === 'none') set('arms.type', ['sync', 'center'].includes(s.tilt.type) ? 'post' : 'loop', '加上扶手');
    }
    if (has(c, '頭枕|靠頭|頸')) set('extras.headrest', !no, no ? '拿掉頭枕' : '加上頭枕');
    if (has(c, '腰靠|腰托|護腰|腰痛')) set('extras.lumbar', !no, no ? '拿掉腰靠' : '加上可調腰靠');
    if (has(c, '座深|坐深|座墊前後')) if (!/\d/.test(c)) set('extras.depthSlide', !no, no ? '固定座深' : '座深可調');
    if (has(c, '輪子|滾輪|腳輪|移動')) { if (no) set('base.foot', 'glide', '改用腳墊'); else { if (!['star'].includes(s.base.type)) set('base.type', 'star', '改用星形腳'); set('base.foot', 'caster', '加上輪子'); } }
    if (has(c, '氣壓')) set('lift.type', no ? 'fixed' : 'gas', no ? '取消氣壓棒' : '氣壓棒升降');
    if (has(c, '螺桿|螺旋|旋轉升降|轉著升')) set('lift.type', 'screw', '螺桿升降');
    if (has(c, '插銷|伸縮腳|伸縮椅腳|腳可以伸|一格一格')) set('lift.type', 'pins', '伸縮插銷腳');
    if (has(c, '剪刀')) set('lift.type', 'scissor', '剪刀升降');
    if (has(c, '升降|高度.{0,4}(調|改變)|調（整）?高（低|度|矮）|高矮|高低可調|可以調高') && !has(c, '扶手|腰|頭') && s.lift.type === 'fixed' && !['rocker', 'fold'].includes(s.base.type) && !no) {
      if (s.base.type === 'legs') set('lift.type', 'pins', '高度可調，用伸縮插銷腳'); else set('lift.type', 'gas', '高度可調，用氣壓棒');
      if (s.lift.stroke < 60) s.lift.stroke = 100;
    }
    if (no && has(c, '升降')) set('lift.type', 'fixed', '固定高度');
    if (has(c, '同步')) set('tilt.type', 'sync', '同步傾仰');
    if (has(c, '腿靠|腳靠|腳踏|抬腳|抬腿|放腳')) set('tilt.type', no ? 'sync' : 'recliner', no ? '拿掉腿靠' : '椅背連動腿靠');
    else if (has(c, '後仰|傾仰|傾斜|傾角|仰躺|往後躺|可以躺|能躺|平躺|躺')) {
      if (no) set('tilt.type', 'fixed', '椅背固定');
      else if (s.tilt.type === 'fixed') {
        const k = has(c, '躺') ? (s.mat.frame === 'wood' ? 'prop' : 'recliner') : s.base.type === 'legs' ? 'prop' : 'sync';
        set('tilt.type', k, `椅背可後仰（${OPTIONS['tilt.type'][k]}）`);
        s.tilt.max = { prop: 32, recliner: 38, sync: 22 }[k];
      } else if (has(c, '更|再|多|平')) bump('tilt.max', 8, '後仰更多');
      if (s.base.type === 'rocker' || s.base.type === 'fold') set('base.type', 'legs', '底座改為椅腳');
    }
    if (has(c, '固定腳|四（支|隻|根）?腳|四腳|椅腳') && fresh && !['fold', 'rocker', 'scissor'].includes(s.base.type) && s.lift.type !== 'gas') set('base.type', 'legs', '四腳');
    if (has(c, '圓盤')) set('base.type', 'disc', '圓盤底座');
    if (has(c, '三（支|隻|根）?腳|三腳')) { set('base.count', 3, '三支腳'); }
    if (has(c, '五爪|五星|星形腳')) { set('base.type', 'star'); set('base.count', 5, '五爪底座'); }
    if (has(c, '四爪|十字腳')) { set('base.type', 'star'); set('base.count', 4, '四爪底座'); }
    // 椅背
    if (has(c, '網（背|布|狀）|透氣')) set('back.type', 'mesh', '網背');
    if (has(c, '直桿|直條|溫莎|柵欄|欄杆')) set('back.type', 'spindles', '直桿背');
    if (has(c, '橫條|百葉|板條|階梯背|格柵')) set('back.type', 'slats', '橫條背');
    if (has(c, '一體（成型|殼|成形）?|蛋殼')) set('back.type', 'shell', '座背一體殼');
    if (has(c, '軟背|靠墊|軟包|包覆椅背')) set('back.type', 'pad', '軟墊背');
    if (has(c, '椅背|靠背') && no) set('back.type', 'none', '拿掉椅背');
    // 形狀
    for (const [r, label, o, corner] of SHAPES) if (has(c, r)) {
      if (has(c, '座（面|墊）|坐墊') && !has(c, '背')) { s.seat.outline = o.slice().reverse().map((v) => Math.min(1.05, Math.max(0.6, v))); s.seat.corner = Math.min(corner, 200); said.push(`座面用${label}`); }
      else { s.back.outline = o.slice(); s.back.corner = corner; if (['slats', 'spindles'].includes(s.back.type) && corner > 150) s.back.type = 'pad'; said.push(`椅背用${label}`); }
      break;
    }
    if (has(c, '包覆感|環抱|包圍|擁抱|包住')) { set('back.wrap', 120, '椅背往兩側環抱'); }
    if (has(c, '圓潤|圓一點|柔和|圓滑')) { bump('seat.corner', 60, '轉角更圓'); s.back.corner = Math.min(260, s.back.corner + 80); }
    if (has(c, '俐落|銳利|方一點|有稜角')) { set('seat.corner', 24, '轉角更方'); s.back.corner = 24; }
    // 相對調整
    const back = has(c, '椅背|靠背|背');
    const more = '(再|更|太|加|調|變)?';
    if (!/\d/.test(c)) {
      if (has(c, `高背|${more}(高|長)(一點|一些|點)|加高|太矮|太低`) && !has(c, '扶手|頭枕|腰靠')) back ? bump('back.height', 80, '椅背加高') : bump('seat.height', 30, '座面加高');
      if (has(c, `矮背|低背|(矮|低|短)(一點|一些|點)|降低|太高`) && !has(c, '扶手|頭枕|腰靠')) back ? bump('back.height', -80, '椅背降低') : bump('seat.height', -30, '座面降低');
      if (has(c, '寬（一點|一些|點|敞|大）|加寬|太窄|大一點')) { bump('seat.width', 40, '加寬'); s.back.width = Math.min(660, s.back.width + 40); }
      if (has(c, '窄（一點|一些|點）|太寬|小一點|省空間|小巧')) { bump('seat.width', -40, '縮窄'); s.back.width = Math.max(240, s.back.width - 40); }
      if (has(c, '厚（一點|一些|點|實）|加厚|軟一點|柔軟|蓬鬆|很軟|舒服')) { bump('seat.thick', 24, '座墊加厚'); if (s.back.type === 'pad') s.back.thick = Math.min(130, s.back.thick + 14); s.seat.style = 'pad'; }
      if (has(c, '薄（一點|一些|點）|輕薄|輕盈|纖細')) { bump('seat.thick', -20, '座墊變薄'); s.back.thick = Math.max(10, s.back.thick - 14); }
      if (has(c, '穩（一點|一些|固）|底座大|不會倒')) { bump('base.radius', 40, '底座加大'); s.base.splay = Math.min(20, s.base.splay + 3); }
    }
    // 材質與顏色
    const wood = WOODS.find(([r]) => has(c, r));
    const frameWord = '腳|框|架|底座|骨架|結構|扶手';
    if (wood || has(c, '木頭|實木|木質|木製|木腳')) { s.mat.frame = 'wood'; s.mat.frameColor = wood ? wood[1] : '#c49a66'; said.push(wood ? `${c.match(new RegExp(wood[0]))[0].replace(/木$/, '')}木框架` : '木框架'); }
    if (has(c, '鍍鉻|不鏽鋼|不銹鋼|電鍍')) { s.mat.frame = 'chrome'; s.mat.frameColor = '#d5d7d9'; said.push('鍍鉻框架'); }
    else if (has(c, '金屬|鐵|鋼（?!琴）|工業風')) { s.mat.frame = 'metal'; if (s.mat.frameColor === '#c49a66' || fresh) s.mat.frameColor = '#26282b'; said.push('金屬框架'); }
    if (has(c, '皮革|真皮|皮面|牛皮|皮椅|皮的')) set('mat.soft', 'leather', '皮革面料');
    if (has(c, '布面|織布|布料|亞麻|絨|羊毛')) set('mat.soft', 'fabric', '織布面料');
    let rest = wood ? c.replace(new RegExp(wood[0]), '') : c;
    rest = rest.replace(/白蠟|黑檀|竹綠/g, '');
    const words = [...rest.matchAll(new RegExp(COLORS.map(([r]) => r).join('|'), 'g'))];
    words.forEach((m, i) => {
      const [, hex] = COLORS.find(([r]) => new RegExp(`^(${r})$`).test(m[0])) || [];
      if (!hex) return;
      const from = i ? words[i - 1].index + words[i - 1][0].length : 0;
      const near = rest.slice(m.index, words[i + 1]?.index ?? rest.length) + (i ? '' : rest.slice(from, m.index));
      const p = has(near, '背景') ? 'backdrop' : has(near, '點綴|腰靠|配色') ? 'mat.accent' : has(near, frameWord) ? 'mat.frameColor' : 'mat.softColor';
      setPath(s, p, hex);
      if (p === 'mat.frameColor' && s.mat.frame === 'wood' && !has(c, '木')) s.mat.frame = 'metal';
      said.push(`${{ backdrop: '背景', 'mat.accent': '點綴', 'mat.frameColor': '框架', 'mat.softColor': '面料' }[p]}用${m[0].replace(/色$/, '')}色`);
    });
  }

  if (fresh) {
    // 名字：材質＋形狀＋椅種；背景避開跟椅子太接近的顏色
    const shape = SHAPES.findIndex(([r]) => has(t, r));
    const w = WOODS.find(([r]) => has(t, r));
    s.name = `${w ? t.match(new RegExp(w[0]))[0].replace(/木$/, '') + '木' : ''}${shape >= 0 ? SHORT[shape] : ''}${NOUN[kind[1]].replace(w ? /^木/ : /^$/, '')}`;
    if (!has(t, '背景')) {
      const score = (b) => Math.min(far(b, s.mat.softColor), far(b, s.mat.frameColor) * 1.2);
      if (score(s.backdrop) < 110) s.backdrop = BACKDROPS.slice().sort((a, b) => score(b) - score(a))[0];
    }
  }

  // 數字
  const num = (r, f) => { const m = t.match(new RegExp(`(?:${r})[^\\d,\\uff0c\\u3002]{0,6}(\\d+(?:\\.\\d+)?)\\s*(?:[-~\\u2013\\uff5e到至]\\s*(\\d+(?:\\.\\d+)?))?\\s*(cm|公分|厘米|mm|毫米|度|°|kg|公斤)?`, 'i')); if (m) f(Number(m[1]), m[2] && Number(m[2]), m[3] || ''); };
  const mm = (v, u) => Math.round(/mm|毫米/i.test(u) || (!u && v >= 120) ? v : v * 10);
  const len = (r, p, label) => num(r, (a, b, u) => { set(p, mm(a, u), `${label} ${mm(a, u)} mm`); });
  num('座高|坐高|椅面高|高度|座面高', (a, b, u) => {
    const lo = mm(a, u);
    set('seat.height', lo, `座高 ${lo}${b ? `–${mm(b, u)}` : ''} mm`);
    if (b) { s.lift.stroke = Math.max(30, mm(b, u) - lo); if (s.lift.type === 'fixed' && !['rocker', 'fold'].includes(s.base.type)) s.lift.type = s.base.type === 'legs' ? 'pins' : 'gas'; }
  });
  len('座寬|坐寬|椅面寬|寬度', 'seat.width', '座寬');
  len('座深|坐深', 'seat.depth', '座深');
  len('背高|椅背高度?|靠背高', 'back.height', '背高');
  len('行程', 'lift.stroke', '升降行程');
  num('後仰|傾角|傾仰|傾斜', (a) => { set('tilt.max', a > 80 ? Math.max(8, a - 90 - s.back.lean) : a, `後仰 ${a}°`); });
  num('體重|承重|載重', (a) => { set('person.weight', a, `體重 ${a} kg`); });
  num('身高', (a) => { set('person.height', a, `身高 ${a} cm`); });

  return { spec: s, said: [...new Set(said)], fresh, understood: said.length > 0 };
}

/** 給 AI 的提示詞：要求回傳與本機相同格式的 JSON */
export function prompt(text, current) {
  const ranges = Object.entries(RANGES).map(([k, [lo, hi, n, u]]) => `- ${k}: ${lo}–${hi}${u ? ' ' + u : ''}(${n})`).join('\n');
  const opts = Object.entries(OPTIONS).map(([k, o]) => `- ${k}: ${Object.entries(o).map(([a, b]) => `"${a}" ${b}`).join(' | ')}`).join('\n');
  return `你是椅子設計師兼機構工程師。把使用者的描述轉成一份參數化椅子規格，程式會用它生成 3D 模型與可運作的機構。

使用者的描述:
"""
${text}
"""

目前的椅子（如果描述是在修改，就保留沒提到的部分；如果是新椅子，就整份重新設計）:
${JSON.stringify(current)}

數值範圍:
${ranges}

選項:
${opts}
- extras.headrest / extras.lumbar / extras.depthSlide: true | false

造型:
- back.outline 是 6 個數字，由椅背底部到頂部，每個是該高度的半寬比例（0.25–1.15,1 = 椅背寬的一半）。這是造型的主角：花瓣、收腰、蛋形、扇形都靠它，請依描述大膽設計，不要永遠用接近 1 的值。
- seat.outline 同樣 6 個數字，由座面後緣到前緣（0.6–1.1 較好坐）。
- corner 是兩端圓角;back.wrap 是椅背兩側往前環抱的量。
- backdrop 是展示背景色，選一個能襯托椅子、飽和而不刺眼的顏色。顏色一律 #rrggbb。

機構規則:
- lift "gas"/"screw" 可配 star、disc、legs;"pins" 只配 legs;"scissor" 只配 scissor。rocker 與 fold 必須 lift fixed、tilt fixed。
- tilt "sync" 適合辦公椅;"center" 適合一體殼與會議椅;"prop" 適合木製躺椅;"recliner" 會連動腿靠，適合休閒椅。seat.thick 在 prop、recliner 要 60 以上。
- back.type "shell" 只配 tilt fixed 或 center。
- 氣壓棒需要高度:seat.height ≥ lift.stroke + seat.thick + 235(輪腳)。
- 椅背後仰越多，底座要越大。

只回傳 JSON，不要其他文字:
{"reply":"用繁體中文 2–3 句說明造型想法與選用機構的理由","spec":{"name":"6 字內的名字","concept":"一句設計概念","backdrop":"#rrggbb","seat":{"height":0,"width":0,"depth":0,"thick":0,"corner":0,"dish":0,"style":"","outline":[0,0,0,0,0,0]},"back":{"type":"","height":0,"width":0,"thick":0,"lean":0,"corner":0,"wrap":0,"lumbar":0,"count":0,"outline":[0,0,0,0,0,0]},"base":{"type":"","count":0,"radius":0,"splay":0,"leg":"","foot":"","rockR":0},"lift":{"type":"","stroke":0},"tilt":{"type":"","max":0},"arms":{"type":""},"extras":{"headrest":false,"lumbar":false,"depthSlide":false},"mat":{"soft":"","softColor":"","frame":"","frameColor":"","accent":""},"person":{"height":0,"weight":0}}}`;
}

/** 從文字中找出規格 JSON(AI 回覆或匯入檔);找不到回傳 null */
export function readJSON(text) {
  const a = text.indexOf('{');
  const b = text.lastIndexOf('}');
  if (a < 0 || b <= a) return null;
  try {
    const o = JSON.parse(text.slice(a, b + 1));
    const spec = o.spec || o;
    if (!spec || typeof spec !== 'object' || !(spec.seat || spec.back || spec.base)) return null;
    return { spec, reply: typeof o.reply === 'string' ? o.reply.slice(0, 600) : '' };
  } catch { return null; }
}
