'use strict';
const { test } = require('node:test'), A = require('node:assert/strict');
const { Sim, fresh } = require('./helpers');
const cnt = k => Sim.KIND.reduce((s, v) => s + (v === k), 0);

test('геометрия: число топливных каналов, отражателя и каналов СУЗ', () => {
  A.equal(Sim.FUEL.length, 1693); A.equal(cnt(1), 1693); A.equal(cnt(2), 636); A.equal(cnt(3), 208); A.equal(Sim.RODDEFS.length, 208);
});
test('геометрия: зона окружена отражателем, край сетки пуст', () => {
  for (const i of Sim.FUEL) for (const d of [1, -1, Sim.NG, -Sim.NG]) A.notEqual(Sim.KIND[i + d], 0, 'топливо граничит с пустотой: ' + i);
  A.equal(Sim.KIND[0], 0);
});
test('геометрия: топливная зона вместе с каналами СУЗ симметрична', () => {
  const core = (x, y) => { const k = Sim.KIND[(y + Sim.CC) * Sim.NG + x + Sim.CC]; return k === 1 || k === 3; };
  for (let y = -28; y <= 28; y++) for (let x = -28; x <= 28; x++) { A.equal(core(x, y), core(-x, y)); A.equal(core(x, y), core(y, x)); }
});
test('стержни: состав групп', () => {
  const c = {}; for (const r of Sim.RODDEFS) c[r.type] = (c[r.type] || 0) + 1;
  A.deepEqual(c, { RR: 153, AR: 12, LAR: 12, USP: 31 });
});
test('стержни: координаты совпадают с rods_real.json, дублей нет', () => {
  /* в файле координаты сняты с картограммы с погрешностью до 0,3 шага */
  const pts = []; (function walk(o) { if (Array.isArray(o) && o.length >= 2 && o.length <= 3 && o.every(v => typeof v === 'number')) pts.push(o); else if (o && typeof o === 'object') Object.values(o).forEach(walk); })(require('../rods_real.json'));
  A.equal(pts.length, 208); A.equal(new Set(Sim.RODDEFS.map(d => d.dx + ':' + d.dy)).size, 208);
  for (const d of Sim.RODDEFS) A.ok(pts.some(p => Math.abs(p[0] - d.dx) < 0.5 && Math.abs(p[1] - d.dy) < 0.5), `нет в файле: ${d.type} ${d.dx}:${d.dy}`);
});
test('стержни: доли влияния в сумме 1 и только на топливо', () => {
  for (const d of Sim.RODDEFS) {
    A.ok(Math.abs(d.infl.reduce((s, e) => s + e[1], 0) - 1) < 1e-9); A.ok(d.infl.length > 0);
    for (const [i] of d.infl) A.equal(Sim.KIND[i], 1);
    A.equal(Sim.KIND[d.cell], 3); A.ok(d.W > 0); A.ok(d.zone.length > 20);
  }
});
test('стержни: id идут подряд с 1', () => Sim.RODDEFS.forEach((d, k) => A.equal(d.id, k + 1)));
test('tsat: табличные точки, интерполяция, края, монотонность', () => {
  A.equal(Sim.tsat(1), 179.9); A.equal(Sim.tsat(7), 285.8); A.ok(Math.abs(Sim.tsat(6.5) - 280.7) < 0.01);
  A.equal(Sim.tsat(0.01), 99.6); A.equal(Sim.tsat(99), 336.7);
  for (let p = 0.1; p < 14; p += 0.1) A.ok(Sim.tsat(p + 0.1) >= Sim.tsat(p));
});
test('derive: ОЗР 0 при выведенных, 211 при введённых, растёт с глубиной', () => {
  const S = fresh('startup'); let prev = -1;
  for (const p of [0, 0.25, 0.5, 0.75, 1]) { S.rods.forEach(r => r.pos = p); const o = Sim.derive(S).orm; A.ok(o > prev); prev = o; if (p === 0) A.ok(Math.abs(o) < 1e-9); if (p === 1) A.ok(Math.abs(o - 211) < 1e-9); if (p === 0.5) A.ok(Math.abs(o - 105.5) < 1e-6); }
});
test('derive: мощности в МВт', () => {
  const S = fresh('startup'); S.agg.Pn = 0.5; S.agg.Pdec = 0.03; const d = Sim.derive(S); A.equal(d.pn, 1500); A.ok(Math.abs(d.pth - 1590) < 1e-9);
});
test('журнал: ограничен 300 записями, счётчик идёт дальше, quiet молчит', () => {
  const S = fresh('startup'); const n0 = S.logN; for (let i = 0; i < 400; i++) Sim.log(S, 'x' + i);
  A.equal(S.log.length, 300); A.equal(S.logN, n0 + 400); A.equal(S.log.at(-1).msg, 'x399'); A.equal(S.log.at(-1).lvl, 'info');
  S.quiet = true; Sim.log(S, 'нет'); A.equal(S.log.at(-1).msg, 'x399');
});
