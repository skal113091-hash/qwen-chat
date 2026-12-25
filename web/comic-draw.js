'use strict';
// 만화 페이지를 캔버스에 그립니다. 편집 화면과 내보내기가 같은 코드를 씁니다.
// 좌표는 폭을 1000으로 둔 페이지 단위입니다. 말풍선 x, y는 컷 안의 비율(0~1), w, h, 꼬리는 페이지 단위입니다.
const PW = 1000, MARGIN = 40, GAP_X = 14, GAP_Y = 22;
const RATIOS = { '만화책 (B5)': 1.414, '정사각형': 1, '웹툰 (세로로 긺)': 2.4 };
const FONTS = { 주아: 'ComicJua', '검은 한산스': 'ComicHan', '배겔 팻 (둥근 효과음)': 'ComicBagel', '가석 (각진 효과음)': 'ComicGasoek', '독도 (거친 붓)': 'ComicDokdo', '동해독도 (빠른 붓)': 'ComicEastSea', '개구 (손글씨)': 'ComicGaegu', '하이멜로디 (가는 손글씨)': 'ComicHi', '나눔손글씨 펜 (속마음)': 'ComicNanumPen', '맑은 고딕': 'Malgun Gothic', 바탕: 'Batang', 궁서: 'Gungsuh' };
// 컷 수에 따른 배치입니다. 안쪽 배열 하나가 한 줄, 숫자는 폭의 비율, 맨 앞 h는 줄 높이의 비율입니다.
const R = (h, ...cols) => ({ h, cols });
const LAYOUTS = {
  1: [[R(1, 1)]],
  2: [[R(1, 1), R(1, 1)], [R(1.6, 1), R(1, 1)], [R(1, 1, 1)], [R(1, 1), R(1.6, 1)], [R(1, 1.7, 1)], [R(1, 1, 1.7)]],
  3: [[R(1.2, 1), R(1, 1, 1)], [R(1, 1, 1), R(1.2, 1)], [R(1, 1), R(1, 1), R(1, 1)], [R(1.8, 1), R(1, 1.5, 1)], [R(1, 1.6, 1), R(1.8, 1)], [R(1, 1, 1, 1)]],
  4: [[R(1, 1.3, 1), R(1, 1, 1.3)], [R(1, 1), R(.9, 1, 1), R(1.2, 1)], [R(1.3, 1), R(1, 1, 1, 1)], [R(1, 1), R(1, 1), R(1, 1), R(1, 1)], [R(1, 1, 1), R(1, 1, 1)], [R(1, 1, 1, 1), R(1.5, 1)], [R(1.6, 1), R(1, 1.6, 1), R(.8, 1)], [R(.7, 1), R(1.6, 1, 1), R(.7, 1)]],
  5: [[R(1, 1.4, 1), R(1.1, 1), R(1, 1, 1.4)], [R(1.3, 1), R(1, 1, 1), R(1, 1, 1)], [R(1, 1, 1), R(.8, 1, 1, 1)], [R(1, 1, 1, 1), R(1, 1, 1)], [R(1, 1.6, 1), R(1.4, 1), R(1, 1, 1.6)], [R(.7, 1), R(1, 1, 1), R(1, 1.5, 1)]],
  6: [[R(1, 1.3, 1), R(1, 1, 1.3), R(1, 1.3, 1)], [R(1.2, 1), R(.9, 1, 1, 1), R(1, 1, 1)], [R(1, 1, 1), R(1, 1), R(.9, 1, 1, 1)], [R(1, 1, 1), R(1, 1, 1), R(1, 1, 1)], [R(1, 1, 1, 1), R(1, 1, 1, 1)], [R(1.5, 1), R(1, 1.5, 1), R(1, 1, 1, 1)]],
  7: [[R(1, 1.3, 1), R(1.1, 1), R(.9, 1, 1, 1), R(1, 1)], [R(1, 1, 1), R(1, 1, 1.4, 1), R(1, 1.3, 1)]],
  8: [[R(1, 1, 1), R(1, 1, 1), R(1, 1, 1), R(1, 1, 1)], [R(1, 1, 1.3), R(1, 1, 1, 1), R(1, 1.3, 1), R(.9, 1)]],
};
function layoutFor(n, i = 0) {
  const list = LAYOUTS[n];
  if (list) return structuredClone(list[i % list.length]);
  const rows = [];
  for (let left = n; left > 0;) { const k = left === 1 ? 1 : left === 3 ? 3 : 2; rows.push(R(1, ...Array(k).fill(1))); left -= k; }
  return rows;
}
const countOf = rows => rows.reduce((a, r) => a + r.cols.length, 0);

