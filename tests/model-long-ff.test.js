'use strict';
/* Долгие проверки вынесены в отдельные файлы: node --test выполняет файлы параллельно. */
const { test } = require('node:test'), A = require('node:assert/strict');
const { Sim, fresh, run, skip, beta, avg, meanMap, findNaN, rods } = require('./helpers');
const near = (a, b, e, m) => A.ok(Math.abs(a - b) <= e, `${m || ''} ${a} ≠ ${b} ±${e}`);

const frames = (S, T) => { while (S.t < T - 0.01 && !S.over) Sim.advance(S, Math.min(16.7, T - S.t), 0, true); return S; };
test('перемотка = точный счёт: уровень и давление при обесточивании после АЗ-5', () => {
  const a = fresh('power'); Sim.scram(a, 'т'); run(a, 60); a.gridOK = false; run(a, 60); const b = structuredClone(a), L0 = a.L; run(a, 420); frames(b, a.t);
  A.ok(a.L < L0 - 10, 'уровень должен заметно упасть'); near(b.L, a.L, 1, 'уровень'); near(b.P, a.P, 0.1, 'давление'); near(b.agg.Pdec, a.agg.Pdec, 0.001, 'остаточное тепло');
});
test('перемотка = точный счёт: рост мощности без АР', () => {
  const a = fresh('half'); a.ar.on = a.lar.on = false; rods(a, 'USP').slice(0, 2).forEach(r => { r.target = 0.1; }); const b = structuredClone(a); run(a, 240); frames(b, a.t);
  A.ok(a.agg.Pn > 0.52, 'мощность должна вырасти: ' + a.agg.Pn); near(b.agg.Pn, a.agg.Pn, 0.005);
});
