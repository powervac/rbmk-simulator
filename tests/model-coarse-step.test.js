'use strict';
const { test } = require('node:test'), A = require('node:assert/strict');
const { Sim, fresh, run, rods } = require('./helpers');
/* Подкритичный реактор с глубоко введёнными стержнями: крупный шаг (от ×30) обязан идти за мелким, без скачков мощности. */
function restart(big) {
  const S = fresh('power'), o = []; Sim.scram(S, 'т'); run(S, 25, null, big); S.az5 = false; S.rods.forEach(r => { r.target = r.pos; });
  rods(S, 'AR').forEach(r => { r.target = 0.5; }); rods(S, 'LAR').forEach(r => { r.target = 0.3; }); Sim.setRR(S, 0.7);
  run(S, 60, null, big); Sim.setRR(S, 0.66); run(S, 70, S => { o.push(S.agg.Pn); }, big); return o;
}
test('крупный шаг при введённых стержнях: мощность та же, что на мелком, без раскачки', () => {
  const a = restart(false), b = restart(true); let bad = 0; A.equal(a.length, b.length);
  a.forEach((x, k) => { bad = Math.max(bad, Math.abs(Math.log(b[k] / x))); }); A.ok(bad < 0.25, 'расхождение в ' + Math.exp(bad).toFixed(2) + ' раза');
});
