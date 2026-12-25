'use strict';
// 원고 화면, 자세 스케치 창, 부분 수정 창입니다.

// ---------- 원고 ----------
let paper = null, view = 1, pageZoom = 1, drag = null, paintAsk = 0;
onPicture = () => { repaint(); if (S.tab === 'ink') inkPaint(); };
function repaint() { if (!paper?.isConnected) return; cancelAnimationFrame(paintAsk); paintAsk = requestAnimationFrame(paint); }
const page = () => S.work.pages[S.page];
function paint() {
  const g = paper.getContext('2d'), pg = page(), w = S.work;
  const cells = drawPage(g, pg, w, view, { empty(g, p, c, i) {
    if (hasInk(p)) { g.fillStyle = '#fff'; g.fillRect(c.x, c.y, c.w, c.h); drawInk(g, pg); return; }
    g.fillStyle = pg.dark ? '#aaa' : '#6b746f'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.font = '19px "Malgun Gothic",sans-serif';
    const all = wrap(g, p.scene || '장면을 적어 주세요', c.w * .8).slice(0, 6); all.forEach((l, k) => g.fillText(l, c.x + c.w / 2, c.y + c.h / 2 + (k - all.length / 2) * 27));
  } });
  const i = pg.panels.findIndex(p => p.id === S.sel), accent = '#1f9e80';
  g.setLineDash([]);
  if (cells[i]) { g.strokeStyle = accent; g.lineWidth = 6; polygon(g, shapeOf(cells[i], pg.panels[i])); g.stroke(); }
  if (S.job) pg.panels.forEach((p, k) => {
    const st = jobState(p.id), c = cells[k]; if (!st || !c) return;
    const x = c.x + c.w / 2, y = c.y + c.h / 2, r = Math.min(46, c.h * .3, c.w * .3), part = st === 'now' ? S.job.part || 0 : 0;
    g.beginPath(); g.arc(x, y, r + 9, 0, 7); g.fillStyle = '#111d'; g.fill();
    g.lineWidth = 7; g.strokeStyle = '#ffffff38'; g.beginPath(); g.arc(x, y, r, 0, 7); g.stroke();
    if (part) { g.strokeStyle = '#6fc3aa'; g.beginPath(); g.arc(x, y, r, -Math.PI / 2, -Math.PI / 2 + part * Math.PI * 2); g.stroke(); }
    g.fillStyle = '#fff'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.font = `700 ${Math.round(r * .52)}px "Malgun Gothic",sans-serif`; g.fillText(st === 'wait' ? '대기' : jobText(), x, y);
  });
  const b = bubbleById(S.bub), at = pg.panels.findIndex(p => p.bubbles.includes(b));
  if (b && cells[at]) {
    const f = fitBubble(g, b), [cx, cy] = centerOf(b, cells[at]);
    g.save(); g.translate(cx, cy); g.rotate((b.rot || 0) * Math.PI / 180); g.lineWidth = 2; g.setLineDash([6, 5]); g.strokeStyle = accent; g.strokeRect(-f.w / 2, -f.h / 2, f.w, f.h); g.setLineDash([]); g.restore();
    for (const q of handles(g, b, cells[at])) { g.beginPath(); g.arc(q.x, q.y, 8, 0, 7); g.fillStyle = q.k === 'tail' ? '#fff' : accent; g.strokeStyle = accent; g.lineWidth = 3; g.fill(); g.stroke(); }
  }
}
function handles(g, b, cell) {
  const f = fitBubble(g, b), [cx, cy] = centerOf(b, cell), a = (b.rot || 0) * Math.PI / 180, turn = (x, y) => ({ x: cx + x * Math.cos(a) - y * Math.sin(a), y: cy + x * Math.sin(a) + y * Math.cos(a) });
  const out = [{ k: 'size', ...turn(f.w / 2, f.h / 2) }];
  if (b.tail) out.push({ k: 'tail', ...turn(b.tail.x, b.tail.y) });
  if (b.kind === '효과음') out.push({ k: 'rot', ...turn(0, -f.h / 2 - 26) });
  return out;
}
const spot = e => { const r = paper.getBoundingClientRect(); return { x: (e.clientX - r.left) / r.width * PW, y: (e.clientY - r.top) / r.height * PW * S.work.ratio }; };
function inPoly(p, pts) { let c = false; for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) if (pts[i][1] > p.y !== pts[j][1] > p.y && p.x < (pts[j][0] - pts[i][0]) * (p.y - pts[i][1]) / (pts[j][1] - pts[i][1]) + pts[i][0]) c = !c; return c; }
function hit(p) {
  const pg = page(), { cells, edges } = cellsOf(pg, S.work), g = paper.getContext('2d'), near = (a, r) => Math.hypot(a.x - p.x, a.y - p.y) < r;
  const b = bubbleById(S.bub), at = pg.panels.findIndex(x => x.bubbles.includes(b));
  if (b && cells[at]) { const q = handles(g, b, cells[at]).find(q => near(q, 15)); if (q) return { t: q.k, b, cell: cells[at] }; }
  for (let i = pg.panels.length - 1; i >= 0; i--) for (const b of [...pg.panels[i].bubbles].reverse()) {
    if (!cells[i]) continue;
    const f = fitBubble(g, b), [cx, cy] = centerOf(b, cells[i]), a = -(b.rot || 0) * Math.PI / 180, dx = p.x - cx, dy = p.y - cy, x = dx * Math.cos(a) - dy * Math.sin(a), y = dx * Math.sin(a) + dy * Math.cos(a);
    if (Math.abs(x) < f.w / 2 && Math.abs(y) < f.h / 2) return { t: 'bubble', b, panel: pg.panels[i], cell: cells[i] };
  }
  const e = edges.find(e => e.kind === 'row' ? Math.abs(p.y - e.y) < GAP_Y / 2 + 2 && p.x > MARGIN && p.x < PW - MARGIN : Math.abs(p.x - e.x) < GAP_X / 2 + 4 && p.y > e.y && p.y < e.y + e.h);
  if (e) return { t: 'edge', e };
  const i = cells.findIndex((c, k) => inPoly(p, shapeOf(c, pg.panels[k])));
  return i >= 0 && pg.panels[i] ? { t: 'panel', panel: pg.panels[i], cell: cells[i] } : { t: '' };
}
function pagerEvents() {
  const cursor = { size: 'nwse-resize', tail: 'crosshair', rot: 'grab', bubble: 'move', panel: 'pointer' };
  paper.onpointerdown = e => {
    if (e.button) return;
    const p = spot(e), q = hit(p); paper.focus({ preventScroll: true }); paper.setPointerCapture(e.pointerId);
    const was = S.sel, wasB = S.bub;
    drag = { ...q, from: p, moved: false };
    if (q.t === 'bubble') { S.bub = q.b.id; S.sel = q.panel.id; Object.assign(drag, { x: q.b.x, y: q.b.y }); }
    else if (q.t === 'panel') { S.bub = null; S.sel = q.panel.id; drag.pan = was === q.panel.id && !wasB; drag.fit = { x: .5, y: .5, s: 1, ...q.panel.fit }; }
    else if (q.t === '') S.sel = S.bub = null;
    else if (q.t === 'edge') drag.rows = structuredClone(page().rows);
    if (was !== S.sel || wasB !== S.bub) inspector();
    paint();
  };
  paper.onpointermove = e => {
    const p = spot(e);
    if (!drag) { const q = hit(p); paper.style.cursor = q.t === 'edge' ? (q.e.kind === 'row' ? 'ns-resize' : 'ew-resize') : cursor[q.t] || 'default'; return; }
    const dx = p.x - drag.from.x, dy = p.y - drag.from.y, { b, cell, t } = drag;
    if (!drag.moved && Math.hypot(dx, dy) < 4) return;
    drag.moved = true;
    if (t === 'bubble') { b.x = Math.max(-.1, Math.min(1.1, drag.x + dx / cell.w)); b.y = Math.max(-.1, Math.min(1.1, drag.y + dy / cell.h)); b.moved = true; }
    if (b && t !== 'bubble') {
      const [cx, cy] = centerOf(b, cell), a = -(b.rot || 0) * Math.PI / 180, ux = p.x - cx, uy = p.y - cy, lx = ux * Math.cos(a) - uy * Math.sin(a), ly = ux * Math.sin(a) + uy * Math.cos(a);
      if (t === 'tail') b.tail = { x: lx, y: ly };
      if (t === 'rot') { b.rot = Math.round(Math.atan2(uy, ux) * 180 / Math.PI + 90); if (Math.abs(b.rot) < 3) b.rot = 0; }
      if (t === 'size') { if (b.kind === '효과음') { const f = fitBubble(paper.getContext('2d'), b); b.size = Math.max(16, Math.min(400, f.size * Math.max(.2, lx * 2 / f.w))); } else { b.w = Math.max(50, lx * 2); b.h = Math.max(34, ly * 2); } b.moved = true; }
    }
    if (t === 'edge') {
      const rows = page().rows, { e } = drag, old = drag.rows;
      if (e.kind === 'row') { const d = dy / e.inH * e.sumH, a = old[e.ri].h + d, c = old[e.ri + 1].h - d, min = e.sumH * .08; if (a > min && c > min) { rows[e.ri].h = a; rows[e.ri + 1].h = c; } }
      else { const d = dx / e.usable * e.sum, a = old[e.ri].cols[e.a] + d, c = old[e.ri].cols[e.b] - d, min = e.sum * .12; if (a > min && c > min) { rows[e.ri].cols[e.a] = a; rows[e.ri].cols[e.b] = c; } }
    }
    if (t === 'panel' && drag.pan) {
      const im = picture(drag.panel.imgs[drag.panel.cur]); if (!im) return;
      const q = placeOf(cell, im, drag.fit), mv = (v, d, room) => Math.abs(room) < 1 ? v : Math.max(0, Math.min(1, v - d / room));
      drag.panel.fit = { s: drag.fit.s, x: mv(drag.fit.x, dx, q.w - cell.w), y: mv(drag.fit.y, dy, q.h - cell.h) };
    }
    repaint();
  };
  paper.onpointerup = paper.onpointercancel = () => { if (drag?.moved) { changed(); inspector(); thumbs(); } drag = null; };
  paper.ondblclick = () => { $('#words')?.focus(); $('#words')?.select(); };
  paper.onwheel = e => {
    if (!e.ctrlKey) return;
    e.preventDefault(); const q = hit(spot(e)), p = panelById(S.sel);
    // 고른 컷 위에서는 그림을, 다른 곳에서는 원고 전체를 확대합니다.
    if (p && p.imgs[p.cur] && (q.panel === p)) { sizePicture(p, (p.fit?.s || 1) * (e.deltaY < 0 ? 1.08 : 1 / 1.08)); return; }
    zoomPage(pageZoom * (e.deltaY < 0 ? 1.12 : 1 / 1.12), e);
  };
}
addEventListener('keydown', e => {
  if (isText(e.target) || e.target.tagName === 'SELECT' || $('#dlg').open || !S.work) return;
  if (e.ctrlKey && e.code === 'KeyZ') { e.preventDefault(); e.shiftKey ? travel(future, past) : travel(past, future); return; }
  if (e.ctrlKey && e.code === 'KeyY') { e.preventDefault(); travel(future, past); return; }
  if (S.tab !== 'page') return;
  if (e.key === 'Delete' && S.bub) { dropBubble(bubbleById(S.bub)); }
  if (e.key === 'Escape') { S.bub ? S.bub = null : S.sel = null; inspector(); repaint(); }
});
function dropBubble(b) { const p = allPanels().find(p => p.bubbles.includes(b)); if (!p) return; p.bubbles = p.bubbles.filter(x => x !== b); S.bub = null; changed(); inspector(); repaint(); }

