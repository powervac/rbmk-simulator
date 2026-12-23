'use strict';
/* Долгие проверки вынесены в отдельные файлы: node --test выполняет файлы параллельно. */
const { test } = require('node:test'), A = require('node:assert/strict');
const { Sim, fresh, run, skip, beta, avg, meanMap, findNaN, rods } = require('./helpers');
const near = (a, b, e, m) => A.ok(Math.abs(a - b) <= e, `${m || ''} ${a} ≠ ${b} ±${e}`);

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
test('пуск по инструкции проходит с включённой защитой по периоду', () => {
  const S = fresh('startup'); S.prot.period.blocked = false; let rr = 100, last = -99, mn = Infinity;
  while (S.agg.Pn < 0.03 && !S.az5 && !S.over && S.t < 3000) { if (S.t - last >= 20 && !(S.period > 0 && S.period < 60)) { rr -= rr > 40 ? 5 : 1; Sim.setRR(S, rr / 100); last = S.t; } run(S, 3, null, true, 3); if (S.agg.Pn > 1e-5 && S.period > 0) mn = Math.min(mn, S.period); }
  A.equal(S.az5, false, S.az5Reason); A.ok(S.agg.Pn >= 0.03); A.ok(mn > 12, 'минимальный период ' + mn);
});