// 각 컷의 네 꼭짓점과 끌 수 있는 경계선을 계산합니다.
function cellsOf(page, work) {
  const H = PW * work.ratio, inW = PW - MARGIN * 2, inH = H - MARGIN * 2 - GAP_Y * (page.rows.length - 1);
  if (page.free) return { cells: page.free.map(({ x, y, w, h }) => ({ x, y, w, h, pts: [[x, y], [x + w, y], [x + w, y + h], [x, y + h]] })), edges: [], H };
  const sumH = page.rows.reduce((a, r) => a + r.h, 0), cells = [], edges = [];
  let y = MARGIN;
  page.rows.forEach((row, ri) => {
    const h = inH * row.h / sumH, usable = inW - GAP_X * (row.cols.length - 1), sum = row.cols.reduce((a, b) => a + b, 0);
    const slant = page.slant ? Math.min(34, h * .12) * (ri % 2 ? -1 : 1) : 0;
    const order = work.rtl ? row.cols.map((_, i) => row.cols.length - 1 - i) : row.cols.map((_, i) => i);
    let x = MARGIN; const mine = [];
    order.forEach((ci, at) => {
      const w = usable * row.cols[ci] / sum, l = at ? slant : 0, r = at < order.length - 1 ? slant : 0;
      mine[ci] = { pts: [[x + l, y], [x + w + r, y], [x + w - r, y + h], [x - l, y + h]] };
      if (at < order.length - 1) edges.push({ kind: 'col', ri, a: ci, b: order[at + 1], x: x + w + GAP_X / 2, y, h, usable, sum });
      x += w + GAP_X;
    });
    for (const c of mine) {
      const xs = c.pts.map(p => p[0]), ys = c.pts.map(p => p[1]);
      c.x = Math.min(...xs); c.y = Math.min(...ys); c.w = Math.max(...xs) - c.x; c.h = Math.max(...ys) - c.y;
      cells.push(c);
    }
    y += h;
    if (ri < page.rows.length - 1) edges.push({ kind: 'row', ri, y: y + GAP_Y / 2, inH, sumH });
    y += GAP_Y;
  });
  return { cells, edges, H };
}

