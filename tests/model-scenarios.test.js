'use strict';
const { test } = require('node:test'), A = require('node:assert/strict');
const { Sim, fresh, run, skip, beta, avg, meanMap, findNaN } = require('./helpers');
const near = (a, b, e, m) => A.ok(Math.abs(a - b) <= e, `${m || ''} ${a} ≠ ${b} ±${e}`);

test('создание: одинаковый результат при повторе (генератор с фиксированным зерном)', () => { const a = Sim.create('startup'), b = Sim.create('startup'); A.deepEqual(a.nz, b.nz); A.deepEqual(a.burnz, b.burnz); });
test('создание: часы на нуле, конца нет, все каналы целы', () => { for (const n of ['power', 'half', 'startup', 'chernobyl']) { const S = fresh(n); A.equal(S.t, 0, n); A.equal(S.over, null); A.equal(S.deadCount, 0); A.equal(S.name, n); A.ok(S.log.length > 0); A.ok(S.dead.every(d => !d)); } });
test('100%: параметры в рабочих пределах', () => { const S = fresh('power'), d = Sim.derive(S); near(S.agg.Pn, 1, 0.01); A.ok(d.orm > 18 && d.orm < 32, 'ОЗР ' + d.orm); A.ok(S.agg.tfMax < 1300); near(S.agg.xm, 0.148, 0.02); A.ok(S.ar.on && S.lar.on); near(S.ar.pos, 0.5, 0.15); });
test('50%: параметры в рабочих пределах', () => { const S = fresh('half'); near(S.agg.Pn, 0.5, 0.01); A.ok(S.agg.tfMax < 800); A.equal(S.pumps.filter(p => p.on).length, 4); A.ok(S.ar.pos > 0.2 && S.ar.pos < 0.8); });
test('100%: 8 часов автоматики на перемотке — мощность держится, перекоса нет', () => { const S = fresh('power'), pk = Math.max(...S.n); skip(S, 8 * 3600, 60); near(S.agg.Pn, 1, 0.02); A.ok(Math.max(...S.n) < pk * 1.15); A.equal(S.deadCount, 0); A.ok(S.agg.tfMax < 1300); });
test('50%: 8 часов автоматики на перемотке', () => { const S = fresh('half'), pk = Math.max(...S.n); skip(S, 8 * 3600, 60); near(S.agg.Pn, 0.5, 0.02); A.ok(Math.max(...S.n) < pk * 1.25, `пик ${pk} → ${Math.max(...S.n)}`); });
test('advance: возвращает прожитое время и двигает часы ровно на него', () => { const S = fresh('power'); let d = Sim.advance(S, 0.5, 0, false); near(d, 0.5, 0.011); near(S.t, d, 1e-9); const t = S.t; d = Sim.advance(S, 100, 0, true); near(d, 100, 0.05); near(S.t - t, 100, 0.05); near(S.elapsed, S.t, 1e-6); });
test('advance: бюджет времени обрывает счёт', () => { const S = fresh('power'), t0 = performance.now(); const d = Sim.advance(S, 60, 20, false); A.ok(d < 60 && d > 0); A.ok(performance.now() - t0 < 1000); });
test('мелкий и крупный шаг дают одно и то же', () => { const a = fresh('half'), b = fresh('half'); for (const S of [a, b]) { S.ar.on = S.lar.on = false; S.rods.forEach(r => { if (r.type === 'USP') r.target = 0.75; }); } run(a, 15, null, false); run(b, 15, null, true); near(a.agg.Pn, b.agg.Pn, 0.01); near(a.agg.tfMax, b.agg.tfMax, 10); });
test('перемотка и точный счёт согласны по ксенону и йоду', () => { const mk = () => { const S = fresh('power'); S.ar.sp = 0.8; run(S, 60); return S; }; const a = mk(), b = structuredClone(a); run(a, 240); skip(b, 240, 60); near(meanMap(a.xe), meanMap(b.xe), 0.004); near(a.agg.Pdec, b.agg.Pdec, 0.001); });
test('перемотка: период не застревает на старом значении', () => { const S = fresh('power'); S.period = 8; S.ph.length = 0; skip(S, 1200, 60); A.ok(!(S.period > 0 && S.period < 100), 'период ' + S.period); });
test('перемотка на 100% с включёнными защитами не вызывает ложной АЗ-5', () => { const S = fresh('power', false); skip(S, 2 * 3600, 20); A.equal(S.az5, false, S.az5Reason); });
test('графит на перемотке прогревается так же, как при точном счёте', () => { const mk = () => { const S = fresh('power'); S.Tg -= 200; return S; }; const a = mk(), b = mk(); run(a, 180); skip(b, 180, 30); near(a.Tg, b.Tg, 5); });

