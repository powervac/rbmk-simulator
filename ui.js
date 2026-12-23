(() => {
'use strict';
const $ = id => document.getElementById(id);
const NG = Sim.NG, CS = 12, CC = Sim.CC, SCU = Sim.SC;   // 1 клетка = 1 канал
const TYPE_COL = { RR: '#4aa3ff', AR: '#3ddc84', LAR: '#c58cff', USP: '#ffb347' };
const TYPE_NAME = Sim.TYPE_NAME;
let S, warp = 1, paused = false, effWarp = 1, layer = 'power', selCell = -1, hoverCell = -1;
let selMode = false, box = null;   /* режим «Выделить»: рамка на карте */
const typeOn = { RR: true, AR: true, LAR: true, USP: true };   /* какие типы из обведённых брать */
const picked = new Set();
let lastTs = 0, carry = 0;
let frameN = 0, pitPrev = null, logLen = -1, lastUi = 0, lastChart = 0, azCoverT = 0;
const hist = [];
const MAXH = 300;

const ramp = [[0, [11, 29, 81]], [0.25, [31, 111, 181]], [0.5, [47, 179, 109]], [0.75, [242, 209, 58]], [1, [215, 38, 30]]];
function rampRGB(v) {
  v = Math.max(0, Math.min(1, v));
  for (let i = 1; i < ramp.length; i++) if (v <= ramp[i][0]) {
    const a = ramp[i - 1], b = ramp[i], t = (v - a[0]) / (b[0] - a[0]);
    return [a[1][0] + (b[1][0] - a[1][0]) * t, a[1][1] + (b[1][1] - a[1][1]) * t, a[1][2] + (b[1][2] - a[1][2]) * t];
  }
  return ramp[4][1];
}
const esc = s => String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
const rgb = c => `rgb(${c[0] | 0},${c[1] | 0},${c[2] | 0})`;

/* ---------- слои карты ---------- */
const LAYERS = {
  power: { f: (i, m) => S.n[i] / (m.mean * 2), lo: '0', hi: '2× среднего', val: (i, m) => (S.n[i] / m.mean * 100).toFixed(0) + '% от среднего' },
  temp: { f: i => (S.Tf[i] - 250) / 950, lo: '250 °C', hi: '1200 °C', val: i => S.Tf[i].toFixed(0) + ' °C' },
  void: { f: i => S.vd[i] / 0.8, lo: '0%', hi: '80%', val: i => (S.vd[i] * 100).toFixed(0) + '% пара' },
  xenon: { f: i => S.xe[i] / 4, lo: '0', hi: '4 (отн.)', val: i => 'Xe ' + S.xe[i].toFixed(2) + ' (экв. 1,0 на 100%)' },
  burn: { f: i => S.burn[i] / 1500, lo: '0', hi: '1500 сут', val: i => S.burn[i].toFixed(0) + ' эфф. сут' }
};

function drawLegend() {
  const c = $('lg'), g = c.getContext('2d');
  for (let x = 0; x < c.width; x++) { g.fillStyle = rgb(rampRGB(x / (c.width - 1))); g.fillRect(x, 0, 1, 10); }
  $('lgl').textContent = LAYERS[layer].lo + ' → ' + LAYERS[layer].hi;
}

const mapC = $('map'), mg = mapC.getContext('2d');
let viewMode = 'map';
function sizeMap() {
  const r = window.devicePixelRatio || 1, vp = $('mapwrap');
  document.documentElement.style.setProperty('--hh', ($('hdr').offsetHeight + $('stats').offsetHeight) + 'px');
  vp.style.minHeight = '';
  const w = vp.clientWidth; let h = vp.clientHeight, sz = Math.max(100, Math.min(w, h)), dx = 0, dy = 0;
  const gb = $('grpbox'); gb.classList.remove('wide');
  /* угол для панели держим свободным всегда, чтобы карта не прыгала при нажатии «Выделить» */
  const gx = w - 8 - 190, gy = 8 + 186, mx = (w - sz) / 2, my = (h - sz) / 2;
  const fits = () => { const ex = gx - (w / 2 + dx), ey = h / 2 + dy - gy; return Math.hypot(Math.max(0, ex), Math.max(0, ey)) >= sz / 2 * 25 / 28.5; };
  while (!fits() && (-dx < mx || dy < my)) { dx = Math.max(-mx, dx - 4); dy = Math.min(my, dy + 4); }
  if (!fits()) {
    dx = dy = 0;
    if (selMode) { gb.classList.add('wide'); const ph = gb.offsetHeight + 12;
      if (matchMedia('(max-width:1000px)').matches) { h = Math.max(h, sz + ph); vp.style.minHeight = h + 'px'; }   /* страница прокручивается: добавляем высоту, карту не уменьшаем */
      sz = Math.max(100, Math.min(w, h - ph)); dy = Math.max(0, ph - (h - sz) / 2); }
  }
  mapC.style.transform = `translate(calc(-50% + ${dx}px), calc(-50% + ${dy}px))`;
  mapC.style.width = sz + 'px'; mapC.style.height = sz + 'px';
  mapC.width = Math.round(sz * r); mapC.height = Math.round(sz * r);
  cv3.width = Math.round(w * r); cv3.height = Math.round(h * r);
}
function drawMap() {
  const w = mapC.width, k = w / (NG * CS);
  mg.setTransform(k, 0, 0, k, 0, 0);
  mg.fillStyle = '#0a0e12'; mg.fillRect(0, 0, NG * CS, NG * CS);
  let mean = 0, nf = 0;
  for (const i of Sim.FUEL) { mean += S.n[i]; nf++; }
  mean = Math.max(mean / nf, 1e-14);
  const L = LAYERS[layer], m = { mean };
  for (let i = 0; i < Sim.NN; i++) {
    const kind = Sim.KIND[i]; if (!kind) continue;
    const x = (i % NG) * CS, y = ((i / NG) | 0) * CS;
    if (kind === 1) {
      if (S.dead[i]) { mg.fillStyle = '#1b0f0f'; mg.fillRect(x + 1, y + 1, CS - 2, CS - 2); mg.strokeStyle = '#f33'; mg.beginPath();
        mg.moveTo(x + 5, y + 5); mg.lineTo(x + CS - 5, y + CS - 5); mg.moveTo(x + CS - 5, y + 5); mg.lineTo(x + 5, y + CS - 5); mg.stroke(); continue; }
      mg.fillStyle = rgb(rampRGB(L.f(i, m))); mg.fillRect(x + 1, y + 1, CS - 2, CS - 2);
    } else if (kind === 2) { mg.fillStyle = '#242b33'; mg.fillRect(x + 1, y + 1, CS - 2, CS - 2); }
    else if (kind === 3) { mg.fillStyle = '#10161d'; mg.fillRect(x + 1, y + 1, CS - 2, CS - 2); }
  }
  for (const r of S.rods) {
    const i = r.cell, cx = (i % NG) * CS + CS / 2, cy = ((i / NG) | 0) * CS + CS / 2, R = 4.6;
    mg.save(); mg.beginPath(); mg.arc(cx, cy, R, 0, 7); mg.clip();
    mg.globalAlpha = selMode && !typeOn[r.type] ? 0.25 : 1;
    mg.fillStyle = '#05080b'; mg.fillRect(cx - R, cy - R, 2 * R, 2 * R);
    mg.fillStyle = TYPE_COL[r.type]; mg.fillRect(cx - R, cy + R - 2 * R * r.pos, 2 * R, 2 * R * r.pos);
    mg.restore();
    mg.globalAlpha = selMode && !typeOn[r.type] ? 0.25 : 1;
    mg.lineWidth = 1.6; mg.strokeStyle = TYPE_COL[r.type]; mg.beginPath(); mg.arc(cx, cy, R, 0, 7); mg.stroke();
    mg.globalAlpha = 1; mg.lineWidth = 1;
    if (selMode && picked.has(r.id) && typeOn[r.type]) { mg.strokeStyle = '#fff'; mg.lineWidth = 2; mg.strokeRect(cx - R - 1.5, cy - R - 1.5, 2 * R + 3, 2 * R + 3); mg.lineWidth = 1; }
    if (Math.abs(r.mv || 0) > 0.004) {
      const up = r.mv < 0, ph = (performance.now() / 300) % 1;
      mg.strokeStyle = '#fff'; mg.globalAlpha = 1 - ph; mg.lineWidth = 2; mg.beginPath(); mg.arc(cx, cy, R + 1 + ph * 2.5, 0, 7); mg.stroke(); mg.globalAlpha = 1; mg.lineWidth = 1;
      mg.fillStyle = '#fff'; mg.beginPath();
      if (up) { mg.moveTo(cx, cy - 3); mg.lineTo(cx - 2.5, cy + 2); mg.lineTo(cx + 2.5, cy + 2); } else { mg.moveTo(cx, cy + 3); mg.lineTo(cx - 2.5, cy - 2); mg.lineTo(cx + 2.5, cy - 2); }
      mg.fill();
    }
  }
  const hl = c => { if (c < 0) return; const x = (c % NG) * CS, y = ((c / NG) | 0) * CS; mg.strokeRect(x + 1, y + 1, CS - 2, CS - 2); };
  mg.lineWidth = 2; mg.strokeStyle = '#fff'; hl(selCell); mg.strokeStyle = '#ffffff66'; hl(hoverCell); mg.lineWidth = 1;
  if (box) { const x = Math.min(box.x0, box.x1), y = Math.min(box.y0, box.y1), w = Math.abs(box.x1 - box.x0), h = Math.abs(box.y1 - box.y0);
    mg.fillStyle = '#ffffff22'; mg.fillRect(x, y, w, h); mg.strokeStyle = '#fff'; mg.setLineDash([6, 4]); mg.strokeRect(x, y, w, h); mg.setLineDash([]); }
}

function cellAt(ev) {
  const r = mapC.getBoundingClientRect();
  const x = Math.floor((ev.clientX - r.left) / r.width * NG), y = Math.floor((ev.clientY - r.top) / r.height * NG);
  if (x < 0 || y < 0 || x >= NG || y >= NG) return -1;
  const i = y * NG + x; return Sim.KIND[i] ? i : -1;
}
const tip = $('tip');
mapC.addEventListener('mousemove', ev => {
  hoverCell = cellAt(ev);
  if (hoverCell < 0) { tip.style.display = 'none'; return; }
  const i = hoverCell, kind = Sim.KIND[i], L = LAYERS[layer];
  let mean = 0; for (const f of Sim.FUEL) mean += S.n[f]; mean /= Sim.FUEL.length;
  let t = '';
  if (kind === 1) t = 'ТВС · канал ' + (i % NG - CC) + ',' + ((i / NG | 0) - CC) + '\n' + L.val(i, { mean: Math.max(mean, 1e-14) }) + '\nмощн. ' + (S.n[i] / Math.max(mean, 1e-14) * 100).toFixed(0) + '% ср.';
  else if (kind === 3) { const r = S.rods.find(r => r.cell === i); t = 'Стержень ' + TYPE_NAME[r.type] + (r.def.sub ? ' (' + r.def.sub + ')' : '') + ' №' + r.id + '\nглубина ' + (r.pos * 100).toFixed(0) + '%'; }
  else t = 'Графитовый отражатель';
  tip.textContent = t; tip.style.display = 'block';
  const rr = mapC.getBoundingClientRect(), pr = $('mapwrap').getBoundingClientRect();
  tip.style.left = Math.min(ev.clientX - pr.left + 14, pr.width - 160) + 'px'; tip.style.top = (ev.clientY - pr.top + 14) + 'px';
});
mapC.addEventListener('mouseleave', () => { hoverCell = -1; tip.style.display = 'none'; });
$('selx').onclick = () => { selCell = -1; $('selbox').classList.add('hid'); };
addEventListener('keydown', e => { if (e.key === 'Escape') { if ($('saves').classList.contains('show')) { savesClose(); return; } $('selx').onclick(); setSelMode(false); } });
mapC.addEventListener('click', ev => { if (selMode) return; selCell = cellAt(ev); $('selbox').classList.remove('hid'); renderSel(true); });

/* ---------- выделение группы стержней рамкой ---------- */
const RAUTO = { AR: true, LAR: true };
const pickedRods = () => S.rods.filter(r => picked.has(r.id) && typeOn[r.type]);
function setSelMode(on) {
  if (on && chaes) { toast('В пошаговом режиме аварии управление стержнями заблокировано.', 'warn'); return; }
  selMode = on; picked.clear(); box = null; for (const t in typeOn) typeOn[t] = true;
  $('selbtn').classList.toggle('on', on); $('selnone').disabled = true;
  $('mapwrap').classList.toggle('picking', on);
  $('grpbox').classList.toggle('hid', !on);
  if (on) { $('selx').onclick(); if (viewMode !== 'map') setView('map'); syncGroup(true); }
  if (S) sizeMap();
}
function syncGroup(reset) {
  if (!selMode) return;
  const rs = pickedRods(), n = rs.length;
  $('selnone').disabled = !picked.size;
  $('gr-title').textContent = n ? 'Выбрано: ' + n : 'Обведите стержни';
  document.querySelectorAll('#gr-types button').forEach(b => { const t = b.dataset.gt, k = S.rods.filter(r => r.type === t && picked.has(r.id)).length;
    b.lastChild.textContent = TYPE_NAME[t] + ' ' + k; b.classList.toggle('off', !typeOn[t]); });
  for (const id of ['gr-s', 'gr-in', 'gr-out']) $(id).disabled = !n;
  $('gr-s').parentElement.querySelectorAll('button.stp').forEach(b => b.disabled = !n);
  $('gr-auto').parentElement.style.display = rs.some(r => r.manual) ? '' : 'none';
  $('gr-s').value = n ? Math.round(rs.reduce((s, r) => s + r.target, 0) / n * 100) : 0;
  $('gr-info').textContent = !n ? 'Shift — добавить ещё. Щелчок — один стержень.'
    : 'Задано ' + $('gr-s').value + '%, сейчас ' + (rs.reduce((s, r) => s + r.pos, 0) / n * 100).toFixed(0) + '%' + (S.az5 ? '. Сработала АЗ-5' : '');
}
let grLogT = 0;
function groupSet(v) {
  const rs = pickedRods(); if (!rs.length) return;
  for (const r of rs) { r.target = v / 100; if (RAUTO[r.type]) r.manual = true; }
  $('gr-s').value = v;
  const s0 = S; clearTimeout(grLogT); grLogT = setTimeout(() => Sim.log(s0, `Выбранные стержни (${rs.length}): ${rs.map(r => TYPE_NAME[r.type] + r.id).join(', ')} — уставка глубины ${v}%`, 'info'), 700);
  syncGroup();
}
/* вернуть автоматике стержни, взятые вручную */
function release(rods) {
  const rs = rods.filter(r => r.manual); if (!rs.length) return;
  for (const r of rs) r.manual = false;   /* ЛАР вернётся к рабочей глубине, которая была до ручного управления */
  if (rs.some(r => r.type === 'AR')) { S.ar.pos = avgPos('AR'); S.ar.i = 0; }
  Sim.log(S, `Возвращены автоматике: ${rs.map(r => TYPE_NAME[r.type] + r.id).join(', ')}`, 'info');
}
const releaseRods = type => release(S.rods.filter(r => r.type === type));
$('selbtn').onclick = () => setSelMode(!selMode);
$('selall').onclick = () => { if (!selMode) setSelMode(true); if (!selMode) return; for (const t in typeOn) typeOn[t] = true; for (const r of S.rods) picked.add(r.id); syncGroup(true); };
$('selnone').onclick = () => { picked.clear(); for (const t in typeOn) typeOn[t] = true; syncGroup(true); };
$('grpx').onclick = () => setSelMode(false);
document.querySelectorAll('#gr-types button').forEach(b => b.onclick = () => { typeOn[b.dataset.gt] = !typeOn[b.dataset.gt]; syncGroup(true); });
$('gr-s').oninput = e => groupSet(+e.target.value);
$('gr-in').onclick = () => groupSet(100);
$('gr-out').onclick = () => groupSet(0);
$('gr-auto').onclick = () => { release(pickedRods()); syncGroup(true); };
/* координаты мыши в единицах рисования карты (клетка = CS), не в пикселях экрана */
const mapXY = ev => { const r = mapC.getBoundingClientRect(); return [(ev.clientX - r.left) / r.width * NG * CS, (ev.clientY - r.top) / r.height * NG * CS]; };
function pickBox() {
  const x0 = Math.min(box.x0, box.x1), x1 = Math.max(box.x0, box.x1), y0 = Math.min(box.y0, box.y1), y1 = Math.max(box.y0, box.y1);
  picked.clear(); for (const id of box.base) picked.add(id);
  for (const r of S.rods) { const x = (r.cell % NG + 0.5) * CS, y = ((r.cell / NG | 0) + 0.5) * CS; if (x >= x0 && x <= x1 && y >= y0 && y <= y1) picked.add(r.id); }
  syncGroup(true);
}
const wrapC = $('mapwrap');   /* рамку можно начинать и с пустого места рядом с реактором */
wrapC.addEventListener('pointerdown', ev => {
  if (!selMode || viewMode !== 'map' || ev.button !== 0 || ev.target.closest('#grpbox')) return; ev.preventDefault(); wrapC.setPointerCapture(ev.pointerId);
  const [x, y] = mapXY(ev); box = { x0: x, y0: y, x1: x, y1: y, cx: ev.clientX, cy: ev.clientY, moved: false, base: ev.shiftKey ? [...picked] : [] };
  tip.style.display = 'none';
});
wrapC.addEventListener('pointermove', ev => {
  if (!box) return; [box.x1, box.y1] = mapXY(ev);
  if (Math.hypot(ev.clientX - box.cx, ev.clientY - box.cy) >= 5) box.moved = true;
  if (box.moved) pickBox();   /* стержни подсвечиваются прямо во время обводки */
});
wrapC.addEventListener('pointercancel', () => { box = null; });
wrapC.addEventListener('pointerup', ev => {
  if (!box) return;
  if (box.moved) { [box.x1, box.y1] = mapXY(ev); pickBox(); }
  else {   /* щелчок: добавить или убрать один стержень, мимо стержня — снять выделение */
    const c = cellAt(ev), r = S.rods.find(r => r.cell === c && typeOn[r.type]);
    if (!r) picked.clear(); else if (picked.has(r.id)) picked.delete(r.id); else picked.add(r.id);
    syncGroup(true);
  }
  box = null;
});

/* ---------- панель выбранного канала ---------- */
function renderSel(force) {
  const el = $('sel');
  if (selCell < 0) { el.innerHTML = 'Кликните по каналу на картограмме: топливный канал или стержень СУЗ.'; el.dataset.k = ''; return; }
  const i = selCell, kind = Sim.KIND[i];
  let mean = 0; for (const f of Sim.FUEL) mean += S.n[f]; mean = Math.max(mean / Sim.FUEL.length, 1e-14);
  if (kind === 3) {
    const r = S.rods.find(r => r.cell === i);
    if (force || el.dataset.k !== 'r' + r.id) {
      el.dataset.k = 'r' + r.id;
      el.innerHTML = `<h4 style="color:${TYPE_COL[r.type]}">Стержень ${TYPE_NAME[r.type]}${r.def.sub ? ' (' + r.def.sub + ')' : ''} №${r.id}</h4>
      <div class="kv"><span>Глубина</span><span class="mono" id="sr-p"></span><span>Уставка</span><span class="mono" id="sr-t"></span></div>
      <div class="row"><input type="range" id="sr-s" min="0" max="100" style="flex:1"><button id="sr-in">▼ ввести</button><button id="sr-out">▲ вывести</button></div>
      <div style="color:var(--dim);font-size:11px">${r.type === 'RR' ? 'Ручной стержень: управляется оператором.' : r.type === 'USP' ? 'Укороченный поглотитель: вводится снизу, выравнивает поле по высоте.' : 'Автоматический стержень. Если двигать его вручную, регулятор перестаёт им управлять, пока вы не выключите и снова не включите АР/ЛАР (или не нажмёте «Вернуть автоматике» в режиме «Выделить стержни»).'}</div>`;
      const set1 = v => { r.target = v; if (RAUTO[r.type]) r.manual = true; };
      $('sr-s').oninput = e => set1(e.target.value / 100);
      $('sr-in').onclick = () => { set1(1); $('sr-s').value = 100; };
      $('sr-out').onclick = () => { set1(0); $('sr-s').value = 0; };
      $('sr-s').value = Math.round(r.target * 100); addSteppers(el);
    }
    $('sr-p').textContent = (r.pos * 100).toFixed(1) + '%'; $('sr-t').textContent = (r.target * 100).toFixed(0) + '%'; $('sr-s').value = Math.round(r.target * 100);
  } else if (kind === 1) {
    const dead = S.dead[i], key = 'f' + i + (dead ? 'x' : '');
    if (force || el.dataset.k !== key) {   /* строим один раз: иначе кнопки пересоздаются прямо под курсором и щелчок теряется */
      el.dataset.k = key;
      el.innerHTML = `<h4>Топливный канал (${i % NG - CC}; ${(i / NG | 0) - CC})${dead ? ' — РАЗРУШЕН' : ''}</h4>
    <div class="kv">${[['Мощность', 'n'], ['T топлива', 't'], ['Паросодержание', 'v'], ['Ксенон-135', 'x'], ['Обогащение', 'e'], ['Выгорание', 'b']].map(p => `<span>${p[0]}</span><span class="mono" id="sf-${p[1]}"></span>`).join('')}</div>
    <div class="row"><button id="rf20" ${dead ? 'disabled' : ''}>Заменить ТВС (2,0%)</button><button id="rf24" ${dead ? 'disabled' : ''}>Заменить ТВС (2,4%)</button></div>`;
      const swap = e => { Sim.refuel(S, i, e); Sim.log(S, `Перегрузка: заменена ТВС в канале (${i % NG - CC}; ${(i / NG | 0) - CC}), обогащение ${e}%`, 'info'); renderSel(false); };
      if (!dead) { $('rf20').onclick = () => swap(2.0); $('rf24').onclick = () => swap(2.4); }
    }
    $('sf-n').textContent = `${(S.n[i] / mean * 100).toFixed(0)}% от среднего (${(S.n[i] * Sim.PNOM / Sim.FUEL.length).toFixed(2)} МВт)`;
    $('sf-t').textContent = S.Tf[i].toFixed(0) + ' °C'; $('sf-v').textContent = `${(S.vd[i] * 100).toFixed(0)}% · x = ${(S.x[i] * 100).toFixed(1)}%`;
    $('sf-x').textContent = S.xe[i].toFixed(2); $('sf-e').textContent = S.enr[i].toFixed(1) + '%'; $('sf-b').textContent = S.burn[i].toFixed(0) + ' эфф. сут';
  } else el.innerHTML = 'Графитовый отражатель.';
}

/* ---------- статика: насосы, турбины, защиты ---------- */
function buildStatic() {
  $('pumps').innerHTML = S.pumps.map((p, k) => `<div class="pump"><div class="nm" data-h="Главный циркуляционный насос №${k + 1}. Полоса — скорость вращения. «вкл/выкл» — команда, «С/Г» — питание от сети или от выбегающего генератора ТГ-8.">ГЦН-${k + 1}</div><div class="sp"><i id="pp${k}"></i></div>
    <div class="btns"><button id="pb${k}" data-p="${k}">вкл</button><button id="ps${k}" data-ps="${k}">С</button></div></div>`).join('');
  $('tgs').innerHTML = S.tg.map((t, k) => `<div class="tg" data-i="${k}"><h4 data-h="Турбогенератор 500 МВт. Пуск — автоматический разворот и синхронизация с сетью (около 1,5 мин). Стоп — отключение пара. «Выбег на с.н.» — отключение от сети: генератор питает только насосы, помеченные «Г», пока вращается по инерции.">${t.name}<span class="st" id="tst${k}">остановлен</span></h4>
    <div class="nums"><div><small data-h="Частота вращения ротора, номинал 3000 об/мин (50 Гц).">об/мин</small><b id="trpm${k}">0</b></div><div><small data-h="Открытие паровых клапанов турбины.">клапаны</small><b id="tv${k}">0%</b></div><div><small data-h="Электрическая мощность генератора.">генератор</small><b id="tpe${k}">0 МВт</b></div><div><small data-h="К чему подключён генератор: сеть, собственные нужды (насосы) или отключён.">цепь</small><b id="tgen${k}">откл.</b></div></div>
    <div class="row"><button data-tg="start" data-k="${k}">Пуск</button><button data-tg="stop" data-k="${k}">Стоп</button><button data-tg="reset" data-k="${k}">Сброс защиты</button><button data-tg="house" data-k="${k}" title="Отключить от сети, снимать ГЦН-источник «Г», клапаны закрыть">Выбег на с.н.</button></div>
    <div class="row"><label data-h="Давление — клапаны сами держат давление в контуре и берут весь пар. Нагрузка — клапаны держат заданные МВт, излишек сбрасывается через БРУ-К.">Режим</label><button data-tg="mode" data-k="${k}" id="tmode${k}">давление</button><input type="range" id="tsp${k}" min="0" max="550" value="100" style="flex:1"><span class="mono" id="tspv${k}">100 МВт</span></div>
    <div id="tcause${k}" style="color:var(--warn);font-size:11px;min-height:14px"></div></div>`).join('');
  const names = { period: 'Период разгона < 10 с', power: 'Мощность > 118%', pressure: 'Давление в БС > 8,4 МПа', level: 'Уровень БС (<25 / >82%)', flow: 'Расход через реактор < 35%', tg: 'Остановка обоих ТГ (при >20%)', temp: 'Температура топлива > 1900 °C' };
  const hh = { period: 'Мощность растёт слишком быстро (контролируется и при пуске, начиная с 0,001% мощности).', power: 'Превышение номинала более чем на 18%.', pressure: 'Давление пара в барабанах-сепараторах слишком велико.', level: 'Уровень воды в барабанах-сепараторах вне допустимого диапазона.', flow: 'Теплоноситель почти не течёт через реактор, который работает на мощности.', tg: 'Нет ни одной работающей турбины при мощности выше 20%: некуда девать пар. Именно эту защиту блокировали в программе испытаний 1986 года.', temp: 'Топливо перегрето.' };
  $('prot').innerHTML = Object.keys(names).map(k => `<i class="dot" id="pd-${k}"></i><span data-h="${hh[k]}">${names[k]}</span><label><input type="checkbox" data-pr="${k}"> блок.</label>`).join('');
  $('rr').value = Math.round(avgPos('RR') * 100); $('usp').value = Math.round(avgPos('USP') * 100);
  $('arsp').value = Math.round(S.ar.sp * 100);
}
const avgPos = t => { const a = S.rods.filter(r => r.type === t); return a.reduce((s, r) => s + r.pos, 0) / a.length; };
const avgTgt = t => { const a = S.rods.filter(r => r.type === t); return a.reduce((s, r) => s + r.target, 0) / a.length; };

/* ---------- всплывающие сообщения ---------- */
let toastT = 0;
function toast(msg, lvl) {
  let t = $('toast'); if (!t) { t = document.createElement('div'); t.id = 'toast'; $('mapwrap').appendChild(t); }
  t.textContent = msg; t.className = lvl || 'info'; t.style.opacity = 1; clearTimeout(toastT); toastT = setTimeout(() => { t.style.opacity = 0; }, 5000);
}
/* ---------- подсказки ---------- */
/* ---------- кнопки −1% / +1% у каждого ползунка ---------- */
function addSteppers(root) {
  for (const s of (root || document).querySelectorAll('input[type=range]')) {
    if (s.dataset.st) continue; s.dataset.st = 1;
    const st = (+s.max > 200) ? 5 : 1;
    const mk = (txt, d0) => { const d = d0 * st; const b = document.createElement('button'); b.type = 'button'; b.className = 'stp'; b.textContent = txt; b.title = (d > 0 ? '+' : '−') + st + (st > 1 ? ' МВт (~1%)' : '%');
      b.onclick = () => { const lo = +s.min || 0, hi = +s.max || 100; s.value = Math.min(hi, Math.max(lo, Math.round(+s.value) + d)); s.dispatchEvent(new Event('input', { bubbles: true })); };
      return b; };
    s.before(mk('−', -1)); s.after(mk('+', 1));
  }
}
function decorate() {
  document.querySelectorAll('[data-h]').forEach(e => {
    if (e.querySelector(':scope > .q')) return;
    const q = document.createElement('i'); q.className = 'q'; q.textContent = '?'; q.dataset.t = e.dataset.h; e.appendChild(q);
  });
}
const htip = $('htip');
document.addEventListener('mouseover', ev => {
  const q = ev.target.closest && ev.target.closest('.q'); if (!q) return;
  htip.textContent = q.dataset.t; htip.style.display = 'block';
  const r = q.getBoundingClientRect();
  htip.style.left = Math.max(8, Math.min(innerWidth - 316, r.left)) + 'px';
  const h = htip.offsetHeight; htip.style.top = (r.bottom + h + 12 > innerHeight ? r.top - h - 8 : r.bottom + 6) + 'px';
});
document.addEventListener('mouseout', ev => { if (ev.target.closest && ev.target.closest('.q')) htip.style.display = 'none'; });

/* ---------- 3D-вид ---------- */
const cv3 = $('cv3'), g3 = cv3.getContext('2d');
let yaw = 0.7, pitch = 0.35, zoom = 1, cut = false, drag = null;
const HC = 12;   // высота зоны в «клетках»
function proj(x, y, h) {
  const cy = Math.cos(yaw), sy = Math.sin(yaw), cp = Math.cos(pitch), sp = Math.sin(pitch);
  const X = x * cy - y * sy, Zd = x * sy + y * cy, Y = h - HC / 2;
  const Y2 = Y * cp - Zd * sp, Z2 = Y * sp + Zd * cp;
  const f = 60, sc = f / (f + Z2 + 20);
  const k = cv3.height / 25 * zoom;
  return [cv3.width / 2 + X * sc * k, cv3.height / 2 + 14 - Y2 * sc * k, Z2];
}
function ring(h, r, col) {
  g3.strokeStyle = col; g3.beginPath();
  for (let a = 0; a <= 48; a++) { const t = a / 48 * Math.PI * 2, p = proj(Math.cos(t) * r, Math.sin(t) * r, h); a ? g3.lineTo(p[0], p[1]) : g3.moveTo(p[0], p[1]); }
  g3.stroke();
}
const xyS = i => { const q = Sim.XY[i]; return [q[0] / SCU, q[1] / SCU]; };
function draw3D() {
  const W = cv3.width, Hh = cv3.height;
  g3.clearRect(0, 0, W, Hh);
  g3.lineWidth = 1;
  ring(0, 11.6, '#3a4856'); ring(HC, 11.6, '#3a4856');
  for (let a = 0; a < 16; a++) { const t = a / 16 * Math.PI * 2, p = proj(Math.cos(t) * 11.6, Math.sin(t) * 11.6, 0), q = proj(Math.cos(t) * 11.6, Math.sin(t) * 11.6, HC); g3.strokeStyle = '#222c36'; g3.beginPath(); g3.moveTo(p[0], p[1]); g3.lineTo(q[0], q[1]); g3.stroke(); }
  let mean = 0; for (const i of Sim.FUEL) mean += S.n[i]; mean = Math.max(mean / Sim.FUEL.length, 1e-14);
  const items = [];
  for (const i of Sim.FUEL) {
    const xy = xyS(i); if (cut && Math.abs(xy[1]) > 1.5) continue;
    items.push({ z: proj(xy[0], xy[1], HC / 2)[2], t: 0, i });
  }
  for (const r of S.rods) { const xy = xyS(r.cell); if (cut && Math.abs(xy[1]) > 1.5) continue; items.push({ z: proj(xy[0], xy[1], HC / 2)[2], t: 1, r }); }
  items.sort((a, b) => b.z - a.z);
  for (const it of items) {
    if (it.t === 0) {
      const i = it.i, xy = xyS(i);
      if (S.dead[i]) { g3.strokeStyle = '#f33'; } else g3.strokeStyle = rgb(rampRGB(LAYERS[layer].f(i, { mean })));
      g3.globalAlpha = cut ? 0.9 : 0.55; g3.lineWidth = cut ? 2 : 1;
      const a = proj(xy[0], xy[1], 0), b = proj(xy[0], xy[1], HC);
      g3.beginPath(); g3.moveTo(a[0], a[1]); g3.lineTo(b[0], b[1]); g3.stroke(); g3.globalAlpha = 1;
    } else {
      const r = it.r, xy = xyS(r.cell), col = TYPE_COL[r.type], L = HC * 0.92;
      // канал стержня
      g3.strokeStyle = '#2a3541'; g3.lineWidth = 1; let a = proj(xy[0], xy[1], 0), b = proj(xy[0], xy[1], HC); g3.beginPath(); g3.moveTo(a[0], a[1]); g3.lineTo(b[0], b[1]); g3.stroke();
      let lo, hi;
      if (r.type === 'USP') { lo = -L * (1 - r.pos) ; hi = lo + L; }   // вводится снизу
      else { hi = HC + HC * 0.04 - r.pos * (HC * 0.96 + 0) + 0; hi = HC - r.pos * HC + L * 0 + (r.type ? 0 : 0); lo = hi - L; hi = lo + L; lo = HC - r.pos * HC - L + L * 0; }
      if (r.type !== 'USP') { hi = HC - r.pos * HC + L; lo = HC - r.pos * HC; }
      // привод выше стержня
      if (r.type !== 'USP') { const t0 = proj(xy[0], xy[1], hi), t1 = proj(xy[0], xy[1], HC + HC * 0.5 + 1); g3.strokeStyle = '#586675'; g3.lineWidth = 1.5; g3.beginPath(); g3.moveTo(t0[0], t0[1]); g3.lineTo(t1[0], t1[1]); g3.stroke(); }
      const pa = proj(xy[0], xy[1], lo), pb = proj(xy[0], xy[1], hi);
      g3.strokeStyle = col; g3.lineWidth = cut ? 6 : 4; g3.lineCap = 'round'; g3.beginPath(); g3.moveTo(pa[0], pa[1]); g3.lineTo(pb[0], pb[1]); g3.stroke();
      if (r.type !== 'USP') { const pd = proj(xy[0], xy[1], lo - 1.1); g3.strokeStyle = '#9aa5b0'; g3.lineWidth = cut ? 6 : 4; g3.beginPath(); g3.moveTo(pa[0], pa[1]); g3.lineTo(pd[0], pd[1]); g3.stroke(); }
      g3.lineCap = 'butt';
    }
  }
  g3.globalAlpha = 1;
  ring(HC, 11.6, '#4b5a69'); ring(0, 11.6, '#4b5a69');
  g3.fillStyle = '#6d7d8c'; g3.font = '11px sans-serif';
  g3.fillText('верх', 8, 16); g3.fillText('Перетаскивайте для вращения · колесо — масштаб', 8, Hh - 8);
}
cv3.style.touchAction = 'none';   /* вращение пальцем вместо прокрутки страницы */
cv3.addEventListener('pointerdown', e => { drag = [e.clientX, e.clientY]; cv3.style.cursor = 'grabbing'; });
for (const t of ['pointerup', 'pointercancel']) window.addEventListener(t, () => { drag = null; cv3.style.cursor = 'grab'; });
window.addEventListener('pointermove', e => { if (!drag) return; yaw += (e.clientX - drag[0]) * 0.01; pitch = Math.max(-0.2, Math.min(1.5, pitch + (e.clientY - drag[1]) * 0.01)); drag = [e.clientX, e.clientY]; });
cv3.addEventListener('wheel', e => { e.preventDefault(); zoom = Math.max(0.5, Math.min(3, zoom * (e.deltaY < 0 ? 1.1 : 0.9))); }, { passive: false });
function setView(v) {
  viewMode = v;
  if (v === 'side') { yaw = 0; pitch = 0; cut = true; } else if (v === 'iso') { yaw = 0.7; pitch = 0.35; cut = false; }
  mapC.style.display = v === 'map' ? 'block' : 'none'; cv3.style.display = v === 'map' ? 'none' : 'block';
  document.querySelectorAll('#views3 button[data-v]').forEach(x => x.classList.toggle('sel', x.dataset.v === v));
  $('cut3').classList.toggle('on', cut); $('cut3').style.display = v === 'map' ? 'none' : '';
  sizeMap();
}
document.querySelectorAll('#views3 button[data-v]').forEach(b => b.onclick = () => setView(b.dataset.v));
$('cut3').onclick = () => { cut = !cut; $('cut3').classList.toggle('on', cut); };

function syncPrAll() { const all = Object.keys(S.prot).every(k => S.prot[k].blocked); const a = $('prall'); if (a) a.checked = all; }
/* ---------- запись истории и копирование лога в буфер ---------- */
const REC_COLS = ['t_s', 'Pn_%', 'rho_beta', 'period_s', 'P_MPa', 'level_%', 'flow_%', 'void_%', 'Tfuel_max_C', 'Pe_MW', 'Pth_MW', 'RR_%', 'AR_%', 'LAR_%', 'USP_%', 'AR_on', 'LAR_on', 'cond_kPa', 'TG7', 'TG8', 'AZ5', 'xenon_pit_%'];
const rec = { rows: [], events: [], step: 2, next: 0, scn: 'power', logN: 0, lastIn: null };
const rd = (v, d) => (isFinite(v) ? +v.toFixed(d) : null);
function grpAvg(type) { let s = 0, n = 0; for (const r of S.rods) if (r.type === type) { s += r.pos; n++; } return n ? s / n * 100 : 0; }
function recReset(name) {
  rec.rows = []; rec.events = []; rec.step = 2; rec.next = 0; rec.scn = name; rec.lastIn = null;
  rec.logN = (S.logN || 0) - S.log.length; recLogs();
}
function recLogs() {
  const n = (S.logN || 0) - rec.logN; if (n <= 0) return;
  for (const l of S.log.slice(Math.max(0, S.log.length - n))) rec.events.push({ t: rd(l.t, 1), kind: 'журнал/' + l.lvl, msg: l.msg });
  rec.logN = S.logN || 0;
  if (rec.events.length > 600) rec.events.splice(0, rec.events.length - 600);
}
function selRodTag() { const r = selCell >= 0 && S.rods.find(r => r.cell === selCell); return r ? ' [стержень ' + r.type + r.id + ', глубина ' + rd(r.pos * 100, 0) + '%]' : ''; }
function recAct(act, val) { rec.events.push({ t: rd(S.t, 1), kind: 'оператор', msg: act + (val !== undefined ? ' = ' + val : '') }); }
function recSample() {
  recLogs();
  if (S.t < rec.next) return;
  rec.next = S.t + rec.step;
  const a = S.agg;
  rec.rows.push([rd(S.t, 1), rd(a.Pn * 100, a.Pn < 0.01 ? 5 : 2), rd(S.rhoEff / Sim.BETA, 3), isFinite(S.period) && Math.abs(S.period) < 99999 ? rd(S.period, 0) : null, rd(S.P, 2), rd(S.L, 0), rd(S.F * 100, 0), rd(a.voidAvg * 100, 0), rd(a.tfMax, 0), rd(S.pe, 0), rd(a.Pn * Sim.PNOM, 0),
    rd(grpAvg('RR'), 0), rd(grpAvg('AR'), 0), rd(grpAvg('LAR'), 0), rd(grpAvg('USP'), 0), S.ar.on ? 1 : 0, S.lar.on ? 1 : 0, rd(S.cp, 0), S.tg[0].st, S.tg[1].st, S.az5 ? 1 : 0, rd(Math.max(0, S.pitNow || 0), 0)]);
  if (rec.rows.length > 1600) { rec.rows = rec.rows.filter((_, i) => i % 2 === 0); rec.step *= 2; }
}
function recExport() {
  recLogs();
  { const lr = rec.rows[rec.rows.length - 1]; if (!lr || lr[0] !== rd(S.t, 1)) { rec.next = 0; recSample(); } }
  const rows = rec.rows, keep = 200, out = [];
  if (rows.length <= keep + 30) out.push(...rows);
  else { const head = rows.slice(0, rows.length - 30); for (let i = 0; i < keep; i++) out.push(head[Math.floor(i * (head.length - 1) / (keep - 1))]); out.push(...rows.slice(-30)); }
  const pick = (o, ks) => { const r = {}; for (const k of ks) if (o && k in o) r[k] = typeof o[k] === 'number' ? rd(o[k], 3) : o[k]; return r; };
  const data = {
    format: 'rbmk-log-v1',
    note: 'Лог симулятора РБМК-1000. Время в секундах модельного времени. Группы стержней: % глубины погружения (0 — выведены, 100 — введены). Таблица series прорежена до ~' + out.length + ' строк, последние 30 строк — полное разрешение.',
    scenario: rec.scn, sim_time_s: rd(S.t, 1), over: S.over || null, az5: !!S.az5, destroyed_channels: S.deadCount || 0,
    protections_blocked: Object.fromEntries(Object.keys(S.prot).map(k => [k, !!S.prot[k].blocked])),
    state: {
      ar: pick(S.ar, ['on', 'sp', 'cur', 'pos', 'sat']), lar_on: !!S.lar.on,
      bru: pick(S.bru, ['auto', 'man', 'v', 'blocked']), feed: pick(S.feed, ['auto', 'man']), cw_pumps: S.cw, grid_ok: !!S.gridOK,
      pumps: S.pumps.map(p => (p.on ? 'вкл ' + p.src : 'выкл')),
      tg: S.tg.map(t => pick(t, ['st', 'mode', 'pe', 'sp'])),
      rods: S.rods.map(r => r.type + r.id + ':' + rd(r.pos * 100, 0)),
    },
    columns: REC_COLS, series: out, events: rec.events.slice(-250),
  };
  return JSON.stringify(data);
}
async function copyText(txt) {
  try { await navigator.clipboard.writeText(txt); return true; } catch (e) { /* запасной путь */ }
  try { const ta = document.createElement('textarea'); ta.value = txt; ta.style.cssText = 'position:fixed;left:-9999px;top:0'; document.body.appendChild(ta); ta.select(); const ok = document.execCommand('copy'); ta.remove(); return ok; } catch (e) { return false; }
}
$('cplog').onclick = async () => {
  const txt = recExport(), ok = await copyText(txt);
  toast(ok ? 'Лог скопирован в буфер обмена (' + (txt.length / 1024).toFixed(0) + ' КБ). Вставьте его в чат.' : 'Не удалось скопировать автоматически. Лог выведен в консоль браузера.', ok ? 'info' : 'crit');
  if (!ok) console.log(txt);
};
/* действия оператора: клики по кнопкам и ползунки */
document.addEventListener('click', e => {
  const b = e.target.closest && e.target.closest('button'); if (!b || b.id === 'cplog' || !S) return;
  let name = b.id || (b.dataset.w ? 'warp' : (b.dataset.pr || b.dataset.a || '')), txt = (b.textContent || '').trim().slice(0, 30);
  if (b.classList.contains('stp')) { const s = b.parentElement.querySelector('input[type=range]'); name = (s && s.id) || 'slider'; txt = b.textContent; }
  recAct('кнопка ' + (name ? name + ' «' + txt + '»' : '«' + txt + '»') + (/^sr-/.test(name) ? selRodTag() : ''));
}, true);
document.addEventListener('input', e => {
  const t = e.target; if (!t || !S) return;
  if (t.type === 'range') {
    const last = rec.events[rec.events.length - 1], id = t.id || 'slider', now = performance.now();
    if (last && last.kind === 'оператор' && last.slider === id && now - rec.lastIn < 700) { last.msg = id + ' = ' + t.value + (id === 'sr-s' ? selRodTag() : ''); last.t = rd(S.t, 1); }
    else { const ev = { t: rd(S.t, 1), kind: 'оператор', msg: id + ' = ' + t.value + (id === 'sr-s' ? selRodTag() : ''), slider: id }; rec.events.push(ev); }
    rec.lastIn = now;
  } else if (t.type === 'checkbox') recAct('флажок ' + (t.id || t.dataset.pr || ''), t.checked);
}, true);
/* ---------- события ---------- */
document.addEventListener('click', ev => {
  const b = ev.target.closest('button'); if (!b) return;
  if (b.dataset.w) { warp = +b.dataset.w; paused = false; syncWarp(); }
  else if (b.id === 'pause') { paused = !paused; syncWarp(); }
  else if (b.dataset.p !== undefined) { const p = S.pumps[+b.dataset.p]; p.on = !p.on; Sim.log(S, `ГЦН-${+b.dataset.p + 1} ${p.on ? 'включён' : 'отключён'}`, 'info'); }
  else if (b.dataset.ps !== undefined) { const p = S.pumps[+b.dataset.ps]; p.src = p.src === 'grid' ? 'tg' : 'grid'; Sim.log(S, `ГЦН-${+b.dataset.ps + 1}: питание от ${p.src === 'grid' ? 'сети' : 'генератора ТГ-8'}`, 'info'); }
  else if (b.dataset.tg) {
    const k = +b.dataset.k, t = S.tg[k], a = b.dataset.tg;
    if (a === 'start') Sim.cmd.startTG(S, k); else if (a === 'stop') Sim.cmd.stopTG(S, k);
    else if (a === 'reset') Sim.cmd.resetTG(S, k); else if (a === 'house') Sim.cmd.houseTG(S, k);
    else if (a === 'mode') { t.mode = t.mode === 'pressure' ? 'load' : 'pressure'; if (t.mode === 'load') { t.sp = Math.max(10, t.pe); t.ip = t.v; $('tsp' + k).value = Math.round(t.sp); } }
  }
  else if (b.dataset.rr) { const v = Math.max(0, Math.min(100, +$('rr').value + +b.dataset.rr)); $('rr').value = v; setRR(v); }
  else if (b.dataset.fp) S.feed.n = Math.max(0, Math.min(4, S.feed.n + +b.dataset.fp));
  else if (b.dataset.cw) S.cw = Math.max(0, Math.min(4, S.cw + +b.dataset.cw));
});
/* ползунки всегда показывают то, что задано в модели, кто бы это ни изменил */
function syncSliders() {
  const tg = t => { let s = 0, n = 0; for (const r of S.rods) if (r.type === t) { s += r.target; n++; } return Math.round(s / n * 100); };
  const put = (id, v, lab) => { const e = $(id); v = Math.round(v); if (+e.value !== v) e.value = v; if (lab) $(lab).textContent = e.value + '%'; };
  put('rr', tg('RR'), 'rrv'); put('usp', tg('USP'), 'uspv');
  put('bru', S.bru.man * 100); put('feed', (S.feed.auto ? S.feed.cur : S.feed.man) * 100);
  S.tg.forEach((t, k) => put('tsp' + k, t.sp));
}
function setRR(v) { $('rrv').textContent = v + '%'; Sim.setRR(S, v / 100); }
$('rr').oninput = e => setRR(+e.target.value);
$('usp').oninput = e => { $('uspv').textContent = e.target.value + '%'; S.rods.forEach(r => { if (r.type === 'USP') r.target = e.target.value / 100; }); };
let arTouched = false;
$('arsp').oninput = e => { arTouched = true; $('arspv').textContent = e.target.value + '%'; S.ar.sp = e.target.value / 100; if (!S.ar.on && !S.az5 && S.t - (S._aw || -99) > 5) { S._aw = S.t; Sim.log(S, 'Уставка изменена, но АР выключены: стержни двигаться не будут. Нажмите кнопку «АР: выкл».', 'warn'); } };
$('ar').onclick = () => {
  if (S.az5) { toast('АР включить нельзя: сработала АЗ-5. Сначала нажмите «Сброс АЗ-5» и выведите стержни.', 'warn'); return; }
  if (!S.ar.on) {
    if (S.agg.Pn < 0.02) { const m = 'АР нельзя включить: мощность ' + (S.agg.Pn * 100).toFixed(2) + '% ниже 2% (диапазон камер АР). Поднимите мощность группой РР хотя бы до 3%.'; Sim.log(S, m, 'warn'); toast(m, 'warn'); return; }
    S.ar.on = true; S.ar.cur = S.agg.Pn; S.ar.i = 0; S.ar.pos = avgPos('AR');
    if (arTouched) S.ar.sp = Math.max(0.02, +$('arsp').value / 100);
    else { S.ar.sp = Math.max(0.02, S.agg.Pn); $('arsp').value = Math.max(1, Math.round(S.ar.sp * 100)); $('arspv').textContent = $('arsp').value + '%'; }
    arTouched = false;
    Sim.log(S, 'АР включены: уставка ' + (S.ar.sp * 100).toFixed(1) + '% (сейчас ' + (S.agg.Pn * 100).toFixed(1) + '%), мощность выходит на неё плавно.', 'ok');
  } else { S.ar.on = false; Sim.log(S, 'АР отключены оператором', 'info'); }
  if (S.ar.on) releaseRods('AR');
};
$('lar').onclick = () => { if (S.az5) { toast('ЛАР включить нельзя: сработала АЗ-5.', 'warn'); return; } S.lar.on = !S.lar.on; if (S.lar.on) releaseRods('LAR'); Sim.log(S, 'ЛАР ' + (S.lar.on ? 'включены' : 'отключены'), 'info'); };
$('grid').onclick = () => {
  S.gridOK = !S.gridOK;
  Sim.log(S, S.gridOK ? 'Внешняя сеть восстановлена' : 'ПОТЕРЯ ВНЕШНЕЙ СЕТИ: ГЦН и ПЭН на сетевом питании обесточены', S.gridOK ? 'ok' : 'crit');
};
$('eccs').onclick = () => { S.eccs.on = !S.eccs.on; Sim.log(S, 'САОР ' + (S.eccs.on ? 'включена' : 'отключена'), 'warn'); };
$('bruauto').onclick = () => { S.bru.auto = !S.bru.auto; };
$('bru').oninput = e => { S.bru.man = e.target.value / 100; };
$('brublk').onclick = () => { S.bru.blocked = !S.bru.blocked; Sim.log(S, 'БРУ-К ' + (S.bru.blocked ? 'заблокирована' : 'разблокирована'), 'warn'); };
$('feedauto').onclick = () => { S.feed.auto = !S.feed.auto; if (!S.feed.auto) { S.feed.man = S.feed.cur; $('feed').value = Math.round(S.feed.cur * 100); } };
$('feed').oninput = e => { S.feed.man = e.target.value / 100; };
document.addEventListener('input', ev => {
  const e = ev.target;
  if (e.id && e.id.startsWith('tsp')) { const k = +e.id.slice(3); S.tg[k].sp = +e.value; }
  if (e.dataset && e.dataset.pr) { S.prot[e.dataset.pr].blocked = e.checked; syncPrAll(); }
  if (e.id === 'prall') {
    for (const k of Object.keys(S.prot)) { S.prot[k].blocked = e.checked; const c = document.querySelector(`[data-pr="${k}"]`); if (c) c.checked = e.checked; }
    Sim.log(S, e.checked ? 'ВСЕ ЗАЩИТЫ РЕАКТОРА ЗАБЛОКИРОВАНЫ (работает только ручная АЗ-5)' : 'Блокировка защит снята', e.checked ? 'crit' : 'ok');
  }
});
$('azcover').onclick = () => { $('azcover').classList.add('open'); azCoverT = performance.now(); };
$('az5').onclick = () => {
  if (!$('azcover').classList.contains('open')) { $('azcover').classList.add('open'); azCoverT = performance.now(); return; }
  Sim.scram(S, 'кнопка АЗ-5 (оператор)');
};
$('azreset').onclick = () => {
  if (!S.az5) return; S.az5 = false; S.az5Reason = '';
  S.rods.forEach(r => { r.target = r.pos; });
  S.ar.pos = avgPos('AR'); S.ar.i = 0;
  syncSliders();
  Sim.log(S, 'Сброс АЗ-5. Стержни остаются на достигнутой глубине.', 'warn');
};
function syncWarp() {
  document.querySelectorAll('#warps button[data-w]').forEach(b => b.classList.toggle('on', !paused && +b.dataset.w === warp));
  $('pause').classList.toggle('on', paused);
  $('cplog').classList.toggle('show', paused);
}
document.querySelectorAll('#layers button').forEach(b => b.onclick = () => {
  layer = b.dataset.l; document.querySelectorAll('#layers button').forEach(x => x.classList.toggle('sel', x === b)); drawLegend();
});
/* при запуске все автоматические защиты заблокированы (ручная АЗ-5 работает) */
const PROT_OFF_DEFAULT = true;
const readyScn = {};   /* расчёт исходного состояния занимает секунды: считаем один раз, потом берём копию */
let loading = false;
function start(name, then) {
  if (loading) return;
  if (readyScn[name]) { begin(name); if (then) then(); return; }
  loading = true; $('loading').classList.add('show');
  setTimeout(() => {   /* пауза, чтобы браузер успел показать надпись */
    try { readyScn[name] = Sim.create(name); begin(name); if (then) then(); }
    finally { loading = false; $('loading').classList.remove('show'); }
  }, 60);
}
function begin(name) {
  chaesStop(); carry = 0;
  if (warp < 1) { warp = 1; syncWarp(); }
  if (S) setSelMode(false);
  mount(structuredClone(readyScn[name]), true);
  S.t = 0;
}
/* подключить состояние к интерфейсу; blockAll — заблокировать защиты, как при старте сценария */
function mount(state, blockAll) {
  $('scn').value = state.name;
  S = state; arTouched = false; hist.length = 0; logLen = -1; selCell = -1; $('over').classList.remove('show');
  buildStatic(); recReset(S.name);
  $('rrv').textContent = $('rr').value + '%'; $('uspv').textContent = $('usp').value + '%'; $('arspv').textContent = $('arsp').value + '%';
  syncSliders();
  for (const k of Object.keys(S.prot)) { const c = document.querySelector(`[data-pr="${k}"]`); if (blockAll) S.prot[k].blocked = PROT_OFF_DEFAULT; if (c) c.checked = S.prot[k].blocked; }
  $('prall').checked = Object.values(S.prot).every(p => p.blocked); pitPrev = null;
  $('selbox').classList.add('hid'); renderSel(true);
  addSteppers(); decorate();
}

/* ---------- режим «Авария на ЧАЭС»: пошаговый разбор, пользователь сам жмёт кнопки ---------- */
let chaes = null;
function chaesLock(on) { document.body.classList.toggle('chaes', on); $('ctl').inert = on; $('sel').inert = on; }   /* inert закрывает и мышь, и клавиатуру */
function chaesStop() { chaes = null; chaesLock(false); if (warp < 1) { warp = 1; syncWarp(); } }
const CH_STEPS = [
  { t: 'Исходное состояние: ночь 26 апреля 1986', x: 'Блок №4 ЧАЭС. После ошибки при снижении мощности (в 00:28 она упала до ~30 МВт) реактор «отравился» ксеноном, и мощность поднимали вручную, вытаскивая стержни. К 01:00 вышли на ~200 МВт. Запас ОЗР около 8 стержней (по расчёту после аварии), а по правилам нужно не меньше 15 — смотрите красную плитку «ОЗР». В 01:03 и 01:07 включили два резервных насоса, и все 8 главных насосов (ГЦН) работали с расходом выше допустимого. Часть защит была отключена: останов по турбине, защиты барабанов-сепараторов. Автоматические стержни АР к тому времени подняли до верхнего упора — в игре мы просто держим АР выключенными. Это упрощение.', b: 'Дальше: начать испытание' },
  { t: 'Шаг 1. Начинаем испытание «выбег турбины»', x: 'Цель испытания: проверить, сможет ли турбина, останавливаясь по инерции, ещё какое-то время питать часть насосов. В 01:23:04 перекрыли пар на турбину ТГ-8. Четыре насоса из восьми питаются от этого генератора, остальные четыре — от обычной сети. Мощность пока не меняется, смотрите лампу «ТГ-8».', b: 'Закрыть пар на ТГ-8', act: () => Sim.cmd.stopTG(S, 1), log: 'Закрыты стопорные клапаны ТГ-8: началось испытание «выбег» (в реальности 01:23:04).' },
  { t: 'Шаг 2. Первый насос на выбеге замедляется', x: 'Генератор теряет обороты, насосы на нём тоже. В игре мы это показываем отключением по одному (в реальности они замедлялись плавно вместе). Расход воды через реактор чуть падает — смотрите плитку «Расход через АЗ».', b: 'Выбег ГЦН-8', act: () => { S.pumps[7].on = false; }, log: 'ГЦН-8 на выбеге: расход через реактор снижается.' },
  { t: 'Шаг 3. Второй насос на выбеге', x: 'Воды становится меньше, она сильнее кипит. Растёт паросодержание — доля пара в каналах. Смотрите плитку «Паросодержание».', b: 'Выбег ГЦН-7', act: () => { S.pumps[6].on = false; }, log: 'ГЦН-7 на выбеге: пара в каналах больше.' },
  { t: 'Шаг 4. Третий насос на выбеге', x: 'Ключевая особенность РБМК: пар поглощает нейтроны хуже воды. Больше пара → больше нейтронов → выше реактивность → выше мощность. Это положительный пустотный эффект. Стержни обычно его гасят, но их почти не осталось.', b: 'Выбег ГЦН-6', act: () => { S.pumps[5].on = false; }, log: 'ГЦН-6 на выбеге: положительный пустотный эффект усиливается.' },
  { t: 'Шаг 5. Четвёртый насос на выбеге', x: 'Все четыре испытательных насоса замедляются. Расход упал заметно, пара прибавляется, и мощность реактора начнёт расти сама. Остановить это нечем — стержней в зоне почти нет.', b: 'Выбег ГЦН-5', act: () => { S.pumps[4].on = false; }, log: 'ГЦН-5 на выбеге: расход минимален.' },
  { t: 'Шаг 6. Ждём: мощность растёт сама', x: 'Следите за «Нейтронной мощностью» и «Реактивностью»: они растут без нашего участия. Когда мощность дойдёт до 10%, симуляция сама встанет на паузу. Можно ускорить время кнопками ×5, ×10 вверху.', b: 'Ждём рост мощности…', wait: S0 => S0.agg.Pn >= 0.10, rec: 'Мощность растёт сама: пара всё больше, поглотителя нет.' },
  { t: 'Шаг 7. Нажать АЗ-5', x: 'В реальности АЗ-5 нажали в 01:23:40, через 36 секунд после начала испытания. Почему именно тогда — в источниках неизвестно (то ли штатное окончание испытания, то ли реакция на рост мощности). В 01:23:43 мощность уже превысила 530 МВт и продолжала расти. Мы нажимаем, когда мощность дошла до ~10%. АЗ-5 — это штатное действие: все стержни (кроме УСП) должны пойти вниз и погасить реакцию. Но у этих стержней на нижнем конце графитовые вытеснители: войдя в зону, они на секунды вытесняют воду и ДОБАВЛЯЮТ реактивность. Дальше время идёт в 10 раз медленнее.', b: '🔴 Нажать АЗ-5', act: () => { Sim.scram(S, 'оператор (АЗ-5)'); warp = 0.1; syncWarp(); }, log: 'АЗ-5 нажата (в реальности 01:23:40).' },
  { t: 'Что происходит: стержни идут вниз…', x: '', b: '', live: true }
];
function chaesStart() { start('chernobyl', chaesBegin); }
function chaesBegin() {
  for (const k of Object.keys(S.prot)) { const on = ['tg', 'level', 'pressure'].includes(k); S.prot[k].blocked = on; const c = document.querySelector(`[data-pr="${k}"]`); if (c) c.checked = on; }
  $('prall').checked = false;
  setSelMode(false);
  chaes = { step: 0, peak: 0, boom: false, done: false };
  warp = 1; paused = false; syncWarp(); chaesLock(true);
  Sim.log(S, 'Режим «Авария на ЧАЭС»: ночь 26.04.1986. Нажимайте кнопки в нижней панели по шагам.', 'warn');
  chaesRender();
}
function chaesRender() {
  const c = chaes; if (!c) return; const st = CH_STEPS[c.step];
  $('chstep').textContent = c.step === 0 ? 'Вступление' : c.step >= 8 ? 'Развязка' : 'Шаг ' + c.step + ' из 7';
  $('chtitle').textContent = st.t; $('chtext').textContent = st.x;
  const go = $('chgo'); go.textContent = st.b; go.style.display = st.live ? 'none' : ''; go.disabled = !!st.wait; go.classList.toggle('pulse', !st.wait && c.step === 7);
}
function chaesLiveLine() {
  return 'Мощность ' + (S.agg.Pn * 100).toFixed(S.agg.Pn < 1 ? 1 : 0) + '% · расход ' + (S.F * 100).toFixed(0) + '% · пар ' + (S.agg.voidAvg * 100).toFixed(0) + '% · ОЗР ' + S.orm.toFixed(1) + ' · реактивность ' + (S.rhoEff / Sim.BETA >= 0 ? '+' : '') + (S.rhoEff / Sim.BETA).toFixed(2) + 'β';
}
function chaesTick() {
  const c = chaes; if (!c) return;
  const st = CH_STEPS[c.step];
  if (S.az5 && c.step < 8) { c.step = 8; c.auto = true; warp = Math.min(warp, 1); paused = false; syncWarp(); chaesRender(); Sim.log(S, 'Защита сработала раньше шага 7: ' + S.az5Reason, 'warn'); return; }
  if (warp > 30) { warp = 30; syncWarp(); }
  $('chlive').textContent = chaesLiveLine();
  S.agg.Pn > c.peak && (c.peak = S.agg.Pn);
  if (st.wait && st.wait(S)) { if (st.rec) Sim.log(S, st.rec, 'warn'); c.step = 7; warp = 1; paused = true; syncWarp(); chaesRender(); $('chtext').textContent = 'Мощность дошла до ' + (S.agg.Pn * 100).toFixed(0) + '% и продолжает расти. ' + CH_STEPS[7].x + ' Симуляция на паузе: прочитайте и нажмите кнопку.'; return; }
  if (st.live) {
    const d = S.t - S.az5T, Pn = S.agg.Pn;
    let t;
    if (S.over) t = 'Взрыв. Разгон на мгновенных нейтронах: вода мгновенно вскипела, топливо разрушилось, давление сорвало плиту реактора. Так был разрушен 4-й блок ЧАЭС: реально было два взрыва с разницей в 2–3 секунды.';
    else if (Pn > 10) t = 'Разгон на мгновенных нейтронах! Реактор уже не управляется, мощность растёт за доли секунды, топливо перегревается.';
    else if (Pn > 1) t = 'Мощность выше номинала и лавинообразно растёт. Вытеснители вошли в нижнюю часть зоны, вытеснили воду и добавили реактивность. Стержни-поглотители ещё слишком высоко, чтобы её погасить.';
    else if (d > 20 && Pn < 0.05) t = 'Реактор заглушён, взрыва не произошло: в момент АЗ-5 мощность и паросодержание были слишком малы. Нажмите «Выйти» или запустите режим ещё раз.';
    else if (d > 2) t = 'Вытеснители входят в нижнюю половину зоны: графит вместо воды. Реактивность растёт, хотя стержни должны её гасить…';
    else t = 'АЗ-5 нажата. Стержни идут вниз, на это им нужно около 18 секунд. В нижней части зоны их нет — там только вода.';
    $('chtext').textContent = (c.auto ? 'АЗ-5 сработала автоматически: ' + S.az5Reason + '. ' : '') + t;
    if (S.over && !c.boom) { c.boom = true; warp = 1; syncWarp(); Sim.log(S, 'Взрыв реактора.', 'crit'); }
  }
}
$('chgo').onclick = () => {
  const c = chaes; if (!c) return; const st = CH_STEPS[c.step];
  if (st.wait && !c.ready) return;
  paused = false; syncWarp();
  if (st.act) st.act();
  if (st.log) Sim.log(S, st.log, st.log.indexOf('АЗ-5') >= 0 ? 'crit' : 'warn');
  c.ready = false; c.step++; chaesRender();
};
$('chaes').onclick = chaesStart;
$('over-log').onclick = () => $('cplog').onclick();
$('chstop').onclick = () => { chaesStop(); paused = false; syncWarp(); Sim.log(S, 'Выход из пошагового режима: реактор продолжает работать как есть.', 'info'); };
$('scn').onchange = () => start($('scn').value);
$('restart').onclick = () => start($('scn').value);
$('over-b').onclick = () => start($('scn').value);

/* ---------- самописцы ---------- */
function chart(id, series, opt) {
  const c = $(id), g = c.getContext('2d'), W = c.width, H = c.height, pad = 22;
  g.clearRect(0, 0, W, H); g.fillStyle = '#0a0e12'; g.fillRect(0, 0, W, H);
  if (hist.length < 2) return;
  g.font = '10px sans-serif';
  const t0 = hist[0].t, t1 = hist[hist.length - 1].t, span = Math.max(t1 - t0, 1e-6);
  for (let s = 0; s < series.length; s++) {
    const se = series[s]; const vals = hist.map(h => se.f(h));
    let lo = se.lo, hi = se.hi;
    if (lo === undefined) { lo = Math.min(...vals); hi = Math.max(...vals); if (hi - lo < 1e-9) { hi += 1; lo -= 1; } const m = (hi - lo) * 0.1; lo -= m; hi += m; }
    if (s === 0) {
      g.strokeStyle = '#1b2530'; g.fillStyle = '#5d6d7c';
      for (let k = 0; k <= 4; k++) { const y = 4 + (H - 8) * k / 4; g.beginPath(); g.moveTo(pad, y); g.lineTo(W, y); g.stroke();
        const v = hi - (hi - lo) * k / 4; g.fillText(opt.fmt ? opt.fmt(v) : v.toPrecision(2), 1, y + 3); }
    }
    g.strokeStyle = se.col; g.lineWidth = 1.5; g.beginPath();
    vals.forEach((v, k) => { const x = pad + (W - pad) * (hist[k].t - t0) / span, y = 4 + (H - 8) * (1 - (v - lo) / (hi - lo)); k ? g.lineTo(x, y) : g.moveTo(x, y); });
    g.stroke();
  }
  g.fillStyle = '#5d6d7c'; g.fillText('−' + fmtDur(span), pad + 2, H - 1);
}
const fmtDur = s => s < 120 ? s.toFixed(0) + ' с' : s < 7200 ? (s / 60).toFixed(0) + ' мин' : (s / 3600).toFixed(1) + ' ч';
function drawCharts() {
  chart('c1', [{ f: h => Math.log10(Math.max(h.pn, 1e-9)), lo: -9, hi: 2.3, col: '#4aa3ff' }], { fmt: v => '1e' + v.toFixed(0) });
  chart('c2', [{ f: h => h.rho, col: '#ff7b7b' }], { fmt: v => v.toFixed(2) });
  chart('c3', [{ f: h => h.p, col: '#ffb347' }, { f: h => h.l / 10, col: '#4fd8e8' }], { fmt: v => v.toFixed(1) });
  chart('c4', [{ f: h => h.pe, lo: 0, hi: 1500, col: '#3ddc84' }, { f: h => h.f, lo: 0, hi: 150, col: '#4fd8e8' }], { fmt: v => v.toFixed(0) });
}

/* ---------- обновление интерфейса ---------- */
const fm = (v, d) => v.toFixed(d);
function setS(id, cls) { const e = $(id); e.classList.remove('bad', 'warn', 'good'); if (cls) e.classList.add(cls); }
const clock = t => { t = Math.floor(t); return [t / 3600 | 0, (t / 60 | 0) % 60, t % 60].map(x => String(x).padStart(2, '0')).join(':'); };

function updateUi() {
  const d = Sim.derive(S), a = S.agg;
  const pn = a.Pn * 100;
  $('v-pn').textContent = pn >= 1 ? fm(pn, 1) : pn >= 0.001 ? fm(pn, 3) : pn.toExponential(1);
  $('b-pn').style.width = Math.max(0, Math.min(100, (Math.log10(Math.max(a.Pn, 1e-9)) + 9) / 9.2 * 100)) + '%';
  setS('s-pn', pn > 115 ? 'bad' : pn > 105 ? 'warn' : null);
  $('v-pth').textContent = d.pth.toFixed(0); $('v-pe').textContent = d.pe.toFixed(0);
  const rb = d.rho / Sim.BETA;
  $('v-rho').textContent = (rb >= 0 ? '+' : '') + rb.toFixed(2); $('v-pcm').textContent = (d.rho * 1e5).toFixed(0) + ' pcm' + (rb > 1 ? ' · ПРОМПТ-КРИТ' : '');
  setS('s-rho', rb > 1 ? 'bad' : rb > 0.3 ? 'warn' : null);
  const per = S.period;
  $('v-per').textContent = !isFinite(per) || Math.abs(per) > 9999 ? '∞' : per.toFixed(0);
  setS('s-per', isFinite(per) && per > 0 && per < 10 ? 'bad' : isFinite(per) && per > 0 && per < 30 ? 'warn' : null);
  $('v-orm').textContent = d.orm.toFixed(1); setS('s-orm', d.orm < 8 ? 'bad' : d.orm < 15 ? 'warn' : 'good');
  $('v-p').textContent = S.P.toFixed(2);
  { const pp = Math.max(0, S.P / 11.5 * 100); $('p-sub').textContent = pp.toFixed(0) + '% до разрушения контура (100% = 11,5 МПа)'; $('b-p').style.width = Math.min(100, pp) + '%'; $('b-p').style.background = pp > 85 ? 'var(--crit)' : pp > 72 ? 'var(--warn)' : 'var(--ok)';
    setS('s-p', pp > 85 ? 'bad' : S.P > 8.0 || S.P < 5.5 ? 'warn' : null); }
  $('v-l').textContent = S.L.toFixed(0); setS('s-l', S.L < 30 || S.L > 75 ? 'warn' : null);
  $('v-f').textContent = (S.F * 100).toFixed(0); setS('s-f', S.F < 0.5 && a.Pn > 0.05 ? 'bad' : null);
  $('v-v').textContent = (a.voidAvg * 100).toFixed(0);
  {
    let xs = 0, nf = 0; for (const i of Sim.FUEL) if (!S.dead[i]) { xs += S.xe[i]; nf++; }
    const xa = xs / Math.max(nf, 1), n = a.Pn, xeq = n * 1.209 / (0.209 + n);
    const pit = Math.max(0, (xa - xeq) / 2.17 * 100); S.pitNow = pit;
    if (!pitPrev || S.t < pitPrev.t) pitPrev = { t: S.t, x: xa, slope: 0 };
    else if (S.t - pitPrev.t >= 30) { pitPrev = { t: S.t, x: xa, slope: (xa - pitPrev.x) / (S.t - pitPrev.t) * 3600 }; }
    const sl = pitPrev.slope;
    $('v-pit').textContent = pit.toFixed(0); $('b-pit').style.width = Math.min(100, pit) + '%';
    let st = pit < 3 ? 'отравления нет' : sl > 0.02 ? 'нарастает ▲' : sl < -0.02 ? 'распадается ▼' : 'около максимума';
    $('pit-sub').textContent = st + ' · Xe ' + (-xa * 0.016 / Sim.BETA).toFixed(1) + 'β';
    setS('s-pit', pit > 60 ? 'bad' : pit > 25 ? 'warn' : null);
  }
  $('v-t').textContent = a.tfMax.toFixed(0); setS('s-t', a.tfMax > 1500 ? 'bad' : a.tfMax > 1000 ? 'warn' : null);
  $('clock').textContent = clock(S.t); $('eff').textContent = paused ? '(пауза)' : '(×' + effWarp.toFixed(effWarp < 10 ? 1 : 0) + ')';

  // аннунциатор
  const lamps = [
    ['АЗ-5', S.az5 ? 'crit' : ''], ['ПРОМПТ', rb > 0.9 ? 'crit' : ''], ['ОЗР < 15', d.orm < 8 ? 'crit' : d.orm < 15 ? 'warn' : ''],
    ['МОЩНОСТЬ >105%', pn > 118 ? 'crit' : pn > 105 ? 'warn' : ''], ['ДАВЛЕНИЕ', S.P > 8.2 ? 'crit' : S.P > 7.6 || S.P < 5.5 ? 'warn' : ''],
    ['УРОВЕНЬ БС', S.L < 25 || S.L > 80 ? 'crit' : S.L < 35 || S.L > 70 ? 'warn' : ''], ['РАСХОД ГЦН', S.F < 0.4 && a.Pn > 0.05 ? 'crit' : S.F < 0.7 && a.Pn > 0.05 ? 'warn' : ''],
    ['КАВИТАЦИЯ ГЦН', S.cav < 0.98 ? 'warn' : ''], ['ВАКУУМ', S.cp > 30 ? 'crit' : S.cp > 12 ? 'warn' : ''],
    ['ТГ-7', S.tg[0].st === 'tripped' ? 'crit' : S.tg[0].st === 'online' ? 'ok' : ''], ['ТГ-8', S.tg[1].st === 'tripped' ? 'crit' : S.tg[1].st === 'online' ? 'ok' : ''],
    ['СЕТЬ', S.gridOK ? '' : 'crit'], ['T ТОПЛИВА', a.tfMax > 1500 ? 'crit' : a.tfMax > 1000 ? 'warn' : ''], ['АР НА УПОРЕ', S.ar.on && S.ar.sat ? 'warn' : ''],
    ['РАЗРУШ. КАНАЛОВ ' + S.deadCount, S.deadCount ? 'crit' : '']
  ];
  $('ann').innerHTML = lamps.map(l => `<span class="lamp ${l[1]}">${l[0]}</span>`).join('');

  // СУЗ
  $('azreset').disabled = !S.az5; $('azinfo').textContent = S.az5 ? 'СРАБОТАЛА: ' + S.az5Reason : 'защита не сработала';
  $('azinfo').style.color = S.az5 ? 'var(--crit)' : '';
  $('rrf').textContent = (avgPos('RR') * 100).toFixed(0) + '%';
  const mvA = t => { const a = S.rods.filter(r => r.type === t); const v = a.reduce((s, r) => s + (r.mv || 0), 0) / a.length; return Math.abs(v) > 0.003 ? (v > 0 ? ' ▼' : ' ▲') : ''; };
  { const p = avgPos('AR') * 100, el = $('arpct'), edge = p < 20 || p > 80, hit = S.ar.on && S.ar.sat;
    el.textContent = p.toFixed(0) + '%'; el.style.color = hit ? 'var(--crit)' : edge ? 'var(--warn)' : 'var(--ok)';
    $('arbar').style.width = p + '%'; $('arbar').style.background = hit ? 'var(--crit)' : edge ? 'var(--warn)' : 'var(--ok)';
    $('arlim').textContent = hit ? 'НА УПОРЕ' : edge ? 'у края' : 'норма'; $('arlim').style.color = el.style.color; }
  $('arf').textContent = (avgPos('AR') * 100).toFixed(0) + '%' + mvA('AR'); $('larf').textContent = (avgPos('LAR') * 100).toFixed(0) + '%' + mvA('LAR'); $('uspf').textContent = (avgPos('USP') * 100).toFixed(0) + '%';
  const ar = $('ar'); ar.textContent = S.ar.on ? 'АР ВКЛ (уст. ' + (S.ar.sp * 100).toFixed(0) + '%) · выключить' : 'АР выкл · ВКЛЮЧИТЬ'; ar.style.opacity = !S.ar.on && (S.agg.Pn < 0.02 || S.az5) ? 0.55 : 1; ar.title = !S.ar.on && S.agg.Pn < 0.02 ? 'Недоступно: мощность ниже 2%' : ''; ar.classList.toggle('on', S.ar.on);
  const lr = $('lar'); lr.textContent = 'ЛАР: ' + (S.lar.on ? 'вкл' : 'выкл'); lr.classList.toggle('on', S.lar.on);
  if (S.az5 && performance.now() - azCoverT > 0) { /* крышка остаётся открытой */ }
  else if (azCoverT && performance.now() - azCoverT > 6000) { $('azcover').classList.remove('open'); azCoverT = 0; }

  // насосы
  S.pumps.forEach((p, k) => {
    $('pp' + k).style.width = (p.s * 100).toFixed(0) + '%';
    const b = $('pb' + k); b.textContent = p.on ? 'выкл' : 'вкл'; b.classList.toggle('on', p.on);
    $('ps' + k).textContent = p.src === 'grid' ? 'С' : 'Г'; $('ps' + k).classList.toggle('warn', p.src === 'tg');
  });
  const g = $('grid'); g.textContent = 'Внешняя сеть: ' + (S.gridOK ? 'есть' : 'ПОТЕРЯНА'); g.classList.toggle('on', S.gridOK); g.classList.toggle('danger', !S.gridOK);
  const ec = $('eccs'); ec.textContent = 'САОР: ' + (S.eccs.on ? 'вкл' : 'выкл'); ec.classList.toggle('warn', S.eccs.on); $('eccst').textContent = S.eccs.tank.toFixed(0);

  // контур
  $('bruauto').textContent = S.bru.auto ? 'авто' : 'ручн.'; $('bruauto').classList.toggle('on', S.bru.auto); $('bru').disabled = S.bru.auto;
  $('bruv').textContent = (S.bru.v / 0.3 * 100).toFixed(0) + '%'; $('brublk').classList.toggle('warn', S.bru.blocked); $('brublk').textContent = S.bru.blocked ? 'блок. ✔' : 'блок.';
  $('feedauto').textContent = S.feed.auto ? 'авто' : 'ручн.'; $('feedauto').classList.toggle('on', S.feed.auto); $('feed').disabled = S.feed.auto;
  $('feedv').textContent = (S.feed.cur * 100).toFixed(0) + '%';
  $('fpn').textContent = S.feed.n; $('cwn').textContent = S.cw;
  const stm = S.tg[0].f + S.tg[1].f;
  $('stm').textContent = (stm * 100).toFixed(0); $('bruf').textContent = (S.bru.v * 100).toFixed(0); $('relf').textContent = (S.relief * 100).toFixed(0);
  $('cpv').textContent = S.cp.toFixed(0); $('subv').textContent = S.sub.toFixed(0);

  // ТГ
  const stName = { stopped: 'остановлен', run: 'разворот', online: 'в работе', tripped: 'ОТКЛЮЧЁН' };
  S.tg.forEach((t, k) => {
    const st = $('tst' + k); st.textContent = stName[t.st]; st.className = 'st ' + t.st;
    $('trpm' + k).textContent = ((t.w || 0) * 3000).toFixed(0); $('tv' + k).textContent = (t.v * 100).toFixed(0) + '%';
    $('tpe' + k).textContent = t.pe.toFixed(0) + ' МВт';
    $('tgen' + k).textContent = t.gen === 'grid' ? 'в сети' : t.gen === 'house' ? 'на с.н.' : 'откл.';
    const mb = $('tmode' + k); mb.textContent = t.mode === 'pressure' ? 'давление' : 'нагрузка'; mb.classList.toggle('on', t.mode === 'load');
    $('tspv' + k).textContent = t.sp.toFixed(0) + ' МВт'; $('tsp' + k).disabled = t.mode !== 'load';
    $('tcause' + k).textContent = t.st === 'tripped' ? 'причина: ' + t.cause : '';
  });
  syncSliders();
  for (const key of Object.keys(S.prot)) $('pd-' + key).classList.toggle('on', S.prot[key].lamp);

  // журнал
  if ((S.logN || 0) !== logLen) {   /* считаем по logN: сам список ограничен 300 записями, его длина перестаёт меняться */
    if (logLen >= 0) for (const l of S.log.slice(-Math.min(S.log.length, S.logN - logLen))) if (l.lvl === 'warn' || l.lvl === 'crit') toast(l.msg, l.lvl);
    logLen = S.logN || 0;
    $('log').innerHTML = S.log.slice(-80).reverse().map(l => `<div class="${l.lvl}"><span class="t">${clock(l.t)}</span>${esc(l.msg)}</div>`).join('');
  }
  renderSel(false);
}

function checkOver() {
  if (!S.over || $('over').classList.contains('show')) return;
  const f = $('flash'); f.style.transition = 'none'; f.style.opacity = '1'; setTimeout(() => { f.style.transition = 'opacity 1.6s'; f.style.opacity = '0'; }, 40);
  if (S.over === 'pressure') { $('over-t').textContent = 'РАЗРУШЕНИЕ КОНТУРА'; $('over-m').textContent = 'Давление в контуре превысило прочность: разрыв КМПЦ.'; }
  else { $('over-t').textContent = 'РЕАКТОР РАЗРУШЕН'; $('over-m').textContent = 'Разгон на мгновенных нейтронах: перегрев и разрушение топливных каналов, паровой взрыв. Время работы: ' + clock(S.t) + '. Причина АЗ-5: ' + (S.az5Reason || 'не срабатывала') + '.'; }
  if (chaes) { chaes.step = 8; chaesRender(); chaesTick();   /* после взрыва основной цикл её уже не вызывает */
    $('over-t').textContent = 'ВЗРЫВ ЧЕТВЁРТОГО БЛОКА ЧАЭС'; $('over-m').innerHTML = 'Цепочка причин:<br>1. ОЗР в разы ниже нормы 15 (в реальности около 6–8, в модели ≈ 4): почти все стержни были выведены.<br>2. Выбег насосов → меньше воды → больше пара → рост мощности (положительный пустотный эффект).<br>3. АЗ-5: графитовые вытеснители на концах стержней вошли в зону и добавили реактивность.<br>4. Разгон на мгновенных нейтронах и взрыв.<br><small>В реальности стержни остановились примерно на полпути: опорная плита сорвалась и заклинила их. Причины аварии до сих пор обсуждаются: отчёт INSAG-7 выделяет конструкцию (положительный эффект АЗ-5), Дятлов с этим спорит. В модели положительный эффект АЗ-5 никак не усилен: он получается из геометрии (поглотитель сверху, вытеснитель снизу, активная зона по высоте разбита на 7 слоёв). Величина эффекта (около +1,2β) подобрана по порядку величины и не является точным данным.</small>'; }
  $('over').classList.add('show');
}

function frame(ts) {
  requestAnimationFrame(frame);
  if (!S) return;
  const dt = Math.min(0.1, (ts - lastTs) / 1000 || 0.016); lastTs = ts;
  if (!paused && !S.over) {
    if (S.warpReq) { const why = S.warpReq; S.warpReq = false; if (warp > 1) { warp = 1; syncWarp(); if (S.t - (S._wt || -99) > 5) { S._wt = S.t; toast(why === 'sat' ? 'АР упёрлись в край диапазона — скорость ×1. Выводите УСП/ЛАР (или вводите РР), пока АР на упоре, ускорять нельзя.' : 'АР у края диапазона — скорость сброшена на ×1. Выводите УСП/ЛАР (или вводите РР).', 'warn'); } } }
    chaesTick();
    /* модель шагает по 0,01–0,04 с: лишнее или недостающее время переносим на следующий кадр, иначе ×1 шёл бы быстрее часов */
    carry += dt * warp;
    let done = 0;
    if (carry > 1e-9) { done = Sim.advance(S, carry, warp >= 100 ? 13 : 11, warp >= 30); carry = Math.min(carry - done, 0); }
    effWarp = effWarp * 0.9 + 0.1 * (done / dt);
    recSample();
  }
  if (ts - lastUi > 100) { lastUi = ts; updateUi(); syncGroup(); }
  if (ts - lastChart > 250 && !paused && !S.over) {
    lastChart = ts;
    hist.push({ t: S.t, pn: S.agg.Pn * 100, rho: S.rhoEff / Sim.BETA, p: S.P, l: S.L, pe: S.pe, f: S.F * 100 });
    if (hist.length > MAXH) hist.shift();
    drawCharts();
  }
  if (!(warp >= 100 && !paused) || (frameN++ % 3) === 0) { if (viewMode === 'map') drawMap(); else draw3D(); }
  checkOver();
}
/* ---------- сохранения ---------- */
/* настройки интерфейса, которых нет в состоянии модели */
function uiDump() {
  return { warp, layer, view: { mode: viewMode, yaw, pitch, zoom, cut }, selCell, selMode, picked: [...picked], typeOn: { ...typeOn }, arsp: +$('arsp').value, arTouched,
    chaes: chaes && { step: chaes.step, peak: chaes.peak, boom: !!chaes.boom, auto: !!chaes.auto, text: $('chtext').textContent }, hist: hist.slice(), pitPrev: pitPrev && { ...pitPrev },
    rec: { rows: rec.rows, events: rec.events, step: rec.step, next: rec.next, logN: rec.logN } };
}
/* каждое поле проверяем: чего нет или что испорчено, остаётся по умолчанию */
function uiLoad(u) {
  const num = (v, a, b, d) => typeof v === 'number' && v >= a && v <= b ? v : d, obj = v => v && typeof v === 'object' ? v : {};
  if (Object.prototype.hasOwnProperty.call(LAYERS, u.layer)) document.querySelector(`#layers button[data-l="${u.layer}"]`).click();
  const v = obj(u.view); if (['map', 'iso', 'side'].includes(v.mode)) { setView(v.mode); yaw = num(v.yaw, -1e4, 1e4, yaw); pitch = num(v.pitch, -0.2, 1.5, pitch); zoom = num(v.zoom, 0.5, 3, 1); cut = !!v.cut; $('cut3').classList.toggle('on', cut); }
  $('arsp').value = num(u.arsp, 0, 200, S.ar.sp * 100); $('arspv').textContent = $('arsp').value + '%'; arTouched = !!u.arTouched;
  const fin = o => o && typeof o === 'object' && Object.values(o).every(x => typeof x === 'number' && isFinite(x));
  if (Array.isArray(u.hist)) for (const p of u.hist.slice(-MAXH)) if (fin(p) && ['t', 'pn', 'rho', 'p', 'l', 'pe', 'f'].every(k => k in p)) hist.push({ ...p });
  if (fin(u.pitPrev) && ['t', 'x', 'slope'].every(k => k in u.pitPrev)) pitPrev = { ...u.pitPrev };
  const r = obj(u.rec);
  if (Array.isArray(r.rows) && Array.isArray(r.events)) {
    rec.rows = r.rows.filter(x => Array.isArray(x) && x.length === REC_COLS.length).slice(-1600); rec.events = r.events.filter(e => e && typeof e === 'object' && typeof e.msg === 'string').slice(-600);
    rec.step = num(r.step, 1, 1e6, 2); rec.next = num(r.next, 0, 1e12, S.t); rec.logN = num(r.logN, 0, S.logN, S.logN);
  }
  const c = u.chaes;
  if (c && typeof c === 'object' && S.name === 'chernobyl' && Number.isInteger(c.step) && c.step >= 0 && c.step < CH_STEPS.length) {
    chaes = { step: c.step, peak: num(c.peak, 0, 1e9, 0), boom: !!c.boom, auto: !!c.auto }; chaesLock(true); chaesRender(); if (typeof c.text === 'string') $('chtext').textContent = c.text;
  } else if (u.selMode && viewMode === 'map') {
    setSelMode(true); for (const id of Array.isArray(u.picked) ? u.picked : []) if (S.rods.some(x => x.id === id)) picked.add(id);
    for (const t in typeOn) typeOn[t] = obj(u.typeOn)[t] !== false; syncGroup(true);
  }
  if (Number.isInteger(u.selCell) && Sim.KIND[u.selCell] && !selMode) { selCell = u.selCell; $('selbox').classList.remove('hid'); renderSel(true); }
  warp = [0.1, 1, 2, 5, 10, 30, 100, 300, 1000].includes(u.warp) && (u.warp >= 1 || chaes) ? u.warp : 1;
}
let savesWasPaused = false;
const savesMsg = (t, lvl) => { $('sv-msg').textContent = t; $('sv-msg').className = lvl || ''; };
const scnName = n => { const o = $('scn').querySelector(`option[value="${n}"]`); return o ? o.textContent.split(':')[0] : n; };
const autoName = () => `${scnName(S.name)}, ${(S.agg.Pn * 100).toPrecision(3)}%, ${clock(S.t)}`;
const makeSave = () => Save.make(S, uiDump(), $('sv-name').value.trim() || autoName());
function savesOpen() {
  if (loading || !S || $('saves').classList.contains('show')) return;
  savesWasPaused = paused; paused = true; syncWarp();   /* пока окно открыто, время стоит */
  $('sv-name').value = ''; $('sv-name').placeholder = autoName(); savesMsg(''); $('sv-now').disabled = $('sv-file').disabled = !!S.over;
  $('saves').classList.add('show'); savesList();
}
function savesClose() { $('saves').classList.remove('show'); paused = savesWasPaused; syncWarp(); }
async function savesList() {
  const box = $('sv-list');
  try {
    const all = await Save.store.all(); box.textContent = all.length ? '' : 'Сохранений пока нет.';
    for (const s of all) {
      const row = document.createElement('div'); row.className = 'sv'; row.dataset.id = s.id;
      const t = document.createElement('div'); t.className = 'svt'; const b = document.createElement('b'); b.textContent = s.name;
      const i = document.createElement('small'); i.textContent = `${new Date(s.savedAt).toLocaleString('ru')} · ${(s.blob.size / 1e6).toFixed(1)} МБ`; t.append(b, i); row.append(t);
      const btn = (txt, cls, f) => { const e = document.createElement('button'); e.textContent = txt; e.className = cls; e.onclick = () => f(e); row.append(e); };
      btn('Загрузить', 'svl', () => applySave(s.blob, s.name));
      btn('В файл', 'svf', () => download(s.blob, s.name));
      btn('Удалить', 'svd', async e => { if (!e.dataset.ask) { e.dataset.ask = 1; e.textContent = 'Точно удалить?'; e.classList.add('danger'); return; } try { await Save.store.del(s.id); savesMsg('Удалено: ' + s.name); } catch (x) { savesMsg('Не удалось удалить: ' + x.message, 'bad'); } savesList(); });
      box.append(row);
    }
  } catch (e) { box.textContent = 'Браузер не даёт хранить сохранения на этой странице. Сохраняйте в файл.'; }
}
function download(blob, name) {
  const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = 'rbmk ' + name.replace(/[^\wа-яё.,% -]+/gi, '-').slice(0, 60) + '.rbmk'; document.body.append(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 10000);
}
async function applySave(blob, name) {
  let d; try { d = await Save.unpack(blob); } catch (e) { savesMsg(e.message, 'bad'); return false; }
  chaesStop(); setSelMode(false); carry = 0;
  mount(d.S, false); uiLoad(d.ui);
  $('saves').classList.remove('show'); paused = true; effWarp = warp; syncWarp(); sizeMap(); updateUi(); if (hist.length > 1) drawCharts();
  toast('Загружено: ' + (d.name || name || 'сохранение') + '. Время стоит на паузе: чтобы продолжить, выберите скорость.', 'info');
  return true;
}
$('saveb').onclick = savesOpen; $('over-load').onclick = savesOpen; $('sv-x').onclick = savesClose;
$('sv-now').onclick = async () => { const d = makeSave(); $('sv-now').disabled = true; try { await Save.store.put(d); savesMsg('Сохранено в браузере: ' + d.name, 'ok'); $('sv-name').value = ''; } catch (e) { savesMsg('Не удалось сохранить в браузере: ' + e.message + '. Сохраните в файл.', 'bad'); } $('sv-now').disabled = false; savesList(); };
$('sv-name').onkeydown = e => { if (e.key === 'Enter' && !$('sv-now').disabled) $('sv-now').click(); };
$('sv-file').onclick = async () => { const d = makeSave(); try { download(await Save.pack(d), d.name); savesMsg('Файл сохранён в загрузки: ' + d.name, 'ok'); } catch (e) { savesMsg('Не удалось создать файл: ' + e.message, 'bad'); } };
$('sv-open').onclick = () => $('sv-in').click();
$('sv-in').onchange = async e => { const f = e.target.files[0]; if (f) await applySave(f, f.name); e.target.value = ''; };

window.addEventListener('resize', sizeMap);
new ResizeObserver(() => requestAnimationFrame(sizeMap)).observe($('mapwrap'));
window.__rbmk = { get S() { return S; }, Sim };
addSteppers(); decorate(); setView('map'); drawLegend(); syncWarp(); start('power');
requestAnimationFrame(frame);
})();