// ---------- 컷 모양 ----------
// 모양은 가로세로 0~1 좌표로 두고, 사선 경계로 기울어진 컷에도 맞게 네 꼭짓점 안에 펼칩니다.
const around = (n, f) => Array.from({ length: n }, (_, i) => f(i / n * Math.PI * 2, i));
const SHAPES = {
  사각형: null,
  '둥근 사각형': (w, h) => { const r = Math.min(w, h) * .13, a = r / w, b = r / h, out = []; for (const [cx, cy, t] of [[1 - a, b, -.5], [1 - a, 1 - b, 0], [a, 1 - b, .5], [a, b, 1]]) for (let i = 0; i <= 8; i++) { const q = (t + i / 16) * Math.PI; out.push([cx + Math.cos(q) * a, cy + Math.sin(q) * b]); } return out; },
  원: () => around(72, t => [.5 + Math.cos(t) / 2, .5 + Math.sin(t) / 2]),
  '오른쪽으로 기움': () => [[.14, 0], [1, 0], [.86, 1], [0, 1]],
  '왼쪽으로 기움': () => [[0, 0], [.86, 0], [1, 1], [.14, 1]],
  '위가 좁음': () => [[.16, 0], [.84, 0], [1, 1], [0, 1]],
  '아래가 좁음': () => [[0, 0], [1, 0], [.84, 1], [.16, 1]],
  '모서리 깎기': (w, h) => { const r = Math.min(w, h) * .14, a = r / w, b = r / h; return [[a, 0], [1 - a, 0], [1, b], [1, 1 - b], [1 - a, 1], [a, 1], [0, 1 - b], [0, b]]; },
  육각형: () => [[.12, 0], [.88, 0], [1, .5], [.88, 1], [.12, 1], [0, .5]],
  마름모: () => [[.5, 0], [1, .5], [.5, 1], [0, .5]],
  하트: () => around(72, t => { const x = 16 * Math.sin(t) ** 3, y = 13 * Math.cos(t) - 5 * Math.cos(2 * t) - 2 * Math.cos(3 * t) - Math.cos(4 * t); return [.5 + x / 32, (11.9 - y) / 28.9]; }),
  구름: (w, h) => { const n = Math.max(10, Math.round((w + h) / 60)), out = []; for (let i = 0; i < n; i++) for (let k = 0; k < 6; k++) { const t = (i + k / 6) / n * Math.PI * 2, r = .44 + .06 * Math.sin(k / 6 * Math.PI); out.push([.5 + Math.cos(t) * r, .5 + Math.sin(t) * r]); } return out; },
  충격: (w, h, r) => around(44, (t, i) => { const k = i % 2 ? .4 + r() * .03 : .47 + r() * .03, c = Math.cos(t), s = Math.sin(t), m = Math.max(Math.abs(c), Math.abs(s)) ** .75; return [.5 + c / m * k, .5 + s / m * k]; }),
  '찢어진 종이': (w, h, r) => { const out = [], side = (n, f) => { for (let i = 0; i < n; i++) out.push(f(i / n, r() * .5 + .5 * (i % 2))); }, a = 14 / h, b = 14 / w, nx = Math.round(w / 16), ny = Math.round(h / 16); side(nx, (t, k) => [t, k * a]); side(ny, (t, k) => [1 - k * b, t]); side(nx, (t, k) => [1 - t, 1 - k * a]); side(ny, (t, k) => [k * b, 1 - t]); return out; },
  번짐: null,
};
const BORDERS = { 보통: 3.4, 굵게: 8, 가늘게: 1.6, 없음: 0 };
function shapeOf(cell, p) {
  const make = SHAPES[p?.shape]; if (!make) return cell.pts;
  const [a, b, c, d] = cell.pts;
  return make(cell.w, cell.h, rng(p.id + p.shape)).map(([u, v]) => [0, 1].map(k => (a[k] * (1 - u) + b[k] * u) * (1 - v) + (d[k] * (1 - u) + c[k] * u) * v));
}
// 가장자리를 종이색으로 서서히 덮어 회상 장면처럼 보이게 합니다.
function fadeEdges(g, c, paper) {
  const k = Math.min(c.w, c.h) * .2, rgb = paper === '#000' ? '0,0,0' : '255,255,255';
  for (const [x0, y0, x1, y1, x, y, w, hh] of [[c.x, 0, c.x + k, 0, c.x, c.y, k, c.h], [c.x + c.w, 0, c.x + c.w - k, 0, c.x + c.w - k, c.y, k, c.h], [0, c.y, 0, c.y + k, c.x, c.y, c.w, k], [0, c.y + c.h, 0, c.y + c.h - k, c.x, c.y + c.h - k, c.w, k]]) {
    const f = g.createLinearGradient(x0, y0, x1, y1); f.addColorStop(0, `rgba(${rgb},1)`); f.addColorStop(.35, `rgba(${rgb},.7)`); f.addColorStop(1, `rgba(${rgb},0)`); g.fillStyle = f; g.fillRect(x - 1, y - 1, w + 2, hh + 2);
  }
}

