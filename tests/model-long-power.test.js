'use strict';
/* Долгие проверки вынесены в отдельные файлы: node --test выполняет файлы параллельно. */
const { test } = require('node:test'), A = require('node:assert/strict');
const { Sim, fresh, run, skip, beta, avg, meanMap, findNaN, rods } = require('./helpers');
const near = (a, b, e, m) => A.ok(Math.abs(a - b) <= e, `${m || ''} ${a} ≠ ${b} ±${e}`);

test('100%: 8 часов автоматики на перемотке — мощность держится, перекоса нет', () => { const S = fresh('power'), pk = Math.max(...S.n); skip(S, 8 * 3600, 60); near(S.agg.Pn, 1, 0.02); A.ok(Math.max(...S.n) < pk * 1.15); A.equal(S.deadCount, 0); A.ok(S.agg.tfMax < 1300); });
test('50%: 8 часов автоматики на перемотке', () => { const S = fresh('half'), pk = Math.max(...S.n); skip(S, 8 * 3600, 60); near(S.agg.Pn, 0.5, 0.02); A.ok(Math.max(...S.n) < pk * 1.25, `пик ${pk} → ${Math.max(...S.n)}`); });
