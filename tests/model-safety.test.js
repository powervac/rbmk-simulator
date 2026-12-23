'use strict';
const { test } = require('node:test'), A = require('node:assert/strict');
const { Sim, fresh, run, beta, hasLog, avg } = require('./helpers');
/* для каждой защиты: как вызвать условие */
const PROT = {
  period: S => { S.ar.on = false; S.ph.length = 0; for (let k = 0; k < 25; k++) S.ph.push([S.t - 4 + k * 0.16, Math.log(S.agg.Pn) - (25 - k) * 0.05]); },
  power: S => { S.ar.on = false; for (let k = 0; k < S.nz.length; k++) { S.nz[k] *= 1.3; S.cz[k] *= 1.3; } },
  pressure: S => { S.P = 8.6; }, level: S => { S.L = 20; }, flow: S => { S.pumps.forEach(p => { p.on = false; p.s = 0.05; }); },
  tg: S => { Sim.cmd.stopTG(S, 0); Sim.cmd.stopTG(S, 1); }, temp: S => { S.Tfz[3 * Sim.NN + Sim.FUEL[700]] = 2300; }
};
for (const k of Object.keys(PROT)) {
  test(`защита «${k}»: срабатывает, а заблокированная только зажигает лампу`, () => {
    const a = fresh('power'); a.prot[k].blocked = false; run(a, 0.6, null, false, 0.05); A.equal(a.az5, false, 'ложное срабатывание'); PROT[k](a); run(a, 0.4, null, false, 0.05); A.equal(a.az5, true); A.equal(a.ar.on, false); A.equal(a.lar.on, false); A.ok(hasLog(a, /^АЗ-5: /));
    const b = fresh('power'); PROT[k](b); let lamp = false; run(b, 0.4, () => { lamp = lamp || b.prot[k].lamp; }, false, 0.05); A.equal(b.az5, false); A.ok(lamp, 'лампа');
  });
}
test('защита по уровню срабатывает и сверху', () => { const S = fresh('power'); S.prot.level.blocked = false; S.L = 90; run(S, 0.2, null, false, 0.05); A.ok(S.az5); });
test('в нормальной работе со всеми защитами ложных срабатываний нет', () => { for (const n of ['power', 'half']) { const S = fresh(n, false); run(S, 60); A.equal(S.az5, false, n + ': ' + S.az5Reason); } });
test('АЗ-5: повторная не меняет причину и время', () => { const S = fresh('power'); Sim.scram(S, 'первая'); const t = S.az5T, n = S.log.length; run(S, 1); Sim.scram(S, 'вторая'); A.equal(S.az5Reason, 'первая'); A.equal(S.az5T, t); A.equal(S.log.length, n); });
test('АЗ-5 вводит и стержни, взятые вручную', () => { const S = fresh('power'); S.rods.forEach(r => { if (r.type !== 'USP') { r.manual = true; r.target = 0; } }); Sim.scram(S, 'т'); run(S, 19); A.ok(S.rods.every(r => r.type === 'USP' || r.pos === 1)); });
for (const [n, cap] of [['power', 1.15], ['half', 0.6]]) test(`АЗ-5 в сценарии ${n}: безопасная остановка без разрушений`, () => {
  const S = fresh(n); let pk = 0; Sim.scram(S, 'т'); run(S, 30, () => { pk = Math.max(pk, S.agg.Pn); }, false); A.ok(pk < cap, 'пик ' + pk); A.equal(S.over, null); A.equal(S.deadCount, 0); A.ok(S.agg.Pn < 0.05); A.ok(beta(S) < -3);
});

/* цепочка аварии: закрыть пар на ТГ-8, четыре насоса выбегают, АЗ-5 при заданной мощности */
function accident(at) {
  const S = fresh('chernobyl', false); for (const k of ['tg', 'level', 'pressure']) S.prot[k].blocked = true;
  const ev = [[2, () => Sim.cmd.stopTG(S, 1)], [14, () => S.pumps[7].on = false], [18, () => S.pumps[6].on = false], [22, () => S.pumps[5].on = false], [26, () => S.pumps[4].on = false]];
  const o = { S, pk: 0, dr: 0, reached: 0 }; let r0 = 0;
  for (let k = 0; k < 6000 && !S.over; k++) {
    const pressed = S.az5; Sim.advance(S, pressed ? 0.05 : 0.09, 0, !pressed); for (const e of ev) if (!e.d && S.t >= e[0]) { e.d = 1; e[1](); }
    if (!S.az5 && (at === 0 ? S.t >= 5 : S.agg.Pn >= at)) { Sim.scram(S, 'оператор'); r0 = beta(S); o.reached = S.t; o.pPress = S.agg.Pn; }
    if (S.az5) { o.dr = Math.max(o.dr, beta(S) - r0); o.pk = Math.max(o.pk, S.agg.Pn); if (S.t - o.reached > 20) break; } else if (S.t > 400) break;
  }
  return o;
}
test('ЧАЭС: исходное состояние — 200 МВт, малый ОЗР, 8 насосов, реактор критичен', () => {
  const S = fresh('chernobyl'), d = Sim.derive(S); A.ok(Math.abs(S.agg.Pn - 0.0625) < 0.003); A.ok(d.orm > 2 && d.orm < 8, 'ОЗР ' + d.orm); A.ok(S.pumps.every(p => p.on)); A.ok(Math.abs(beta(S)) < 0.02); A.equal(S.tg[1].st, 'online'); A.equal(S.tg[0].st, 'stopped');
});
test('ЧАЭС: АЗ-5 сразу после первого шага — скачок, но без взрыва', () => { const o = accident(0); A.match(o.S.az5Reason, /оператор/); A.equal(o.S.over, null); A.ok(o.dr > 0.5); A.ok(o.S.agg.Pn < 0.05); });
test('ЧАЭС: мощность сама растёт до 10%, автоматика не вмешивается, АЗ-5 приводит к взрыву', () => { const o = accident(0.10); A.match(o.S.az5Reason, /оператор/); A.ok(o.reached < 300, 'дошли за ' + o.reached); A.ok(o.dr > 0.8 && o.dr < 1.6, 'эффект ' + o.dr); A.equal(o.S.over, 'explosion'); });
test('ЧАЭС: без нажатия АЗ-5 за первые 100 с взрыва нет', () => { const S = fresh('chernobyl'); Sim.cmd.stopTG(S, 1); for (const k of [4, 5, 6, 7]) S.pumps[k].on = false; run(S, 100); A.equal(S.over, null); A.ok(S.agg.Pn > 0.065); });
test('ЧАЭС: положительный эффект АЗ-5 исчезает, если стержни заранее введены (большой ОЗР)', () => {
  const S = fresh('chernobyl'); const p0 = S.agg.Pn; S.rods.forEach(r => { if (r.type === 'RR') { r.pos = r.target = 0.6; r.dirty = true; } }); Sim.scram(S, 'т'); let pk = 0; run(S, 15, () => { pk = Math.max(pk, S.agg.Pn); }); A.ok(pk <= p0 * 1.5, 'пик ' + pk); A.equal(S.over, null);
});