// ---------- 그림 ----------
const pics = new Map();
let onPicture = () => {};
// 흑백 작품에서는 그림에 남은 색을 빼고 씁니다. 원본 파일은 그대로 둡니다.
const picKey = src => (isMono() ? 'g|' : '') + src;
function grayOut(g, w, h) { const d = g.getImageData(0, 0, w, h), a = d.data; let any = false; for (let i = 0; i < a.length; i += 4) { const r = a[i], q = a[i + 1], b = a[i + 2]; if (r !== q || q !== b) { any = true; a[i] = a[i + 1] = a[i + 2] = r * .299 + q * .587 + b * .114; } } if (any) g.putImageData(d, 0, 0); return any; }
function picture(src) {
  if (!src) return null;
  const key = picKey(src); let im = pics.get(key);
  if (!im) {
    im = new Image(); im.onload = () => onPicture(); pics.set(key, im);
    if (key === src) im.src = src;
    else {
      const raw = new Image(), out = im; raw.onerror = () => out.dispatchEvent(new Event('error'));
      raw.onload = () => { const c = canvasOf(raw.naturalWidth, raw.naturalHeight), g = c.getContext('2d', { willReadFrequently: true }); g.drawImage(raw, 0, 0); if (grayOut(g, c.width, c.height)) c.toBlob(b => { out.src = URL.createObjectURL(b); }); else out.src = src; };
      raw.src = src;
    }
  }
  return im.complete && im.naturalWidth ? im : null;
}
function loadPicture(src) {
  picture(src); const im = pics.get(picKey(src));
  if (im.complete && im.naturalWidth) return Promise.resolve(im);
  return new Promise((ok, no) => { im.addEventListener('load', () => ok(im), { once: true }); im.addEventListener('error', () => no(new Error('그림 파일을 읽지 못했습니다.')), { once: true }); });
}
function canvasOf(w, h) { const c = document.createElement('canvas'); c.width = Math.max(1, Math.round(w)); c.height = Math.max(1, Math.round(h)); return c; }
function rng(seed) { let a = 2166136261; for (const ch of String(seed)) a = Math.imul(a ^ ch.charCodeAt(0), 16777619); return () => { a = Math.imul(a ^ a >>> 15, 1 | a); a ^= a + Math.imul(a ^ a >>> 7, 61 | a); return ((a ^ a >>> 14) >>> 0) / 4294967296; }; }

// 컷 안에 그림이 놓이는 자리입니다. 크기 1이면 컷을 꽉 덮고, 더 줄이면 둘레가 종이색으로 남습니다.
function placeOf(cell, im, fit) {
  const s = Math.max(cell.w / im.naturalWidth, cell.h / im.naturalHeight) * Math.max(.2, fit?.s || 1);
  const w = im.naturalWidth * s, h = im.naturalHeight * s, fx = Math.max(0, Math.min(1, fit?.x ?? .5)), fy = Math.max(0, Math.min(1, fit?.y ?? .5));
  return { x: cell.x + (cell.w - w) * fx, y: cell.y + (cell.h - h) * fy, w, h };
}
// 회색을 인쇄용 점으로 바꿉니다. 아주 밝거나 어두운 곳은 흰색과 먹으로 남깁니다.
const toned = new Map();
function toneImage(im, src, tone, w, h, scale) {
  w = Math.round(w); h = Math.round(h);
  const key = [src, tone, w, h].join('|');
  if (toned.has(key)) return toned.get(key);
  const c = canvasOf(w, h), g = c.getContext('2d', { willReadFrequently: true });
  g.imageSmoothingQuality = 'high'; g.drawImage(im, 0, 0, w, h);
  // 주변보다 뚜렷하게 어두운 곳은 선으로 보고 먹으로 남겨, 점 때문에 선이 끊기지 않게 합니다.
  const soft = canvasOf(w, h), sg = soft.getContext('2d', { willReadFrequently: true }); sg.filter = `blur(${2.6 * scale}px)`; sg.drawImage(c, 0, 0);
  const near = sg.getImageData(0, 0, w, h).data;
  const data = g.getImageData(0, 0, w, h), d = data.data, k = Math.PI * 2 / (5.2 * scale) * Math.SQRT1_2;
  for (let y = 0, i = 0; y < h; y++) for (let x = 0; x < w; x++, i += 4) {
    let l = (d[i] * .299 + d[i + 1] * .587 + d[i + 2] * .114) / 255;
    if (tone === '스크린톤') {
      const dip = (near[i] * .299 + near[i + 1] * .587 + near[i + 2] * .114) / 255 - l; if (dip > .07) l -= (dip - .07) * 3.2;
      const t = (Math.cos((x + y) * k) + Math.cos((x - y) * k)) / 4 + .5, v = (l - .16) / .66;
      l = Math.max(0, Math.min(1, (v - t) * 2.4 * scale + .5)); if (v <= 0) l = 0; if (v >= 1) l = 1;
    }
    d[i] = d[i + 1] = d[i + 2] = l * 255;
  }
  g.putImageData(data, 0, 0);
  if (toned.size > 40) toned.delete(toned.keys().next().value);
  toned.set(key, c);
  return c;
}
function polygon(g, pts) { g.beginPath(); pts.forEach((p, i) => i ? g.lineTo(p[0], p[1]) : g.moveTo(p[0], p[1])); g.closePath(); }

