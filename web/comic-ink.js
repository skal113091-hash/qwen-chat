'use strict';
// 콘티 그리기: 흰 쪽에 컷 칸과 낙서를 직접 그리면, 낙서를 색 덩어리로 바꿔 그림 모델의 밑그림으로 씁니다.
// page.ink: 선 [{ c 색, w 굵기, who 인물, p 점들 }], page.free: 직접 그린 컷 칸 [{ x, y, w, h }]. 모두 페이지 단위입니다.
const INKS = ['#d0432f', '#2f6fd0', '#2f8f4e', '#a24bc0', '#c77a12', '#0f8f96', '#c23a7c', '#6b5bd6'];
const inkOf = id => INKS[Math.max(0, S.cast.findIndex(c => c.id === id)) % INKS.length];
const I = { tool: 'pen', who: '', color: '#333333', wide: 5, sel: null, look: false, drag: null };
const boxOf = pts => { const x = pts.map(p => p[0]), y = pts.map(p => p[1]), a = Math.min(...x), b = Math.min(...y); return { x: a, y: b, w: Math.max(...x) - a, h: Math.max(...y) - b }; };
const within = (p, c) => p[0] >= c.x && p[0] <= c.x + c.w && p[1] >= c.y && p[1] <= c.y + c.h;
const share = (s, c) => s.p.filter(p => within(p, c)).length / s.p.length;
const inkIn = (pg, c) => (pg.ink || []).filter(s => s.p.some(p => within(p, c)));
function inkCell(p) { const pg = pageOf(p); return pg && cellsOf(pg, S.work).cells[pg.panels.indexOf(p)]; }
const hasInk = p => { const pg = pageOf(p), c = inkCell(p); return !!c && (!!pg.scan || inkIn(pg, c).length > 0); };

function line(g, s, color = s.who ? inkOf(s.who) : s.c, w = s.w) {
  g.strokeStyle = g.fillStyle = color; g.lineWidth = w; g.lineCap = g.lineJoin = 'round'; g.beginPath();
  if (s.p.length < 3) { g.arc(...s.p[0], w / 2, 0, 7); g.fill(); g.beginPath(); }
  s.p.forEach((p, i) => i ? g.lineTo(p[0], p[1]) : g.moveTo(p[0], p[1])); g.stroke();
}
function drawInk(g, pg) {
  const im = picture(pg.scan);
  if (im) { const H = PW * S.work.ratio, k = Math.min(PW / im.naturalWidth, H / im.naturalHeight); g.save(); g.globalCompositeOperation = 'multiply'; g.drawImage(im, (PW - im.naturalWidth * k) / 2, (H - im.naturalHeight * k) / 2, im.naturalWidth * k, im.naturalHeight * k); g.restore(); }
  for (const s of pg.ink || []) line(g, s);
}

