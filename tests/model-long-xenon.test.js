'use strict';
/* Долгие проверки вынесены в отдельные файлы: node --test выполняет файлы параллельно. */
const { test } = require('node:test'), A = require('node:assert/strict');
const { Sim, fresh, run, skip, beta, avg, meanMap, findNaN, rods } = require('./helpers');
const near = (a, b, e, m) => A.ok(Math.abs(a - b) <= e, `${m || ''} ${a} ≠ ${b} ±${e}`);

test('йодная яма: после остановки ксенон растёт, пик через 5–14 ч, затем распад', () => {
  const S = fresh('power'), x0 = meanMap(S.xe); Sim.scram(S, 'тест'); run(S, 20); let pk = 0, tp = 0; const T0 = S.t; skip(S, 50 * 3600, 600, () => { const x = meanMap(S.xe); if (x > pk) { pk = x; tp = S.t; } });
  const h = (tp - T0) / 3600; A.ok(pk > 1.8 * x0, 'пик ' + pk); A.ok(h > 5 && h < 14, 'через ' + h + ' ч'); A.ok(meanMap(S.xe) < 0.5 * pk);
});
test('остаточное тепло: ≈6,5% на мощности, спадает после остановки', () => {
  const S = fresh('power'); near(S.agg.Pdec, 0.065, 0.005); Sim.scram(S, 'тест'); run(S, 40); const p1 = S.agg.Pdec; A.ok(p1 > 0.035 && p1 < 0.065); skip(S, 7200, 60); A.ok(S.agg.Pdec < 0.02, '' + S.agg.Pdec); A.ok(S.agg.Pdec > 0);
});
test('выгорание растёт на 1 эфф. сутки за сутки на 100%', () => { const S = fresh('power'), b = meanMap(S.burn); skip(S, 43200, 600); near(meanMap(S.burn) - b, 0.5, 0.02); });