// ---------- 효과선 ----------
function focusLines(g, cell, fx, seed) {
  const r = rng(seed), cx = cell.x + cell.w * (fx.x ?? .5), cy = cell.y + cell.h * (fx.y ?? .45), R2 = Math.hypot(cell.w, cell.h), n = Math.round(70 + 110 * fx.n);
  g.fillStyle = fx.color || '#000';
  for (let i = 0; i < n; i++) {
    const a = (i + r() * .9) / n * Math.PI * 2, wide = .006 + r() * .018, inner = .62 + r() * .5;
    const ix = cx + Math.cos(a) * cell.w * .36 * inner, iy = cy + Math.sin(a) * cell.h * .36 * inner;
    g.beginPath(); g.moveTo(ix, iy); g.lineTo(cx + Math.cos(a - wide) * R2, cy + Math.sin(a - wide) * R2); g.lineTo(cx + Math.cos(a + wide) * R2, cy + Math.sin(a + wide) * R2); g.fill();
  }
}
function speedLines(g, cell, fx, seed) {
  const r = rng(seed + 's'), n = Math.round(26 + 60 * fx.n), up = fx.dir === '세로', L = up ? cell.h : cell.w, A = up ? cell.w : cell.h;
  g.fillStyle = fx.color || '#000';
  for (let i = 0; i < n; i++) {
    const at = r(), mid = Math.abs(at - .5) * 2, len = L * (.25 + .75 * r()) * (.45 + .55 * mid), t = 1 + r() * 4.5, from = r() < .5, p = at * A;
    const q = from ? [[0, p - t / 2], [len, p], [0, p + t / 2]] : [[L, p - t / 2], [L - len, p], [L, p + t / 2]];
    polygon(g, q.map(([u, v]) => up ? [cell.x + v, cell.y + u] : [cell.x + u, cell.y + v])); g.fill();
  }
}