function sizePicture(p, s) { p.fit = { x: .5, y: .5, ...p.fit, s: Math.max(.2, Math.min(6, s)) }; const r = $('#picsize'); if (r) r.value = p.fit.s; changed(); repaint(); }
function zoomPage(z, e) {
  const box = $('#stagebox'), r = paper.getBoundingClientRect(), b = box.getBoundingClientRect(), x = e ? e.clientX : b.left + b.width / 2, y = e ? e.clientY : b.top + b.height / 2, u = (x - r.left) / r.width, v = (y - r.top) / r.height;
  pageZoom = Math.max(.5, Math.min(5, z)); if (Math.abs(pageZoom - 1) < .04) pageZoom = 1; sizePaper();
  // 마우스가 가리킨 곳이 제자리에 있게 합니다.
  const n = paper.getBoundingClientRect(); box.scrollLeft += n.left + n.width * u - x; box.scrollTop += n.top + n.height * v - y;
}
function pageView(soft) {
  const box = $('#body');
  if (render.tab !== 'page' || !paper?.isConnected) {
    paper = h('canvas', { id: 'paper', tabIndex: 0 }); paper.setAttribute('aria-label', '원고 쪽');
    box.replaceChildren(h('div', { id: 'desk' }, h('nav', { id: 'pages', 'aria-label': '쪽 목록' }), h('div', { id: 'stagewrap' }, h('div', { id: 'stagebox' }, paper), h('div', { id: 'zoombar' }, btn('−', () => zoomPage(pageZoom / 1.25), 's', { title: '원고 축소' }), h('button', { id: 'zoomno', title: '화면에 맞추기', onclick: () => { pageZoom = 1; sizePaper(); } }), btn('+', () => zoomPage(pageZoom * 1.25), 's', { title: '원고 확대' }))), h('aside', { id: 'side2' })));
    pagerEvents(); render.tab = 'page';
    new ResizeObserver(sizePaper).observe($('#stagebox'));
    loadFonts().then(repaint);
  }
  sizePaper(); thumbs(); if (!soft) inspector();
}
function sizePaper() {
  const box = $('#stagebox'); if (!box || !S.work) return;
  const r = S.work.ratio, room = box.offsetWidth - 32, w = pageZoom * Math.max(240, r > 2 ? Math.min(room, 760) : Math.min(room, (box.offsetHeight - 34) / r)), dpr = Math.min(2, devicePixelRatio || 1);
  paper.style.width = w + 'px'; paper.style.height = w * r + 'px';
  const cw = Math.round(Math.min(w * dpr, 3600, 9000 / r)); $('#zoomno').textContent = Math.round(pageZoom * 100) + '%'; if (paper.width !== cw || paper.height !== Math.round(cw * r)) { paper.width = cw; paper.height = Math.round(cw * r); }
  view = cw / PW; repaint();
}
let thumbTimer;
function thumbs() {
  clearTimeout(thumbTimer); const box = $('#pages'); if (!box) return;
  const w = S.work, draw = () => { for (const b of box.querySelectorAll('.p')) { const pg = w.pages[b.at], c = b.querySelector('canvas'); if (pg) drawPage(c.getContext('2d'), pg, { ...w, tone: w.tone === '없음' ? '없음' : '회색' }, c.width / PW); } };
  if (box.childElementCount !== w.pages.length + 1 || box.work !== w) {
    box.work = w;
    box.replaceChildren(...w.pages.map((pg, i) => { const b = h('button', { class: 'p', onclick: () => { S.page = i; S.sel = S.bub = null; pageView(); } }, h('canvas', { width: 160, height: Math.round(160 * w.ratio) }), `${i + 1}`); b.at = i; return b; }), h('button', { class: 'btn s', textContent: '쪽 추가', onclick: () => { w.pages.push(newPage()); S.page = w.pages.length - 1; S.sel = S.bub = null; changed(); pageView(); } }));
  }
  for (const b of box.querySelectorAll('.p')) { const c = b.querySelector('canvas'), H = Math.round(160 * w.ratio); if (c.height !== H) c.height = H; b.classList.toggle('on', b.at === S.page); }
  thumbTimer = setTimeout(draw, 120);
}
function layoutThumb(rows, w) {
  const c = canvasOf(80, 80 * Math.min(w.ratio, 1.6)), g = c.getContext('2d'), ww = { ...w, ratio: Math.min(w.ratio, 1.6) }; g.scale(.08, .08); g.lineWidth = 22; g.strokeStyle = getComputedStyle(document.body).color;
  for (const q of cellsOf({ rows }, ww).cells) { polygon(g, q.pts); g.stroke(); }
  return c;
}
function shapeThumb(k) {
  const c = canvasOf(76, 60), g = c.getContext('2d'), cell = { x: 6, y: 6, w: 64, h: 48, pts: [[6, 6], [70, 6], [70, 54], [6, 54]] }; g.strokeStyle = g.fillStyle = getComputedStyle(document.body).color; g.lineWidth = 3;
  // 실제 컷 크기로 만든 뒤 줄여서 무늬가 원고와 비슷하게 보이게 합니다.
  const real = { x: 0, y: 0, w: 420, h: 315, pts: [[0, 0], [420, 0], [420, 315], [0, 315]] }, pts = shapeOf(real, { id: k, shape: k }).map(([x, y]) => [6 + x / 420 * 64, 6 + y / 315 * 48]);
  if (k === '번짐') { g.globalAlpha = .7; g.filter = 'blur(5px)'; polygon(g, cell.pts); g.fill(); } else { polygon(g, pts); g.stroke(); }
  return c;
}
function inspector() {
  const box = $('#side2'); if (!box) return;
  const p = panelById(S.sel), b = bubbleById(S.bub), top = box.dataset.at === `${S.sel}|${S.bub}` ? box.scrollTop : 0;
  box.dataset.at = `${S.sel}|${S.bub}`;
  box.replaceChildren(...(b ? bubbleSide(p, b) : p ? panelSide(p) : pageSide()).filter(Boolean)); box.scrollTop = top;
}
const redraw = () => { changed(); repaint(); };
function pageSide() {
  const pg = page(), n = pg.panels.length, list = LAYOUTS[n] || [layoutFor(n)], empty = pg.panels.filter(p => !p.imgs.length);
  return [h('h3', {}, `${S.page + 1}쪽`),
    btn(empty.length ? `이 쪽 빈 컷 그리기 (${empty.length})` : '이 쪽 모두 다시 그리기', () => drawPanels(empty.length ? empty : [...pg.panels]), 'pri'),
    h('hr'), h('p', { class: 'lead', style: 'margin-bottom:8px' }, '컷 배치. 컷 사이의 틈을 끌면 크기가 바뀝니다.'),
    h('div', { class: 'lay' }, list.map((rows, i) => h('button', { class: !pg.free && (pg.lay || 0) === i ? 'on' : '', title: `배치 ${i + 1}`, onclick: () => { relayout(pg, i); redraw(); inspector(); thumbs(); } }, layoutThumb(rows, S.work)))),
    h('div', { class: 'line', style: 'margin-top:10px' }, btn('컷 추가', () => { const p = newPanel(); pg.panels.push(p); relayout(pg); S.sel = p.id; changed(); pageView(); }, 's')),
    check('컷 경계를 사선으로', pg.slant, v => { pg.slant = v; redraw(); }), check('검은 바탕 (회상, 밤)', pg.dark, v => { pg.dark = v; redraw(); }),
    h('hr'), h('div', { class: 'line' }, btn('쪽 앞으로', () => { const a = S.work.pages, i = S.page; if (!i) return; [a[i - 1], a[i]] = [a[i], a[i - 1]]; S.page--; changed(); pageView(); }, 's', { disabled: !S.page }), sure('쪽 삭제', () => { dropPage(pg); changed(); pageView(); })),
    h('p', { class: 'lead', style: 'margin-top:16px' }, '컷이나 말풍선을 눌러 고르세요. 되돌리기는 Ctrl+Z입니다.')];
}
function panelSide(p) {
  const src = p.imgs[p.cur], i = page().panels.indexOf(p), fx = (k, t) => { const v = p[k]; return h('div', {}, check(t, v, on => { on ? p[k] = k === 'focus' ? { n: .5, x: .5, y: .45 } : { n: .5, dir: '가로' } : delete p[k]; redraw(); inspector(); }),
    v && h('div', { style: 'padding-left:22px' }, field('빽빽하기', range(0, 1.5, .05, v.n, x => { v.n = x; redraw(); })),
      k === 'focus' ? h('div', { class: 'two' }, field('중심 가로', range(0, 1, .02, v.x, x => { v.x = x; redraw(); })), field('중심 세로', range(0, 1, .02, v.y, x => { v.y = x; redraw(); }))) : select([['가로', '가로 방향'], ['세로', '세로 방향']], v.dir, x => { v.dir = x; redraw(); }),
      check('흰 선', v.color === '#fff', on => { v.color = on ? '#fff' : '#000'; redraw(); }))); };
  return [h('h3', {}, `${i + 1}번 컷`), ...sceneFields(p),
    h('div', { class: 'line', style: 'margin:10px 0' }, btn(src ? '다시 그리기' : '그리기', () => drawPanels([p]), 'pri'), btn(p.sketch?.on ? '자세 스케치 ✓' : '자세 스케치', () => sketchTool(p)), btn(!p.sketch?.on && !hasInk(p) && p.stage?.on ? '3D 배치 ✓' : '3D 배치', () => stageTool(p)), btn('부분 수정', () => patchTool(p), '', { disabled: !src }), btn('크게 보며 고치기', () => viewer(p), '', { disabled: !src }), btn('얼굴 다듬기', () => refineFaces([p.id]), '', { disabled: !src || !p.chars.length }), btn(src ? 'Krita에서 고치기' : 'Krita에서 그리기', () => kritaEdit(p))),
    h('p', { class: 'lead', style: 'margin:4px 0 6px;font-size:13px' }, '컷 모양'), h('div', { class: 'lay shapes' }, Object.keys(SHAPES).map(k => h('button', { class: (p.shape || '사각형') === k ? 'on' : '', title: k, 'aria-label': k, onclick: () => { p.shape = k; redraw(); inspector(); thumbs(); } }, shapeThumb(k)))),
    p.shape === '번짐' ? null : h('div', { style: 'margin:8px 0 10px' }, field('테두리', select(Object.keys(BORDERS), p.border || '보통', v => { p.border = v; redraw(); thumbs(); }))),
    p.imgs.length ? h('div', { class: 'shots' }, p.imgs.map((s, k) => h('div', { class: 'shot' + (k === p.cur ? ' on' : '') }, h('img', { src: s, alt: `그림 ${k + 1}`, title: '누르면 고르기, 두 번 누르면 크게 보기', ondblclick: () => openZoom(`${i + 1}번 컷`, p.imgs, k), onclick: () => { p.cur = k; redraw(); inspector(); thumbs(); } }), h('button', { textContent: '×', title: '이 그림 빼기', onclick: () => { p.imgs.splice(k, 1); p.cur = Math.max(0, Math.min(p.cur - (k < p.cur ? 1 : 0), p.imgs.length - 1)); redraw(); inspector(); thumbs(); } })))) : null,
    h('div', { class: 'line', style: 'margin-top:8px' }, btn('그림 넣기', async () => { const s = await pickImage(); if (s) { p.imgs.push(s); p.cur = p.imgs.length - 1; delete p.fit; redraw(); inspector(); thumbs(); } }, 's'), src && btn('새 창에서 크게', () => openZoom(`${i + 1}번 컷`, p.imgs, p.cur), 's')),
    src && h('div', { style: 'margin-top:10px' }, field('컷 안의 그림 크기', h('div', { class: 'line', style: 'flex-wrap:nowrap' }, btn('−', () => sizePicture(p, (p.fit?.s || 1) / 1.1), 's'), h('input', { id: 'picsize', type: 'range', min: .2, max: 4, step: .02, value: p.fit?.s || 1, oninput: e => sizePicture(p, +e.target.value) }), btn('+', () => sizePicture(p, (p.fit?.s || 1) * 1.1), 's'), btn('초기화', () => { delete p.fit; redraw(); inspector(); }, 's'))), h('p', { class: 'lead', style: 'margin:0;font-size:12.5px' }, '컷 위에서 Ctrl+휠로도 바뀝니다. 고른 컷을 끌면 그림이 움직입니다.')),
    h('details', { class: 'more', style: 'margin-top:10px' }, h('summary', {}, '영어 프롬프트'), area(p.prompt, v => { p.prompt = v; p.promptOf = sceneKey(p); changed(); }, 5, '비워 두면 그릴 때 자동으로 만듭니다')),
    h('hr'), h('h3', {}, '말풍선과 글자'), h('div', { class: 'tags', style: 'margin:0' }, KINDS.map(k => h('button', { textContent: '+ ' + k, onclick: () => { const b = newBubble(p, { kind: k, text: k === '효과음' ? '쾅' : k === '내레이션' ? '다음 날' : '대사' }); arrange(page()); S.bub = b.id; changed(); inspector(); repaint(); $('#words')?.select(); } }))),
    p.bubbles.length ? h('div', { style: 'margin-top:10px' }, p.bubbles.map(b => sayRow(p, b))) : null,
    h('hr'), h('h3', {}, '효과'), fx('focus', '집중선'), fx('speed', '속도선'),
    field('흑백 처리', select([['', '작품 설정대로'], ['없음', '그대로'], ['회색', '회색으로'], ['스크린톤', '스크린톤 점으로']], p.tone || '', v => { p.tone = v; redraw(); })),
    h('hr'), h('div', { class: 'line' }, btn('컷 앞으로', () => { const a = page().panels; if (!i) return; [a[i - 1], a[i]] = [a[i], a[i - 1]]; changed(); pageView(); }, 's', { disabled: !i }), sure('컷 삭제', () => { removePanel(p); changed(); pageView(); }))];
}
let systemFonts = null;
function bubbleSide(p, b) {
  const sfx = b.kind === '효과음', fonts = [['', '기본'], ...Object.entries(FONTS).map(([t, v]) => [v, t]), ...(systemFonts || []).map(f => [f, f])];
  if (b.font && !fonts.some(f => f[0] === b.font)) fonts.push([b.font, b.font]);
  const size = Math.round(fitBubble(paper.getContext('2d'), b).size);
  return [h('h3', {}, b.kind), h('textarea', { id: 'words', class: 'in', rows: 3, value: b.text, oninput: e => { b.text = e.target.value; redraw(); } }),
    h('div', { class: 'two', style: 'margin-top:10px' }, field('종류', select(KINDS, b.kind, v => { setKind(b, v); redraw(); inspector(); })), field('말하는 인물', select([['', '없음'], ...S.cast.map(c => [c.id, c.name || '이름 없음'])], b.who, v => { b.who = v; changed(); }))),
    field('글자 크기', range(12, sfx ? 260 : 70, 1, size, v => { b.size = v; if (!sfx) { delete b.w; delete b.h; } redraw(); })),
    field('글꼴', select(fonts, b.font || '', v => { b.font = v; redraw(); })),
    !systemFonts && window.queryLocalFonts ? btn('설치된 글꼴 모두 보기', async () => { try { systemFonts = [...new Set((await queryLocalFonts()).map(f => f.family))].sort((a, c) => a.localeCompare(c, 'ko')); } catch { throw new Error('글꼴 목록을 보려면 권한을 허용해 주세요.'); } inspector(); }, 's') : null,
    sfx ? field('글자색', h('input', { type: 'color', value: b.color || (b.invert ? '#ffffff' : '#000000'), oninput: e => { b.color = e.target.value; redraw(); } })) : null,
    check(sfx ? '검은 테두리' : '검은 말풍선', b.invert, v => { b.invert = v; redraw(); }),
    ['말', '외침', '생각', '속삭임'].includes(b.kind) ? check('꼬리', b.tail, v => { if (v) b.tail = { x: 40, y: 82 }; else delete b.tail; redraw(); }) : null,
    b.w ? btn('글에 크기 맞추기', () => { delete b.w; delete b.h; redraw(); inspector(); }, 's') : null,
    h('hr'), h('div', { class: 'line' }, btn('컷으로', () => { S.bub = null; inspector(); repaint(); }, 's'), btn('말풍선 삭제', () => dropBubble(b), 's bad'))];
}