// 한 인물의 낙서를 머리, 윗옷, 아래옷 색 덩어리로 바꿉니다. 위쪽의 동그라미를 머리로 봅니다.
function blockFigure(g, strokes, c) {
  const info = strokes.map(s => { const b = boxOf(s.p), a = s.p[0], z = s.p.at(-1), d = Math.max(b.w, b.h, 1); return { s, b, d, closed: s.p.length > 5 && Math.hypot(a[0] - z[0], a[1] - z[1]) < d * .4 && Math.min(b.w, b.h) > d * .35 }; });
  const all = boxOf(strokes.flatMap(s => s.p)), round = info.filter(i => i.closed && i.d > Math.max(all.w, all.h) * .1).sort((a, b) => a.b.y - b.b.y)[0];
  const alone = round && !info.some(i => i !== round && i.b.y + i.b.h > round.b.y + round.b.h * 1.4);
  const head = round?.b || { x: all.x + all.w / 2 - all.h * .09, y: all.y, w: all.h * .18, h: all.h * .2 };
  const hx = head.x + head.w / 2, hy = head.y + head.h / 2, u = Math.max(head.w, head.h);
  const inHead = i => i !== round && Math.hypot((i.b.x + i.b.w / 2 - hx) / (head.w / 2 || 1), (i.b.y + i.b.h / 2 - hy) / (head.h / 2 || 1)) < 1 && i.d < u * 1.1;
  const body = info.filter(i => i !== round && !inHead(i)), long = c.tags ? /long hair|twintails|ponytail|waist|braid/i.test(c.tags) : c.sex === '여자';
  // 맨 아래까지 닿는 선을 다리로 보고, 다리가 갈라지는 곳을 허리로 잡습니다.
  const legs = body.filter(i => !i.closed && i.b.y + i.b.h > all.y + all.h * .85 && i.b.y > head.y + head.h * 1.5), waist = legs.length ? Math.min(...legs.map(i => i.b.y)) : head.y + head.h * 3;
  if (long) { g.fillStyle = c.hair; g.beginPath(); g.ellipse(hx, hy + head.h * .35, head.w * .64, head.h * .85, 0, 0, 7); g.fill(); }
  g.lineCap = g.lineJoin = 'round';
  // 아래옷을 먼저, 윗옷을 나중에 칠합니다. 허리 높이를 기준으로 위아래를 나눕니다.
  for (const part of ['bottom', 'top']) {
    g.save(); g.beginPath(); part === 'top' ? g.rect(-9e3, -9e3, 2e4, 9e3 + waist) : g.rect(-9e3, waist, 2e4, 9e3); g.clip();
    g.strokeStyle = g.fillStyle = c[part];
    for (const i of body) { g.lineWidth = u * (i.b.h > i.b.w * 2.2 && Math.abs(i.b.x + i.b.w / 2 - hx) < u * .45 && !i.closed && part === 'top' ? .85 : .36); g.beginPath(); i.s.p.forEach((p, k) => k ? g.lineTo(...p) : g.moveTo(...p)); g.stroke(); if (i.closed) g.fill(); }
    g.restore();
  }
  if (alone) { g.fillStyle = c.top; g.beginPath(); g.ellipse(hx, head.y + head.h * 1.95, head.w * 1.05, head.h * .85, 0, Math.PI, 0); g.fill(); g.fillStyle = c.skin; g.fillRect(hx - head.w * .16, hy + head.h * .3, head.w * .32, head.h * .45); }
  g.fillStyle = c.skin; g.beginPath(); g.ellipse(hx, hy, head.w * .5, head.h * .5, 0, 0, 7); g.fill();
  g.save(); g.clip(); g.fillStyle = c.hair; g.fillRect(head.x - 9, head.y - 9, head.w + 18, head.h * .36 + 9); g.restore();
  for (const i of info) line(g, i.s, '#1b1b1b', Math.max(2, Math.min(i.s.w, u * .05)));
}
const isMono = () => /흑백/.test(S.work.style);
function finishBase(c, grain = 26) {
  // 고른 색 그대로면 밋밋하게 나와서 약한 알갱이를 더하고, 흑백 그림이면 색을 뺍니다.
  const g = c.getContext('2d'), d = g.getImageData(0, 0, c.width, c.height), a = d.data, r = rng('grain'), mono = isMono();
  for (let i = 0; i < a.length; i += 4) { const n = (r() - .5) * grain; if (mono) { const l = a[i] * .299 + a[i + 1] * .587 + a[i + 2] * .114; a[i] = a[i + 1] = a[i + 2] = l + n; } else { a[i] += n; a[i + 1] += n; a[i + 2] += n; } }
  g.putImageData(d, 0, 0); return c;
}
function toPanel(g, cell, W, H) { const s = Math.max(cell.w / W, cell.h / H); g.setTransform(1 / s, 0, 0, 1 / s, W / 2 - (cell.x + cell.w / 2) / s, H / 2 - (cell.y + cell.h / 2) / s); }
async function inkBase(p, W, H, raw) {
  const pg = pageOf(p), cell = inkCell(p), c = canvasOf(W, H), g = c.getContext('2d', { willReadFrequently: true });
  if (pg.scan) await loadPicture(pg.scan);
  const mood = MOODS[moodOf(p)]; g.fillStyle = '#fff'; g.fillRect(0, 0, W, H);
  if (!raw) { const k = g.createLinearGradient(0, 0, 0, H); k.addColorStop(0, mood?.sky || '#dfe3e8'); k.addColorStop(1, mood?.ground || '#b4b9bf'); g.fillStyle = k; g.fillRect(0, 0, W, H); }
  toPanel(g, cell, W, H);
  if (raw) { drawInk(g, pg); return c; }
  drawInk(g, { scan: pg.scan, ink: (pg.ink || []).filter(s => !s.who) });
  const ink = (pg.ink || []).filter(s => s.who && share(s, cell) > .4), ids = [...new Set(ink.map(s => s.who))].filter(who);
  // 발이 위에 있는 인물이 뒤에 있는 것으로 보고 먼저 칠합니다.
  const low = id => Math.max(...ink.filter(s => s.who === id).flatMap(s => s.p.map(q => q[1])));
  for (const id of ids.sort((a, b) => low(a) - low(b))) blockFigure(g, ink.filter(s => s.who === id), who(id));
  g.setTransform(1, 0, 0, 1, 0, 0);
  return finishBase(c);
}
const inkImage = async (p, W, H) => (await inkBase(p, W, H)).toDataURL('image/png');
// 장면 설명이 비어 있으면 낙서를 글 모델에게 보여 주고 받아 적게 합니다.
async function readInk(p, opt) {
  const cell = inkCell(p), [W, H] = sizeFor(cell.w, cell.h, .45), c = await inkBase(p, W, H, true), cast = p.chars.map(who).filter(Boolean);
  const names = { '#d0432f': 'red', '#2f6fd0': 'blue', '#2f8f4e': 'green', '#a24bc0': 'purple', '#c77a12': 'orange', '#0f8f96': 'teal', '#c23a7c': 'pink', '#6b5bd6': 'violet' };
  const text = await ask(helper(), `This is one panel of a rough hand-drawn comic storyboard, drawn with simple lines. ${cast.length ? `People: ${cast.map(x => `the ${names[inkOf(x.id)]} figure is ${x.name}`).join(', ')}. ` : ''}Other lines are background and objects. In Korean, describe in one or two short plain sentences what the panel shows: each person's pose, expression and direction, and the objects or place you can recognize. Do not mention colors, lines, sketches or drawing. If something is unclear, leave it out.`, { ...opt, images: [c.toDataURL('image/jpeg', .9).split(',')[1]] });
  p.scene = text.replace(/\s+/g, ' ').trim().slice(0, 300); changed(false);
}