// ---------- 말풍선 ----------
const loadFonts = () => Promise.all(Object.values(FONTS).filter(f => f.startsWith('Comic')).map(f => document.fonts.load(`20px ${f}`, '가')));
const fontOf = b => `"${b.font || (b.kind === '효과음' ? 'ComicHan' : 'ComicJua')}", "Malgun Gothic", sans-serif`;
const setFont = (g, b, size) => { g.font = `${b.font === 'Malgun Gothic' ? '700 ' : ''}${size}px ${fontOf(b)}`; };
function wrap(g, text, width) {
  const out = [];
  for (const para of String(text).split('\n')) {
    let line = '';
    for (const word of para.split(/\s+/).filter(Boolean)) {
      const next = line ? line + ' ' + word : word;
      if (g.measureText(next).width <= width) { line = next; continue; }
      if (line) out.push(line);
      line = word;
      // 한 낱말이 한 줄보다 길면 글자 단위로 자릅니다.
      while (g.measureText(line).width > width && line.length > 1) {
        let k = line.length - 1; while (k > 1 && g.measureText(line.slice(0, k)).width > width) k--;
        out.push(line.slice(0, k)); line = line.slice(k);
      }
    }
    out.push(line);
  }
  return out;
}
// 글에 맞는 말풍선 크기를 정합니다. 직접 크기를 바꾼 말풍선은 줄바꿈만 다시 합니다.
function fitBubble(g, b) {
  const size = b.size || (b.kind === '효과음' ? 74 : b.kind === '내레이션' ? 21 : 24), lh = size * 1.28;
  setFont(g, b, size);
  if (b.kind === '효과음') {
    const lines = String(b.text || '쾅').split('\n'), w = Math.max(...lines.map(l => g.measureText(l).width), 10);
    return { size, lh: size * 1.02, lines, w: w + size * .3, h: lines.length * size * 1.02 + size * .2 };
  }
  const box = b.kind === '내레이션', pad = box ? 1 : b.kind === '외침' ? .6 : .74, text = b.text || ' ';
  if (b.w && b.h) { const lines = wrap(g, text, b.w * pad - (box ? 24 : 0)); return { size, lh, lines, w: b.w, h: b.h }; }
  const full = g.measureText(text.replace(/\n/g, ' ')).width, longest = Math.max(...text.split(/\s+/).map(t => g.measureText(t).width));
  const width = Math.max(size * 2.4, Math.min(longest, size * 9), Math.min(full, Math.sqrt(full * lh * (box ? 5 : 1.9))));
  let lines = wrap(g, text, width + 1);
  // 줄 수가 늘지 않는 만큼 폭을 줄여 마지막 줄만 짧게 남지 않게 합니다.
  for (let k = width; k > size * 2; k *= .95) { const next = wrap(g, text, k); if (next.length > lines.length || next.some(l => g.measureText(l).width > k + 1)) break; lines = next; }
  const w = Math.max(...lines.map(l => g.measureText(l).width)), h = lines.length * lh;
  if (box) return { size, lh, lines, w: w + 28, h: h + 18 };
  return { size, lh, lines, w: w / pad + size * .7, h: h / (pad - .04) + size * .75 };
}
const outline = {
  외침(g, w, h, seed) {
    const r = rng(seed), n = Math.max(14, Math.round((w + h) / 24));
    g.beginPath();
    for (let i = 0; i < n * 2; i++) { const a = i / n * Math.PI, k = i % 2 ? .86 : 1.08 + r() * .22; g[i ? 'lineTo' : 'moveTo'](Math.cos(a) * w / 2 * k, Math.sin(a) * h / 2 * k); }
    g.closePath();
  },
  생각(g, w, h) {
    const n = Math.max(8, Math.round((w + h) / 46)), P = i => { const a = i / n * Math.PI * 2; return [Math.cos(a) * w * .47, Math.sin(a) * h * .47]; };
    g.beginPath(); g.moveTo(...P(0));
    for (let i = 0; i < n; i++) { const [x1, y1] = P(i), [x2, y2] = P(i + 1), m = 1.34; g.quadraticCurveTo((x1 + x2) / 2 * m, (y1 + y2) / 2 * m, x2, y2); }
    g.closePath();
  },
  내레이션(g, w, h) { g.beginPath(); g.rect(-w / 2, -h / 2, w, h); },
  말(g, w, h) { g.beginPath(); g.ellipse(0, 0, w / 2, h / 2, 0, 0, Math.PI * 2); },
};
const centerOf = (b, cell) => [cell.x + b.x * cell.w, cell.y + b.y * cell.h];
function drawBubble(g, b, cell) {
  const f = fitBubble(g, b), [cx, cy] = centerOf(b, cell);
  g.save(); g.translate(cx, cy); g.rotate((b.rot || 0) * Math.PI / 180);
  g.textAlign = 'center'; g.textBaseline = 'middle'; g.lineJoin = 'round';
  if (b.kind === '효과음') {
    setFont(g, b, f.size);
    f.lines.forEach((l, i) => {
      const y = (i - (f.lines.length - 1) / 2) * f.lh;
      g.lineWidth = f.size * .2; g.strokeStyle = b.invert ? '#000' : '#fff'; g.strokeText(l, 0, y);
      g.fillStyle = b.color || (b.invert ? '#fff' : '#000'); g.fillText(l, 0, y);
    });
    g.restore(); return f;
  }
  const line = b.kind === '외침' ? 4 : 3, shape = () => (outline[b.kind] || outline.말)(g, f.w, f.h, b.id);
  g.fillStyle = b.invert ? '#000' : '#fff'; g.strokeStyle = b.invert ? '#fff' : '#000';
  const tail = b.tail && b.kind !== '내레이션' ? b.tail : null;
  const spike = () => {
    const a = Math.atan2(tail.y / f.h, tail.x / f.w), wide = Math.min(16, f.w * .11), px = Math.cos(a) * f.w * .36, py = Math.sin(a) * f.h * .36, d = Math.hypot(tail.x, tail.y) || 1, nx = -tail.y / d * wide, ny = tail.x / d * wide;
    g.beginPath(); g.moveTo(px + nx, py + ny); g.quadraticCurveTo((px + tail.x) / 2, (py + tail.y) / 2, tail.x, tail.y); g.quadraticCurveTo((px + tail.x) / 2 - nx * .4, (py + tail.y) / 2 - ny * .4, px - nx, py - ny); g.closePath();
  };
  const spiky = tail && b.kind !== '생각';
  // 테두리를 모두 먼저 그리고 속을 채워 꼬리와 몸통이 한 덩어리로 보이게 합니다.
  g.lineWidth = line * 2; if (b.kind === '속삭임') { g.save(); g.lineWidth += 3; g.strokeStyle = g.fillStyle; shape(); g.stroke(); if (spiky) { spike(); g.stroke(); } g.restore(); g.setLineDash([9, 7]); }
  shape(); g.stroke(); if (spiky) { spike(); g.stroke(); }
  g.setLineDash([]);
  shape(); g.fill(); if (spiky) { spike(); g.fill(); }
  if (tail && b.kind === '생각') {
    const a = Math.atan2(tail.y / f.h, tail.x / f.w), sx = Math.cos(a) * f.w * .56, sy = Math.sin(a) * f.h * .56; g.lineWidth = line;
    [[.25, 9], [.62, 6], [1, 4]].forEach(([t, r]) => { g.beginPath(); g.arc(sx + (tail.x - sx) * t, sy + (tail.y - sy) * t, r, 0, 7); g.fill(); g.stroke(); });
  }
  setFont(g, b, f.size); g.fillStyle = b.invert ? '#fff' : '#000';
  f.lines.forEach((l, i) => g.fillText(l, 0, (i - (f.lines.length - 1) / 2) * f.lh + f.size * .04));
  g.restore();
  return f;
}

