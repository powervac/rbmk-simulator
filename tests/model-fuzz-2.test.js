'use strict';
/* Долгие проверки вынесены в отдельные файлы: node --test выполняет файлы параллельно. */
const { test } = require('node:test'), A = require('node:assert/strict');
const { Sim, fresh, run, skip, beta, avg, meanMap, findNaN, rods } = require('./helpers');
const near = (a, b, e, m) => A.ok(Math.abs(a - b) <= e, `${m || ''} ${a} ≠ ${b} ±${e}`);

for (const seed of [2, 3]) test('случайные действия оператора, зерно ' + seed, () => {
  let q = seed * 7919; const rnd = () => (q = (q * 1103515245 + 12345) % 2147483648) / 2147483648, pick = a => a[Math.floor(rnd() * a.length)];
  const S = fresh(pick(['power', 'half', 'chernobyl', 'startup']), rnd() < 0.5);
  const acts = [() => Sim.setRR(S, rnd()), () => { const v = rnd(); S.rods.forEach(r => { if (r.type === 'USP') r.target = v; }); }, () => { const r = pick(S.rods); r.target = rnd(); r.manual = r.type === 'AR' || r.type === 'LAR'; }, () => { S.ar.on = !S.ar.on && !S.az5; }, () => { S.ar.sp = rnd() * 1.1; }, () => { S.lar.on = !S.lar.on && !S.az5; }, () => { const p = pick(S.pumps); p.on = !p.on; }, () => { const p = pick(S.pumps); p.src = pick(['grid', 'tg']); }, () => { S.gridOK = !S.gridOK; }, () => { S.eccs.on = !S.eccs.on; }, () => { S.bru.auto = !S.bru.auto; S.bru.man = rnd(); }, () => { S.bru.blocked = !S.bru.blocked; }, () => { S.feed.auto = !S.feed.auto; S.feed.man = rnd() * 1.2; }, () => { S.feed.n = Math.floor(rnd() * 5); }, () => { S.cw = Math.floor(rnd() * 5); }, () => Sim.cmd[pick(['startTG', 'stopTG', 'resetTG', 'houseTG'])](S, rnd() < 0.5 ? 0 : 1), () => Sim.refuel(S, pick(Sim.FUEL), pick([2, 2.4])), () => { if (rnd() < 0.3) Sim.scram(S, 'случайно'); }, () => { S.az5 = false; }, () => skip(S, 600, 100)];
  for (let k = 0; k < 60 && !S.over; k++) {
    pick(acts)(); run(S, 1.8); A.equal(findNaN(S), null, 'шаг ' + k);
    A.ok(S.agg.Pn >= 0); A.ok(S.P >= 0.1 && S.P <= 14); A.ok(S.L >= 0 && S.L <= 100); A.ok(S.eccs.tank >= 0 && S.eccs.tank <= 100); A.ok(S.F > 0 && S.F < 2); A.ok(S.cp >= 3.5 && S.cp <= 100);
    for (const r of S.rods) A.ok(r.pos >= 0 && r.pos <= 1); for (const p of S.pumps) A.ok(p.s >= 0 && p.s <= 1.2); for (const v of S.vdz) if (v < 0 || v > 1) A.fail('пар ' + v); for (const x of S.xez) if (x < 0) A.fail('ксенон ' + x);
  }
});
