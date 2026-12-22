import test from 'node:test';
import assert from 'node:assert/strict';
import { describe, readJSON, prompt } from '../js/describe.js';
import { design } from '../js/checks.js';
import { getPath, joints, restPose } from '../js/spec.js';
import { buildDemo, sample } from '../js/demo.js';
import { PRESETS } from '../js/presets.js';

const office = design(PRESETS[0]).s;
const cases = [
  ['我要一張胡桃木的搖椅，椅背要高一點，坐墊用墨綠色', { 'base.type': 'rocker', 'mat.frame': 'wood', 'mat.frameColor': '#5b3a26', 'mat.softColor': '#24483a', 'back.height': 720 }],
  ['設計一張可以躺的休閒椅，椅背像花瓣，粉紅色絨布，要有腿靠', { 'tilt.type': 'recliner', 'mat.softColor': '#e9a3ae', 'back.corner': 240 }],
  ['做一張人體工學辦公椅，座高 42-52 公分，黑色網背，不要頭枕', { 'seat.height': 420, 'lift.stroke': 100, 'back.type': 'mesh', 'extras.headrest': false, 'mat.softColor': '#1b1c1e' }],
  ['給小孩用的成長椅，身高120公分', { 'lift.type': 'pins', 'person.height': 120 }],
  ['露營用的折疊椅', { 'base.type': 'fold' }],
  ['黑色皮革吧台椅，鍍鉻底座，座高65cm', { 'base.type': 'disc', 'seat.height': 650, 'mat.soft': 'leather', 'mat.frame': 'chrome', 'mat.softColor': '#1b1c1e' }],
  ['我想要一張簡單的木餐椅，高度可以調整，白色椅腳', { 'base.type': 'legs', 'lift.type': 'pins', 'mat.frameColor': '#f1efea' }],
];
for (const [text, want] of cases) test(`新設計：${text}`, () => {
  const r = describe(text, office);
  assert.ok(r.fresh);
  for (const [k, v] of Object.entries(want)) assert.deepEqual(getPath(r.spec, k), v, `${k} ← ${r.said}`);
  design(r.spec);
});
const edits = [
  ['扶手拿掉', { 'arms.type': 'none' }], ['座面再高一點', { 'seat.height': 460 }], ['椅背矮一點', { 'back.height': 480 }],
  ['換成紅色', { 'mat.softColor': '#c5282f' }], ['腳換成白色', { 'mat.frameColor': '#f1efea' }], ['不要輪子', { 'base.foot': 'glide' }], ['後仰更多', { 'tilt.max': 32 }], ['座寬 55 公分', { 'seat.width': 550 }],
];
for (const [text, want] of edits) test(`修改：${text}`, () => {
  const r = describe(text, office);
  assert.equal(r.fresh, false, r.said.join());
  for (const [k, v] of Object.entries(want)) assert.deepEqual(getPath(r.spec, k), v, `${k} ← ${r.said}`);
});
test('聽不懂就說聽不懂，不亂改', () => {
  const r = describe('哈囉你好', office);
  assert.equal(r.understood, false);
  assert.deepEqual(r.spec, office);
});
test('AI 回覆的 JSON 可以讀出來', () => {
  assert.ok(prompt('x', office).includes('back.outline'));
  assert.equal(readJSON('好的!```json\n{"reply":"嗨","spec":{"seat":{"height":450}}}\n```').spec.seat.height, 450);
  assert.equal(readJSON('{壞掉}'), null);
  assert.equal(readJSON('{"a":1}'), null);
});
test('示範動畫：姿勢都在關節範圍內、連續、最後回到原點', () => {
  for (const p of PRESETS) {
    const d = design(p);
    const demo = buildDemo(d, restPose());
    let last = sample(demo, 0).pose;
    for (let t = 0; t <= demo.total; t += 1 / 60) {
      const { pose } = sample(demo, t);
      for (const j of joints(d)) {
        assert.ok(pose[j.key] >= j.min - 1e-6 && pose[j.key] <= j.max + 1e-6, `${p.name} ${j.key} ${pose[j.key]}`);
        assert.ok(Math.abs(pose[j.key] - last[j.key]) < (j.max - j.min) * 0.12, `${p.name} ${j.key} 跳動 @${t}`);
      }
      last = pose;
    }
    const end = sample(demo, demo.total).pose;
    for (const j of joints(d)) assert.ok(Math.abs(end[j.key]) < 1e-6);
  }
});
test('全形標點與數字也能解析', () => {
  const r = describe('設計一張橡木搖椅\uff0c座高\uff14\uff12公分\u3002椅背像葉子\uff0c藍色坐墊\uff0c不要扶手', office);
  assert.equal(r.spec.base.type, 'rocker');
  assert.equal(r.spec.seat.height, 420);
  assert.equal(r.spec.arms.type, 'none');
  assert.equal(r.spec.mat.softColor, '#2f62b5');
  assert.equal(r.spec.name, '橡木葉形搖椅');
});
for (const [text, path, want] of [
  ['橡木搖椅\uff0c海軍藍絨布', 'back.type', 'spindles'], ['換成網布', 'back.type', 'mesh'], ['椅背寬敞', 'seat.width', 540], ['座墊加厚實一點', 'seat.thick', 86],
  ['改成三支腳', 'base.count', 3], ['三腳', 'base.count', 3], ['底座穩固', 'base.radius', 375], ['一體成型', 'back.type', 'shell'], ['座面高一些', 'seat.height', 460], ['座面窄一點', 'seat.width', 460],
]) test(`詞組：${text} → ${path}`, () => assert.equal(getPath(describe(text, office).spec, path), want));
test('規則裡沒有混進全形括號', async () => {
  const { readFile } = await import('node:fs/promises');
  const src = (await readFile(new URL('../js/describe.js', import.meta.url), 'utf8')).split('給 AI 的提示詞')[0];
  for (const m of src.matchAll(/has\([a-z]+, '([^']*)'\)|= \/(.*?)\/[;,]/g)) assert.ok(!/[\uff08\uff09]/.test(m[0]), m[0]);
});