function drawPage(g, page, work, scale, extra = {}) {
  const { cells, H } = cellsOf(page, work);
  g.setTransform(scale, 0, 0, scale, 0, 0);
  g.fillStyle = page.dark ? '#000' : '#fff'; g.fillRect(0, 0, PW, H);
  page.panels.forEach((p, i) => {
    const cell = cells[i]; if (!cell) return;
    const edge = shapeOf(cell, p), paperColor = page.dark ? '#000' : '#fff';
    g.save(); polygon(g, edge); g.clip();
    const src = p.imgs[p.cur], im = picture(src);
    if (im) {
      const at = placeOf(cell, im, p.fit), tone = p.tone || work.tone;
      g.imageSmoothingQuality = 'high';
      g.drawImage(tone && tone !== '없음' ? toneImage(im, src, tone, at.w * scale, at.h * scale, scale) : im, at.x, at.y, at.w, at.h);
    } else {
      g.fillStyle = page.dark ? '#161616' : '#f1f3f2'; g.fillRect(cell.x, cell.y, cell.w, cell.h);
      extra.empty?.(g, p, cell, i);
    }
    if (p.focus) focusLines(g, cell, p.focus, p.id);
    if (p.speed) speedLines(g, cell, p.speed, p.id);
    if (p.shape === '번짐') fadeEdges(g, cell, paperColor);
    g.restore();
    const line = p.shape === '번짐' ? 0 : BORDERS[p.border] ?? 3.4;
    if (line) { g.strokeStyle = page.dark ? '#fff' : '#000'; g.lineWidth = line; g.lineJoin = 'miter'; polygon(g, edge); g.stroke(); }
  });
  page.panels.forEach((p, i) => { if (cells[i]) for (const b of p.bubbles) if (b.text || extra.empty) drawBubble(g, b, cells[i]); });
  return cells;
}
async function pageCanvas(page, work, scale) {
  await loadFonts();
  await Promise.all(page.panels.map(p => p.imgs[p.cur]).filter(Boolean).map(loadPicture));
  const c = canvasOf(PW * scale, PW * work.ratio * scale);
  drawPage(c.getContext('2d'), page, work, scale);
  return c;
}

