'use strict';
const { test } = require('node:test'), A = require('node:assert/strict');
const { Sim, fresh, run, hasLog } = require('./helpers');
const near = (a, b, e, m) => A.ok(Math.abs(a - b) <= e, `${m || ''} ${a} ≠ ${b} ±${e}`);

test('ГЦН: шесть дают ≈100% расхода, выключенный выбегает с τ ≈ 18 с', () => {
  const S = fresh('power'); near(S.F, 1.03, 0.02); S.pumps[0].on = false; run(S, 18); near(S.pumps[0].s, Math.exp(-1), 0.02); A.ok(S.F < 0.95);
});
test('ГЦН: разгон с τ ≈ 8 с', () => { const S = fresh('half'); S.pumps[6].on = true; run(S, 8.4); near(S.pumps[6].s, 1 - Math.exp(-8.4 / 8), 0.03); });
test('ГЦН: кавитация при 8 насосах и малом недогреве снижает расход', () => {
  const S = fresh('half'); S.pumps.forEach(p => { p.on = true; p.s = 1; }); S.sub = 0; Sim.step(S, 0.03); A.ok(S.cav < 0.85); S.sub = 30; Sim.step(S, 0.03); near(S.cav, 1, 1e-9);
});
test('ГЦН: при осушении барабанов расход падает', () => { const S = fresh('half'); const f = S.F; S.L = 4; Sim.step(S, 0.03); A.ok(S.F < 0.6 * f); });
test('потеря сети: насосы, питание и турбины теряют питание', () => {
  const S = fresh('half'); S.gridOK = false; run(S, 20); A.ok(S.pumps[0].s < 0.4); A.ok(S.feed.cur < 0.01); A.ok(S.tg.every(t => t.st === 'tripped')); A.ok(hasLog(S, /потеря внешней сети/)); near(S.blackoutT, 20, 0.1);
  S.gridOK = true; run(S, 0.6); A.equal(S.blackoutT, 0);
});
test('выбег: насос на шинах ТГ-8 замедляется вместе с ротором, соседи на сети — нет', () => {
  const S = fresh('half'); S.pumps[3].src = 'tg'; Sim.cmd.houseTG(S, 1); Sim.cmd.closeTGValves(S, 1); A.equal(S.tg[1].gen, 'house'); let w = 1; for (let k = 0; k < 6; k++) { run(S, 10); A.ok(S.tg[1].w < w, 'обороты падают'); w = S.tg[1].w; near(S.pumps[3].s, w, 0.06, 'насос идёт за ротором'); } A.ok(w < 0.88); near(S.pumps[0].s, 1, 0.01);
});
test('насос на шинах ТГ-8 без режима выбега не питается', () => { const S = fresh('half'); S.pumps[3].src = 'tg'; run(S, 18); A.ok(S.pumps[3].s < 0.4); });
test('САОР: добавляет расход и недогрев, запас кончается', () => {
  const S = fresh('half'), f = S.F; S.eccs.on = true; run(S, 6); near(S.F - f, 0.18, 0.02); A.ok(S.eccs.tank < 100); S.eccs.tank = 0.1; run(S, 3); A.equal(S.eccs.tank, 0); near(S.F, f, 0.02);
});
test('САОР при обесточивании: включается только с дизелей через 25 с', () => {
  const S = fresh('half'); S.gridOK = false; S.eccs.on = true; Sim.scram(S, 'т'); run(S, 10); A.equal(S.eccs.tank, 100); run(S, 20); A.ok(S.eccs.tank < 100);
});
test('давление держится у 6,9 МПа в номинале', () => { const S = fresh('power'); run(S, 60); near(S.P, 6.9, 0.05); });
test('БРУ-К: в авто открывается при росте давления и не даёт дойти до клапанов', () => {
  const S = fresh('power'); S.P = 7.6; run(S, 3); A.ok(S.bru.v > 0.03); A.ok(S.bru.v <= 0.3);
});
test('БРУ-К: блокировка и ручной режим', () => {
  const S = fresh('power'); S.P = 7.7; S.bru.blocked = true; run(S, 3); A.equal(S.bru.v, 0);
  const T = fresh('power'); T.bru.auto = false; T.bru.man = 0.5; run(T, 8); near(T.bru.v, 0.15, 0.01);
});
test('предохранительные клапаны открываются с 8,0 МПа', () => {
  const S = fresh('power'); S.P = 7.9; Sim.step(S, 0.03); A.equal(S.relief, 0); S.P = 8.4; Sim.step(S, 0.03); near(S.relief, 0.45, 0.01);
});
test('давление выше 11,5 МПа — разрушение контура', () => { const S = fresh('power'); S.P = 11.6; Sim.step(S, 0.01); A.equal(S.over, 'pressure'); });
test('конденсатор: без охлаждения вакуум пропадает, турбины отключаются, БРУ-К закрыт', () => {
  const S = fresh('power'); S.cw = 0; run(S, 15); A.ok(S.cp > 30); A.ok(S.tg.every(t => t.st === 'tripped')); A.ok(hasLog(S, /потеря вакуума/)); run(S, 12); A.ok(S.cp > 30); S.P = 7.8; run(S, 0.6); A.equal(S.bru.v, 0);
  Sim.scram(S, 'т'); S.cw = 4; run(S, 40); A.ok(S.cp < 30, 'с насосами вакуум возвращается');
});
test('питательная вода: автомат возвращает уровень к 50%', () => { const S = fresh('power'); S.L = 40; run(S, 150); near(S.L, 50, 4); });
test('питательная вода: предел по числу насосов и ручной режим', () => {
  const S = fresh('power'); S.feed.n = 1; run(S, 15); near(S.feed.cur, 0.55, 0.01); A.ok(S.L < 50);
  const T = fresh('power'); T.feed.auto = false; T.feed.man = 0.8; run(T, 6); near(T.feed.cur, 0.8, 0.01);
});
test('ТГ: на 100% выдают ≈1000 МВт', () => { const S = fresh('power'); near(S.pe, 1020, 40); });
test('ТГ: пуск — разворот, синхронизация, набор нагрузки', () => {
  const S = fresh('half'); Sim.cmd.stopTG(S, 0); run(S, 1.2); A.equal(S.tg[0].st, 'tripped'); Sim.cmd.startTG(S, 0); A.equal(S.tg[0].st, 'tripped', 'без сброса не пускается');
  Sim.cmd.resetTG(S, 0); S.tg[0].E = 0; Sim.cmd.startTG(S, 0); A.equal(S.tg[0].st, 'run'); let on = 0; const t0 = S.t; run(S, 200, () => { if (S.tg[0].st === 'online') { on = S.t - t0; return false; } });
  A.ok(on > 60 && on < 150, 'за ' + on + ' с'); A.ok(hasLog(S, /синхронизирован/)); S.tg[0].sp = 100; const p = S.tg[0].pe; run(S, 60); A.ok(Math.abs(S.tg[0].pe - 100) < Math.abs(p - 100) + 1);
});
test('ТГ: режим нагрузки держит заданные МВт', () => { const S = fresh('power'), t = S.tg[0]; t.mode = 'load'; t.ip = t.v; t.sp = 400; run(S, 90); near(t.pe, 400, 40); });
test('ТГ: остановка перекрывает пар и отключает генератор', () => { const S = fresh('power'); Sim.cmd.stopTG(S, 0); run(S, 2); A.equal(S.tg[0].v, 0); A.equal(S.tg[0].pe, 0); A.equal(S.tg[1].st, 'online'); });
test('ТГ: ротор выбегает до остановки', () => { const S = fresh('half'); Sim.cmd.stopTG(S, 0); run(S, 60); const a = S.tg[0].w; A.ok(a < 1 && a > 0); S.tg[0].E = 0.0003; run(S, 0.6); A.equal(S.tg[0].st, 'stopped'); });
test('ТГ: автомат безопасности при разгоне ротора', () => { const S = fresh('half'); Object.assign(S.tg[0], { st: 'run', gen: 'open', E: 1.3 }); run(S, 0.1, null, false, 0.05); A.equal(S.tg[0].st, 'tripped'); A.match(S.tg[0].cause, /разгон/); });
test('ТГ: повторные команды безвредны', () => { const S = fresh('power'); Sim.cmd.startTG(S, 0); A.equal(S.tg[0].st, 'online'); Sim.cmd.resetTG(S, 0); A.equal(S.tg[0].st, 'online'); Sim.cmd.stopTG(S, 0); const n = S.log.length; Sim.cmd.stopTG(S, 0); Sim.tripTG(S, S.tg[0], 'x'); Sim.cmd.houseTG(S, 0); A.equal(S.log.length, n); });
test('ТГ: closeTGValves закрывает клапаны только на выбеге', () => { const S = fresh('power'); Sim.cmd.closeTGValves(S, 1); A.ok(S.tg[1].v > 0); Sim.cmd.houseTG(S, 1); Sim.cmd.closeTGValves(S, 1); A.equal(S.tg[1].v, 0); });