// ---------- 자세 스케치 ----------
// 관절은 스케치 높이를 1로 둔 좌표입니다. 색을 칠한 인형이라 선만 있는 라인맨보다 그림 모델이 잘 알아봅니다.
const BONES = { head: 'neck', neck: 'hip', lsh: 'neck', rsh: 'neck', lel: 'lsh', rel: 'rsh', lha: 'lel', rha: 'rel', lhi: 'hip', rhi: 'hip', lkn: 'lhi', rkn: 'rhi', lfo: 'lkn', rfo: 'rkn' };
const STAND = { hip: [0, 0], neck: [0, -.3], head: [0, -.4], lsh: [-.085, -.285], rsh: [.085, -.285], lel: [-.115, -.15], rel: [.115, -.15], lha: [-.12, -.02], rha: [.12, -.02], lhi: [-.045, .01], rhi: [.045, .01], lkn: [-.055, .2], rkn: [.055, .2], lfo: [-.06, .4], rfo: [.06, .4] };
const POSE = {
  서기: {}, '손 흔들기': { rel: [.17, -.27], rha: [.16, -.42] }, 팔짱: { lel: [-.12, -.16], rel: [.12, -.16], lha: [.05, -.17], rha: [-.05, -.18] }, '허리에 손': { lel: [-.18, -.15], rel: [.18, -.15], lha: [-.07, -.03], rha: [.07, -.03] },
  걷기: { lel: [-.13, -.16], lha: [-.07, -.05], rel: [.11, -.15], rha: [.17, -.05], lkn: [-.03, .2], lfo: [-.12, .38], rkn: [.07, .19], rfo: [.13, .39] },
  달리기: { neck: [.08, -.28], head: [.13, -.375], lsh: [.01, -.275], rsh: [.14, -.255], lel: [-.09, -.2], lha: [-.13, -.09], rel: [.2, -.16], rha: [.27, -.25], lkn: [-.06, .19], lfo: [-.23, .23], rkn: [.15, .1], rfo: [.13, .3] },
  앉기: { lkn: [-.1, .05], rkn: [.1, .05], lfo: [-.09, .25], rfo: [.09, .25], lha: [-.08, -.01], rha: [.08, -.01] }, '무릎 안고 앉기': { neck: [0, -.24], head: [.02, -.335], lsh: [-.075, -.225], rsh: [.075, -.225], lkn: [-.05, -.12], rkn: [.06, -.12], lfo: [-.05, .07], rfo: [.06, .07], lel: [-.13, -.12], rel: [.14, -.12], lha: [-.02, -.05], rha: [.04, -.05] },
  가리키기: { rel: [.2, -.29], rha: [.32, -.3] }, 만세: { lel: [-.15, -.37], lha: [-.17, -.51], rel: [.15, -.37], rha: [.17, -.51] }, 놀람: { lel: [-.14, -.17], rel: [.14, -.17], lha: [-.07, -.31], rha: [.07, -.31] },
  펀치: { neck: [.05, -.28], head: [.09, -.375], lsh: [-.03, -.26], rsh: [.12, -.275], rel: [.23, -.28], rha: [.36, -.29], lel: [-.09, -.15], lha: [.01, -.22], lkn: [-.1, .18], lfo: [-.2, .37], rkn: [.12, .17], rfo: [.14, .39] },
};
const HEAD = .062, turnOf = { 정면: 0, 왼쪽: -1, 오른쪽: 1, 뒤: 9 };
const figure = (o = {}) => { const pts = structuredClone(STAND); for (const [k, v] of Object.entries(POSE[o.pose] || {})) pts[k] = [...v]; return { id: uid(), x: .5, y: .56, s: 1, face: '정면', who: '', pts, ...o }; };
const freshSketch = p => ({ figs: p.chars.slice(0, 4).map((id, i, a) => figure({ who: id, x: (i + 1) / (a.length + 1), pose: '서기' })), strokes: [], bg: '#c9ccd0', strength: .8, under: false, on: true });
const at = (f, k, W, H) => [f.x * W + f.pts[k][0] * f.s * H, f.y * H + f.pts[k][1] * f.s * H];
function drawFigure(g, f, W, H) {
  const c = f.body || who(f.who) || { hair: '#4a3a32', skin: '#f0d0b8', top: '#e8e8e8', bottom: '#46506b', sex: '기타' }, u = f.s * H, P = k => at(f, k, W, H), back = f.face === '뒤', side = turnOf[f.face];
  const limb = (a, b, ra, rb, col) => { const [x1, y1] = P(a), [x2, y2] = P(b), t = Math.atan2(y2 - y1, x2 - x1); g.beginPath(); g.arc(x1, y1, ra * u, t + Math.PI / 2, t - Math.PI / 2); g.arc(x2, y2, rb * u, t - Math.PI / 2, t + Math.PI / 2); g.closePath(); g.fillStyle = col; g.fill(); g.stroke(); };
  const ball = (k, r, col) => { const [x, y] = P(k); g.beginPath(); g.arc(x, y, r * u, 0, 7); g.fillStyle = col; g.fill(); g.stroke(); };
  g.lineWidth = Math.max(1.5, u * .006); g.strokeStyle = '#1b1b1b'; g.lineJoin = 'round';
  const [hx, hy] = P('head'), r = HEAD * u, long = c.tags ? /long hair|twintails|ponytail|waist|braid/i.test(c.tags) : c.sex === '여자';
  if (long && !back) { g.beginPath(); g.ellipse(hx - side * r * .25, hy + r * .45, r * 1.2, r * 1.65, 0, 0, 7); g.fillStyle = c.hair; g.fill(); g.stroke(); }
  limb('lhi', 'lkn', .044, .034, c.bottom); limb('rhi', 'rkn', .044, .034, c.bottom); limb('lkn', 'lfo', .034, .022, c.shin || c.bottom); limb('rkn', 'rfo', .034, .022, c.shin || c.bottom); ball('lfo', .026, '#333333'); ball('rfo', .026, '#333333');
  limb('neck', 'head', .024, .024, c.skin);
  const [a, b, d, e] = ['lsh', 'rsh', 'rhi', 'lhi'].map(P), pad = u * .02, dir = Math.sign(b[0] - a[0]) || 1;
  g.beginPath(); g.moveTo(a[0] - pad * dir, a[1]); g.lineTo(b[0] + pad * dir, b[1]); g.lineTo(d[0] + pad * dir, d[1] + pad); g.lineTo(e[0] - pad * dir, e[1] + pad); g.closePath(); g.fillStyle = c.top; g.fill(); g.stroke();
  for (const s of ['l', 'r']) { limb(s + 'sh', s + 'el', .03, .025, c.arm || c.top); limb(s + 'el', s + 'ha', .024, .018, c.cuff || c.skin); ball(s + 'ha', .024, c.skin); }
  g.beginPath(); g.ellipse(hx, hy, r * .88, r * 1.08, 0, 0, 7); g.fillStyle = back ? c.hair : c.skin; g.fill(); g.stroke();
  if (back) { if (long) { g.beginPath(); g.ellipse(hx, hy + r * .5, r * 1.15, r * 1.6, 0, 0, 7); g.fill(); g.stroke(); } return; }
  // 앞머리와 얼굴 방향
  g.beginPath(); g.ellipse(hx - side * r * .2, hy - r * .35, r * .98, r * .86, 0, Math.PI * 1.02, Math.PI * 1.98); g.quadraticCurveTo(hx + side * r * .4, hy - r * .55, hx - r * .95 - side * r * .2, hy - r * .3); g.closePath(); g.fillStyle = c.hair; g.fill(); g.stroke();
  const ex = hx + side * r * .42; g.fillStyle = '#1b1b1b';
  for (const q of side ? [side * .22, -side * .28] : [-.36, .36]) { g.beginPath(); g.ellipse(ex + q * r, hy + r * .14, r * .1, r * .17, 0, 0, 7); g.fill(); }
  g.beginPath(); g.moveTo(ex - r * .16, hy + r * .62); g.lineTo(ex + r * .16, hy + r * .62); g.stroke();
}
async function drawSketch(g, sk, panel, W, H) {
  g.fillStyle = sk.bg; g.fillRect(0, 0, W, H);
  const src = panel.imgs[panel.cur];
  if (sk.under && src) { const im = await loadPicture(src), q = placeOf({ x: 0, y: 0, w: W, h: H }, im); g.drawImage(im, q.x, q.y, q.w, q.h); }
  drawMarks(g, sk, W, H);
}
function drawMarks(g, sk, W, H) {
  g.lineCap = g.lineJoin = 'round';
  const line = s => { g.strokeStyle = g.fillStyle = s.c; g.lineWidth = s.w * H; g.beginPath(); s.p.forEach(([x, y], i) => i ? g.lineTo(x * W, y * H) : g.moveTo(x * W, y * H)); if (s.p.length === 1) { g.arc(s.p[0][0] * W, s.p[0][1] * H, s.w * H / 2, 0, 7); g.fill(); } else g.stroke(); };
  sk.strokes.filter(s => s.behind).forEach(line); sk.figs.forEach(f => drawFigure(g, f, W, H)); sk.strokes.filter(s => !s.behind).forEach(line);
}
async function sketchImage(p, W, H) { const c = canvasOf(W, H); await drawSketch(c.getContext('2d', { willReadFrequently: true }), p.sketch, p, W, H); return finishBase(c).toDataURL('image/png'); }