// ---------- 컷 칸 ----------
function toFree(pg) { if (!pg.free) { pg.free = cellsOf(pg, S.work).cells.map(({ x, y, w, h }) => ({ x, y, w, h })); pg.slant = false; } }
function sortFree(pg) {
  // 세로로 절반 넘게 겹치는 칸은 같은 줄로 보고 읽는 순서를 정합니다.
  const all = pg.free.map((f, i) => ({ f, p: pg.panels[i] })).sort((a, b) => a.f.y - b.f.y), rows = [];
  for (const q of all) { const r = rows.at(-1), t = r?.[0].f; if (t && Math.min(t.y + t.h, q.f.y + q.f.h) - q.f.y > Math.min(t.h, q.f.h) * .5) r.push(q); else rows.push([q]); }
  const out = rows.flatMap(r => r.sort((a, b) => (a.f.x - b.f.x) * (S.work.rtl ? -1 : 1)));
  pg.free = out.map(q => q.f); pg.panels = out.map(q => q.p);
}
function syncChars(pg) {
  const { cells } = cellsOf(pg, S.work), known = new Set((pg.ink || []).map(s => s.who).filter(Boolean));
  pg.panels.forEach((p, i) => {
    const at = {}; for (const s of pg.ink || []) if (s.who && who(s.who) && share(s, cells[i]) > .4) (at[s.who] ||= []).push(...s.p.map(q => q[0]));
    const mid = id => at[id].reduce((a, b) => a + b, 0) / at[id].length, drawn = Object.keys(at).sort((a, b) => mid(a) - mid(b)), was = p.inked || [];
    // 낙서로 넣은 인물만 자동으로 바꾸고, 직접 고른 인물은 그대로 둡니다.
    if (drawn.length || was.length) { p.chars = [...drawn, ...p.chars.filter(c => !drawn.includes(c) && !was.includes(c))]; p.inked = drawn; }
  });
}
const snapTo = (v, list) => { const n = list.reduce((a, b) => Math.abs(b - v) < Math.abs(a - v) ? b : a, 1e9); return Math.abs(n - v) < 9 ? n : v; };

