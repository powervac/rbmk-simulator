'use strict';
const { test } = require('node:test'), A = require('node:assert/strict');
const { Sim, fresh, run, rods, avg, hasLog } = require('./helpers');
const near = (a, b, e, m) => A.ok(Math.abs(a - b) <= e, `${m || ''} ${a} ≠ ${b} ±${e}`);
const recompute = S => { const o = new Float64Array(S.rodInflz.length); for (const r of S.rods) for (let z = 0; z < Sim.NZ; z++) for (const [i, w] of r.def.infl) o[z * Sim.NN + i] += r.wz[z] * w; return o; };
/* вклад одного стержня по слоям при глубине p */
function layers(type, p) { const S = fresh('startup'), r = rods(S, type)[0]; r.pos = r.target = p; r.dirty = true; r.manual = true; Sim.step(S, 0.001); return { w: [...r.wz], W: r.def.W }; }

test('стержень: выведенный не влияет на реактивность', () => { for (const t of ['RR', 'AR', 'LAR', 'USP']) for (const w of layers(t, 0).w) near(w, 0, 1e-12, t); });
test('стержень: введённый поглощает во всех слоях', () => { const { w } = layers('RR', 1); for (const x of w) A.ok(x < 0); });
test('стержень: в начале ввода внизу плюс (графит вместо воды), вверху минус', () => {
  const { w } = layers('RR', 0.15); A.ok(w[0] > 0, 'низ ' + w[0]); A.ok(w[6] < 0, 'верх ' + w[6]);
});
test('стержень: суммарный вклад на полном вводе равен W·(7 + 0,8·4,5) со знаком минус', () => {
  const { w, W } = layers('RR', 1); near(w.reduce((a, b) => a + b, 0), -W * (7 + 0.8 * 4.5), 1e-6);
});
test('УСП: входят снизу и не достают до верха', () => {
  const { w, W } = layers('USP', 1); near(w[0], -W, 1e-9); near(w[3], -W / 2, 1e-9); near(w[6], 0, 1e-12);
  for (const x of layers('USP', 0.3).w) A.ok(x <= 1e-12, 'у УСП нет вытеснителя');
});
test('движение: полный ход 17,5 с', () => {
  const S = fresh('startup'), r = rods(S, 'RR')[0]; r.target = 0; r.pos = 1; let t = 0;
  while (r.pos > 0 && t < 30) { Sim.step(S, 0.03); t += 0.03; } near(t, 17.5, 0.1);
});
test('движение: АЗ-5 вводит всё, кроме УСП, за 18 с', () => {
  const S = fresh('power'); const usp = avg(S, 'USP'); S.rods.forEach(r => { if (r.type !== 'USP') r.target = 0; }); Sim.scram(S, 'тест'); let t = 0;
  const all = () => S.rods.every(r => r.type === 'USP' || r.pos >= 1);
  while (!all() && t < 30) { Sim.step(S, 0.03); t += 0.03; } A.ok(all()); A.ok(t <= 18.1, 't=' + t); near(avg(S, 'USP'), usp, 1e-9);
});
test('карта влияния: накопленная по шагам равна пересчитанной с нуля', () => {
  const S = fresh('power'); S.ar.on = S.lar.on = false; let k = 0; run(S, 12, () => { S.rods.forEach((r, i) => { if ((i + k) % 7 === 0) r.target = ((i * 37 + k * 13) % 100) / 100; }); k++; });
  const a = recompute(S); for (let i = 0; i < a.length; i++) near(S.rodInflz[i], a[i], 1e-9);
});
test('setRR: в обычных сценариях все РР вместе, другие группы не тронуты', () => {
  const S = fresh('power'), u = avg(S, 'USP', 'target'); Sim.setRR(S, 0.4); A.ok(rods(S, 'RR').every(r => r.target === 0.4)); A.equal(avg(S, 'USP', 'target'), u);
});
test('setRR в пуске: средняя глубина равна заданной, стержни идут симметрично и по очереди', () => {
  const S = fresh('startup');
  for (const v of [1, 0.95, 0.7, 0.33, 0.05, 0]) {
    Sim.setRR(S, v); near(avg(S, 'RR', 'target'), v, 1e-9, 'v=' + v);
    const at = new Map(rods(S, 'RR').map(r => [r.def.dx + ':' + r.def.dy, r.target]));
    for (const r of rods(S, 'RR')) { const q = at.get(-r.def.dx + ':' + -r.def.dy); if (q !== undefined) near(q, r.target, 1e-12, 'симметрия'); }
    const part = new Set(rods(S, 'RR').filter(r => r.target > 1e-9 && r.target < 1 - 1e-9).map(r => r.target.toFixed(6))); A.ok(part.size <= 1);
  }
});
test('setRR в пуске: при уменьшении глубины ни один стержень не идёт вниз', () => {
  const S = fresh('startup'); let prev = rods(S, 'RR').map(() => 1);
  for (let v = 1; v >= 0; v -= 0.05) { Sim.setRR(S, Math.max(0, v)); const c = rods(S, 'RR').map(r => r.target); c.forEach((x, i) => A.ok(x <= prev[i] + 1e-9)); prev = c; }
});
test('АР: держит 100% и возвращает мощность после возмущения', () => {
  const S = fresh('power'); run(S, 20); near(S.agg.Pn, 1, 0.01); rods(S, 'USP').slice(0, 3).forEach(r => r.target = 0); run(S, 90); near(S.agg.Pn, 1, 0.02);
});
test('АР: отрабатывает новую уставку плавно', () => {
  const S = fresh('power'); S.ar.sp = 0.9; run(S, 5); A.ok(S.agg.Pn > 0.92, 'не прыгает'); run(S, 80); near(S.agg.Pn, 0.9, 0.03); A.ok(!S.over);
});
test('АР: сами отключаются ниже 2% мощности с записью в журнал', () => {
  const S = fresh('startup'); S.ar.on = true; run(S, 0.6); A.equal(S.ar.on, false); A.ok(hasLog(S, /АР отключены/));
});
test('АР: на упоре поднимают флаг, предупреждают и просят сбросить ускорение', () => {
  const S = fresh('power'); Sim.setRR(S, 0.5); let req = false; run(S, 90, () => { req = req || !!S.warpReq; }); A.ok(S.ar.sat); near(S.ar.pos, 0.1, 1e-9); A.ok(req); A.ok(hasLog(S, /ВНИМАНИЕ: АР ушли ниже 20%/)); A.ok(hasLog(S, /упёрлись в крайнее верхнее/));
});
test('ручной АР: автоматика его не двигает, остальных двигает', () => {
  const S = fresh('power'), a = rods(S, 'AR'); a[0].manual = true; a[0].target = 0.8; S.ar.sp = 0.95; run(S, 25); near(a[0].pos, 0.8, 1e-9); A.ok(a.slice(1).every(r => r.target === S.ar.pos)); near(S.agg.Pn, 0.95, 0.05);
});
test('все АР ручные: регулятор стоит и не поднимает ложных тревог', () => {
  const S = fresh('power'); rods(S, 'AR').forEach(r => { r.manual = true; r.target = 0.6; }); const p = S.ar.pos; run(S, 20); A.equal(S.ar.pos, p); A.ok(!hasLog(S, /АР упёрлись/));
});
test('ЛАР: в установившемся режиме стоят на месте', () => { const S = fresh('power'), p = avg(S, 'LAR'); run(S, 30); near(avg(S, 'LAR'), p, 0.03); });
test('ЛАР: реагируют на местный перекос вводом рядом с горячим местом', () => {
  const S = fresh('power'), l = rods(S, 'LAR')[0]; run(S, 1.2); const base = l.target;
  S.rods.filter(r => r.type === 'USP').sort((a, b) => Math.hypot(a.def.dx - l.def.dx, a.def.dy - l.def.dy) - Math.hypot(b.def.dx - l.def.dx, b.def.dy - l.def.dy)).slice(0, 3).forEach(r => r.target = 0);
  run(S, 30); A.ok(l.target > base + 0.01, `${base} → ${l.target}`);
});
test('ЛАР: ручной стержень не трогают, после возврата берут прежнюю рабочую глубину', () => {
  const S = fresh('power'), l = rods(S, 'LAR')[0]; run(S, 1.2); const b = l.base; l.manual = true; l.target = 0.9; run(S, 12); A.equal(l.target, 0.9); l.manual = false; run(S, 60); near(l.pos, b, 0.12);
});
test('ЛАР: ниже 10% мощности не работают', () => {
  const S = fresh('chernobyl'); S.lar.on = true; const t = rods(S, 'LAR').map(r => r.target); run(S, 3); A.deepEqual(rods(S, 'LAR').map(r => r.target), t);
});
test('движение: на перемотке стержень идёт с той же скоростью, что и при точном счёте', () => {
  const S = fresh('power'), r = rods(S, 'USP')[0], d = 1 - r.pos; r.target = 1; const t = S.t; while (r.pos < 1 && S.t - t < 200) Sim.advance(S, 3, 0, true); near(S.t - t, d * 17.5, 3.1);
});
