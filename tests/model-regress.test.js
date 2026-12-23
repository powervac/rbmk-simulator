'use strict';
/* Ошибки, найденные QA: на каждую — тест, который её ловит. */
const { test } = require('node:test'), A = require('node:assert/strict');
const { Sim, fresh, run, rods, hasLog } = require('./helpers');
const near = (a, b, e, m) => A.ok(Math.abs(a - b) <= e, `${m || ''} ${a} ≠ ${b} ±${e}`);
/* перемотка кадрами ×1000 до заданного времени */
const frames = (S, T) => { while (S.t < T - 0.01 && !S.over) Sim.advance(S, Math.min(16.7, T - S.t), 0, true); return S; };

test('перемотка: спокойная станция действительно перематывается', () => { const S = fresh('power'); run(S, 6); const t0 = performance.now(); frames(S, 1200); A.ok(performance.now() - t0 < 20000, 'слишком медленно'); near(S.agg.Pn, 1, 0.02); });
test('все АР вручную: недостигнутая уставка АР не влияет на перемотку', () => {
  const mk = sp => { const S = fresh('power'); S.lar.on = false; rods(S, 'AR').forEach(r => { r.manual = true; r.target = r.pos; }); S.ar.sp = sp; let n = 0; const st = Sim.advance; for (let k = 0; k < 15; k++) { const e = S.elapsed; st(S, 16.7, 1, true); n += S.elapsed - e; } return n; };
  near(mk(0.9), mk(1), 0.01);
});
for (const n of ['power', 'half']) test('выбег на с.н. с режима ' + n + ': ротор не разгоняется и турбину не отключает', () => {
  const S = fresh(n); Sim.cmd.houseTG(S, 1); let mx = 0; run(S, 20, () => { mx = Math.max(mx, S.tg[1].w); }); A.ok(mx < 1.05, 'обороты ' + mx); A.equal(S.tg[1].st, 'online'); A.equal(S.tg[1].gen, 'house');
});
test('после выбега ТГ становится остановленным и снова пускается', () => {
  const S = fresh('chernobyl'); for (let k = 0; k < 4; k++) S.pumps[k].src = 'tg'; Sim.cmd.houseTG(S, 1); run(S, 1.2); S.tg[1].E = 0.0003; run(S, 0.6); A.equal(S.tg[1].st, 'stopped'); A.equal(S.tg[1].gen, 'open'); A.equal(S.tg[1].pe, 0); Sim.cmd.startTG(S, 1); A.equal(S.tg[1].st, 'run');
});
test('турбина на выбеге не считается работающей: защита по остановке обоих ТГ срабатывает', () => { const S = fresh('power'); S.prot.tg.blocked = false; Sim.cmd.stopTG(S, 0); run(S, 0.6); A.equal(S.az5, false); Sim.cmd.houseTG(S, 1); run(S, 0.6); A.equal(S.az5, true); });
test('отключённый защитой ТГ больше не питает насосы', () => { const S = fresh('half'); S.pumps[3].src = 'tg'; Sim.cmd.houseTG(S, 1); run(S, 3); Sim.tripTG(S, S.tg[1], 'т'); A.equal(S.tg[1].gen, 'open'); run(S, 18); A.ok(S.pumps[3].s < 0.5); });
test('перегрузка сразу видна на картах, даже без хода времени', () => { const S = fresh('power'), i = Sim.FUEL[600]; A.ok(S.burn[i] > 100); Sim.refuel(S, i, 2.4); A.equal(S.burn[i], 0); A.equal(S.xe[i], 0); });
test('журнал называет настоящую причину разрушения топлива', () => {
  const a = fresh('power'); a.Tfz[3 * Sim.NN + Sim.FUEL[300]] = 5000; run(a, 0.1, null, false, 0.05); A.ok(hasLog(a, /РАЗРУШЕНИЕ ТВС: топливо горячее 2800/));
  const b = fresh('power'), q = 3 * Sim.NN + Sim.FUEL[300]; b.Ep[q] = 7.99; b.nz[q] = 8; run(b, 0.1, null, false, 0.05); A.ok(hasLog(b, /РАЗРУШЕНИЕ ТВС: всплеск мощности разорвал/));
});
test('без сети конденсатор не охлаждается', () => { const S = fresh('power'); Sim.scram(S, 'т'); run(S, 30); S.gridOK = false; S.bru.auto = false; S.bru.man = 0.5; run(S, 40); A.ok(S.cp > 30, 'вакуум ' + S.cp); S.bru.man = 0; S.gridOK = true; run(S, 40); A.ok(S.cp < 10); });
test('САОР добавляет воду в барабаны', () => { const mk = on => { const S = fresh('power'); Sim.scram(S, 'т'); S.feed.auto = false; S.feed.man = 0; run(S, 60); S.eccs.on = on; run(S, 30); return S.L; }; near(mk(true) - mk(false), 0.18 * 1.2 * 30, 1.5); });
