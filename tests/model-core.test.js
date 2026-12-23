'use strict';
const { test } = require('node:test'), A = require('node:assert/strict');
const { Sim, fresh, run, skip, beta, meanMap, rods, findNaN } = require('./helpers');
const near = (a, b, e, m) => A.ok(Math.abs(a - b) <= e, `${m || ''} ${a} ≠ ${b} ±${e}`);
const off = S => { S.ar.on = S.lar.on = false; return S; };

test('установившийся режим 100%: мощность, реактивность и температура стоят', () => {
  const S = fresh('power'), T = S.agg.tfMax; run(S, 60); near(S.agg.Pn, 1, 0.01); near(beta(S), 0, 0.01); near(S.agg.tfMax, T, 25); A.equal(S.deadCount, 0);
});
test('мощность — среднее по ячейкам топлива; карты по каналам совпадают со слоями', () => {
  const S = fresh('power'); run(S, 0.6); near(meanMap(S.n), S.agg.Pn, 0.01); const i = Sim.FUEL[500], c = Sim.column(S, i);
  A.equal(c.n.length, 7); near(c.n.reduce((a, b) => a + b) / 7, S.n[i], 1e-9); near(Math.max(...c.Tf), S.Tf[i], 1e-9); near(c.vd.reduce((a, b) => a + b) / 7, S.vd[i], 1e-9); near(c.xe.reduce((a, b) => a + b) / 7, S.xe[i], 1e-9);
});
test('пар нарастает снизу вверх', () => { const S = fresh('power'); for (const k of [100, 800, 1500]) { const v = Sim.column(S, Sim.FUEL[k]).vd; for (let z = 1; z < 7; z++) A.ok(v[z] >= v[z - 1] - 1e-6); } A.ok(S.agg.voidAvg > 0.05 && S.agg.voidAvg < 0.5); });
test('поле: центр мощнее края, утечка наружу', () => {
  const S = fresh('power'); let c = 0, nc = 0, e = 0, ne = 0; for (const i of Sim.FUEL) { const r = Sim.XY[i][2]; if (r < 8) { c += S.n[i]; nc++; } if (r > 22.5) { e += S.n[i]; ne++; } } A.ok(c / nc > 1.3 * e / ne);
});
test('ввод стержней снижает мощность, вывод повышает', () => {
  const a = off(fresh('half')); rods(a, 'USP').forEach(r => r.target = 1); run(a, 12); A.ok(a.agg.Pn < 0.48, 'ввод ' + a.agg.Pn);
  const b = off(fresh('half')); rods(b, 'USP').forEach(r => r.target = 0.6); run(b, 8); A.ok(b.agg.Pn > 0.52, 'вывод ' + b.agg.Pn);
});
test('паровой эффект положительный: меньше расход → больше пара и реактивности', () => {
  const S = off(fresh('half')), v = S.agg.voidAvg; S.pumps[0].on = S.pumps[1].on = false; let m = 0; run(S, 15, () => { m = Math.max(m, beta(S)); }); A.ok(S.agg.voidAvg > v + 0.02); A.ok(m > 0.005, 'реактивность ' + m); A.ok(S.agg.Pn > 0.5);
});
test('пустотный множитель сценария усиливает эффект', () => {
  const g = avf => { const S = off(fresh('half')); S.avf = avf; Sim.step(S, 0.03); Sim.step(S, 0.03); return S.rhoEff; }; A.ok(g(1.5) > g(1));
});
test('доплер отрицательный: горячее топливо снижает реактивность', () => {
  const g = d => { const S = off(fresh('half')); for (let k = 0; k < S.Tfz.length; k++) if (S.Tfz[k]) S.Tfz[k] += d; Sim.step(S, 0.03); Sim.step(S, 0.03); return S.rhoEff; }; A.ok(g(300) < g(0));
});
test('ксенон снижает реактивность, графит повышает', () => {
  const g = f => { const S = off(fresh('half')); f(S); Sim.step(S, 0.03); Sim.step(S, 0.03); return S.rhoEff; }, b = g(() => 0);
  A.ok(g(S => { S.xez = S.xez.map(x => x * 1.5); }) < b); A.ok(g(S => { S.Tg += 200; }) > b);
});
test('ксенон: равновесие на мощности держится', () => { const S = fresh('power'), x = meanMap(S.xe); skip(S, 3600, 120); near(meanMap(S.xe), x, 0.05); });
test('йодная яма: после остановки ксенон растёт, пик через 5–14 ч, затем распад', () => {
  const S = fresh('power'), x0 = meanMap(S.xe); Sim.scram(S, 'тест'); run(S, 20); let pk = 0, tp = 0; const T0 = S.t; skip(S, 50 * 3600, 600, () => { const x = meanMap(S.xe); if (x > pk) { pk = x; tp = S.t; } });
  const h = (tp - T0) / 3600; A.ok(pk > 1.8 * x0, 'пик ' + pk); A.ok(h > 5 && h < 14, 'через ' + h + ' ч'); A.ok(meanMap(S.xe) < 0.5 * pk);
});
test('остаточное тепло: ≈6,5% на мощности, спадает после остановки', () => {
  const S = fresh('power'); near(S.agg.Pdec, 0.065, 0.005); Sim.scram(S, 'тест'); run(S, 40); const p1 = S.agg.Pdec; A.ok(p1 > 0.035 && p1 < 0.065); skip(S, 7200, 60); A.ok(S.agg.Pdec < 0.02, '' + S.agg.Pdec); A.ok(S.agg.Pdec > 0);
});
test('после АЗ-5: мощность падает сразу, хвост держат запаздывающие нейтроны, затем спад', () => {
  const S = fresh('power'); Sim.scram(S, 'тест'); run(S, 20); const p = S.agg.Pn; A.ok(p < 0.2 && p > 1e-4, 'через 20 с ' + p); run(S, 40); A.ok(S.agg.Pn < p / 3); A.ok(beta(S) < -3);
});
test('топливо остывает, графит остывает медленно', () => { const S = fresh('power'), t = S.agg.tfMax, g = S.Tg; Sim.scram(S, 'тест'); run(S, 60); A.ok(S.agg.tfMax < t - 300); A.ok(S.Tg < g && S.Tg > g - 60); });
test('выгорание растёт на 1 эфф. сутки за сутки на 100%', () => { const S = fresh('power'), b = meanMap(S.burn); skip(S, 43200, 600); near(meanMap(S.burn) - b, 0.5, 0.02); });
test('перегрузка: свежая ТВС обнуляет выгорание и ксенон, становится мощнее соседей', () => {
  const S = fresh('power'), i = Sim.FUEL[800], p = S.n[i]; S.dead[i] = 1; Sim.refuel(S, i, 2.4); A.equal(S.dead[i], 0); A.equal(S.enr[i], 2.4); for (let z = 0; z < 7; z++) { A.equal(S.burnz[z * Sim.NN + i], 0); A.equal(S.xez[z * Sim.NN + i], 0); } run(S, 20); A.ok(S.n[i] > p * 1.02);
});
test('топливо выше 2800 °C разрушается, канал считается один раз', () => {
  const S = fresh('power'), i = Sim.FUEL[300]; S.Tfz[2 * Sim.NN + i] = S.Tfz[3 * Sim.NN + i] = 3500; run(S, 0.6); A.equal(S.dead[i], 1); A.equal(S.deadCount, 1); A.ok(S.log.some(l => /РАЗРУШЕНИЕ ТВС/.test(l.msg))); A.equal(S.over, null);
});
test('32 разрушенных канала — взрыв, 31 — ещё нет', () => {
  for (const [n, w] of [[31, null], [32, 'explosion']]) { const S = fresh('power'); for (let k = 0; k < n; k++) S.Tfz[3 * Sim.NN + Sim.FUEL[k * 50]] = 5000; run(S, 0.1, null, false, 0.05); A.equal(S.deadCount, n); A.equal(S.over, w); }
});
test('мощность выше 3000% — взрыв; после конца счёт стоит', () => {
  const S = off(fresh('power')); for (let k = 0; k < S.nz.length; k++) S.nz[k] *= 40; Sim.advance(S, 0.02, 0, false); A.equal(S.over, 'explosion'); const t = S.t; A.equal(Sim.advance(S, 5, 0, true), 0); A.equal(S.t, t);
});
test('период: рост даёт плюс, спад минус, покой — бесконечность или очень большой', () => {
  const S = fresh('power'); run(S, 6); A.ok(Math.abs(S.period) > 500); S.ar.on = false; rods(S, 'USP').forEach(r => r.target = 0.25); run(S, 6); A.ok(S.period > 0 && S.period < 500, '' + S.period); Sim.scram(S, 'т'); run(S, 8); A.ok(S.period < 0);
});
test('источник нейтронов держит подкритичный реактор выше нуля', () => { const S = fresh('startup'); run(S, 30); A.ok(S.agg.Pn > 1e-9 && S.agg.Pn < 1e-5); A.ok(beta(S) < -4); });
test('нет NaN после минуты счёта в каждом сценарии', () => { for (const n of ['power', 'half', 'startup', 'chernobyl']) { const S = fresh(n); run(S, 20); A.equal(findNaN(S.nz) || findNaN(S.Tfz) || findNaN(S.xez) || findNaN(S.P), null, n); } });