function openTool(title, canvas, opt, onClose) {
  const d = $('#dlg'); d.className = 'tool';
  d.replaceChildren(h('div', { class: 'in2' }, h('div', { class: 'area' }, canvas), h('div', { class: 'opt' }, h('h2', {}, title), opt)));
  d.onclose = () => { d.onclose = null; onClose?.(); }; d.showModal(); return d;
}
function sketchTool(p) {
  const cell = cellsOf(pageOf(p), S.work).cells[pageOf(p).panels.indexOf(p)], [W, H] = sizeFor(cell.w, cell.h, .6);
  const sk = structuredClone(p.sketch || freshSketch(p)); sk.on = true;
  let cur = sk.figs[0]?.id || null, mode = 'pose', color = '#222222', wide = .008, behind = false, move = null; const back = [];
  const c = canvasOf(W, H), g = c.getContext('2d'), opt = h('div'), snap = () => { back.push(JSON.stringify([sk.figs, sk.strokes])); if (back.length > 60) back.shift(); };
  let under = null;
  const show = () => {
    g.fillStyle = sk.bg; g.fillRect(0, 0, W, H);
    if (sk.under && under) { const q = placeOf({ x: 0, y: 0, w: W, h: H }, under); g.drawImage(under, q.x, q.y, q.w, q.h); }
    drawMarks(g, sk, W, H);
    const f = sk.figs.find(f => f.id === cur);
    if (f && mode === 'pose') for (const k of Object.keys(f.pts)) { const [x, y] = at(f, k, W, H); g.beginPath(); g.arc(x, y, k === 'hip' ? 9 : 6, 0, 7); g.fillStyle = k === 'hip' ? '#e2553d' : '#1f9e80'; g.fill(); g.strokeStyle = '#fff'; g.lineWidth = 2; g.stroke(); }
  };
  const undo = () => { const s = back.pop(); if (s) { [sk.figs, sk.strokes] = JSON.parse(s); if (!sk.figs.some(f => f.id === cur)) cur = sk.figs[0]?.id || null; show(); panel(); } };
  const spotIn = e => { const r = c.getBoundingClientRect(); return [(e.clientX - r.left) / r.width * W, (e.clientY - r.top) / r.height * H]; };
  c.onpointerdown = e => {
    if (e.button) return; c.setPointerCapture(e.pointerId); const [x, y] = spotIn(e);
    if (mode !== 'pose') { snap(); const s = { c: mode === 'erase' ? null : color, w: wide, p: [[x / W, y / H]], behind }; if (mode === 'erase') { move = { erase: true }; c.onpointermove(e); return; } sk.strokes.push(s); move = { s }; show(); return; }
    let best = null, far = 18 * W / c.getBoundingClientRect().width + 6;
    for (const f of [...sk.figs].sort(a => a.id === cur ? -1 : 1)) for (const k of Object.keys(f.pts)) { const [a, b] = at(f, k, W, H), d = Math.hypot(a - x, b - y); if (d < far) { far = d; best = { f, k }; } }
    if (!best) { const f = [...sk.figs].reverse().find(f => { const [a, b] = at(f, 'neck', W, H), [q, r] = at(f, 'hip', W, H); return Math.hypot((a + q) / 2 - x, (b + r) / 2 - y) < .16 * f.s * H; }); if (f) best = { f, k: 'hip' }; }
    if (!best) return; snap(); cur = best.f.id; move = { ...best, x, y }; show(); panel();
  };
  c.onpointermove = e => {
    if (!move) return; const [x, y] = spotIn(e);
    if (move.erase) { const r = Math.max(wide * H, 12); sk.strokes = sk.strokes.filter(s => !s.p.some(([a, b]) => Math.hypot(a * W - x, b * H - y) < r)); show(); return; }
    if (move.s) { move.s.p.push([+(x / W).toFixed(4), +(y / H).toFixed(4)]); show(); return; }
    const { f, k } = move, dx = x - move.x, dy = y - move.y; move.x = x; move.y = y;
    if (k === 'hip') { f.x += dx / W; f.y += dy / H; }
    else { // 관절을 끌면 그 아래에 달린 부분이 함께 움직입니다.
      const kids = [k]; for (let i = 0; i < kids.length; i++) for (const [a, b] of Object.entries(BONES)) if (b === kids[i]) kids.push(a);
      for (const q of kids) { f.pts[q][0] += dx / H / f.s; f.pts[q][1] += dy / H / f.s; }
    }
    show();
  };
  c.onpointerup = c.onpointercancel = () => { move = null; };
  c.onwheel = e => { const f = sk.figs.find(f => f.id === cur); if (!f || mode !== 'pose') return; e.preventDefault(); f.s = Math.max(.2, Math.min(5, f.s * (e.deltaY < 0 ? 1.06 : 1 / 1.06))); show(); };
  const flip = f => { for (const k of Object.keys(f.pts)) f.pts[k][0] *= -1; if (f.face === '왼쪽') f.face = '오른쪽'; else if (f.face === '오른쪽') f.face = '왼쪽'; };
  const save = on => { sk.on = on; p.sketch = sk; changed(); };
  function panel() {
    const f = sk.figs.find(f => f.id === cur), hasImg = !!p.imgs.length;
    opt.replaceChildren(...[
      h('div', { class: 'seg', style: 'margin-bottom:12px' }, [['pose', '인형'], ['pen', '낙서'], ['erase', '지우개']].map(([m, t]) => h('button', { class: mode === m ? 'on' : '', textContent: t, onclick: () => { mode = m; show(); panel(); } }))),
      mode === 'pose' ? h('div', {}, h('p', { class: 'lead', style: 'margin-bottom:10px' }, '초록 점은 관절, 빨간 점은 몸 전체입니다. 휠로 크기를 바꿉니다.'),
        h('div', { class: 'line', style: 'margin-bottom:10px' }, btn('인형 추가', () => { snap(); const n = figure({ x: .3 + Math.random() * .4, who: p.chars.find(id => !sk.figs.some(f => f.who === id)) || '' }); sk.figs.push(n); cur = n.id; show(); panel(); }, 's'), f && btn('좌우 뒤집기', () => { snap(); flip(f); show(); panel(); }, 's'), f && btn('인형 삭제', () => { snap(); sk.figs = sk.figs.filter(x => x !== f); cur = sk.figs[0]?.id || null; show(); panel(); }, 's bad')),
        f && field('자세', h('div', { class: 'tags', style: 'margin-top:3px' }, Object.keys(POSE).map(k => h('button', { textContent: k, onclick: () => { snap(); f.pts = figure({ pose: k }).pts; show(); } })))),
        f && h('div', { class: 'two' }, field('인물', select([['', '없음'], ...S.cast.map(x => [x.id, x.name || '이름 없음'])], f.who, v => { snap(); f.who = v; show(); })), field('얼굴 방향', select(Object.keys(turnOf), f.face, v => { snap(); f.face = v; show(); }))),
        f && field('크기', range(.2, 5, .02, f.s, v => { f.s = v; show(); })))
      : h('div', {}, mode === 'pen' && h('div', { class: 'line', style: 'margin-bottom:10px' }, ['#222222', '#ffffff', '#8a8f94', '#c0392b', '#3d6fb6', '#4f8a4b', '#d9a441', '#8b5e3c'].map(x => h('button', { title: x, style: `width:26px;height:26px;background:${x};border:2px solid ${x === color ? 'var(--accent)' : 'var(--line)'}`, onclick: () => { color = x; panel(); } })), h('input', { type: 'color', value: color, oninput: e => { color = e.target.value; } })),
        field('굵기', range(.003, .12, .001, wide, v => { wide = v; })), mode === 'pen' && check('인형 뒤에 칠하기 (배경)', behind, v => { behind = v; })),
      h('hr'), field('바탕색', h('input', { type: 'color', value: sk.bg, oninput: e => { sk.bg = e.target.value; show(); } })),
      hasImg ? check('지금 그림 위에 덧그리기', sk.under, async v => { sk.under = v; if (v) under = await loadPicture(p.imgs[p.cur]); show(); }) : null,
      field('스케치를 따르는 정도', h('div', { class: 'tags', style: 'margin-top:3px' }, [[.88, '느슨하게'], [.8, '보통'], [.7, '가깝게'], [.58, '거의 그대로']].map(([v, t]) => h('button', { class: sk.strength === v ? 'on' : '', textContent: t, onclick: () => { sk.strength = v; panel(); } })))),
      h('div', { class: 'acts', style: 'flex-wrap:wrap' }, btn('저장하고 그리기', () => { save(true); $('#dlg').close(); return drawPanels([p]); }, 'pri'), btn('저장', () => { save(true); $('#dlg').close(); }), btn('되돌리기', undo), p.sketch && btn('스케치 끄기', () => { save(false); $('#dlg').close(); }, 'bad'))].filter(Boolean));
  }
  panel(); show(); fitTool(c, W, H);
  openTool('자세 스케치', c, opt, () => { removeEventListener('keydown', keys, true); render(); });
  const keys = e => { if (e.ctrlKey && e.code === 'KeyZ' && !isText(e.target)) { e.preventDefault(); e.stopPropagation(); undo(); } }; addEventListener('keydown', keys, true);
  if (sk.under && hasPicture(p)) loadPicture(p.imgs[p.cur]).then(im => { under = im; show(); });
}
const hasPicture = p => !!p.imgs[p.cur];
function fitTool(c, W, H) { const k = Math.min((Math.min(1180, innerWidth * .97) - 340) / W, (innerHeight * .94 - 30) / H); c.style.width = W * k + 'px'; c.style.height = H * k + 'px'; }

