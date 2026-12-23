'use strict';
const { test } = require('node:test'), A = require('node:assert/strict');
const { Sim, fresh, run, skip, beta, avg, meanMap, findNaN } = require('./helpers');
const near = (a, b, e, m) => A.ok(Math.abs(a - b) <= e, `${m || ''} ${a} ≠ ${b} ±${e}`);

test('создание: одинаковый результат при повторе (генератор с фиксированным зерном)', () => { const a = Sim.create('startup'), b = Sim.create('startup'); A.deepEqual(a.nz, b.nz); A.deepEqual(a.burnz, b.burnz); });
test('создание: часы на нуле, конца нет, все каналы целы', () => { for (const n of ['power', 'half', 'startup', 'chernobyl']) { const S = fresh(n); A.equal(S.t, 0, n); A.equal(S.over, null); A.equal(S.deadCount, 0); A.equal(S.name, n); A.ok(S.log.length > 0); A.ok(S.dead.every(d => !d)); } });
test('100%: параметры в рабочих пределах', () => { const S = fresh('power'), d = Sim.derive(S); near(S.agg.Pn, 1, 0.01); A.ok(d.orm > 18 && d.orm < 32, 'ОЗР ' + d.orm); A.ok(S.agg.tfMax < 1300); near(S.agg.xm, 0.148, 0.02); A.ok(S.ar.on && S.lar.on); near(S.ar.pos, 0.5, 0.15); });
test('50%: параметры в рабочих пределах', () => { const S = fresh('half'); near(S.agg.Pn, 0.5, 0.01); A.ok(S.agg.tfMax < 800); A.equal(S.pumps.filter(p => p.on).length, 4); A.ok(S.ar.pos > 0.2 && S.ar.pos < 0.8); });
test('advance: возвращает прожитое время и двигает часы ровно на него', () => { const S = fresh('power'); let d = Sim.advance(S, 0.5, 0, false); near(d, 0.5, 0.011); near(S.t, d, 1e-9); const t = S.t; d = Sim.advance(S, 100, 0, true); near(d, 100, 0.05); near(S.t - t, 100, 0.05); near(S.elapsed, S.t, 1e-6); });
test('advance: бюджет времени обрывает счёт', () => { const S = fresh('power'), t0 = performance.now(); const d = Sim.advance(S, 60, 20, false); A.ok(d < 60 && d > 0); A.ok(performance.now() - t0 < 1000); });
test('мелкий и крупный шаг дают одно и то же', () => { const a = fresh('half'), b = fresh('half'); for (const S of [a, b]) { S.ar.on = S.lar.on = false; S.rods.forEach(r => { if (r.type === 'USP') r.target = 0.75; }); } run(a, 15, null, false); run(b, 15, null, true); near(a.agg.Pn, b.agg.Pn, 0.01); near(a.agg.tfMax, b.agg.tfMax, 10); });
test('перемотка и точный счёт согласны по ксенону и йоду', () => { const mk = () => { const S = fresh('power'); S.ar.sp = 0.8; run(S, 60); return S; }; const a = mk(), b = structuredClone(a); run(a, 240); skip(b, 240, 60); near(meanMap(a.xe), meanMap(b.xe), 0.004); near(a.agg.Pdec, b.agg.Pdec, 0.001); });
test('перемотка: период не застревает на старом значении', () => { const S = fresh('power'); S.period = 8; S.ph.length = 0; skip(S, 1200, 60); A.ok(!(S.period > 0 && S.period < 100), 'период ' + S.period); });
test('перемотка на 100% с включёнными защитами не вызывает ложной АЗ-5', () => { const S = fresh('power', false); skip(S, 2 * 3600, 20); A.equal(S.az5, false, S.az5Reason); });
test('графит на перемотке прогревается так же, как при точном счёте', () => { const mk = () => { const S = fresh('power'); S.Tg -= 200; return S; }; const a = mk(), b = mk(); run(a, 180); skip(b, 180, 30); near(a.Tg, b.Tg, 5); });

test('пуск: если тянуть стержни без остановки, защита по периоду глушит без повреждений', () => {
  const S = fresh('startup', false); for (let rr = 95; rr >= 0 && !S.az5; rr -= 5) { Sim.setRR(S, rr / 100); run(S, 9, () => !S.az5, true, 0.3); } A.ok(S.az5); A.match(S.az5Reason, /период/); run(S, 30); A.equal(S.over, null); A.equal(S.deadCount, 0);
});

/* случайный оператор: что бы ни нажимали, числа остаются числами и в физических пределах */