test('пуск: реактивность растёт монотонно, шаг 5% меньше 1β', () => {
  const S = fresh('startup'); run(S, 9); let prev = beta(S);
  for (let rr = 95; rr >= 35; rr -= 5) { Sim.setRR(S, rr / 100); run(S, 9); const b = beta(S); A.ok(b > prev, `РР ${rr}: ${prev} → ${b}`); A.ok(b - prev < 1, 'шаг ' + (b - prev)); prev = b; } A.ok(Math.abs(prev) < 0.5, 'критичность около 35%: ' + prev);
});
test('пуск по инструкции: 5%, затем 1% → мощность 3% → АР, РР помогает АР; мощность держится у 5%', () => {
  const S = fresh('startup'); let rr = 100, last = -99; const move = d => { rr += d; Sim.setRR(S, rr / 100); last = S.t; };
  while (S.agg.Pn < 0.03 && !S.over && S.t < 3000) { if (S.t - last >= 20 && !(S.period > 0 && S.period < 60)) move(beta(S) < -1 ? -5 : -1); run(S, 3); }
  A.ok(S.agg.Pn >= 0.03, 'мощность ' + S.agg.Pn); Object.assign(S.ar, { on: true, cur: S.agg.Pn, sp: 0.05, i: 0, pos: avg(S, 'AR') }); let hi = 0;
  run(S, 300, () => { hi = Math.max(hi, S.agg.Pn); if (S.t - last > 15) { if (S.ar.pos > 0.8) move(1); else if (S.ar.pos < 0.2) move(-1); } }, true, 3);
  near(S.agg.Pn, 0.05, 0.025); A.ok(hi < 0.12, 'пик ' + hi); A.equal(S.over, null); A.equal(S.deadCount, 0);
});
test('пуск: если тянуть стержни без остановки, защита по периоду глушит без повреждений', () => {
  const S = fresh('startup', false); for (let rr = 95; rr >= 0 && !S.az5; rr -= 5) { Sim.setRR(S, rr / 100); run(S, 9, () => !S.az5, true, 0.3); } A.ok(S.az5); A.match(S.az5Reason, /период/); run(S, 30); A.equal(S.over, null); A.equal(S.deadCount, 0);
});

/* случайный оператор: что бы ни нажимали, числа остаются числами и в физических пределах */
for (const seed of [1, 2, 3, 4]) test('случайные действия оператора, зерно ' + seed, () => {
  let q = seed * 7919; const rnd = () => (q = (q * 1103515245 + 12345) % 2147483648) / 2147483648, pick = a => a[Math.floor(rnd() * a.length)];
  const S = fresh(pick(['power', 'half', 'chernobyl', 'startup']), rnd() < 0.5);
  const acts = [() => Sim.setRR(S, rnd()), () => { const v = rnd(); S.rods.forEach(r => { if (r.type === 'USP') r.target = v; }); }, () => { const r = pick(S.rods); r.target = rnd(); r.manual = r.type === 'AR' || r.type === 'LAR'; }, () => { S.ar.on = !S.ar.on && !S.az5; }, () => { S.ar.sp = rnd() * 1.1; }, () => { S.lar.on = !S.lar.on && !S.az5; }, () => { const p = pick(S.pumps); p.on = !p.on; }, () => { const p = pick(S.pumps); p.src = pick(['grid', 'tg']); }, () => { S.gridOK = !S.gridOK; }, () => { S.eccs.on = !S.eccs.on; }, () => { S.bru.auto = !S.bru.auto; S.bru.man = rnd(); }, () => { S.bru.blocked = !S.bru.blocked; }, () => { S.feed.auto = !S.feed.auto; S.feed.man = rnd() * 1.2; }, () => { S.feed.n = Math.floor(rnd() * 5); }, () => { S.cw = Math.floor(rnd() * 5); }, () => Sim.cmd[pick(['startTG', 'stopTG', 'resetTG', 'houseTG'])](S, rnd() < 0.5 ? 0 : 1), () => Sim.refuel(S, pick(Sim.FUEL), pick([2, 2.4])), () => { if (rnd() < 0.3) Sim.scram(S, 'случайно'); }, () => { S.az5 = false; }, () => skip(S, 600, 100)];
  for (let k = 0; k < 60 && !S.over; k++) {
    pick(acts)(); run(S, 1.8); A.equal(findNaN(S), null, 'шаг ' + k);
    A.ok(S.agg.Pn >= 0); A.ok(S.P >= 0.1 && S.P <= 14); A.ok(S.L >= 0 && S.L <= 100); A.ok(S.eccs.tank >= 0 && S.eccs.tank <= 100); A.ok(S.F > 0 && S.F < 2); A.ok(S.cp >= 3.5 && S.cp <= 100);
    for (const r of S.rods) A.ok(r.pos >= 0 && r.pos <= 1); for (const p of S.pumps) A.ok(p.s >= 0 && p.s <= 1.2); for (const v of S.vdz) if (v < 0 || v > 1) A.fail('пар ' + v); for (const x of S.xez) if (x < 0) A.fail('ксенон ' + x);
  }
});
