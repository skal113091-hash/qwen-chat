'use strict';
// ---------- 넣은 그림 점검 ----------
// 학습을 망치기 쉬운 그림을 찾아 알려 줍니다. 그림은 이 창에서만 읽고, 빼는 그림은 지우지 않고 "빼 둔 그림"으로 옮깁니다.
const SMALL = 768, seenPics = new Map(); // 그림마다 한 번만 살펴봅니다.
const fresh = new Set(); // 방금 넣어서 아직 나누지 않은 그림
let checking = 0, cutting = '';
const picKey = f => [kind, name, f].join('/');
function shrunk(im, max) {
  const k = Math.min(1, max / Math.max(im.width, im.height)), c = document.createElement('canvas'), g = c.getContext('2d', { willReadFrequently: true });
  c.width = Math.max(1, Math.round(im.width * k)); c.height = Math.max(1, Math.round(im.height * k)); g.fillStyle = '#fff'; g.fillRect(0, 0, c.width, c.height); g.drawImage(im, 0, 0, c.width, c.height);
  return { k, w: c.width, h: c.height, d: g.getImageData(0, 0, c.width, c.height).data };
}
// 흰 여백으로 가로, 세로를 번갈아 나누고, 남은 칸은 비스듬한 여백으로 한 번 더 나눕니다. 테두리가 두 변 이상 있는 칸만 컷으로 봅니다.
const WHITE = 200, INK = 185; // 이보다 밝으면 여백, 어두우면 선으로 봅니다.
function findPanels(im) {
  const { k, w, h, d } = shrunk(im, 900); let lum = new Uint8Array(w * h);
  for (let i = 0; i < lum.length; i++) lum[i] = Math.min(254, (d[i * 4] * 3 + d[i * 4 + 1] * 6 + d[i * 4 + 2]) / 10); // 255는 지운 바깥쪽 표시로 씁니다.
  const px = (b, row, n, j) => lum[row ? n * w + b.x + j : (b.y + j) * w + n];
  // 테두리 두 줄은 어두운 점 두 개로 보이므로, 잡티는 한두 점보다 적게만 봐줍니다.
  const bare = (b, row, n) => { let dark = 0; const len = row ? b.w : b.h, max = Math.min(1, Math.floor(len * .003)); for (let j = 0; j < len; j++) if (px(b, row, n, j) < WHITE && ++dark > max) return false; return true; };
  const runs = (b, row) => { const out = [], from = row ? b.y : b.x, to = from + (row ? b.h : b.w); let s = -1; for (let n = from; n <= to; n++) { const full = n < to && !bare(b, row, n); if (full && s < 0) s = n; if (!full && s >= 0) { out.push([s, n]); s = -1; } } return out; };
  // 사진으로 찍은 종이나 회색 바탕처럼 한 가지 색인 바깥 줄은 먼저 걷어 냅니다.
  const flat = (b, row, n) => { let lo = 255, hi = 0; const len = row ? b.w : b.h; for (let j = 0; j < len; j += 2) { const v = px(b, row, n, j); if (v < lo) lo = v; if (v > hi) hi = v; } return hi - lo < 36; };
  const page = { x: 0, y: 0, w, h };
  for (let turn = 0; turn < 2; turn++) {
    while (page.h > h * .6 && flat(page, true, page.y)) { page.y++; page.h--; } while (page.h > h * .6 && flat(page, true, page.y + page.h - 1)) page.h--;
    while (page.w > w * .6 && flat(page, false, page.x)) { page.x++; page.w--; } while (page.w > w * .6 && flat(page, false, page.x + page.w - 1)) page.w--;
  }
  // 여백이 회색 무늬인 페이지는 여백을 흰색으로, 나머지를 선으로 바꿔서 봅니다.
  const ring = []; for (let q = 1; q < Math.max(3, w * .012); q++) for (let y = 0; y < h; y++) ring.push(lum[y * w + q], lum[y * w + w - 1 - q]);
  const tone = ring.reduce((a, v) => a + v, 0) / ring.length, near = v => Math.abs(v - tone) < 34;
  if (tone > 60 && tone < 225) {
    const soft = new Uint8Array(w * h), r = 2; let same = 0;
    for (let y = r; y < h - r; y++) for (let x = r; x < w - r; x++) { let sum = 0; for (let j = -r; j <= r; j++) for (let i = -r; i <= r; i++) sum += lum[(y + j) * w + x + i]; soft[y * w + x] = near(sum / 25) ? 254 : 0; }
    for (let y = r; y < h - r; y++) same += (soft[y * w + r + 1] ? 1 : 0) + (soft[y * w + w - r - 2] ? 1 : 0);
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) if (y < r || y >= h - r || x < r || x >= w - r) soft[y * w + x] = 254;
    if (same > (h - 2 * r) * 1.8) lum = soft;
  }
  const cut = (b, row, tried, deep) => {
    const got = runs(b, row).map(([s, e]) => row ? { x: b.x, y: s, w: b.w, h: e - s } : { x: s, y: b.y, w: e - s, h: b.h });
    if (deep > 7 || !got.length) return got;
    if (got.length === 1) { const same = got[0].w === b.w && got[0].h === b.h; return tried && same ? got : cut(got[0], !row, same, deep + 1); }
    return got.flatMap(p => cut(p, !row, false, deep + 1));
  };
  const edge = (b, side) => { // 가장자리 몇 줄 안에 이어진 선이 있는지
    const row = side < 2, len = row ? b.w : b.h, deep = Math.max(3, Math.round(Math.max(w, h) * .008)); let dark = 0;
    for (let j = 0; j < len; j++) for (let q = 0; q < deep; q++) if (px(b, row, side === 0 ? b.y + q : side === 1 ? b.y + b.h - 1 - q : side === 2 ? b.x + q : b.x + b.w - 1 - q, j) < INK) { dark++; break; }
    return dark > len * .85;
  };
  const fits = b => b.w > w * .14 && b.h > h * .07;
  // 비스듬한 여백: 밝은 줄 하나를 양옆의 테두리 선이 나란히 감싸는 자리를 찾습니다.
  const slant = b => {
    let best = null;
    for (const row of [false, true]) {
      const len = row ? b.w : b.h, wide = row ? b.h : b.w, base = row ? b.y : b.x, step = Math.max(1, Math.round(len / 160)), lean = Math.round(Math.min(wide * .35, len * .5));
      const share = (p, q, dark) => { let miss = 0, all = 0; const most = len / step * (dark ? .15 : .03); for (let j = 4; j < len - 4; j += step) { const v = px(b, row, Math.round(base + p + (q - p) * j / len), j); if (v === 255) continue; all++; if (dark ? v >= INK : v < WHITE) if (++miss > most) return 0; } return all * step > len * .4 && miss <= all * (dark ? .15 : .03) ? 1 - miss / all : 0; };
      for (let p = Math.round(wide * .14); p < wide * .86; p++) for (let q = Math.max(Math.round(wide * .14), p - lean); q < Math.min(wide * .86, p + lean); q++) {
        if (share(p, q) < .97) continue;
        const side = s => { let top = 0; for (let g = 1; g <= 9; g++) top = Math.max(top, share(p + s * g, q + s * g, true)); return top; }, score = Math.min(side(-1), side(1));
        if (score > .85 && score > (best?.score || 0)) best = { score, row, p, q };
      }
    }
    if (!best) return null;
    const { row, p, q } = best, X = b.x, Y = b.y, R = X + b.w, B = Y + b.h;
    return row ? [[[X, Y], [R, Y], [R, Y + q], [X, Y + p]], [[X, Y + p], [R, Y + q], [R, B], [X, B]]] : [[[X, Y], [X + p, Y], [X + q, B], [X, B]], [[X + p, Y], [R, Y], [R, B], [X + q, B]]];
  };
  // 비스듬히 나눈 뒤에는 바깥쪽을 희게 지우고, 그 안에서 다시 나눕니다.
  const within = (shape, x, y) => { let odd = false; for (let i = 0, j = shape.length - 1; i < shape.length; j = i++) { const [ax, ay] = shape[i], [bx, by] = shape[j]; if (ay > y !== by > y && x < (bx - ax) * (y - ay) / (by - ay) + ax) odd = !odd; } return odd; };
  const split = (box, clips, deep) => cut(box, true, false, 0).filter(fits).flatMap(b => {
    const two = deep < 3 && slant(b); if (!two) return [{ ...b, clips, lines: clips.length ? 4 : [0, 1, 2, 3].filter(s => edge(b, s)).length }];
    const whole = lum, out = [];
    for (const shape of two) {
      const xs = shape.map(v => v[0]), ys = shape.map(v => v[1]), x = Math.min(...xs), y = Math.min(...ys), area = { x, y, w: Math.max(...xs) - x, h: Math.max(...ys) - y };
      lum = whole.slice(); for (let j = area.y; j < area.y + area.h; j++) for (let i = area.x; i < area.x + area.w; i++) if (!within(shape, i + .5, j + .5)) lum[j * w + i] = 255;
      out.push(...split(area, [...clips, shape], deep + 1));
    }
    lum = whole; return out;
  });
  const all = split(page, [], 0), sure = all.filter(b => b.lines >= 2);
  // 말풍선이 테두리를 뚫고 나온 칸은, 같은 페이지에 분명한 칸이 있을 때만 받아들입니다.
  return (sure.length ? all.filter(b => b.lines >= 2 || b.lines && b.w * b.h > w * h * .06) : [])
    .map(b => ({ x: Math.round(b.x / k), y: Math.round(b.y / k), w: Math.min(im.width, Math.round(b.w / k)), h: Math.min(im.height, Math.round(b.h / k)), clips: b.clips.map(c => c.map(v => v.map(n => n / k))) }));
}
function hasColor(im) { const { d } = shrunk(im, 160); let n = 0; for (let i = 0; i < d.length; i += 4) if (Math.max(d[i], d[i + 1], d[i + 2]) - Math.min(d[i], d[i + 1], d[i + 2]) > 45) n++; return n > d.length / 4 * .05; }
async function bitmap(file) {
  const res = await fetch('/api/train/image?' + new URLSearchParams(where(file)), { headers: { 'X-Token': TOKEN } });
  if (!res.ok) throw new Error(file + ': 그림을 읽지 못했습니다.');
  return createImageBitmap(await res.blob());
}
const pages = () => (cur()?.images || []).filter(i => seenPics.get(picKey(i.file))?.panels.length > 1);
function oddOnes() { // 컬러와 흑백이 섞였으면 적은 쪽
  const list = (cur()?.images || []).filter(i => seenPics.get(picKey(i.file))), color = list.filter(i => seenPics.get(picKey(i.file)).color), mono = list.filter(i => !seenPics.get(picKey(i.file)).color);
  return color.length && mono.length ? color.length <= mono.length ? { label: '컬러', list: color } : { label: '흑백', list: mono } : { label: '', list: [] };
}
function showCheck() {
  const s = cur(), box = $('#check'), on = !!job?.active; box.hidden = !s || on || (!s.images.length && !s.aside); if (box.hidden) return;
  const known = s.images.map(i => [i, seenPics.get(picKey(i.file))]), left = known.filter(([, v]) => !v).length, page = pages(), odd = oddOnes(), small = known.filter(([, v]) => v && !v.bad && Math.max(v.w, v.h) < SMALL).length, text = [];
  if (cutting) text.push(cutting); else if (left) text.push(`그림을 살펴보는 중 ${s.images.length - left}/${s.images.length}`);
  else {
    if (page.length) text.push(`만화 페이지 ${page.length}장: 통째로 넣으면 얼굴과 선이 아주 작게 학습됩니다.`);
    if (odd.list.length) text.push(`컬러와 흑백이 섞였습니다(${odd.label} ${odd.list.length}장). 한쪽만 쓰면 그림체가 또렷해집니다.`);
    if (small) text.push(`긴 변이 ${SMALL}픽셀보다 작은 그림 ${small}장: 더 큰 원본이 있으면 바꾸세요.`);
    if (!text.length && s.images.length) text.push('점검에서 걸린 그림이 없습니다.');
  }
  $('#checktext').replaceChildren(...text.map(t => { const p = document.createElement('div'); p.textContent = t; return p; }));
  const busy = !!cutting || !!left || !!adding;
  $('#cutall').hidden = !page.length || !!left; $('#cutall').textContent = `페이지 ${page.length}장을 컷으로 나누기`; $('#cutall').disabled = busy;
  $('#oddall').hidden = !odd.list.length || !!left; $('#oddall').textContent = `${odd.label} ${odd.list.length}장 빼 두기`; $('#oddall').disabled = busy;
  $('#backall').hidden = !s.aside; $('#backall').textContent = `빼 둔 그림 ${s.aside}장 되돌리기`; $('#backall').disabled = busy;
  document.querySelectorAll('#grid .card').forEach(c => { const v = c.at && seenPics.get(picKey(c.at.file)), t = v && !v.bad ? [v.panels.length > 1 && '만화 페이지', odd.list.some(i => i.file === c.at.file) && odd.label, Math.max(v.w, v.h) < SMALL && '작음'].filter(Boolean).join(' · ') : ''; c.tag ||= c.appendChild(Object.assign(document.createElement('small'), { className: 'tag' })); c.tag.textContent = t; c.tag.hidden = !t; });
}
async function check() {
  const me = ++checking, list = [...(cur()?.images || [])], have = new Set(list.map(i => picKey(i.file)));
  // 빠진 그림의 기록을 지워, 나중에 같은 이름으로 넣은 다른 그림과 섞이지 않게 합니다.
  for (const key of seenPics.keys()) if (key.startsWith(picKey('')) && !have.has(key)) { seenPics.delete(key); URL.revokeObjectURL(urls.get(key)); urls.delete(key); }
  showCheck();
  for (const i of list) {
    const key = picKey(i.file); if (seenPics.has(key)) continue;
    let v; try { const im = await bitmap(i.file); v = { w: im.width, h: im.height, color: hasColor(im), panels: findPanels(im) }; im.close(); } catch { v = { w: 0, h: 0, color: false, panels: [], bad: true }; }
    if (me !== checking) return;
    seenPics.set(key, v); showCheck();
  }
  // 새로 넣은 만화 페이지는 누르지 않아도 바로 나눕니다. 되돌린 페이지는 다시 나누지 않습니다.
  if (me !== checking || cutting || adding) return;
  const page = pages().filter(i => fresh.has(picKey(i.file))); fresh.clear();
  if (page.length) await guard(cutPages)(page);
}
const base64 = blob => new Promise((ok, no) => { const r = new FileReader(); r.onload = () => ok(r.result.split(',')[1]); r.onerror = no; r.readAsDataURL(blob); });
const puny = p => Math.max(p.w, p.h) < 256 || Math.min(p.w, p.h) < 120;
async function cutPages(list) {
  const at = { kind, name }; let made = 0, tiny = 0;
  try {
    for (const [n, i] of list.entries()) {
      cutting = `컷으로 나누는 중 ${n + 1}/${list.length}`; showCheck();
      const stem = i.file.replace(/\.[^.]+$/, '').slice(0, 45) + '_컷';
      // 되돌린 페이지의 컷이 이미 다 있으면 페이지만 빼고, 모자라면 예전 컷을 빼 두고 새로 나눕니다.
      const had = cur()?.images.filter(x => x.file.startsWith(stem)).map(x => x.file) || [], want = seenPics.get([at.kind, at.name, i.file].join('/')).panels.filter(p => !puny(p)).length;
      if (had.length) { await api('POST', '/aside', { ...at, files: had.length < want ? had : [i.file] }); if (had.length >= want) continue; }
      const im = await bitmap(i.file); let kept = 0;
      for (const [m, p] of seenPics.get([at.kind, at.name, i.file].join('/')).panels.entries()) {
        if (puny(p)) { tiny++; continue; }
        const c = document.createElement('canvas'); c.width = p.w; c.height = p.h; const g = c.getContext('2d'); g.fillStyle = '#fff'; g.fillRect(0, 0, p.w, p.h);
        for (const shape of p.clips) { g.beginPath(); for (const [x, y] of shape) g.lineTo(x - p.x, y - p.y); g.clip(); }
        g.drawImage(im, -p.x, -p.y);
        await api('POST', '/add', { ...at, file: `${stem}${m + 1}.png`, data: await base64(await new Promise(r => c.toBlob(r))) }); kept++;
      }
      im.close(); made += kept;
      if (kept) await api('POST', '/aside', { ...at, files: [i.file] });
    }
  } finally { cutting = ''; await load(); }
  $('#note').textContent = !made ? '이미 나눈 페이지를 빼 두었습니다.' : `컷 ${made}장을 넣고 원래 페이지는 빼 두었습니다.${tiny ? ` 너무 작은 컷 ${tiny}개는 넣지 않았습니다.` : ''}`;
}
$('#cutall').onclick = guard(() => cutPages(pages()));
$('#oddall').onclick = guard(async () => { await api('POST', '/aside', { kind, name, files: oddOnes().list.map(i => i.file) }); await load(); });
$('#backall').onclick = guard(async () => { await api('POST', '/aside', { kind, name, back: true }); await load(); });