// ---------- 부분 수정 ----------
// 칠한 곳 둘레만 크게 잘라 다시 그린 뒤, 칠한 곳만 원본에 붙입니다. 나머지는 한 점도 바뀌지 않습니다.
function cropFor(box, W, H) {
  const pad = Math.max(48, Math.max(box.w, box.h) * .5), side = Math.max(256, Math.max(box.w, box.h) + pad * 2);
  const w = Math.min(W, Math.max(box.w + pad * 2, side * .75)), hh = Math.min(H, Math.max(box.h + pad * 2, side * .75));
  const x = Math.max(0, Math.min(W - w, box.x + box.w / 2 - w / 2)), y = Math.max(0, Math.min(H - hh, box.y + box.h / 2 - hh / 2));
  return { x: Math.floor(x), y: Math.floor(y), w: Math.floor(w), h: Math.floor(hh) };
}
function maskBox(m) {
  const { width: W, height: H } = m, d = m.getContext('2d', { willReadFrequently: true }).getImageData(0, 0, W, H).data; let a = W, b = H, c = -1, e = -1;
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) if (d[(y * W + x) * 4 + 3] > 40) { if (x < a) a = x; if (x > c) c = x; if (y < b) b = y; if (y > e) e = y; }
  return c < 0 ? null : { x: a, y: b, w: c - a + 1, h: e - b + 1 };
}
// cue: 모델에 보여 줄 밑그림을 따로 줄 때 씁니다.
async function patch(im, mask, text, strength, chars, opt, cue) {
  const W = im.naturalWidth, H = im.naturalHeight, box = maskBox(mask); if (!box) throw new Error('고칠 곳을 먼저 칠해 주세요.');
  const q = cropFor(box, W, H), [cw, ch] = sizeFor(q.w, q.h, .8), a = canvasOf(cw, ch), ag = a.getContext('2d'), m = canvasOf(cw, ch), mg = m.getContext('2d');
  ag.imageSmoothingQuality = 'high'; ag.fillStyle = '#fff'; ag.fillRect(0, 0, cw, ch); ag.drawImage(cue || im, q.x, q.y, q.w, q.h, 0, 0, cw, ch);
  mg.drawImage(mask, q.x, q.y, q.w, q.h, 0, 0, cw, ch); mg.globalCompositeOperation = 'source-in'; mg.fillStyle = '#fff'; mg.fillRect(0, 0, cw, ch);
  mg.globalCompositeOperation = 'source-over'; mg.filter = 'blur(6px)'; for (let i = 0; i < 3; i++) mg.drawImage(m, 0, 0); mg.filter = 'none';
  // 반투명한 가장자리를 흰색으로 굳혀 모델에는 조금 넓은 마스크를 줍니다.
  const px = mg.getImageData(0, 0, cw, ch); for (let i = 0; i < px.data.length; i += 4) { const v = px.data[i + 3] > 24 ? 255 : 0; px.data[i] = px.data[i + 1] = px.data[i + 2] = v; px.data[i + 3] = 255; } mg.putImageData(px, 0, 0);
  const src = await drawOne({ prompt: composePrompt({ chars, text }), chars, width: cw, height: ch, extra: { temp: true, init: a.toDataURL('image/png'), mask: m.toDataURL('image/png'), strength } }, opt);
  const made = await loadPicture(src), layer = canvasOf(W, H), lg = layer.getContext('2d'), soft = Math.max(1.5, 5 * q.w / cw);
  // 가장자리는 칠한 곳 안쪽으로만 부드럽게 해서 바깥은 원본 그대로 둡니다.
  lg.filter = `blur(${soft}px)`; lg.drawImage(mask, 0, 0); lg.filter = 'none'; lg.globalCompositeOperation = 'destination-in'; lg.drawImage(mask, 0, 0);
  lg.globalCompositeOperation = 'source-in'; lg.imageSmoothingQuality = 'high'; lg.drawImage(made, q.x, q.y, q.w, q.h);
  const out = canvasOf(W, H), og = out.getContext('2d'); og.drawImage(im, 0, 0); og.drawImage(layer, 0, 0);
  return storeImage(out.toDataURL('image/png'));
}
const PATCH = { 손: 'detailed hands, five fingers, correct anatomy', 웃음: 'smile, happy, face focus', 화남: 'angry, frown, clenched teeth, face focus', 슬픔: 'sad, tears, face focus', 놀람: 'surprised, wide-eyed, open mouth, face focus', '눈 감음': 'closed eyes, face focus', '배경만': 'background, scenery' };
async function patchTool(p) {
  let src = p.imgs[p.cur], im = await loadPicture(src), size = Math.round(im.naturalWidth * .07), erase = false, down = null, text = '', strength = .7, before = false, busyHere = false; const lines = [];
  // 칠한 자국은 그림 위에 겹친 투명한 캔버스에 바로 그립니다.
  const W = im.naturalWidth, H = im.naturalHeight, c = canvasOf(W, H), g = c.getContext('2d'), mask = canvasOf(W, H), mg = mask.getContext('2d'), tip = h('div', { class: 'brush' }), stack = h('div', { class: 'stack' }, c, mask, tip), opt = h('div'), first = im;
  let mine = p.chars.slice(0, 1), note = '';
  const show = () => { g.drawImage(before ? first : im, 0, 0); mask.style.visibility = before ? 'hidden' : ''; };
  const spotIn = e => { const r = c.getBoundingClientRect(); return [(e.clientX - r.left) / r.width * W, (e.clientY - r.top) / r.height * H]; };
  const stroke = (l, from) => { mg.globalCompositeOperation = l.erase ? 'destination-out' : 'source-over'; mg.strokeStyle = '#e2553d'; mg.lineCap = mg.lineJoin = 'round'; mg.lineWidth = l.size; mg.beginPath(); const i = Math.max(0, from); mg.moveTo(...l.p[i]); if (l.p.length - i === 1) mg.lineTo(l.p[i][0] + .01, l.p[i][1]); for (const q of l.p.slice(i + 1)) mg.lineTo(...q); mg.stroke(); };
  const wipe = () => { mg.globalCompositeOperation = 'source-over'; mg.clearRect(0, 0, W, H); };
  const undo = () => { lines.pop(); wipe(); for (const l of lines) stroke(l, 0); };
  const ring = e => { const r = c.getBoundingClientRect(), s = stack.getBoundingClientRect(), d = size * r.width / W; tip.style.cssText = `display:block;width:${d}px;height:${d}px;left:${(e ? e.clientX : r.left + r.width / 2) - s.left}px;top:${(e ? e.clientY : r.top + r.height / 2) - s.top}px;border-color:${erase ? '#fff' : '#e2553d'}`; };
  const setSize = v => { size = Math.max(6, Math.min(W * .4, v)); const r = $('#brushsize'); if (r) r.value = size; };
  mask.onpointerdown = e => { if (e.button) return; if (busyHere) return; mask.setPointerCapture(e.pointerId); down = { erase, size, p: [spotIn(e)] }; lines.push(down); stroke(down, 0); ring(e); };
  mask.onpointermove = e => { ring(e); if (!down) return; const n = down.p.length, all = e.getCoalescedEvents?.() || []; for (const q of all.length ? all : [e]) down.p.push(spotIn(q)); stroke(down, n - 1); };
  mask.onpointerup = mask.onpointercancel = () => { down = null; }; mask.onpointerleave = () => { if (!down) tip.style.display = 'none'; };
  mask.onwheel = e => { e.preventDefault(); setSize(size * (e.deltaY < 0 ? 1.12 : 1 / 1.12)); ring(e); };
  const run = async () => {
    if (!text.trim()) throw new Error('무엇을 그릴지 적거나 아래 예시를 눌러 주세요.');
    if (!maskBox(mask)) throw new Error('고칠 곳을 먼저 칠해 주세요.');
    const got = await work('부분 수정', async o => {
      const tell = { ...o, note: (t, k) => { o.note(t, k); note = t; const el = $('#patchnote'); if (el) el.textContent = t; } }, chars = mine.map(who).filter(Boolean);
      for (const x of chars) await freshCharacter(x, tell);
      const en = /[ㄱ-ㅎ가-힣]/.test(text) ? tidy(await ask(helper(), `Translate this instruction for repainting a part of an anime picture into short lowercase English danbooru-style tags separated by commas. Describe the wanted result only. Output only the tags.\n\n${text}`, tell)) : text;
      return patch(im, mask, en, strength, chars, tell);
    });
    note = ''; if (!got) return;
    const next = await loadPicture(got); p.imgs.push(got); p.cur = p.imgs.length - 1; changed(); src = got; im = next; wipe(); lines.length = 0; show();
  };
  // 이 창 안에서 생긴 오류는 창 안에 보여 줍니다.
  const act = async () => { try { if (S.job) throw new Error('다른 컷을 그리는 중입니다. 칠은 미리 해 둘 수 있고, 그리기가 끝나면 눌러 주세요.'); busyHere = true; panel(true); await run(); } catch (e) { note = e.message; } finally { busyHere = false; panel(); note = ''; } };
  function panel(busy) {
    opt.replaceChildren(...[h('p', { class: 'lead' }, '고칠 곳을 넉넉하게 칠하세요. 칠하지 않은 곳은 그대로 남습니다. 휠로 붓 크기가 바뀝니다.'),
      h('div', { class: 'seg', style: 'margin-bottom:12px;width:fit-content' }, [[false, '칠하기'], [true, '지우개']].map(([v, t]) => h('button', { class: erase === v ? 'on' : '', textContent: t, onclick: () => { erase = v; panel(); } }))),
      field('붓 크기', h('input', { id: 'brushsize', type: 'range', min: 6, max: Math.round(W * .4), step: 1, value: size, oninput: e => { size = +e.target.value; ring(); } })),
      field('무엇을 그릴까요?', area(text, v => { text = v; }, 2, '주먹 쥔 손, 활짝 웃는 표정')),
      h('div', { class: 'tags', style: 'margin:-4px 0 12px' }, Object.entries(PATCH).map(([k, v]) => h('button', { textContent: k, onclick: () => { text = v; if (k === '배경만') mine = []; panel(); } }))),
      field('칠한 곳의 인물', select([['', '없음'], ...S.cast.map(x => [x.id, x.name || '이름 없음'])], mine[0] || '', v => { mine = v ? [v] : []; })),
      field('바꾸는 정도', h('div', { class: 'tags', style: 'margin-top:3px' }, [[.5, '조금'], [.7, '보통'], [.88, '많이'], [1, '완전히 새로']].map(([v, t]) => h('button', { class: strength === v ? 'on' : '', textContent: t, onclick: () => { strength = v; panel(); } })))),
      h('p', { id: 'patchnote', class: 'lead', role: 'status', style: 'min-height:1.6em' }, busy ? '준비 중' : note),
      h('div', { class: 'acts', style: 'flex-wrap:wrap;margin-top:0' }, busy ? btn('중지', () => $('#stop').onclick(), 'bad') : btn('칠한 곳 다시 그리기', act, 'pri'), btn('되돌리기', undo, '', { disabled: !!busy }), btn('모두 지우기', () => { lines.length = 0; wipe(); }, '', { disabled: !!busy }), h('button', { class: 'btn', textContent: '누르는 동안 원본', onpointerdown: () => { before = true; show(); }, onpointerup: () => { before = false; show(); }, onpointerleave: () => { before = false; show(); } }), btn('닫기', () => $('#dlg').close(), '', { disabled: !!busy }))].filter(Boolean));
  }
  const keys = e => { if (e.ctrlKey && e.code === 'KeyZ' && !isText(e.target)) { e.preventDefault(); e.stopPropagation(); if (!busyHere) undo(); } }; addEventListener('keydown', keys, true);
  panel(); show(); fitTool(c, W, H); mask.style.width = c.style.width; mask.style.height = c.style.height;
  openTool('부분 수정', stack, opt, () => { removeEventListener('keydown', keys, true); render(); });
}
