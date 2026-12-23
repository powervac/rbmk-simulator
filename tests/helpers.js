'use strict';
const path = require('path');
const Sim = require(process.env.RBMK_SIM ? path.resolve(process.env.RBMK_SIM) : '../sim.js');
const cache = {};
/* Свежая копия сценария: создание стоит секунды, поэтому считаем один раз и клонируем. */
function fresh(name, blockAll = true) {
  cache[name] = cache[name] || Sim.create(name);
  const S = structuredClone(cache[name]);
  for (const k in S.prot) S.prot[k].blocked = blockAll;
  return S;
}
/* Точный счёт без перемотки (кусками короче порога перемотки). each вызывается после каждого куска. */
function run(S, sec, each, big = true, chunk = 0.6) {
  for (let t = 0; t < sec - 1e-9 && !S.over; t += chunk) { Sim.advance(S, Math.min(chunk, sec - t), 0, big); if (each && each(S) === false) break; }
  return S;
}
/* Перемотка: окна точного счёта + скачок медленных процессов. */
function skip(S, sec, stride = 300, each) { for (let t = 0; t < sec && !S.over; t += stride) { Sim.advance(S, stride, 0, true); if (each && each(S) === false) break; } return S; }
const rods = (S, t) => S.rods.filter(r => r.type === t);
const avg = (S, t, k = 'pos') => rods(S, t).reduce((s, r) => s + r[k], 0) / rods(S, t).length;
const hasLog = (S, re) => S.log.some(l => re.test(l.msg));
const beta = S => S.rhoEff / Sim.BETA;
const meanMap = a => Sim.FUEL.reduce((s, i) => s + a[i], 0) / Sim.FUEL.length;
/* Все числа состояния конечны. */
function findNaN(o, p = 'S', seen = new Set()) {
  if (typeof o === 'number') return Number.isNaN(o) ? p : null;
  if (!o || typeof o !== 'object' || seen.has(o)) return null; seen.add(o);
  if (ArrayBuffer.isView(o)) { for (let i = 0; i < o.length; i++) if (!Number.isFinite(o[i])) return p + '[' + i + ']'; return null; }
  for (const k of Object.keys(o)) { if (k === 'def') continue; const r = findNaN(o[k], p + '.' + k, seen); if (r) return r; }
  return null;
}
module.exports = { Sim, fresh, run, skip, rods, avg, hasLog, beta, meanMap, findNaN };
