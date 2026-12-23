/* Сохранение и загрузка: полное состояние модели S и настройки интерфейса.
   Содержимое файла проверяется поле за полем: файл мог прийти от кого угодно или быть повреждён. */
(function (root) {
'use strict';
const Sim = typeof module !== 'undefined' && module.exports ? require('./sim.js') : root.Sim;
const FORMAT = 'rbmk-save-v1', NT = Sim.NN * Sim.NZ;

/* ---------- поля состояния ---------- */
/* n2z не сохраняем: это черновик, на каждом шаге заполняется заново */
const ARR = { nz: NT + 1, cz: NT + 1, corrz: NT + 1, Tfz: NT, xz: NT, vdz: NT, rhoSz: NT, xez: NT, ioz: NT, dAz: NT, dBz: NT, burnz: NT, rodInflz: NT, Ep: NT,
  Hc: Sim.NN, n: Sim.NN + 1, Tf: Sim.NN, x: Sim.NN, vd: Sim.NN, xe: Sim.NN, burn: Sim.NN, enr: Sim.NN };
const NUM = ['t', 'az5T', 'larAcc', 'slowAcc', 'P', 'psp', 'F', 'sub', 'sProd', 'L', 'Tg', 'cp', 'blackoutT', 'avf', 'relief', 'cw', 'rhoEff', 'phAcc', 'prAcc',
  'deadCount', 'pe', 'orm', 'bias', 'sel', 'extra', 'elapsed', 'cav', 'consum', 'logN'];
const BOOL = ['az5', 'gridOK', 'quiet'];
const OBJ = { eccs: { on: 'b', avail: 'b', tank: 'n' }, feed: { n: 'n', auto: 'b', man: 'n', cur: 'n', i: 'n' }, bru: { auto: 'b', man: 'n', v: 'n', blocked: 'b' },
  ar: { on: 'b', sp: 'n', cur: 'n', pos: 'n', i: 'n', sat: 'b', satT: 'n?', warned: 'b?', early: 'b?' }, lar: { on: 'b' },
  agg: { Pn: 'n', Pdec: 'n', voidAvg: 'n', tfAvg: 'n', tfMax: 'n', peak: 'n', xm: 'n' } };
const PUMP = { on: 'b', s: 'n', src: ['grid', 'tg'] };
const TG = { st: ['stopped', 'run', 'online', 'tripped'], gen: ['open', 'grid', 'house'], mode: ['pressure', 'load'], sp: 'n', pe: 'n', f: 'n', v: 'n', E: 'n', wsp: 'n', syncT: 'n', ip: 'n', cause: 's', w: 'n?' };
const ROD = { pos: 'n', target: 'n', dirty: 'b', manual: 'b?', mv: 'n?', zref: 'n?', base: 'n?' };
const PROT = ['period', 'power', 'pressure', 'level', 'flow', 'tg', 'temp'], NAMES = ['power', 'half', 'startup', 'chernobyl'], LVL = ['info', 'ok', 'warn', 'crit'];

const bad = what => { throw new Error('Файл сохранения повреждён или от другой версии: ' + what); };
const isNum = v => typeof v === 'number' && Number.isFinite(v);
function b64(a) { const u = new Uint8Array(a.buffer, a.byteOffset, a.byteLength); let s = ''; for (let i = 0; i < u.length; i += 32768) s += String.fromCharCode.apply(null, u.subarray(i, i + 32768)); return btoa(s); }
function unb64(s, C, len, what) {
  if (typeof s !== 'string') bad(what);
  let raw; try { raw = atob(s); } catch (e) { bad(what); }
  if (raw.length !== len * C.BYTES_PER_ELEMENT) bad(what);
  const u = new Uint8Array(raw.length); for (let i = 0; i < raw.length; i++) u[i] = raw.charCodeAt(i);
  const a = new C(u.buffer); for (let i = 0; i < len; i++) if (!Number.isFinite(a[i])) bad(what);
  return a;
}
/* копия объекта строго по описанию полей: n — число, b — да/нет, s — строка, список — одно из значений, ? — поля может не быть */
function pick(o, spec, what) {
  if (!o || typeof o !== 'object') bad(what);
  const r = {};
  for (const k of Object.keys(spec)) {
    const t = spec[k], v = Object.prototype.hasOwnProperty.call(o, k) ? o[k] : undefined;
    if (v === undefined || v === null) { if (typeof t === 'string' && t.endsWith('?')) continue; bad(what + '.' + k); }
    if (Array.isArray(t) ? !t.includes(v) : t[0] === 'n' ? !isNum(v) : t[0] === 'b' ? typeof v !== 'boolean' : typeof v !== 'string' || v.length > 500) bad(what + '.' + k);
    r[k] = v;
  }
  return r;
}
const list = (a, n, what) => { if (!Array.isArray(a) || (n >= 0 ? a.length !== n : a.length > -n)) bad(what); return a; };

function dump(S) {
  const o = { arr: {}, num: {}, name: S.name, over: S.over, az5Reason: S.az5Reason, period: Number.isFinite(S.period) ? S.period : null };
  for (const k in ARR) o.arr[k] = b64(S[k]);
  o.dead = b64(S.dead);
  for (const k of NUM) o.num[k] = S[k] === undefined ? 0 : S[k];
  for (const k of BOOL) o[k] = !!S[k];
  for (const k in OBJ) o[k] = pick(S[k], OBJ[k], k);
  o.pumps = S.pumps.map(p => pick(p, PUMP, 'pumps')); o.tg = S.tg.map(t => pick(t, TG, 'tg'));
  o.prot = {}; for (const k of PROT) o.prot[k] = pick(S.prot[k], { blocked: 'b', lamp: 'b' }, 'prot');
  o.rods = S.rods.map(r => Object.assign(pick(r, ROD, 'rods'), { id: r.id, type: r.type, wz: Array.from(r.wz) }));
  o.ph = S.ph.map(p => [p[0], p[1]]); o.log = S.log.map(l => ({ t: l.t, msg: l.msg, lvl: l.lvl }));
  return o;
}
function load(o) {
  if (!o || typeof o !== 'object') bad('состояние');
  if (!NAMES.includes(o.name)) bad('сценарий');
  if (![null, 'explosion', 'pressure'].includes(o.over)) bad('over');
  if (typeof o.az5Reason !== 'string' || o.az5Reason.length > 500) bad('az5Reason');
  if (o.period !== null && !isNum(o.period)) bad('period');
  const S = { name: o.name, over: o.over, az5Reason: o.az5Reason, period: o.period === null ? Infinity : o.period };
  for (const k in ARR) S[k] = unb64(o.arr && o.arr[k], Float64Array, ARR[k], k);
  S.n2z = new Float64Array(NT + 1); S.dead = unb64(o.dead, Uint8Array, Sim.NN, 'dead');
  Object.assign(S, pick(o.num, Object.fromEntries(NUM.map(k => [k, 'n'])), 'числа'));
  for (const k of BOOL) { if (typeof o[k] !== 'boolean') bad(k); S[k] = o[k]; }
  for (const k in OBJ) S[k] = pick(o[k], OBJ[k], k);
  S.pumps = list(o.pumps, 8, 'насосы').map(p => pick(p, PUMP, 'насосы'));
  S.tg = list(o.tg, 2, 'турбины').map((t, i) => Object.assign({ name: 'ТГ-' + (7 + i) }, pick(t, TG, 'турбины')));
  S.prot = {}; for (const k of PROT) S.prot[k] = pick(o.prot && o.prot[k], { blocked: 'b', lamp: 'b' }, 'защиты');
  S.rods = list(o.rods, Sim.RODDEFS.length, 'стержни').map((r, i) => {
    const d = Sim.RODDEFS[i], c = pick(r, ROD, 'стержни');
    if (r.id !== d.id || r.type !== d.type || c.pos < 0 || c.pos > 1 || c.target < 0 || c.target > 1 || !list(r.wz, Sim.NZ, 'стержни').every(isNum)) bad('стержень ' + d.id);
    return Object.assign({ id: d.id, cell: d.cell, type: d.type, def: d }, c, { wz: Float64Array.from(r.wz) });
  });
  S.ph = list(o.ph, -2000, 'период').map(p => { if (!list(p, 2, 'период').every(isNum)) bad('период'); return [p[0], p[1]]; });
  S.log = list(o.log, -300, 'журнал').map(l => { if (!l || !isNum(l.t) || typeof l.msg !== 'string' || l.msg.length > 5000 || !LVL.includes(l.lvl)) bad('журнал'); return { t: l.t, msg: l.msg, lvl: l.lvl }; });
  return S;
}

/* ---------- файл ---------- */
const make = (S, ui, name) => ({ format: FORMAT, name: String(name || '').slice(0, 80), savedAt: Date.now(), meta: { scenario: S.name, t: S.t, pn: S.agg.Pn, over: S.over }, state: dump(S), ui: ui || {} });
async function pack(d) {
  const b = new Blob([JSON.stringify(d)], { type: 'application/json' });
  if (typeof CompressionStream === 'undefined') return b;
  return new Blob([await new Response(b.stream().pipeThrough(new CompressionStream('gzip'))).arrayBuffer()], { type: 'application/gzip' });
}
async function unpack(blob) {
  if (blob.size > 64e6) throw new Error('Файл слишком большой: это не сохранение симулятора.');
  const h = new Uint8Array(await blob.slice(0, 2).arrayBuffer()); let d;
  try { d = JSON.parse(h[0] === 0x1f && h[1] === 0x8b ? await new Response(blob.stream().pipeThrough(new DecompressionStream('gzip'))).text() : await blob.text()); }
  catch (e) { throw new Error('Не удалось прочитать файл: это не сохранение симулятора или он повреждён.'); }
  if (d && d.format === 'rbmk-log-v1') throw new Error('Это лог, а не сохранение: полного состояния реактора в нём нет. Нужен файл из окна «Сохранения».');
  if (!d || d.format !== FORMAT) throw new Error('Это не файл сохранения симулятора.');
  return { name: typeof d.name === 'string' ? d.name.slice(0, 80) : '', ui: d.ui && typeof d.ui === 'object' ? d.ui : {}, S: load(d.state) };
}

/* ---------- хранилище браузера (IndexedDB: сохранение не помещается в localStorage) ---------- */
let dbp = null;
const db = () => dbp || (dbp = new Promise((ok, no) => { const q = indexedDB.open('rbmk', 1); q.onupgradeneeded = () => q.result.createObjectStore('saves', { keyPath: 'id', autoIncrement: true }); q.onsuccess = () => ok(q.result); q.onerror = () => no(q.error); })
  .catch(e => { dbp = null; throw e; }));
const tx = async (mode, f) => { const d = await db(); return new Promise((ok, no) => { const t = d.transaction('saves', mode), q = f(t.objectStore('saves')); t.oncomplete = () => ok(q.result); t.onerror = t.onabort = () => no(t.error); }); };
const store = {
  put: async d => { const blob = await pack(d); return tx('readwrite', s => s.add({ name: d.name, savedAt: d.savedAt, meta: d.meta, blob })); },
  all: async () => (await tx('readonly', s => s.getAll())).sort((a, b) => b.savedAt - a.savedAt),
  get: id => tx('readonly', s => s.get(id)), del: id => tx('readwrite', s => s.delete(id))
};
const API = { FORMAT, dump, load, make, pack, unpack, store };
if (typeof module !== 'undefined' && module.exports) module.exports = API; else root.Save = API;
})(typeof window !== 'undefined' ? window : globalThis);