// ---------- 내보내기 ----------
const blobOf = (c, type, q) => new Promise((ok, no) => c.toBlob(b => b ? ok(b) : no(new Error('그림이 너무 커서 만들지 못했습니다.')), type, q));
async function makePdf(pages) {
  // 페이지마다 JPEG 한 장을 넣은 PDF를 직접 씁니다. pages: [{ blob, w, h }]
  const enc = new TextEncoder(), parts = [], at = []; let size = 0;
  const put = x => { const b = typeof x === 'string' ? enc.encode(x) : x; parts.push(b); size += b.length; };
  const obj = (n, body) => { at[n] = size; put(`${n} 0 obj\n${body}\nendobj\n`); };
  put('%PDF-1.4\n%\u00e2\u00e3\n');
  obj(1, '<</Type/Catalog/Pages 2 0 R>>');
  obj(2, `<</Type/Pages/Count ${pages.length}/Kids[${pages.map((_, i) => `${3 + i * 3} 0 R`).join(' ')}]>>`);
  for (const [i, p] of pages.entries()) {
    const n = 3 + i * 3, W = 516, H = Math.round(W * p.h / p.w * 100) / 100, raw = new Uint8Array(await p.blob.arrayBuffer()), draw = `q ${W} 0 0 ${H} 0 0 cm /I Do Q`;
    obj(n, `<</Type/Page/Parent 2 0 R/MediaBox[0 0 ${W} ${H}]/Resources<</XObject<</I ${n + 1} 0 R>>>>/Contents ${n + 2} 0 R>>`);
    at[n + 1] = size; put(`${n + 1} 0 obj\n<</Type/XObject/Subtype/Image/Width ${p.w}/Height ${p.h}/ColorSpace/DeviceRGB/BitsPerComponent 8/Filter/DCTDecode/Length ${raw.length}>>\nstream\n`); put(raw); put('\nendstream\nendobj\n');
    obj(n + 2, `<</Length ${draw.length}>>\nstream\n${draw}\nendstream`);
  }
  const start = size, total = 3 + pages.length * 3;
  put(`xref\n0 ${total}\n0000000000 65535 f \n${at.slice(1).map(o => String(o).padStart(10, '0') + ' 00000 n \n').join('')}trailer\n<</Size ${total}/Root 1 0 R>>\nstartxref\n${start}\n%%EOF`);
  return new Blob(parts, { type: 'application/pdf' });
}
const CRC = Array.from({ length: 256 }, (_, n) => { for (let k = 0; k < 8; k++) n = n & 1 ? 0xEDB88320 ^ n >>> 1 : n >>> 1; return n >>> 0; });
async function makeZip(files) {
  const enc = new TextEncoder(), parts = [], dir = []; let at = 0;
  for (const f of files) {
    const name = enc.encode(f.name), raw = new Uint8Array(await f.blob.arrayBuffer()); let crc = ~0;
    for (const b of raw) crc = CRC[(crc ^ b) & 255] ^ crc >>> 8;
    const common = new Uint8Array(26), v = new DataView(common.buffer);
    v.setUint16(0, 20, true); v.setUint16(2, 0x800, true); v.setUint16(8, 0x21, true); v.setUint32(10, ~crc >>> 0, true); v.setUint32(14, raw.length, true); v.setUint32(18, raw.length, true); v.setUint16(22, name.length, true);
    parts.push(new Uint8Array([80, 75, 3, 4]), common, name, raw);
    const tail = new Uint8Array(14); new DataView(tail.buffer).setUint32(10, at, true);
    dir.push(new Uint8Array([80, 75, 1, 2, 20, 0]), common, tail, name); at += 30 + name.length + raw.length;
  }
  const len = dir.reduce((a, b) => a + b.length, 0), end = new Uint8Array(22), v = new DataView(end.buffer);
  v.setUint32(0, 0x06054b50, true); v.setUint16(8, files.length, true); v.setUint16(10, files.length, true); v.setUint32(12, len, true); v.setUint32(16, at, true);
  return new Blob([...parts, ...dir, end], { type: 'application/zip' });
}
