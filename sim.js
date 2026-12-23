/* РБМК-1000: упрощённая модель реактора и станции.
   Нейтроника: точечная кинетика с одной группой запаздывающих нейтронов в каждом канале + диффузионная связь.
   Обратные связи: паровой эффект (положительный), доплер, температура графита, ксенон/йод, выгорание.
   Контур: ГЦН, барабаны-сепараторы, давление, БРУ-К, предохранительные клапаны, питательная вода, ТГ, конденсатор. */
(function (root) {
'use strict';

const NG = 57, CC = 28, NN = NG * NG;   /* 1 клетка = 1 канал (шаг 250 мм), активная зона радиусом 24 канала + отражатель */
const NZ = 7, NT = NN * NZ, ZH = 7 / NZ;   /* 7 слоёв по высоте активной зоны (7 м), слой ≈ 1 м */
const SC = 24 / 10.4;                 /* канал в клетках прежней грубой сетки (масштаб перенастройки) */
const BETA = 0.0065, LAMBDA = 0.002, LAMD = 0.08, GC = 0.10 * SC * SC, SRC = 3e-6;
const PNOM = 3000;                 // МВт тепл.
const XN = 0.149, HN = 308, CP = 5.2, FR = 0.155, TFEED = 165, TFK = 366;
const KF = 0.03, AVC = 0.030, AD = -1.6e-5, AG = 1.0e-5, AX = 0.016;
const RNF = -0.03, RREF = -0.012, RDEAD = -0.06;
const LI = 2.93e-5, LX = 2.09e-5, BX = 1.0e-4;
const DT = 0.01;
const SLOWT = 0.04; /* шаг медленных процессов, с */
const RATE = 1 / 17.5, AZRATE = 1 / 18;
const SLIP = 2.0;
let DISPW = 0.8;                   /* эффект вытеснителя: замена воды графитом в канале СУЗ, в долях веса стержня на слой */
let GZK = 1;                       /* множитель осевой связи нейтронов */
const USPL = 3.5;                  /* ход УСП снизу, м */
let SCRAMK = 1;  /* больше не используется: положительный эффект АЗ-5 теперь получается из геометрии (вытеснители) */ //                    // усиление положительного эффекта при АЗ-5 (используется только в режиме «авария на ЧАЭС»)                // доля «вытеснителя» (положительный эффект АЗ-5)
let BIAS = 0.0345;
let CHX = 4.34;
let CALIB = false;
let SLOWB = 0.04;
let BIGF = 3;   /* шаг «грубого» режима в долях DT */
let TRIMG = 0.5;
let AVF_CH = 1.5;   /* множитель парового эффекта в сценарии ЧАЭС (малое выгорание/ОЗР — паровой коэффициент выше) */
let OMEGA = 1.0;   /* верхняя релаксация Гаусса—Зейделя (SOR) */
let HALF_RR = 0.0;
let RR_FULL = 0.0;
let HALF_USP = 0.7;
let LARK = 4;

const clamp = (v, a, b) => v < a ? a : v > b ? b : v;

function mulberry32(a) {
  return function () { a |= 0; a = a + 0x6D2B79F5 | 0; let t = Math.imul(a ^ a >>> 15, 1 | a);
    t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; };
}

const TS = [[0.1, 99.6], [0.5, 151.8], [1, 179.9], [2, 212.4], [3, 233.9], [4, 250.4], [5, 263.9], [6, 275.6],
  [7, 285.8], [8, 295.0], [9, 303.3], [10, 311.0], [12, 324.7], [14, 336.7]];
function tsat(P) {
  if (P <= TS[0][0]) return TS[0][1];
  for (let i = 1; i < TS.length; i++) if (P <= TS[i][0]) {
    const a = TS[i - 1], b = TS[i]; return a[1] + (b[1] - a[1]) * (P - a[0]) / (b[0] - a[0]);
  }
  return TS[TS.length - 1][1];
}

/* Стержни СУЗ на настоящих координатах с картограммы РБМК-1000 (Шелегов, рис. 2.12): [тип, x, y] в каналах от центра.
   0 РР, 1 ЛАЗ, 2 БАЗ (в модели работают как РР), 3 АР, 4 ЛАР, 5 УСП. Расчётная сетка грубее (1 клетка ≈ 2,3 канала),
   поэтому стержни стоят поверх неё и действуют на соседние клетки по гауссову ядру. */
const RODS_REAL = [[0,-6,-22],[0,-2,-22],[0,2,-22],[0,6,-22],[5,-12,-20],[2,-8,-20],[5,-4,-20],[2,0,-20],[5,4,-20],[2,8,-20],[5,12,-20],[0,-14,-18],[1,-10,-18],[4,-6,-18],[1,-2,-18],[1,2,-18],[4,6,-18],[0,10,-18],[1,14,-18],[0,-16,-16],[0,-12,-16],[0,-4,-16],[0,0,-16],[0,4,-16],[0,12,-16],[0,16,-16],[0,-18,-14],[0,-14,-14],[0,-10,-14],[0,-6,-14],[0,-2,-14],[0,2,-14],[0,6,-14],[0,10,-14],[0,14,-14],[0,18,-14],[5,-20,-12],[0,-16,-12],[5,-12,-12],[0,-8,-12],[5,-4,-12],[3,0,-12],[5,4,-12],[0,8,-12],[5,12,-12],[0,16,-12],[5,20,-12],[2,-18,-10],[0,-14,-10],[2,-10,-10],[0,-6,-10],[2,-2,-10],[0,2,-10],[2,6,-10],[0,10,-10],[2,14,-10],[0,18,-10],[0,-20,-8],[0,-12,-8],[3,-8,-8],[0,-4,-8],[0,4,-8],[3,8,-8],[0,12,-8],[0,20,-8],[1,-22,-6],[4,-18,-6],[1,-14,-6],[1,-10,-6],[4,-6,-6],[1,-2,-6],[1,2,-6],[4,6,-6],[1,10,-6],[1,14,-6],[4,18,-6],[1,22,-6],[5,-20,-4],[0,-16,-4],[5,-12,-4],[0,-8,-4],[5,-4,-4],[3,0,-4],[0,8,-4],[5,12,-4],[0,16,-4],[5,20,-4],[0,-22,-2],[0,-18,-2],[0,-14,-2],[2,-10,-2],[0,-6,-2],[2,-2,-2],[0,2,-2],[2,6,-2],[0,10,-2],[2,14,-2],[0,18,-2],[0,22,-2],[2,-20,0],[0,-16,0],[3,-12,0],[3,-4,0],[0,0,0],[3,4,0],[3,12,0],[0,16,0],[2,20,0],[0,-22,2],[0,-18,2],[0,-14,2],[0,-10,2],[0,-6,2],[0,-2,2],[0,2,2],[0,6,2],[0,10,2],[0,14,2],[0,18,2],[0,22,2],[5,-20,4],[0,-16,4],[5,-12,4],[0,-8,4],[5,-4,4],[3,0,4],[5,4,4],[0,8,4],[5,12,4],[0,16,4],[5,20,4],[1,-22,6],[4,-18,6],[1,-14,6],[1,-10,6],[4,-6,6],[1,-2,6],[1,2,6],[4,6,6],[1,10,6],[1,14,6],[4,18,6],[1,22,6],[2,-20,8],[2,-12,8],[3,-8,8],[2,-4,8],[2,4,8],[3,8,8],[2,12,8],[2,20,8],[0,-18,10],[0,-14,10],[0,-10,10],[0,-6,10],[0,-2,10],[0,2,10],[0,6,10],[0,10,10],[0,14,10],[0,18,10],[0,22,10],[5,-20,12],[0,-16,12],[5,-12,12],[0,-8,12],[5,-4,12],[3,0,12],[5,4,12],[5,12,12],[0,16,12],[5,20,12],[0,-18,14],[0,-14,14],[0,-10,14],[0,-6,14],[0,-2,14],[0,2,14],[0,6,14],[0,10,14],[0,14,14],[0,18,14],[0,-16,16],[2,-12,16],[2,-4,16],[0,0,16],[2,4,16],[2,12,16],[0,16,16],[0,-14,18],[1,-10,18],[4,-6,18],[1,-2,18],[1,2,18],[4,6,18],[1,10,18],[0,14,18],[5,-12,20],[0,-8,20],[5,-4,20],[5,4,20],[0,8,20],[5,12,20],[0,-6,22],[0,-2,22],[0,2,22],[0,6,22],[0,10,22]];
const ROD_AT = new Map(RODS_REAL.map(q => [(q[2] + CC) * NG + (q[1] + CC), q]));
/* ---------- геометрия активной зоны ---------- */
const KIND = new Uint8Array(NN);          // 0 вне, 1 топливо, 2 отражатель, 3 канал СУЗ
const FUEL = [], NONF = [], RODDEFS = [];
const NB = new Int16Array(NN * 4);
const XY = [];
for (let y = 0; y < NG; y++) for (let x = 0; x < NG; x++) {
  const i = y * NG + x, dx = x - CC, dy = y - CC, r = Math.hypot(dx, dy);
  XY[i] = [dx, dy, r];
  if (r <= 24.6) {
    KIND[i] = ROD_AT.has(i) ? 3 : 1;
  } else if (r <= 28.4) KIND[i] = 2;
}
for (let y = 0; y < NG; y++) for (let x = 0; x < NG; x++) {
  const i = y * NG + x;
  if (KIND[i] === 1) FUEL.push(i); else if (KIND[i] > 0) NONF.push(i);
  const nbs = [[x - 1, y], [x + 1, y], [x, y - 1], [x, y + 1]];
  nbs.forEach((p, k) => {
    const ok = p[0] >= 0 && p[0] < NG && p[1] >= 0 && p[1] < NG && KIND[p[1] * NG + p[0]] > 0;
    NB[i * 4 + k] = ok ? p[1] * NG + p[0] : NN;
  });
}
const NF = FUEL.length;
const ACT = FUEL.concat(NONF); let NSWEEP = 3;
const GCZ0 = 0.10 * Math.pow(0.6 / ZH, 2);   /* осевая связь: тот же коэффициент диффузии, шаг слоя ZH м (в прежней сетке 0,6 м давало 0,10) */
const RHS = new Float64Array(NT + 1);
const FUELZ = new Int32Array(NF * NZ), ACTZ = new Int32Array(ACT.length * NZ);
{ let a = 0, c = 0; for (let z = 0; z < NZ; z++) { for (const i of FUEL) { FUELZ[a++] = z * NN + i; ACTZ[c++] = z * NN + i; } for (const i of NONF) ACTZ[c++] = z * NN + i; } }
const NBZ = new Int32Array(NT * 6).fill(NT);   /* соседи: 4 в плоскости + слой ниже + слой выше; NT = «снаружи» (нулевой поток) */
for (let z = 0; z < NZ; z++) for (const i of ACT) {
  const idx = z * NN + i;
  for (let k = 0; k < 4; k++) { const nb = NB[i * 4 + k]; NBZ[idx * 6 + k] = nb === NN ? NT : z * NN + nb; }
  NBZ[idx * 6 + 4] = z > 0 ? idx - NN : NT; NBZ[idx * 6 + 5] = z < NZ - 1 ? idx + NN : NT;
}
const BND = [];            // клетки на границе (соседей вне модели): утечка нейтронов
for (const i of ACT) { let m = 0; for (let k = 0; k < 4; k++) if (NB[i * 4 + k] === NN) m++; if (m) BND.push([i, m]); }
const BNDZ = []; for (let z = 0; z < NZ; z++) for (const b of BND) BNDZ.push([z * NN + b[0], b[1]]);
const ENDZ = []; for (const i of ACT) { ENDZ.push(i); ENDZ.push((NZ - 1) * NN + i); }
const PROF = new Float64Array(NN);
let PROFK = 0.002;
for (const i of FUEL) PROF[i] = PROFK * Math.pow(XY[i][2] / 24, 2);
let RW = 4;   /* общий масштаб веса стержней: все 211 стержней дают около 9β (по порядку величины для РБМК; 1,5β было у прежней грубой модели) */
const WORTH = { RR: 0.70, AR: 0.55, LAR: 0.40, USP: 0.50 };
const TYPE_NAME = { RR: 'РР', AR: 'АР', LAR: 'ЛАР', USP: 'УСП' };
const GROUPS = ['RR', 'RR', 'RR', 'AR', 'LAR', 'USP'], SUBN = ['', 'ЛАЗ', 'БАЗ', '', '', ''];
const N_OLD = { RR: 21, AR: 4, LAR: 8, USP: 4 };   // число представителей-стержней в прежней модели (суммарные веса групп сохранены)
(function buildRods() {
  const cnt = { RR: 0, AR: 0, LAR: 0, USP: 0 };
  for (const q of RODS_REAL) cnt[GROUPS[q[0]]]++;
  let id = 1;
  for (const q of RODS_REAL) {
    const type = GROUPS[q[0]], dx = q[1], dy = q[2], cell = (dy + CC) * NG + dx + CC;
    if (KIND[cell] !== 3) continue;
    const infl = []; let sw = 0; const zone = [];
    for (const f of FUEL) {
      const d2 = (XY[f][0] - dx) ** 2 + (XY[f][1] - dy) ** 2;
      if (d2 <= 4) { const w = Math.exp(-d2 / 1.5); infl.push([f, w]); sw += w; }
      if (d2 <= 12.25 * SC * SC) zone.push(f);
    }
    infl.forEach(e => e[1] /= sw);
    RODDEFS.push({ id: id++, cell, type, sub: SUBN[q[0]], W: RW * WORTH[type] * N_OLD[type] / cnt[type], infl, zone, dx, dy });
  }
})();

/* ---------- состояние ---------- */
function blank() {
  const S = {
    t: 0, over: null, az5: false, az5Reason: '', az5T: 0,
    /* слоистые поля (индекс = слой*NN + канал) */
    nz: new Float64Array(NT + 1), n2z: new Float64Array(NT + 1), cz: new Float64Array(NT + 1), corrz: new Float64Array(NT + 1),
    Tfz: new Float64Array(NT), xz: new Float64Array(NT), vdz: new Float64Array(NT), rhoSz: new Float64Array(NT),
    xez: new Float64Array(NT), ioz: new Float64Array(NT), dAz: new Float64Array(NT), dBz: new Float64Array(NT), burnz: new Float64Array(NT),
    rodInflz: new Float64Array(NT), Ep: new Float64Array(NT), Hc: new Float64Array(NN), larAcc: 0,
    /* карты по каналам (для отображения): среднее/максимум по высоте, обновляет syncMaps */
    n: new Float64Array(NN + 1), Tf: new Float64Array(NN), x: new Float64Array(NN), vd: new Float64Array(NN),
    xe: new Float64Array(NN), burn: new Float64Array(NN), enr: new Float64Array(NN), dead: new Uint8Array(NN), slowAcc: 1,
    rods: RODDEFS.map(d => ({ id: d.id, cell: d.cell, type: d.type, def: d, pos: 0, target: 0, wz: new Float64Array(NZ), dirty: true })),
    P: 6.9, psp: 6.9, F: 1, sub: 19, sProd: 1, L: 50, Tg: 560, cp: 4,
    gridOK: true, blackoutT: 0, avf: 1,
    pumps: [], eccs: { on: false, avail: true, tank: 100 },
    feed: { n: 3, auto: true, man: 1.0, cur: 1.0, i: 0 },
    bru: { auto: true, man: 0, v: 0, blocked: false }, relief: 0,
    cw: 3,
    ar: { on: false, sp: 1.0, cur: 1.0, pos: 0.5, i: 0, sat: false }, lar: { on: false },
    tg: [], prot: {}, log: [], agg: { Pn: 0, Pdec: 0, voidAvg: 0, tfAvg: 0, tfMax: 0, peak: 0, xm: 0 },
    rhoEff: 0, period: Infinity, ph: [], phAcc: 0, prAcc: 0, deadCount: 0, pe: 0, orm: 0,
    bias: BIAS, sel: -1, quiet: false, extra: 0, elapsed: 0
  };
  for (let i = 0; i < 8; i++) S.pumps.push({ on: false, s: 0, src: 'grid' });
  for (let i = 0; i < 2; i++) S.tg.push({ name: 'ТГ-' + (7 + i), st: 'stopped', gen: 'open', mode: 'pressure', sp: 300, pe: 0, f: 0,
    v: 0, E: 0, wsp: 0, syncT: 0, ip: 0.3, cause: '' });
  const names = ['period', 'power', 'pressure', 'level', 'flow', 'tg', 'temp'];
  names.forEach(k => S.prot[k] = { blocked: false, lamp: false });
  return S;
}

function log(S, msg, lvl) {
  if (S.quiet) return;
  S.logN = (S.logN || 0) + 1;
  S.log.push({ t: S.t, msg, lvl: lvl || 'info' });
  if (S.log.length > 300) S.log.shift();
}

/* ---------- шаг моделирования ---------- */
/* Вклад стержня по слоям (в долях его веса W). Ход 7 м. Поглотитель входит сверху (его нижний край на высоте 7−7p), под ним водяной зазор 1,25 м,
   ниже — графитовый вытеснитель 4,5 м (при выведенном стержне он стоит на высотах 1,25…5,75 м: внизу и вверху зоны по 1,25 м воды).
   При вводе вытеснитель уходит вниз: в нижние 1,25 м вместо воды приходит графит (реактивность растёт), а сверху входит поглотитель.
   УСП идут снизу, короткий поглотитель ~3,5 м. Учёт «вес по высоте» даёт сам поток нейтронов. */
function rodLayers(r, out) {
  const p = r.pos, W = r.def.W;
  if (r.type === 'USP') {
    const top = USPL * p;
    for (let z = 0; z < NZ; z++) { const lo = z * ZH, hi = lo + ZH; out[z] = -W * Math.max(0, Math.min(top, hi) - lo) / ZH; }
    return;
  }
  const D = 7 * p, aBot = 7 - D, dLo = 1.25 - D, dHi = 5.75 - D;
  for (let z = 0; z < NZ; z++) {
    const lo = z * ZH, hi = lo + ZH;
    const ov = (a, b) => Math.max(0, Math.min(b, hi) - Math.max(a, lo)) / ZH;
    out[z] = -W * ov(aBot, 7) + DISPW * W * (ov(dLo, dHi) - ov(1.25, 5.75));
  }
}
const ROD_BUF = new Float64Array(NZ);

function control(S, dt) {
  const a = S.agg, Pn = a.Pn;
  // период
  if (S.ar.on && !S.az5 && S.rods.some(r => r.type === 'AR' && !r.manual)) {
    if (Pn < 0.02) { S.ar.on = false; log(S, 'АР отключены: мощность ниже диапазона АР (2%)', 'warn'); }
    else {
      const dsp = S.ar.sp - S.ar.cur, mx = 0.004 * dt * Math.max(1, S.ar.cur * 8);
      S.ar.cur += Math.abs(dsp) <= mx ? dsp : Math.sign(dsp) * mx;
      const e = (Pn - S.ar.cur) / Math.max(S.ar.cur, 0.05);
      const dl = isFinite(S.period) && S.period !== 0 ? 1 / S.period : 0;
      if (!S.ar.sat) S.ar.i = clamp(S.ar.i + e * 0.01 * dt, -0.01 * RW, 0.01 * RW);
      let u = (0.25 * e + S.ar.i + 2 * dl) / RW;
      u = clamp(u, -RATE * 0.5, RATE * 0.5);
      const np = clamp(S.ar.pos + u * dt, 0.10, 0.95);
      S.ar.sat = (np === 0.10 && u < 0) || (np === 0.95 && u > 0);
      S.ar.pos = np;
      if (S.ar.sat) { S.ar.satT = (S.ar.satT || 0) + dt; if (S.ar.satT > 6 && !S.ar.warned) { S.ar.warned = true;
        log(S, np < 0.5 ? 'АР упёрлись в крайнее верхнее положение: не хватает реактивности (ксенон?). Выведите РР, УСП и ЛАР, иначе реактор заглохнет.' : 'АР упёрлись в крайнее нижнее положение: реактивности слишком много. Введите РР.', 'warn'); } }
      else { S.ar.satT = 0; S.ar.warned = false; }
      if (S.ar.sat) S.warpReq = 'sat'; /* упёрлись: скорость принудительно ×1, каждый раз, пока АР на упоре */
      /* ранее предупреждение: АР приближаются к краю диапазона (до упора ещё есть запас по времени) */
      const lowNear = np < 0.20, highNear = np > 0.80;
      if ((lowNear || highNear) && !S.ar.early) {
        S.ar.early = true; S.warpReq = true;
        log(S, lowNear
          ? 'ВНИМАНИЕ: АР ушли ниже 20% глубины и продолжают выходить — реактивности не хватает (ксенон). Выводите УСП и ЛАР (РР почти не помогают, они стоят неглубоко), пока АР не упёрлись. Скорость сброшена на ×1.'
          : 'ВНИМАНИЕ: АР введены глубже 80% — избыток реактивности. Введите РР, чтобы вернуть АР в середину диапазона. Скорость сброшена на ×1.', 'warn');
      } else if (S.ar.early && np > 0.28 && np < 0.72) S.ar.early = false;
      for (const r of S.rods) if (r.type === 'AR' && !r.manual) r.target = np;
    }
  }
  if (!S.lar.on) { for (const r of S.rods) if (r.type === 'LAR') r.zref = undefined; }
  S.larAcc += dt;
  if (S.lar.on && !S.az5 && Pn > 0.1 && S.larAcc >= 0.2) {
    S.larAcc = 0;
    /* каждая ЛАР держит отношение мощности своей зоны к средней по реактору на том уровне, который был при включении
       (у центральных зон оно выше 1, у периферийных ниже — сравнивать с единицей нельзя: ЛАР упрутся в 100% и 0%) */
    for (const r of S.rods) if (r.type === 'LAR' && !r.manual) {
      let z = 0; const nzf = S.nz; for (const f of r.def.zone) for (let zz = 0; zz < NZ; zz++) z += nzf[zz * NN + f]; z /= r.def.zone.length * NZ;
      const q = z / Pn;
      if (r.zref === undefined) { r.zref = q; r.base = r.target; }
      const e = (q - r.zref) / r.zref;
      /* пропорциональное регулирование вокруг рабочего положения (без накопления — иначе ЛАР «закручиваются» в упор) */
      r.target = clamp(r.base + LARK * e / RW, 0, 1);
    }
  }
}

function rodsMove(S, dt) {
  const rate = S.az5 ? AZRATE : RATE, infl = S.rodInflz;
  for (const r of S.rods) {
    const tg = (S.az5 && r.type !== 'USP') ? 1 : r.target; /* УСП (трос сверху, вес тянет вниз = вывод) по АЗ-5 не вводятся, остаются где были */
    const d = tg - r.pos, m = rate * dt, old = r.pos;
    r.pos += Math.abs(d) <= m ? d : Math.sign(d) * m;
    r.mv = (r.mv || 0) + ((r.pos - old) / dt - (r.mv || 0)) * 0.01;
    if (r.pos !== old || r.dirty) {
      r.dirty = false; rodLayers(r, ROD_BUF);
      const wz = r.wz, ie = r.def.infl;
      for (let z = 0; z < NZ; z++) {
        const dw = ROD_BUF[z] - wz[z]; if (dw === 0) continue;
        wz[z] = ROD_BUF[z]; const base = z * NN;
        for (let q = 0; q < ie.length; q++) infl[base + ie[q][0]] += dw * ie[q][1];
      }
    }
  }
}

function step(S, dt) {
  S.t += dt;
  control(S, dt);
  rodsMove(S, dt);

  /* насосы и расход */
  const tg8 = S.tg[1];
  let Fp = 0;
  for (const p of S.pumps) {
    let tgt = 0;
    if (p.on) {
      if (p.src === 'grid') tgt = S.gridOK ? 1 : 0;
      else tgt = tg8.gen === 'house' ? Math.sqrt(Math.max(tg8.E, 0)) : 0;
    }
    const tau = tgt > p.s ? 8 : 18;
    p.s += (tgt - p.s) * dt / tau;
    Fp += p.s / 6;
  }
  const eccsPow = S.gridOK || S.blackoutT > 25;
  const Fecc = S.eccs.on && eccsPow && S.eccs.tank > 0 ? 0.18 : 0;
  if (Fecc > 0) S.eccs.tank = Math.max(0, S.eccs.tank - dt * 0.12);
  const cavSub = clamp(S.sub / 12, 0, 1);
  const cav = 1 - 0.25 * (1 - cavSub) * clamp((Fp - 1.1) / 0.2, 0, 1);
  S.cav = cav;
  S.F = Fp * cav * (S.L < 8 ? S.L / 8 : 1) + 0.03 + Fecc;
  const Ms = S.sProd;
  let subT = FR * (Ms / Math.max(S.F, 0.03)) * (tsat(S.P) - TFEED) * 1.0 + Fecc * 60;
  subT = clamp(subT, 0, 80);
  S.sub += (subT - S.sub) * dt / 12;

  /* зона */
  const nz = S.nz, n2z = S.n2z, cz = S.cz, Tfz = S.Tfz, xz = S.xz, vdz = S.vdz, xez = S.xez, ioz = S.ioz, dAz = S.dAz, dBz = S.dBz,
        burnz = S.burnz, enr = S.enr, dead = S.dead, rodInfl = S.rodInflz, rhoSz = S.rhoSz;
  const P = S.P, Ts = tsat(P), hfg = Math.max(900, 1900 - 58 * P), rr = 0.00705 * P;
  const Fc = Math.max(S.F, 0.02), sub = S.sub;
  const gr = AG * (S.Tg - 300);
  const aV = AVC * S.avf, GCZ = GCZ0 * GZK;
  /* медленные процессы (теплофизика, пар, ксенон, выгорание) считаем с шагом SLOWT: их постоянные времени >= 2 с,
     нейтронную кинетику — на каждом шаге DT. Теплоноситель греется снизу вверх: пар (и его положительный эффект) нарастает по высоте. */
  S.slowAcc += dt;
  let newDead = 0, newHot = 0;
  const a = S.agg;
  if (S.slowAcc >= (dt > 0.03 ? SLOWB : SLOWT)) {
    const ds = S.slowAcc; S.slowAcc = 0;
    let sX = 0, sV = 0, sTf = 0, mxTf = 0, sDec = 0;
    const Hc = S.Hc, xex = S.x; Hc.fill(0);
    for (let z = 0; z < NZ; z++) {
      const base = z * NN;
      for (let k = 0; k < NF; k++) {
        const i = FUEL[k]; if (dead[i]) continue;
        const idx = base + i, ni = nz[idx], tf = Tfz[idx];
        const da = dAz[idx] + (0.02 * ni - dAz[idx]) * ds / 60, db = dBz[idx] + (0.045 * ni - dBz[idx]) * ds / 3600;
        dAz[idx] = da; dBz[idx] = db;
        const Pi = ni + da + db;
        const dry = clamp((xz[idx] - 0.5) / 0.3, 0, 1);
        const fdh = Math.max(0.05, 1 - 0.95 * dry) * Math.min(1, Math.max(0.15, Fc / 0.25));
        const tft = Ts + TFK * Pi / fdh;
        const tfn = tf + (tft - tf) * ds / 7;
        Tfz[idx] = tfn;
        const q = Math.max(tfn - Ts, 0) * fdh / TFK;
        const dH = HN * q / (Fc * NZ);
        const xt = clamp((Hc[i] + 0.5 * dH - CP * sub) / hfg, 0, 0.97);
        Hc[i] += dH;
        const xx = xz[idx] + (xt - xz[idx]) * ds / 2.2;
        xz[idx] = xx;
        const xm = 0.5 * xx, v = xm / (xm + SLIP * (1 - xm) * rr);
        vdz[idx] = v;
        ioz[idx] += LI * (ni - ioz[idx]) * ds;
        let xv = xez[idx] + (((0.003 * ni + 0.061 * ioz[idx]) / 0.064) * (LX + BX) - (LX + BX * ni) * xez[idx]) * ds;
        if (xv < 0) xv = 0; xez[idx] = xv;
        burnz[idx] += ni * ds / 86400;
        rhoSz[idx] = KF * (enr[i] * 0.5 * (1 - 0.30 * burnz[idx] / 1500) - 0.8) + PROF[i] + S.bias + aV * v + AD * (tfn - 300) - AX * xv + gr;
        sV += v; sTf += tfn; sDec += da + db;
        if (tfn > mxTf) mxTf = tfn;
        if (tfn > 2800 && !dead[i]) { dead[i] = 1; newDead++; newHot++; }
      }
    }
    for (let k = 0; k < NF; k++) {   /* качество пара на выходе из канала (по нему идёт выработка пара) */
      const i = FUEL[k]; if (dead[i]) continue;
      const xt = clamp((Hc[i] - CP * sub) / hfg, 0, 0.97);
      xex[i] += (xt - xex[i]) * ds / 2.2; sX += xex[i];
    }
    const NFZ = NF * NZ;
    a.Pdec = sDec / NFZ; a.voidAvg = sV / NFZ; a.tfAvg = sTf / NFZ; a.tfMax = mxTf; a.xm = sX / NF;
  }
  /* нейтроника: расщепление — (A) кинетика явно, (Б) диффузия неявно (Гаусс—Зейдель). Так шаг DT не зависит от связи между клетками */
  const kd = GC / LAMBDA * dt, kdz = GCZ / LAMBDA * dt, kden = 1 / (1 + 4 * kd + 2 * kdz), R = RHS;
  let sN = 0, sRN = 0, mxN = 0, sFis = 0;
  for (let z = 0; z < NZ; z++) {
    const base = z * NN;
    for (let k = 0; k < NF; k++) {
      const i = FUEL[k], idx = base + i, ni = nz[idx];
      sN += ni;
      if (dead[i]) { R[idx] = ni + RDEAD * ni / LAMBDA * dt; sRN += RDEAD * ni; continue; }
      if (ni > 4) {   /* импульс энерговыделения: топливо разрушается быстрее, чем прогревается теплоноситель (мгновенный разгон) */
        const e = (S.Ep[idx] += (ni - 4) * dt);
        if (e > 8 && !dead[i]) { dead[i] = 1; newDead++; }
      }
      const rho = rhoSz[idx] + rodInfl[idx];
      sRN += rho * ni;
      R[idx] = ni + (((rho - BETA) * ni + BETA * cz[idx]) / LAMBDA + SRC) * dt;
      cz[idx] += LAMD * (ni - cz[idx]) * dt;
      sFis += ni;
      if (ni > mxN) mxN = ni;
    }
    for (let k = 0; k < NONF.length; k++) {
      const i = NONF[k], idx = base + i, ni = nz[idx];
      const rho = KIND[i] === 2 ? RREF : RNF;
      R[idx] = ni + rho * ni / LAMBDA * dt;
      sN += ni; sRN += rho * ni;
    }
  }
  const corr = S.corrz, nA = ACTZ.length, idt = 1 / dt;
  for (let k = 0; k < nA; k++) { const idx = ACTZ[k]; n2z[idx] = R[idx] + corr[idx] * dt; }   /* тёплый старт: поправка диффузии с прошлого шага */
  const sweeps = dt > 1.5 * DT ? NSWEEP + 2 : NSWEEP;   /* на крупном шаге связь между ячейками сильнее: трёх проходов мало, подкритичный реактор раскачивается */
  for (let sw = 0; sw < sweeps; sw++) {
    for (let k = 0; k < nA; k++) {
      const idx = ACTZ[k], j = idx * 6;
      n2z[idx] += OMEGA * ((R[idx] + kd * (n2z[NBZ[j]] + n2z[NBZ[j + 1]] + n2z[NBZ[j + 2]] + n2z[NBZ[j + 3]]) + kdz * (n2z[NBZ[j + 4]] + n2z[NBZ[j + 5]])) * kden - n2z[idx]);
    }
  }
  for (let k = 0; k < nA; k++) { const idx = ACTZ[k]; corr[idx] = (n2z[idx] - R[idx]) * idt; if (n2z[idx] < 1e-14) n2z[idx] = 1e-14; }
  let sLap = 0;
  for (let k = 0; k < BNDZ.length; k++) sLap -= GC * BNDZ[k][1] * nz[BNDZ[k][0]];
  for (let k = 0; k < ENDZ.length; k++) sLap -= GCZ * nz[ENDZ[k]];
  n2z[NT] = 0;
  S.nz = n2z; S.n2z = nz;
  a.Pn = sFis / (NF * NZ);
  a.peak = mxN / Math.max(a.Pn, 1e-12);
  S.rhoEff = (sRN + sLap) / Math.max(sN, 1e-30);

  if (newDead) {
    S.deadCount += newDead; S.P += 0.35 * newDead / (SC * SC);
    log(S, 'РАЗРУШЕНИЕ ТВС: ' + (newHot === newDead ? 'топливо горячее 2800 °C' : newHot ? 'всплеск мощности и перегрев топлива' : 'всплеск мощности разорвал топливо') + ' (' + newDead + ' кан.)', 'crit');
    if (S.deadCount >= Math.round(6 * SC * SC)) S.over = 'explosion';
  }

  /* пар, давление, турбины */
  const sRaw = a.xm / XN * S.F + 0;
  const sTherm = sRaw * 1.0;
  S.sProd += (sTherm - S.sProd) * dt / 1.0;
  const press = P / 7.0;
  let fsum = 0, pesum = 0;
  let houseLoad = 0;
  for (const p of S.pumps) if (p.on && p.src === 'tg') houseLoad += 0.011 * p.s * p.s * p.s;
  for (let k = 0; k < 2; k++) {
    const t = S.tg[k];
    tgStep(S, t, dt, press, houseLoad);
    fsum += t.f; pesum += t.pe;
  }
  S.pe = pesum;
  // БРУ-К
  let bt = 0;
  if (S.cp <= 30 && !S.bru.blocked) bt = S.bru.auto ? clamp((P - 7.35) / 0.4, 0, 1) * 0.30 : S.bru.man * 0.30;
  S.bru.v += clamp(bt - S.bru.v, -0.03 * dt, 0.03 * dt);
  S.relief = clamp((P - 8.0) / 0.8, 0, 1) * 0.9;
  const cons = fsum + S.bru.v + S.relief + 0.0;
  S.P = clamp(P + (S.sProd - cons - 0.003) * 0.15 * dt, 0.1, 14);
  S.consum = cons;
  // конденсатор
  const Lc = fsum + S.bru.v, cwOn = S.gridOK ? S.cw : 0, cap = cwOn * 0.40;   /* циркуляционные насосы питаются от сети */
  if (Lc > cap) S.cp += (Lc - cap) * 8 * dt; else if (cwOn > 0) S.cp += (4 - S.cp) * dt / 12;   /* без охлаждающей воды вакуум сам не восстановится */
  S.cp = clamp(S.cp, 3.5, 100);
  // питательная вода
  const fcap = S.gridOK ? S.feed.n * 0.55 : 0;
  let dem;
  if (S.feed.auto) {
    S.feed.i = clamp(S.feed.i + (50 - S.L) * 0.0002 * dt, -0.3, 0.5);
    dem = S.sProd - Fecc + 0.015 * (50 - S.L) + S.feed.i;
  } else dem = S.feed.man;
  dem = clamp(dem, 0, fcap);
  S.feed.cur += clamp(dem - S.feed.cur, -0.05 * dt, 0.05 * dt);
  if (S.feed.cur > fcap) S.feed.cur = fcap;
  S.L = clamp(S.L + (S.feed.cur + Fecc - S.sProd) * 1.2 * dt, 0, 100);   /* вода САОР тоже приходит в барабаны */
  if (S.gridOK === false) S.blackoutT += dt; else S.blackoutT = 0;
  // графит
  const tgt = Ts + 380 * Math.min(1.2, a.Pn + a.Pdec);
  S.Tg += (Math.max(tgt, 100) - S.Tg) * dt / 900;

  if (P > 11.5 && !S.over) S.over = 'pressure';
  if (a.Pn > 30 && !S.over) S.over = 'explosion';
}

function tgStep(S, t, dt, press, houseLoad) {
  const w = Math.sqrt(Math.max(t.E, 0));
  let vt = 0, rate = 0.1;
  if (S.cp > 30 && (t.st === 'run' || t.st === 'online')) tripTG(S, t, 'потеря вакуума в конденсаторе');
  if (t.st === 'online' && t.gen === 'grid' && !S.gridOK) { tripTG(S, t, 'потеря внешней сети'); }
  if (t.st === 'run') {
    t.wsp = Math.min(1, t.wsp + 0.012 * dt);
    vt = clamp(0.03 + 8 * (t.wsp - w), 0, 0.6);
    if (t.wsp >= 1 && Math.abs(w - 1) < 0.004 && S.gridOK) {
      t.syncT += dt;
      if (t.syncT > 3) { t.st = 'online'; t.gen = 'grid'; t.E = 1; t.mode = 'load'; t.sp = 30; t.ip = t.v;
        log(S, t.name + ' синхронизирован, включён в сеть', 'ok'); }
    } else t.syncT = 0;
  } else if (t.st === 'online') {
    if (t.gen === 'grid') {
      if (t.mode === 'load') {
        vt = t.sp / (1000 * 0.5 * press) * 0.0 + t.ip;
        t.ip = clamp(t.ip + (t.sp - t.pe) * 0.00006 * dt, 0, 1);
        vt = t.ip;
      } else {
        t.ip = clamp(t.ip + (S.P - S.psp) * 0.08 * dt, 0.02, 1);
        vt = clamp(t.ip + 0.5 * (S.P - S.psp), 0.02, 1);
      }
    } else if (t.gen === 'house') { vt = 0; rate = 2; }   /* стопорные клапаны закрываются быстро, иначе ротор без нагрузки разгоняется */
  } else if (t.st === 'tripped') { vt = 0; rate = 2; }
  else vt = 0;
  if (t.st === 'stopped') t.v = 0;
  t.v += clamp(vt - t.v, -rate * dt, rate * dt);
  t.v = clamp(t.v, 0, 1);
  t.f = t.v * press * 0.55;
  const Pm = t.f * 2;                       // о.е. от 500 МВт
  let Pe = 0;
  if (t.gen === 'grid' && t.st !== 'stopped') {
    t.E = 1; Pe = Pm; t.pe = Pe * 500;
    if (t.pe > 560) t.pe = 560;
  } else {
    if (t.gen === 'house') { Pe = houseLoad; t.pe = Pe * 500; } else t.pe = 0;
    t.E = Math.max(0, t.E + (Pm - Pe - 0.012 * t.E) / 4 * dt);
    if (t.E < 0.0004 && (t.st === 'tripped' || t.gen === 'house')) { t.st = 'stopped'; t.gen = 'open'; t.pe = 0; }
    if (Math.sqrt(t.E) > 1.1 && t.st !== 'tripped') tripTG(S, t, 'разгон (автомат безопасности)');
  }
  t.w = Math.sqrt(Math.max(t.E, 0));
  if (t.st === 'tripped' && t.gen === 'grid') { t.gen = 'open'; t.E = 1; t.pe = 0; }
}

function tripTG(S, t, cause) {
  if (t.st === 'stopped' || t.st === 'tripped') return;
  t.st = 'tripped'; t.cause = cause; t.gen = 'open';   /* генератор отключается и от сети, и от насосов */
  log(S, t.name + ' ОТКЛЮЧЁН: ' + cause, 'warn');
}

/* ---------- защиты ---------- */
function scram(S, reason) {
  if (S.az5) return;
  S.az5 = true; S.az5Reason = reason; S.az5T = S.t;
  S.ar.on = false; S.lar.on = false;
  log(S, 'АЗ-5: ' + reason, 'crit');
}

function protect(S) {
  const a = S.agg, Pn = a.Pn, pr = S.prot;
  const chk = (key, cond, why) => {
    const p = pr[key]; p.lamp = cond;
    if (cond && !p.blocked && !S.az5) scram(S, why);
  };
  chk('period', isFinite(S.period) && S.period > 0 && S.period < 10 && Pn > 1e-5, 'период разгона < 10 с');
  chk('power', Pn > 1.18, 'мощность реактора > 118%');
  chk('pressure', S.P > 8.4, 'давление в барабанах-сепараторах > 8,4 МПа');
  chk('level', S.L < 25 || S.L > 82, 'аварийный уровень в барабанах-сепараторах');
  chk('flow', S.F < 0.35 && Pn > 0.05, 'снижение расхода теплоносителя через реактор');
  const anyOn = S.tg.some(t => t.st === 'run' || (t.st === 'online' && t.gen !== 'house'));   /* на выбеге пар закрыт: турбина его не берёт */
  chk('tg', !anyOn && Pn > 0.20, 'остановка обоих турбогенераторов');
  chk('temp', a.tfMax > 1900, 'перегрев топлива');
  if (S.over) return;
}

function period(S) {
  S.ph.push([S.t, Math.log(Math.max(S.agg.Pn, 1e-14))]);
  while (S.ph.length > 1 && S.t - S.ph[0][0] > 4) S.ph.shift();
  if (S.ph.length > 3) {
    const f = S.ph[0], l = S.ph[S.ph.length - 1];
    const dl = (l[1] - f[1]) / (l[0] - f[0]);
    S.period = Math.abs(dl) < 1e-4 ? Infinity : 1 / dl;
  }
}

/* Перемотка: медленные процессы (йод, ксенон, выгорание, подогрев) продвигаются на ds секунд без расчёта нейтроники.
   Нейтронное поле и АР при этом успевают подстроиться в коротких окнах точного расчёта (см. advance). */
function skipSlow(S, ds) {
  const nz = S.nz, ioz = S.ioz, xez = S.xez, dAz = S.dAz, dBz = S.dBz, buz = S.burnz, dead = S.dead;
  const ea = 1 - Math.exp(-ds / 60), eb = 1 - Math.exp(-ds / 3600), ei = 1 - Math.exp(-LI * ds);
  for (let z = 0; z < NZ; z++) {
    const base = z * NN;
    for (let k = 0; k < NF; k++) {
      const i = FUEL[k]; if (dead[i]) continue;
      const idx = base + i, ni = nz[idx];
      dAz[idx] += (0.02 * ni - dAz[idx]) * ea; dBz[idx] += (0.045 * ni - dBz[idx]) * eb;
      ioz[idx] += (ni - ioz[idx]) * ei;
      let xv = xez[idx] + (((0.003 * ni + 0.061 * ioz[idx]) / 0.064) * (LX + BX) - (LX + BX * ni) * xez[idx]) * ds;
      xez[idx] = xv < 0 ? 0 : xv;
      buz[idx] += ni * ds / 86400;
    }
  }
  S.Tg += (Math.max(tsat(S.P) + 380 * Math.min(1.2, S.agg.Pn + S.agg.Pdec), 100) - S.Tg) * (1 - Math.exp(-ds / 900));
  for (const t of S.tg) if (t.st === 'tripped') t.E *= Math.exp(-0.003 * ds);
  if (!S.gridOK) S.blackoutT += ds;
  S.t += ds;
}
const FFWIN = 0.6;   /* окно точного расчёта при перемотке, с */

/* Перематывать можно только спокойную станцию. Пока что-то быстро движется (стержни, насосы, разворот турбины, уставка АР, мощность,
   давление, уровень), считаем точно: иначе эти процессы на ×1000 шли бы в десятки раз медленнее ксенона.
   Медленный дрейф уровня, давления и угасание остановленного реактора продолжаем на время скачка с измеренной скоростью,
   а сам скачок делаем коротким, чтобы обратные связи успевали сработать. */
function ffMark(S) { return { t: S.t, n: Math.log(Math.max(S.agg.Pn, 1e-14)), P: S.P, L: S.L, F: S.F, pe: S.pe, cp: S.cp, sub: S.sub, T: S.agg.tfAvg }; }
/* на сколько секунд можно прыгнуть (0 — нельзя, считаем точно) */
function ffHop(S, m) {
  const dt = S.t - m.t, a = S.agg, rate = (Math.log(Math.max(a.Pn, 1e-14)) - m.n) / dt, rP = (S.P - m.P) / dt, rL = (S.L - m.L) / dt;
  const held = S.ar.on && !S.ar.sat && S.rods.some(r => r.type === 'AR' && !r.manual);   /* мощность держит регулятор */
  const dying = rate < 0 && a.Pn < 0.005;
  if (!dying && Math.abs(rate) > (held ? 0.003 : a.Pn > 1e-4 ? 3e-5 : 0.001)) return 0;
  if (Math.abs(rP) > 0.005 || Math.abs(rL) > 0.1 || Math.abs(S.F - m.F) > 0.002 * dt || Math.abs(S.pe - m.pe) > 0.5 * dt || Math.abs(a.tfAvg - m.T) > 1.5 * dt || Math.abs(S.cp - m.cp) > 0.005 * dt || Math.abs(S.sub - m.sub) > 0.1 * dt) return 0;
  if (held && Math.abs(S.ar.sp - S.ar.cur) > 1e-4) return 0;
  if (S.eccs.on && S.eccs.tank > 0) return 0;
  for (const t of S.tg) if (t.st === 'run' || t.gen === 'house') return 0;
  for (const r of S.rods) if ((r.type !== 'AR' && r.type !== 'LAR' || r.manual || S.az5) && Math.abs(r.pos - (S.az5 && r.type !== 'USP' ? 1 : r.target)) > 1e-3) return 0;
  let h = Infinity;
  if (Math.abs(rP) > 1e-5) h = Math.min(h, S.P > 7.3 ? 5 : 15, 0.05 / Math.abs(rP));
  if (Math.abs(rL) > 1e-4) h = Math.min(h, 15, 1 / Math.abs(rL));
  if (dying) h = Math.min(h, 0.3 / -rate);
  S.ff = { rate: dying ? rate : 0, rP, rL };
  S.period = Math.abs(rate) < 1e-4 ? Infinity : 1 / rate; S.ph.length = 0;   /* окно измерения периода после скачка начинаем заново */
  return h;
}
function ffJump(S, ds) {
  const f = S.ff;
  skipSlow(S, ds);
  S.P = clamp(S.P + f.rP * ds, 0.1, 14); S.L = clamp(S.L + f.rL * ds, 0, 100);
  if (f.rate) { const k = Math.exp(f.rate * ds); for (let q = 0; q < NT; q++) { S.nz[q] *= k; S.cz[q] *= k; S.corrz[q] *= k; } }
  S.elapsed += ds;
}

function advance(S, simDt, budgetMs, big) {
  if (S.over) return 0;
  const now = () => typeof performance !== 'undefined' ? performance.now() : 0, t0 = now();
  let done = 0;
  while (big && simDt - done > 2 * FFWIN) {
    const m = ffMark(S), d = advanceExact(S, FFWIN, budgetMs, true); done += d;
    if (S.over || d < FFWIN - 1e-9) return done;
    const h = Math.min(ffHop(S, m), simDt - done);
    if (h > 0) { ffJump(S, h); done += h; if (simDt - done < 1e-9) { syncMaps(S); return simDt; } }
    if (budgetMs && now() - t0 > budgetMs) { syncMaps(S); return done; }
  }
  return done + advanceExact(S, simDt - done, budgetMs, big);
}

function advanceExact(S, simDt, budgetMs, big) {
  if (S.over) return 0;
  const t0 = typeof performance !== 'undefined' ? performance.now() : 0;
  let done = 0, guard = 0;
  while (done < simDt - 1e-9) {
    const h = big ? DT * BIGF : DT;
    step(S, h); done += h;
    S.prAcc += h;
    if (S.prAcc >= 0.2) { S.prAcc = 0; period(S); }
    S.phAcc += h;
    if (S.phAcc >= 0.05) { S.phAcc = 0; protect(S); }
    if (S.over) break;
    if ((++guard & 31) === 0 && budgetMs && typeof performance !== 'undefined' && performance.now() - t0 > budgetMs) break;
  }
  S.elapsed += done;
  syncMaps(S);
  return done;
}

/* ---------- сценарии ---------- */
function shapeInit(S, level, opts) {
  opts = opts || {};
  let sum = 0; const sh = {}, sa = [];
  for (let z = 0; z < NZ; z++) sa[z] = 0.15 + Math.sin(Math.PI * (z + 0.5) / NZ);
  for (const i of FUEL) { sh[i] = Math.max(0.2, Math.cos(XY[i][2] / 26.5 * Math.PI / 2)); for (let z = 0; z < NZ; z++) sum += sh[i] * sa[z]; }
  const norm = sum / (NF * NZ);
  const Ts = tsat(S.P);
  for (let z = 0; z < NZ; z++) for (const i of FUEL) {
    const idx = z * NN + i, v = level * sh[i] * sa[z] / norm;
    S.nz[idx] = v; S.cz[idx] = v; S.ioz[idx] = v;
    S.dAz[idx] = (opts.dA !== undefined ? opts.dA : 0.02) * v; S.dBz[idx] = (opts.dB !== undefined ? opts.dB : 0.045) * v;
    S.Tfz[idx] = Ts + TFK * (v + S.dAz[idx] + S.dBz[idx]) * 0.9;
    const xeq = ((0.003 * v + 0.061 * v) / 0.064) * (LX + BX) / (LX + BX * v);
    S.xez[idx] = opts.xeMul !== undefined ? xeq * opts.xeMul : xeq;
    if (opts.xeAbs !== undefined) S.xez[idx] = opts.xeAbs;
    S.xz[idx] = 0; S.vdz[idx] = 0;
  }
  S.agg.Pn = level;
}

/* Очерёдность подъёма РР при пуске: симметричные группы, от края зоны к центру (центр дольше остаётся прикрытым, поле ровнее).
   Порядок выбран расчётом: пуск доходит до 100% без перегрева каналов, реактивность растёт плавно. */
const RR_ORDER = (() => {
  const G = new Map();   /* группа = стержни, симметричные относительно центра */
  RODDEFS.forEach((d, k) => { if (d.type !== 'RR') return; const x = Math.abs(d.dx), y = Math.abs(d.dy), key = Math.min(x, y) + ':' + Math.max(x, y); if (!G.has(key)) G.set(key, []); G.get(key).push(k); });
  const g = [...G.values()], R = a => Math.hypot(RODDEFS[a[0]].dx, RODDEFS[a[0]].dy);
  return g.sort((a,b)=>R(b)-R(a));
})();

/* Уставка группы РР (v — средняя глубина 0…1). В сценарии пуска стержни идут по очереди (так реактивность растёт плавно),
   в остальных — все вместе. */
function setRR(S, v) {
  if (S.name !== 'startup') { for (const r of S.rods) if (r.type === 'RR') r.target = v; return; }
  let out = (1 - v) * RR_ORDER.reduce((n, g) => n + g.length, 0);
  for (const g of RR_ORDER) { const t = 1 - clamp(out / g.length, 0, 1); for (const k of g) S.rods[k].target = t; out -= g.length; }
}

function setRods(S, o) {
  S.rods.forEach(r => {
    const p = o[r.type]; r.pos = p; r.target = p;
  });
  S.ar.pos = o.AR;
  S.rods.forEach(r => { r.dirty = true; });
}

function settle(S, sec) {
  const q = S.quiet; S.quiet = true;
  const hs = 0.03; let t = 0, kk = 0; while (t < sec) { step(S, hs); S.cp = Math.min(S.cp, 6); t += hs; if (++kk % 6 === 0) period(S); }
  S.quiet = q; S.t = 0; S.ph.length = 0; S.az5 = false;
  S.prAcc = 0; S.phAcc = 0;
}

function trimXenon(S, level, iters) {
  const q = S.quiet; S.quiet = true;
  for (let it = 0; it < iters; it++) {
    for (let k = 0; k < 12; k++) step(S, 0.02);
    const dx = S.rhoEff / AX * 0.8;
    for (let k = 0; k < FUELZ.length; k++) { const i = FUELZ[k]; S.xez[i] = Math.max(0.05, S.xez[i] + dx); }
    let m = 0; for (let k = 0; k < FUELZ.length; k++) m += S.nz[FUELZ[k]]; m /= FUELZ.length;
    const f = level / m;
    for (let k = 0; k < FUELZ.length; k++) { const i = FUELZ[k]; S.nz[i] *= f; S.cz[i] *= f; }
  }
  S.quiet = q;
}

/* подбор запаса реактивности топливной загрузки (S.bias): реактор критичен на заданной мощности при текущих стержнях */
function trimBias(S, level, iters, hold) {
  const q = S.quiet; S.quiet = true;
  for (let it = 0; it < iters; it++) {
    step(S, 0.03); step(S, 0.03);
    if (!hold) S.bias -= S.rhoEff * TRIMG;
    let m = 0; for (let k = 0; k < FUELZ.length; k++) m += S.nz[FUELZ[k]]; m /= FUELZ.length;
    const f = level / m;
    for (let k = 0; k < FUELZ.length; k++) { const i = FUELZ[k]; S.nz[i] *= f; S.cz[i] *= f; }
  }
  S.quiet = q;
}

/* равновесие I-135/Xe-135 в каждой ячейке для текущего (установившегося) поля потока */
function setXenonEq(S) {
  for (let q = 0; q < FUELZ.length; q++) {
    const i = FUELZ[q], v = Math.max(S.nz[i], 1e-9);
    S.ioz[i] = v;
    S.xez[i] = ((0.003 * v + 0.061 * v) / 0.064) * (LX + BX) / (LX + BX * v);
  }
}
function equilibrateXenon(S, iters, sec) {
  for (let k = 0; k < iters; k++) { setXenonEq(S); settle(S, sec); }
}

/* карты по каналам для отображения: среднее по высоте (мощность, пар, ксенон, выгорание) и максимум (температура) */
function syncMaps(S) {
  const nz = S.nz, n = S.n, Tf = S.Tf, vd = S.vd, xe = S.xe, bu = S.burn, Tfz = S.Tfz, vdz = S.vdz, xez = S.xez, buz = S.burnz;
  for (let k = 0; k < NF; k++) {
    const i = FUEL[k]; let sn = 0, mt = 0, sv = 0, sx = 0, sb = 0;
    for (let z = 0; z < NZ; z++) { const idx = z * NN + i; sn += nz[idx]; if (Tfz[idx] > mt) mt = Tfz[idx]; sv += vdz[idx]; sx += xez[idx]; sb += buz[idx]; }
    n[i] = sn / NZ; Tf[i] = mt; vd[i] = sv / NZ; xe[i] = sx / NZ; bu[i] = sb / NZ;
  }
  for (let k = 0; k < NONF.length; k++) { const i = NONF[k]; let sn = 0; for (let z = 0; z < NZ; z++) sn += nz[z * NN + i]; n[i] = sn / NZ; }
}

/* профиль по высоте в канале: массивы [слой] (низ → верх) для отображения */
function column(S, i) {
  const o = { n: [], vd: [], Tf: [], xe: [] };
  for (let z = 0; z < NZ; z++) { const idx = z * NN + i; o.n.push(S.nz[idx]); o.vd.push(S.vdz[idx]); o.Tf.push(S.Tfz[idx]); o.xe.push(S.xez[idx]); }
  return o;
}

/* перегрузка: свежая ТВС в канале */
function refuel(S, i, enr) {
  S.enr[i] = enr; S.dead[i] = 0;
  for (let z = 0; z < NZ; z++) { const idx = z * NN + i; S.burnz[idx] = 0; S.xez[idx] = 0; S.ioz[idx] = 0; S.Ep[idx] = 0; }
  syncMaps(S);
}

function create(name) {
  const S = blank();
  const rnd = mulberry32(1986);
  for (const i of FUEL) {
    S.enr[i] = 2.0 + (rnd() < 0.15 ? 0.4 : 0);
    const b0 = 500 + 500 * Math.min(1, XY[i][2] / 23) * 0.6 + rnd() * 350;
    for (let z = 0; z < NZ; z++) S.burnz[z * NN + i] = b0 * (0.55 + 0.45 * Math.sin(Math.PI * (z + 0.5) / NZ)) / 0.84;
  }
  S.nz[NT] = 0; S.n2z[NT] = 0;
  S.name = name;
  S.agg.Pn = 1e-6;
  const hot = () => { S.P = 6.9; S.psp = 6.9; S.sub = 19; S.L = 50; S.cp = 4; };
  const lvl = {
    power: 1.0, half: 0.5, startup: 1e-7, chernobyl: 0.0625
  }[name] || 1.0;
  if (name === 'startup') {
    hot(); S.P = 6.6; S.psp = 6.9;
    shapeInit(S, 1e-6, { dA: 0, dB: 0, xeAbs: 0 });
    for (let q = 0; q < FUELZ.length; q++) { const i = FUELZ[q]; S.ioz[i] = 0; S.xez[i] = 0; S.Tfz[i] = tsat(S.P) - 5; }
    S.Tg = tsat(S.P);
    setRods(S, { RR: 1, AR: 0.45, LAR: 0.4, USP: 0.4 });
    S.ar.pos = 0.45;
    for (let k = 0; k < 6; k++) S.pumps[k].on = true;
    S.pumps.forEach(p => p.s = p.on ? 1 : 0);
    S.F = 1; S.sProd = 0.0; S.feed.cur = 0.0;
    S.avf = 1;
    log(S, 'Реактор в горячем состоянии, все стержни введены, ксенон отсутствует.', 'info');
    settle(S, 20);
    for (let q = 0; q < FUELZ.length; q++) { const i = FUELZ[q]; S.nz[i] = S.cz[i] = 1e-6; }
    S.Tg = tsat(S.P);
    syncMaps(S);
    return S;
  }
  if (name === 'chernobyl') {
    hot(); S.P = 6.9;
    for (const p of S.pumps) { p.on = true; p.s = 1; }
    shapeInit(S, 0.0625, { dA: 0.4, dB: 0.8, xeMul: CHX });
    for (let q = 0; q < FUELZ.length; q++) { S.ioz[FUELZ[q]] = 0.5 * 0.0625; }
    setRods(S, { RR: 0.04, AR: 0.15, LAR: 0.15, USP: 0.15 });
    S.tg[1] = Object.assign(S.tg[1], { st: 'online', gen: 'grid', E: 1, mode: 'load', sp: 55, v: 0.1, ip: 0.1 });
    S.tg[0].st = 'stopped';
    S.Tg = tsat(S.P) + 30; S.avf = AVF_CH;
    S.sProd = 0.065; S.feed.cur = 0.065;
    S.ar.on = true; S.ar.sp = S.ar.cur = 0.0625; S.lar.on = false;
    settle(S, 120);
    S.ar.on = false; S.dead.fill(0); S.deadCount = 0; S.over = null;
    trimXenon(S, 0.0625, 8);   /* убрать остаточную неравновесность: реактор в момент отпускания АР критичен */
    S.period = Infinity; S.ph.length = 0; S.t = 0; S.elapsed = 0;
    log(S, 'Сценарий: ночь 26.04.1986. Мощность ~200 МВт(т), глубокий ксенон, мал ОЗР. Программа испытаний — выбег ТГ-8.', 'info');
    syncMaps(S);
    return S;
  }
  // 100% или 50%
  hot();
  const lv = name === 'half' ? 0.5 : 1.0;
  shapeInit(S, lv);
  for (let k = 0; k < (lv === 1 ? 6 : 4); k++) S.pumps[k].on = true;
  if (lv < 1) S.pumps[4].on = S.pumps[5].on = false;
  S.pumps.forEach(p => p.s = p.on ? 1 : 0);
  setRods(S, { RR: lv < 1 ? HALF_RR : RR_FULL, AR: 0.50, LAR: 0.30, USP: lv < 1 ? HALF_USP : 0.35 });
  S.ar.on = true; S.ar.sp = lv; S.ar.cur = lv; S.lar.on = false;   /* ЛАР включим после установления поля */
  S.sProd = lv; S.feed.cur = lv;
  S.Tg = tsat(S.P) + 380 * lv;
  S.tg.forEach(t => { t.st = 'online'; t.gen = 'grid'; t.E = 1; t.mode = 'pressure'; t.v = Math.min(1, lv); t.ip = Math.min(1, lv); t.sp = 500 * lv; });
  if (CALIB) {
    S.ar.on = false; trimBias(S, lv, 500);
    for (let k = 0; k < 4; k++) { setXenonEq(S); trimBias(S, lv, 300); }
    S.ar.on = true;
  } else {
    S.ar.on = false; trimBias(S, lv, 300, true); S.ar.on = true;   /* форма поля подстраивается под стержни при заданной мощности (без разгона) */
    settle(S, 80);
    equilibrateXenon(S, 3, 40);
  }
  for (const r of S.rods) r.zref = undefined;   /* эталон ЛАР снимаем уже с установившегося поля */
  S.lar.on = true;
  log(S, lv === 1 ? 'Энергоблок на номинальной мощности, АР и ЛАР в автоматике.' : 'Энергоблок на 50% мощности.', 'info');
  syncMaps(S);
  return S;
}

/* ---------- производные величины ---------- */
function derive(S) {
  const a = S.agg;
  let num = 0, den = 0;
  for (const r of S.rods) { const s = (1 - Math.cos(Math.PI * r.pos)) / 2; num += r.def.W * s; den += r.def.W; }
  S.orm = 211 * num / den;
  return {
    pn: a.Pn * PNOM, pth: (a.Pn + a.Pdec) * PNOM, rho: S.rhoEff, orm: S.orm,
    pe: S.pe, vm: a.voidAvg, tfAvg: a.tfAvg, tfMax: a.tfMax
  };
}

const API = {
  NG, CC, SC, NN, NZ, KIND, FUEL, XY, RODDEFS, TYPE_NAME, BETA, PNOM, DT,
  create, advance, derive, setRR, scram, tripTG, tsat, log, step, settle, trimXenon,
  setScramK: v => { SCRAMK = v; }, setHalfUsp: v => { HALF_USP = v; }, setRRFull: v => { RR_FULL = v; }, setRW: v => { RW = v; }, setDispW0: v => { DISPW = v; }, setSlowB: v => { SLOWB = v; }, setBigF: v => { BIGF = v; }, setTrimG: v => { TRIMG = v; }, setAvfCh: v => { AVF_CH = v; }, setOmega: v => { OMEGA = v; }, setCalib: v => { CALIB = v; }, trimBias, getRW: () => RW, setDispW: v => { DISPW = v; }, setGzk: v => { GZK = v; }, syncMaps, column, refuel,
  setLarK: v => { LARK = v; }, setHalfRR: v => { HALF_RR = v; }, setSweeps: v => { NSWEEP = v; }, setBias: v => { BIAS = v; }, setChx: v => { CHX = v; }, setProf: k => { PROFK = k; for (const i of FUEL) PROF[i] = k * Math.pow(XY[i][2] / 24, 2); }, getBias: () => BIAS,
  cmd: {
    startTG(S, i) { const t = S.tg[i]; if (t.st === 'stopped') { t.st = 'run'; t.wsp = Math.sqrt(Math.max(t.E, 0)); t.syncT = 0; t.gen = 'open'; t.cause = '';
      log(S, t.name + ': пуск, разворот ротора', 'info'); } },
    stopTG(S, i) { const t = S.tg[i]; if (t.st === 'online' || t.st === 'run') { t.st = 'tripped'; t.cause = 'оператор'; t.gen = 'open'; log(S, t.name + ' остановлен оператором', 'info'); } },
    resetTG(S, i) { const t = S.tg[i]; if (t.st === 'tripped') { t.st = 'stopped'; } },
    houseTG(S, i) { const t = S.tg[i]; if (t.st === 'online' && t.gen === 'grid') { t.gen = 'house'; t.E = 1; t.mode = 'load';
      log(S, t.name + ': отключён от сети, питание ГЦН от выбега генератора (клапаны закрываются)', 'warn'); }
      else if (t.st === 'tripped' || t.st === 'stopped') { /* ничего */ } },
    closeTGValves(S, i) { const t = S.tg[i]; if (t.gen === 'house') t.v = 0; }
  }
};
if (typeof module !== 'undefined' && module.exports) module.exports = API; else root.Sim = API;
})(typeof window !== 'undefined' ? window : globalThis);