// ---------- 화면 ----------
let sheet = null, inkScale = 1, baseShown = [];
function inkView() {
  const pg = page();
  if (render.tab !== 'ink' || !sheet?.isConnected) {
    sheet = h('canvas', { id: 'paper', tabIndex: 0 }); sheet.setAttribute('aria-label', '콘티를 그리는 쪽'); sheet.style.cursor = 'crosshair';
    $('#body').replaceChildren(h('div', { id: 'desk', class: 'ink' }, h('nav', { id: 'pages', 'aria-label': '쪽 목록' }), h('div', { id: 'stagewrap' }, h('div', { id: 'stagebox' }, sheet)), h('aside', { id: 'side2' })));
    render.tab = 'ink'; inkEvents(); new ResizeObserver(() => { if (sheet?.isConnected) inkSize(); }).observe($('#stagebox'));
  }
  if (!pg.panels.some(p => p.id === I.sel)) I.sel = null;
  inkSize(); inkPages(); inkSide();
}
function inkSize() {
  const box = $('#stagebox'), r = S.work.ratio, room = box.clientWidth - 32, w = Math.max(240, r > 2 ? Math.min(room, 760) : Math.min(room, (box.clientHeight - 32) / r)), dpr = Math.min(2, devicePixelRatio || 1);
  sheet.style.width = w + 'px'; sheet.style.height = w * r + 'px'; sheet.width = Math.round(w * dpr); sheet.height = Math.round(w * dpr * r); inkScale = sheet.width / PW; inkPaint();
}
function paintSheet(g, pg, scale, ui) {
  g.setTransform(scale, 0, 0, scale, 0, 0); g.fillStyle = '#fff'; g.fillRect(0, 0, PW, PW * S.work.ratio);
  const { cells } = cellsOf(pg, S.work);
  if (ui && I.look) baseShown.forEach((c, i) => { if (c && cells[i]) { g.save(); polygon(g, cells[i].pts); g.clip(); const s = Math.max(cells[i].w / c.width, cells[i].h / c.height); g.drawImage(c, cells[i].x + (cells[i].w - c.width * s) / 2, cells[i].y + (cells[i].h - c.height * s) / 2, c.width * s, c.height * s); g.restore(); } });
  else drawInk(g, pg);
  cells.forEach((c, i) => { const on = ui && pg.panels[i]?.id === I.sel; g.lineWidth = on ? 5 : 3; g.strokeStyle = on ? '#1f9e80' : '#000'; polygon(g, c.pts); g.stroke(); if (ui) { g.fillStyle = on ? '#1f9e80' : '#8a928e'; g.font = '700 17px "Malgun Gothic",sans-serif'; g.textAlign = 'left'; g.textBaseline = 'top'; g.fillText(i + 1, c.x + 8, c.y + 7); } });
  pg.panels.forEach((p, i) => { if (cells[i]) for (const b of p.bubbles) drawBubble(g, b, cells[i]); });
  return cells;
}
function inkPaint() {
  if (!sheet?.isConnected) return;
  const g = sheet.getContext('2d'), pg = page(), cells = paintSheet(g, pg, inkScale, true), d = I.drag;
  if (I.tool === 'cut') { const c = cells[pg.panels.findIndex(p => p.id === I.sel)]; if (c) for (const [x, y] of [[c.x, c.y], [c.x + c.w, c.y], [c.x, c.y + c.h], [c.x + c.w, c.y + c.h]]) { g.beginPath(); g.arc(x, y, 8, 0, 7); g.fillStyle = '#1f9e80'; g.fill(); g.strokeStyle = '#fff'; g.lineWidth = 2; g.stroke(); } }
  if (d?.t === 'new' && d.r) { g.setLineDash([8, 6]); g.strokeStyle = '#1f9e80'; g.lineWidth = 3; g.strokeRect(d.r.x, d.r.y, d.r.w, d.r.h); g.setLineDash([]); }
}
function inkPages() {
  const box = $('#pages'), w = S.work;
  box.replaceChildren(...w.pages.map((pg, i) => { const c = canvasOf(160, 160 * w.ratio); paintSheet(c.getContext('2d'), pg, c.width / PW, false); return h('button', { class: 'p' + (i === S.page ? ' on' : ''), onclick: () => { S.page = i; I.sel = null; I.look = false; inkView(); } }, c, String(i + 1)); }), btn('흰 쪽 추가', () => { addBlank(); inkView(); }, 's'));
}
function addBlank() { S.work.pages.push({ id: uid(), rows: [], panels: [], free: [], ink: [] }); S.page = S.work.pages.length - 1; I.sel = null; I.tool = 'cut'; I.look = false; changed(); }
async function showBase(on) {
  I.look = on; baseShown = [];
  if (on) { const pg = page(); for (const p of pg.panels) { const c = inkCell(p), [W, H] = sizeFor(c.w, c.h, .3); baseShown.push(await inkBase(p, W, H)); } }
  inkPaint(); inkSide();
}
function inkSide() {
  const pg = page(), p = pg.panels.find(x => x.id === I.sel), box = $('#side2'), pen = I.tool === 'pen', free = !!pg.free;
  const tool = (k, t) => h('button', { class: I.tool === k ? 'on' : '', textContent: t, onclick: () => { I.tool = k; if (I.look) showBase(false); else { inkPaint(); inkSide(); } } });
  box.replaceChildren(...[
    h('div', { class: 'seg', style: 'width:fit-content;margin-bottom:10px' }, tool('cut', '컷 칸'), tool('pen', '펜'), tool('erase', '지우개'), tool('say', '대사')),
    h('p', { class: 'lead', style: 'margin-bottom:12px' }, { cut: '빈 곳을 끌어 칸을 만듭니다. 칸을 끌면 옮겨지고, 모서리로 크기를 바꿉니다.', pen: '누구를 그릴지 먼저 고르세요. 머리는 동그라미, 몸은 막대로 그려도 됩니다.', erase: '지울 선 위를 문지르세요.', say: '대사를 넣을 자리를 누르세요.' }[I.tool]),
    pen && h('div', {}, h('div', { class: 'tags', style: 'margin:0 0 10px' }, h('button', { class: I.who ? '' : 'on', textContent: '배경·소품', onclick: () => { I.who = ''; inkSide(); } }), S.cast.map(c => h('button', { class: I.who === c.id ? 'on' : '', style: `border-color:${inkOf(c.id)}`, onclick: () => { I.who = c.id; inkSide(); } }, h('span', { style: `color:${inkOf(c.id)}`, textContent: '● ' }), c.name || '이름 없음'))),
      S.cast.length ? null : btn('등장인물 만들기', () => { S.tab = 'cast'; render(); }, 's'),
      I.who ? null : h('div', { class: 'line', style: 'margin-bottom:8px' }, ['#333333', '#8a8f94', '#7a5230', '#4f8a4b', '#3d6fb6', '#d9a441', '#c0392b', '#ffffff'].map(x => h('button', { title: x, 'aria-label': '색 ' + x, style: `width:26px;height:26px;background:${x};border:2px solid ${x === I.color ? 'var(--accent)' : 'var(--line)'}`, onclick: () => { I.color = x; inkSide(); } })), h('input', { type: 'color', value: I.color, oninput: e => { I.color = e.target.value; } })),
      field('굵기', range(2, 90, 1, I.wide, v => { I.wide = v; }))),
    h('hr'),
    ...(p ? [h('h3', {}, `${pg.panels.indexOf(p) + 1}번 컷`), ...sceneFields(p), h('div', { class: 'line', style: 'margin-top:10px' }, btn('이 컷 그리기', () => { S.sel = p.id; S.bub = null; S.tab = 'page'; render(); return drawPanels([p]); }, 'pri'), hasInk(p) && btn('낙서 읽어 장면 쓰기', async () => { await work('낙서 읽기', opt => readInk(p, opt)); remember(); inkSide(); }, 's'), sure('컷 삭제', () => { removePanel(p); I.sel = null; changed(); inkView(); })),
      ...p.bubbles.map(b => h('div', { style: 'margin-top:8px' }, sayRow(p, b))), h('hr')] : []),
    h('h3', {}, `${S.page + 1}쪽 전체`),
    field('배경 (컷마다 따로 적지 않으면 이것을 씁니다)', input(pg.place, v => { pg.place = v; changed(); }, '비 오는 학교 정문')),
    field('분위기', moodSelect(pg.mood || '', v => { pg.mood = v; changed(); if (I.look) showBase(true); }, '없음')),
    field('콘티를 따르는 정도', h('div', { class: 'tags', style: 'margin-top:3px' }, [[.88, '느슨하게'], [.8, '보통'], [.7, '가깝게'], [.58, '거의 그대로']].map(([v, t]) => h('button', { class: (pg.hold || .8) === v ? 'on' : '', textContent: t, onclick: () => { pg.hold = v; changed(); inkSide(); } })))),
    pg.panels.length ? check('AI가 받을 밑그림 미리보기', I.look, guard(showBase)) : null,
    h('div', { class: 'line', style: 'margin:12px 0' }, btn('이 쪽 그리기', () => { if (!pg.panels.length) throw new Error('컷 칸을 먼저 그려 주세요.'); S.sel = S.bub = null; S.tab = 'page'; render(); return drawPanels([...pg.panels]); }, 'pri')),
    h('div', { class: 'line' }, btn(pg.scan ? '종이 콘티 바꾸기' : '종이 콘티 사진 넣기', async () => { const s = await pickImage(); if (s) { pg.scan = s; await loadPicture(s); changed(); inkView(); } }, 's'), pg.scan && btn('사진 빼기', () => { delete pg.scan; changed(); inkView(); }, 's')),
    h('div', { class: 'line', style: 'margin-top:8px' }, sure('낙서 모두 지우기', () => { pg.ink = []; syncChars(pg); changed(); inkView(); }), sure('쪽 삭제', () => { dropPage(pg); changed(); inkView(); })),
    h('p', { class: 'lead', style: 'margin-top:14px;font-size:12.5px' }, 'Shift를 누르고 그으면 직선, Ctrl+Z는 되돌리기입니다.')].filter(Boolean));
}
function inkEvents() {
  const at = e => { const r = sheet.getBoundingClientRect(); return [+((e.clientX - r.left) / r.width * PW).toFixed(1), +((e.clientY - r.top) / r.height * PW * S.work.ratio).toFixed(1)]; };
  const pick = q => { const pg = page(), { cells } = cellsOf(pg, S.work); for (let i = cells.length - 1; i >= 0; i--) if (inPoly({ x: q[0], y: q[1] }, cells[i].pts)) return i; return -1; };
  const done = () => { I.drag = null; syncChars(page()); changed(); remember(); inkPaint(); inkPages(); inkSide(); };
  const rub = q => { const pg = page(), r = Math.max(9, I.wide), n = (pg.ink || []).length; pg.ink = (pg.ink || []).filter(s => !s.p.some((p, i) => { const o = s.p[i - 1] || p, dx = p[0] - o[0], dy = p[1] - o[1], t = Math.max(0, Math.min(1, ((q[0] - o[0]) * dx + (q[1] - o[1]) * dy) / (dx * dx + dy * dy || 1))); return Math.hypot(o[0] + dx * t - q[0], o[1] + dy * t - q[1]) < r + s.w / 2; })); if (pg.ink.length !== n) inkPaint(); };
  sheet.onpointerdown = e => {
    if (e.button || I.look) { if (I.look) toast('미리보기를 끄면 그릴 수 있습니다'); return; }
    remember(); sheet.setPointerCapture(e.pointerId); sheet.focus({ preventScroll: true }); const pg = page(), q = at(e), i = pick(q);
    if (I.tool === 'pen') { const s = { c: I.color, w: e.pointerType === 'pen' && e.pressure ? +(I.wide * (.5 + e.pressure)).toFixed(1) : I.wide, who: I.who, p: [q] }; (pg.ink ||= []).push(s); I.drag = { t: 'pen', s }; if (i >= 0) I.sel = pg.panels[i].id; }
    else if (I.tool === 'erase') { I.drag = { t: 'erase' }; rub(q); }
    else if (I.tool === 'say') {
      if (i < 0) return toast('컷 칸 안을 눌러 주세요');
      const c = cellsOf(pg, S.work).cells[i], p = pg.panels[i], b = newBubble(p, { x: (q[0] - c.x) / c.w, y: (q[1] - c.y) / c.h, text: '대사', moved: true }); I.sel = p.id; done();
      const el = [...document.querySelectorAll('#side2 .say input')][p.bubbles.indexOf(b)]; setTimeout(() => { el?.focus(); el?.select(); }); return;
    } else {
      toFree(pg); const k = pg.panels.findIndex(p => p.id === I.sel), f = pg.free[k];
      const hit = f && [[0, 0], [1, 0], [0, 1], [1, 1]].find(([a, b]) => Math.hypot(f.x + f.w * a - q[0], f.y + f.h * b - q[1]) < 18);
      if (hit) I.drag = { t: 'size', f, hit, was: { ...f } };
      else if (i >= 0) { I.sel = pg.panels[i].id; const g = pg.free[i], mine = (pg.ink || []).filter(s => share(s, g) > .5); I.drag = { t: 'move', f: g, was: { ...g }, from: q, ink: mine.map(s => [s, s.p.map(p => [...p])]) }; }
      else { I.sel = null; I.drag = { t: 'new', from: q }; }
    }
    inkPaint();
  };
  sheet.onpointermove = e => {
    const d = I.drag; if (!d) return;
    const q = at(e), pg = page(), H = PW * S.work.ratio, lim = (v, a, b) => Math.max(a, Math.min(b, v));
    const others = (pg.free || []).filter(f => f !== d.f), xs = [MARGIN, PW - MARGIN, ...others.flatMap(f => [f.x, f.x + f.w, f.x + f.w + GAP_X, f.x - GAP_X])], ys = [MARGIN, H - MARGIN, ...others.flatMap(f => [f.y, f.y + f.h, f.y + f.h + GAP_Y, f.y - GAP_Y])];
    if (d.t === 'pen') { if (e.shiftKey) d.s.p = [d.s.p[0], q]; else for (const c of e.getCoalescedEvents?.() || [e]) { const z = at(c), l = d.s.p.at(-1); if (Math.hypot(z[0] - l[0], z[1] - l[1]) > 2) d.s.p.push(z); } }
    if (d.t === 'erase') return rub(q);
    if (d.t === 'new') { const x = snapTo(lim(q[0], 0, PW), xs), y = snapTo(lim(q[1], 0, H), ys), a = snapTo(d.from[0], xs), b = snapTo(d.from[1], ys); d.r = { x: Math.min(a, x), y: Math.min(b, y), w: Math.abs(x - a), h: Math.abs(y - b) }; }
    if (d.t === 'size') { const w = d.was, x = snapTo(lim(q[0], 0, PW), xs), y = snapTo(lim(q[1], 0, H), ys), a = d.hit[0] ? w.x : w.x + w.w, b = d.hit[1] ? w.y : w.y + w.h; if (Math.abs(x - a) > 50 && Math.abs(y - b) > 50) Object.assign(d.f, { x: Math.min(a, x), y: Math.min(b, y), w: Math.abs(x - a), h: Math.abs(y - b) }); }
    if (d.t === 'move') {
      const w = d.was, nx = lim(w.x + q[0] - d.from[0], 0, PW - w.w), ny = lim(w.y + q[1] - d.from[1], 0, H - w.h), l = snapTo(nx, xs), r = snapTo(nx + w.w, xs) - w.w, t = snapTo(ny, ys), b = snapTo(ny + w.h, ys) - w.h;
      d.f.x = l !== nx ? l : r; d.f.y = t !== ny ? t : b; const dx = d.f.x - w.x, dy = d.f.y - w.y; for (const [s, p] of d.ink) s.p = p.map(([x, y]) => [+(x + dx).toFixed(1), +(y + dy).toFixed(1)]);
    }
    inkPaint();
  };
  sheet.onpointerup = sheet.onpointercancel = () => {
    const d = I.drag, pg = page(); if (!d) return;
    if (d.t === 'new') { if (!d.r || d.r.w < 50 || d.r.h < 50) { I.drag = null; inkPaint(); inkSide(); return; } const p = newPanel(); pg.free.push(d.r); pg.panels.push(p); I.sel = p.id; }
    if (d.t !== 'pen' && d.t !== 'erase') sortFree(pg);
    done();
  };
}
