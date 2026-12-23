'use strict';
const { test } = require('node:test'), A = require('node:assert/strict');
const { Sim, fresh, run, rods } = require('./helpers'), Save = require('../save.js');
const json = o => JSON.parse(JSON.stringify(o)), trip = S => Save.load(json(Save.dump(S)));
/* состояние, в котором тронуто как можно больше */
function messy(n) {
  const S = fresh(n, false); run(S, 2); S.prot.flow.blocked = true; const a = rods(S, 'AR')[0]; a.manual = true; a.target = 0.7; rods(S, 'USP')[2].target = 0.9;
  S.pumps[3].src = 'tg'; S.pumps[7].on = true; S.eccs.on = true; S.bru.auto = false; S.bru.man = 0.2; S.feed.auto = false; S.feed.man = 0.8; S.cw = 2; Sim.cmd.stopTG(S, 0); Sim.refuel(S, Sim.FUEL[9], 2.4); run(S, 3); return S;
}
for (const n of ['power', 'half', 'startup', 'chernobyl']) test('сохранение ' + n + ': всё состояние возвращается без потерь', () => {
  const S = messy(n), L = trip(S); delete S.n2z; delete L.n2z; const drop = o => { for (const k of Object.keys(o)) if (o[k] === undefined) delete o[k]; };
  for (const X of [S, L]) { X.rods.forEach(r => { drop(r); r.def = r.def.id; }); delete X.ff; delete X.warpReq; } A.deepEqual(Object.assign({}, L), Object.assign({}, S));
});
test('после загрузки модель идёт точно так же, как шла бы без сохранения', () => { const S = messy('half'), L = trip(S); for (const big of [false, true]) { run(S, 6, null, big); run(L, 6, null, big); } A.deepEqual(L.nz, S.nz); A.deepEqual(L.xez, S.xez); A.equal(L.P, S.P); A.equal(L.t, S.t); });
test('загруженное состояние не связано с сохранённым', () => { const S = fresh('power'), d = json(Save.dump(S)), a = Save.load(d), b = Save.load(d); a.nz[5000] = 7; a.rods[0].target = 1; A.notEqual(b.nz[5000], 7); A.equal(b.rods[0].target, S.rods[0].target); });
test('файл: сжатие, название, настройки', async () => { const S = fresh('power'), b = await Save.pack(Save.make(S, { warp: 30 }, 'проба')), d = await Save.unpack(b); A.ok(b.size < 6e6, 'размер ' + b.size); A.equal(d.name, 'проба'); A.equal(d.ui.warp, 30); A.deepEqual(d.S.nz, S.nz); });
test('файл без сжатия тоже читается', async () => { const S = fresh('startup'); A.equal((await Save.unpack(new Blob([JSON.stringify(Save.make(S, {}, 'x'))]))).S.name, 'startup'); });
test('чужие и битые файлы отклоняются с понятным сообщением', async () => {
  const un = s => Save.unpack(new Blob([s])); await A.rejects(un('привет'), /Не удалось прочитать/); await A.rejects(un('{}'), /не файл сохранения/); await A.rejects(un('{"format":"rbmk-log-v1"}'), /Это лог/); await A.rejects(un(new Uint8Array([0x1f, 0x8b, 1, 2, 3])), /Не удалось прочитать/); await A.rejects(un('{"format":"rbmk-save-v1"}'), /повреждён/);
});
test('каждое испорченное поле состояния обнаруживается', () => {
  const g = Save.dump(fresh('power')), breaks = [o => { o.arr.nz = o.arr.nz.slice(8); }, o => { delete o.arr.xez; }, o => { o.arr.cz = '!!!'; }, o => { o.num.P = 'x'; }, o => { delete o.num.L; }, o => { o.name = 'evil'; }, o => { o.over = 'x'; }, o => { o.pumps.pop(); }, o => { o.pumps[0].src = 'x'; }, o => { o.tg[0].st = 'x'; }, o => { o.rods[5].pos = 2; }, o => { o.rods[5].type = 'AR'; }, o => { o.rods[5].wz = [1]; }, o => { o.rods.length = 3; }, o => { o.prot = {}; }, o => { o.log = [{ t: 0, msg: 'x', lvl: '"><img>' }]; }, o => { o.ar.on = 1; }, o => { o.ph = [[1]]; }, o => { o.period = 'x'; }];
  breaks.forEach((f, i) => { const o = json(g); f(o); A.throws(() => Save.load(o), /повреждён/, 'порча №' + i); });
  const inf = json(g), a = Float64Array.from(fresh('power').nz); a[3] = NaN; inf.arr.nz = Buffer.from(a.buffer).toString('base64'); A.throws(() => Save.load(inf), /повреждён/);
});
test('лишние поля в файле не попадают в состояние', () => { const o = json(Save.dump(fresh('power'))); o.evil = 1; o.ar.evil = 1; o.tg[0].name = '<img src=x>'; const S = Save.load(o); A.equal(S.evil, undefined); A.equal(S.ar.evil, undefined); A.equal(S.tg[0].name, 'ТГ-7'); });
