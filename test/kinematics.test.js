import test from 'node:test';
import assert from 'node:assert/strict';
import * as K from '../js/kinematics.js';
import { OPTIONS, joints, clean, fitPose, restPose } from '../js/spec.js';
import { design, checks, solveTilt, margin, bom } from '../js/checks.js';
import { PRESETS } from '../js/presets.js';

const near = (a, b, msg, e = 1e-6) => assert.ok(Math.abs(a - b) < e, `${msg}: ${a} ≠ ${b}`);
const all = (type) => PRESETS.map(design).filter((d) => d.tilt?.kind === type || d.s.base.type === type || d.s.lift.type === type);

test('同步傾仰:B–C 桿長不變、滾輪不離開滑槽、座角小於背角', () => {
  for (const d of all('sync')) for (let a = 0; a <= d.s.tilt.max; a += 0.5) {
    const m = d.tilt;
    const r = K.syncSolve(m, a * K.RAD);
    near(K.dist(r.B, r.C), m.L, 'BC');
    near(K.dist(r.B, m.A), K.dist(m.B0, m.A), 'AB');
    const w = K.sub(r.C, m.C0);
    near(w[0] * m.u[1] - w[1] * m.u[0], 0, '滑槽');
    if (a > 1) assert.ok(r.seat > 0.3 * r.back && r.seat < 0.7 * r.back, `座背比 ${r.seat / r.back}`);
  }
});

test('連動腿靠：四連桿全程閉合、單調、抬到目標角', () => {
  for (const d of all('recliner')) {
    const m = d.tilt;
    let last = -1;
    for (let a = 0; a <= d.s.tilt.max; a += 0.5) {
      const r = K.reclinerSolve(m, a * K.RAD);
      near(K.dist(r.Q, r.R), m.rod, '拉桿');
      near(K.dist(r.R, m.S), m.r, '曲柄');
      near(K.dist(r.Q, m.P), K.dist(m.Q0, m.P), '搖臂');
      assert.ok(r.leg > last);
      last = r.leg;
    }
    near(last / K.RAD, 76, '腿靠角', 0.5);
  }
});

test('撐桿齒條：桿長不變，定位時尾端落在齒槽', () => {
  for (const d of all('prop')) for (let i = 0; i <= 40; i++) {
    const max = d.s.tilt.max * K.RAD;
    const r = K.propSolve(d.tilt, (max * i) / 40, max);
    near(K.dist(r.Q, r.T), d.tilt.L, '撐桿');
    if (i % 10 === 0) near(r.T[0], d.tilt.notches[i / 10], '齒位');
  }
});

test('剪刀升降：臂長不變、座面保持水平', () => {
  for (const d of all('scissor')) for (let l = 0; l <= d.S; l += 5) {
    const h = d.mount0 - 65 + l;
    const r = K.scissorSolve(d.scissor, h);
    near(K.dist(r.a, r.d), d.scissor.L, 'AD');
    near(K.dist(r.b, r.c), d.scissor.L, 'BC');
    near(r.c[1], r.d[1], '水平');
  }
});

test('摺疊：桿長不變、兩腳都在地面、打開時座面水平', () => {
  for (const d of all('fold')) {
    near(K.foldSolve(d.fold, 0).seat, 0, '座面水平');
    for (let k = 0; k <= 1; k += 0.05) {
      const r = K.foldSolve(d.fold, k);
      near(K.dist(r.X, r.A), d.fold.a, 'XA');
      near(K.dist(r.X, r.B), d.fold.b, 'XB');
      near(K.dist(r.X, r.F1), d.fold.f1, 'XF1');
      near(K.dist(r.X, r.F2), d.fold.f2, 'XF2');
    }
  }
});

test('所有相容性組合都能解出設計，且全行程可解、不後翻', () => {
  let n = 0;
  for (const base of Object.keys(OPTIONS['base.type'])) for (const lift of Object.keys(OPTIONS['lift.type']))
    for (const tilt of Object.keys(OPTIONS['tilt.type'])) for (const back of Object.keys(OPTIONS['back.type']))
      for (const [h, dep, th] of [[300, 320, 14], [430, 460, 60], [760, 600, 150]]) {
        const d = design({ seat: { height: h, depth: dep, thick: th }, back: { type: back }, base: { type: base, radius: 200, splay: 0 }, lift: { type: lift, stroke: 220 }, tilt: { type: tilt, max: 45 }, arms: { type: 'post' }, extras: { headrest: true, lumbar: true, depthSlide: true } });
        for (const j of joints(d)) assert.ok(j.max > j.min, `${j.key} 沒有行程`);
        for (let i = 0; i <= 10; i++) {
          const r = solveTilt(d, (d.s.tilt.max * i) / 10);
          assert.ok(r && Number.isFinite(r.seat) && Number.isFinite(r.back), `${base}/${lift}/${tilt}/${h} 無解`);
        }
        if (base !== 'rocker' && d.s.base.type !== 'rocker') assert.ok(margin(d, d.s.tilt.max) > 0, `${base}/${lift}/${tilt}/${back}/${h} 會後翻 ${margin(d, d.s.tilt.max)}`);
        for (const c of checks(d)) assert.ok(!/NaN|undefined/.test(c.value + c.why), c.title + c.value + c.why);
        // 再解一次要得到同樣的結果
        assert.deepEqual(design(d.s).s, d.s, `${base}/${lift}/${tilt}/${back}/${h} 不收斂`);
        assert.ok(bom(d).length > 2);
        n++;
      }
  assert.ok(n > 500);
});

test('預設款不需要自動修正，檢核沒有紅燈', () => {
  for (const p of PRESETS) {
    const d = design(p);
    assert.deepEqual(d.notes, [], p.name);
    for (const c of checks(d, { ...restPose(), recline: d.s.tilt.max })) assert.notEqual(c.status, 'bad', p.name + c.title);
    const f = fitPose(d, restPose()).pose;
    for (const j of joints(d)) assert.ok(f[j.key] >= j.min && f[j.key] <= j.max);
  }
});

test('壞資料會被收斂成合法規格', () => {
  const s = clean({ seat: { height: 'abc', width: 99999, outline: [1, 2] }, back: { type: '__proto__' }, base: null, mat: { softColor: 'red;}' }, person: 5 });
  assert.equal(s.seat.height, 430);
  assert.equal(s.seat.width, 640);
  assert.equal(s.back.type, 'pad');
  assert.equal(s.mat.softColor, '#2c3a4a');
  assert.equal(clean(null).name, '未命名椅子');
});
