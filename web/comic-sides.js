'use strict';
// 가방, 흉터, 가르마처럼 한쪽에만 있는 것을 대표 그림의 네 방향에 맞게 덧그립니다.
// 몸은 좌우가 같게 먼저 그리고, 보이는 방향에만 정해진 자리에 더하므로 뒤집어도 자리가 바뀌지 않습니다.
// 왼쪽·오른쪽은 인물 자신의 왼쪽·오른쪽입니다. 정면에서는 인물의 왼쪽이 화면의 오른쪽에 옵니다.
const SIDED = [
  ['eyepatch', /eyepatch/i], ['overEye', /hair (over|covering) (one|the|her|his|left|right)?\s*(left |right )?eye/i], ['moleEye', /mole .*eye/i], ['moleMouth', /mole .*(mouth|lip|chin)/i], ['scarEye', /scar .*eye/i], ['scar', /\bscar\b/i],
  ['swept', /bangs swept|swept bangs|side[- ]swept/i], ['part', /hair parted|parted hair|side part/i], ['tail', /side ponytail/i], ['clip', /hair ?(clip|pin|flower|ribbon|ornament)/i], ['ear', /^(?=.*\b(left|right)\b).*(earring|piercing)/i],
  ['held', /handbag|briefcase|\bbag\b.*\bhand\b|(holding|carrying) .*\bbag\b/i], ['bag', /crossbody|^(?!.*\b(back|waist|hip|both)\b).*(\bbag\b|satchel)/i], ['wrist', /wristwatch|\bwatch\b|bracelet/i], ['tattoo', /tattoo/i],
];
const HEADED = ['eyepatch', 'overEye', 'moleEye', 'moleMouth', 'scarEye', 'scar', 'swept', 'part', 'tail', 'clip', 'ear'];
// 어느 쪽인지 적지 않은 것은 왼쪽으로 봅니다. 그래야 네 방향이 서로 맞습니다.
function sidedOf(c) {
  const out = [];
  for (const [from, text] of [['tags', c.tags], ['outfitTags', c.outfitTags]]) for (const tag of segsOf(text)) { const z = SIDED.find(([, re]) => re.test(tag)); if (z) out.push({ zone: z[0], tag, from, side: /\bright\b/i.test(tag) ? -1 : 1 }); }
  return out;
}
// 옆으로 묶은 머리는 묶은 부분을 나중에 붙이므로, 몸을 그릴 때는 풀어 내린 머리를 뺍니다.
const plainOf = (c, items) => ({ ...c, tags: segsOf(c.tags).filter(t => !items.some(s => s.from === 'tags' && s.tag === t)).flatMap(t => items.some(s => s.zone === 'tail') && /^(very )?(long|medium) hair$/i.test(t) ? ['short hair'] : [t]).join(', '), outfitTags: segsOf(c.outfitTags).filter(t => !items.some(s => s.from === 'outfitTags' && s.tag === t)).join(', ') });
// 보이는 방향이면 화면에서의 자리(-1 왼쪽, 1 오른쪽, 0 가운데)를, 가려지면 null을 돌려줍니다.
const seenAt = (item, view) => {
  const face = ['eyepatch', 'overEye', 'moleEye', 'moleMouth', 'scarEye', 'scar', 'swept'].includes(item.zone);
  if (view === '정면') return item.side; if (view === '뒤') return face ? null : -item.side;
  return (view === '왼쪽' ? 1 : -1) === item.side ? 0 : null;
};
// 그림에서 인물의 머리와 키를 재서 자리를 잡습니다.
function bodyOf(cv, ratio = .135) {
  const { width: W, height: H } = cv, d = cv.getContext('2d', { willReadFrequently: true }).getImageData(0, 0, W, H).data, bg = [d[8], d[9], d[10]], hit = (x, y) => { const q = (y * W + x) * 4; return Math.abs(d[q] - bg[0]) + Math.abs(d[q + 1] - bg[1]) + Math.abs(d[q + 2] - bg[2]) > 110; };
  const row = y => { let n = 0, a = W, b = -1; for (let x = 0; x < W; x++) if (hit(x, y)) { n++; if (x < a) a = x; b = x; } return n > W * .02 ? { a, b, n } : null; };
  const rows = Array.from({ length: H }, (_, y) => row(y)); let top = rows.findIndex((r, y) => r && rows[y + 6]), bottom = H - 1; while (bottom > top && !rows[bottom]) bottom--;
  if (top < 0 || bottom - top < H * .4) { top = H * .06; bottom = H * .95; }
  const tall = bottom - top, head = tall * ratio, near = rows.slice(Math.round(top + head * .25), Math.round(top + head * .7)).filter(Boolean), mid = a => a.sort((x, y) => x - y)[a.length >> 1];
  const x = near.length ? mid(near.map(r => (r.a + r.b) / 2)) : W / 2, half = near.length ? Math.min(head * .6, mid(near.map(r => (r.b - r.a) / 2))) : head * .42;
  const belly = rows.slice(Math.round(top + tall * .28), Math.round(top + tall * .42)).filter(Boolean), cx = belly.length ? mid(belly.map(r => (r.a + r.b) / 2)) : x, wide = belly.length ? Math.min(tall * .2, mid(belly.map(r => (r.b - r.a) / 2))) : tall * .12;
  const brow = rows.slice(Math.round(top + head * .45), Math.round(top + head * .75)).filter(Boolean), l = brow.length ? mid(brow.map(r => r.a)) : x - half, r2 = brow.length ? mid(brow.map(r => r.b)) : x + half;
  return { top, tall, head, x, half, cx, wide, l, r: r2 };
}
// 어린 인물은 머리가 크므로, 정면 얼굴의 살색이 목으로 좁아지는 곳을 턱으로 보고 머리 크기를 잽니다.
const headRatio = async (src, c) => (await faceOf(src, c)).ratio;
async function faceOf(src, c) {
  const im = await loadPicture(src), cv = canvasOf(im.naturalWidth, im.naturalHeight), g = cv.getContext('2d', { willReadFrequently: true }); g.drawImage(im, 0, 0);
  const b = bodyOf(cv), W = cv.width, d = g.getImageData(0, 0, W, cv.height).data, s = Math.round(b.tall * .008), cx = Math.round(b.x), wide = [], from = Math.round(b.top + b.tall * .06), to = Math.round(b.top + b.tall * .23), r = Math.round(b.tall * .09);
  // 앞머리나 옷을 짚을 수 있으므로 여러 높이를 짚어 인물 카드의 피부색과 밝기가 가장 가까운 곳을 씁니다.
  const lum = p => p[0] * .3 + p[1] * .59 + p[2] * .11, card = lum([1, 3, 5].map(i => parseInt(String(c.skin || '#f3cdb0').slice(i, i + 2), 16) || 200));
  const skin = [.08, .09, .1, .11, .12, .13, .14].map(f => { const cy = Math.round(b.top + b.tall * f), ch = [[], [], []]; for (let y = cy - s; y <= cy + s; y++) for (let x = cx - s; x <= cx + s; x++) for (let i = 0; i < 3; i++) ch[i].push(d[(y * W + x) * 4 + i]); return ch.map(a => a.sort((x, y) => x - y)[a.length >> 1]); }).sort((p, q) => Math.abs(lum(p) - card) - Math.abs(lum(q) - card))[0];
  // 얼굴 가운데에서 양옆으로 밝은 살이 이어지는 너비를 재고, 그 너비가 크게 줄어드는 줄을 턱으로 봅니다. 눈·코 선 같은 가는 선은 건너뜁니다.
  const low = lum(skin) * .68, thin = Math.max(3, Math.round(b.tall * .004));
  for (let y = from; y < to; y++) { let n = 0; for (const t of [-1, 1]) { let x = cx, miss = 0; while (Math.abs(x - cx) < r && miss < thin) { const q = (y * W + x) * 4; lum([d[q], d[q + 1], d[q + 2]]) > low ? miss = 0 : miss++; x += t; } n += Math.max(0, Math.abs(x - cx) - thin); } wide.push(n); }
  const face = wide.filter(v => v > b.tall * .03).sort((x, y) => x - y), usual = face[face.length >> 1] || 0, gap = b.tall * .012, start = wide.findIndex((v, i) => i > b.tall * .03 && v > usual * .8); let end = start;
  for (let i = start; usual && start >= 0 && i < wide.length && i - end <= gap; i++) if (wide[i] > usual * .42) end = i;
  const got = (from + end - b.top) / b.tall;
  return { skin, ratio: start >= 0 && usual && got > .11 && got < .2 ? got : .135 };
}
// 옆모습은 왼쪽을 보게 시키지만 모델이 거꾸로 그리는 일이 있어, 얼굴 살이 머리의 어느 쪽에 있는지로 보는 방향을 확인합니다.
async function facesRight(side, front, c) {
  const { skin } = await faceOf(front, c), im = await loadPicture(side), cv = canvasOf(im.naturalWidth, im.naturalHeight), g = cv.getContext('2d', { willReadFrequently: true }); g.drawImage(im, 0, 0);
  const b = bodyOf(cv), W = cv.width, d = g.getImageData(0, 0, W, cv.height).data; let left = 0, right = 0;
  for (let y = Math.round(b.top + b.tall * .06); y < b.top + b.tall * .13; y++) { let a = -1, z = -1; for (let x = 0; x < W; x++) { const q = (y * W + x) * 4; if (Math.abs(d[q] - d[8]) + Math.abs(d[q + 1] - d[9]) + Math.abs(d[q + 2] - d[10]) > 110) { if (a < 0) a = x; z = x; } } if (a < 0) continue; const m = (a + z) / 2; for (let x = a; x <= z; x++) { const q = (y * W + x) * 4; if (Math.abs(d[q] - skin[0]) + Math.abs(d[q + 1] - skin[1]) + Math.abs(d[q + 2] - skin[2]) < 70) x < m ? left++ : right++; } }
  return right > left * 1.3;
}
const inkOfTag = (t, d) => hueOf(t) || d;
function cueFor(g, m, item, at, view, b, c) {
  const front = view === '정면', turn = view === '왼쪽' ? -1 : view === '오른쪽' ? 1 : 0, H = b.head, fx = front ? b.x + at * b.half * .45 : turn < 0 ? b.l + H * .2 : b.r - H * .2, eye = b.top + H * .64;
  const area = (x, y, rx, ry) => { m.beginPath(); m.ellipse(x, y, rx, ry, 0, 0, 7); m.fill(); }, blob = (x, y, rx, ry, col, tilt = 0) => { g.beginPath(); g.ellipse(x, y, rx, ry, tilt, 0, 7); g.fillStyle = col; g.fill(); }, line = (w, col, ...p) => { g.lineWidth = w; g.strokeStyle = col; g.lineCap = 'round'; g.beginPath(); p.forEach(([x, y], i) => i ? g.lineTo(x, y) : g.moveTo(x, y)); g.stroke(); };
  const z = item.zone, T = b.tall;
  if (z === 'moleEye' || z === 'moleMouth') { const y = z === 'moleEye' ? eye + H * .13 : b.top + H * .82, x = z === 'moleEye' ? fx : b.x + (front ? at * b.half * .32 : turn * b.half * .55); blob(x, y, H * .02, H * .02, '#201818'); area(x, y, H * .1, H * .1); }
  else if (z === 'scar') { line(H * .028, '#9c4a40', [fx - H * .07, eye + H * .07], [fx + H * .07, eye + H * .2]); area(fx, eye + H * .13, H * .15, H * .15); }
  else if (z === 'scarEye') { line(H * .028, '#9c4a40', [fx, eye - H * .16], [fx, eye + H * .2]); area(fx, eye + H * .02, H * .15, H * .27); }
  else if (z === 'eyepatch') { line(H * .03, '#1b1b1b', [b.x - b.half, eye - H * .22], [b.x + b.half, eye - H * .02]); blob(fx, eye, H * .15, H * .13, inkOfTag(item.tag, '#1b1b1b')); area(b.x, eye - H * .05, b.half * 1.05, H * .24); }
  else if (z === 'overEye' || z === 'swept') { blob(fx, eye - H * (z === 'swept' ? .26 : .06), H * .19, H * (z === 'swept' ? .15 : .26), c.hair, front ? -at * .5 : 0); area(front ? b.x + at * b.half * .3 : fx, eye - H * .1, b.half * .85, H * .36); }
  else if (z === 'part') { const x = b.x + at * b.half * .45; line(H * .03, c.skin, [x, b.top + H * .03], [x - at * H * .03, b.top + H * .26]); area(b.x, b.top + H * .2, b.half * 1.05, H * .3); }
  else if (z === 'tail') {
    // 카드의 색 대신 그려진 머리색을 떠서 칠해야 붙인 티가 나지 않습니다.
    const px = g.getImageData(Math.round(b.x - H * .15), Math.round(b.top + H * .12), Math.max(1, Math.round(H * .3)), Math.max(1, Math.round(H * .12))).data, ch = [[], [], []]; for (let i = 0; i < px.length; i += 4) for (let k = 0; k < 3; k++) ch[k].push(px[i + k]);
    const hair = `rgb(${ch.map(a => a.sort((p, q) => p - q)[a.length >> 1])})`, L = T * .135, x = b.x + (at ? at * Math.min(b.half, H * .5) * 1.1 : -turn * b.half * .35), y = b.top + H * .42;
    // 덩어리만 칠하면 그림자로 알아보기도 해서, 외곽선·머릿결·머리끈까지 그려 둡니다.
    const s = at || -turn || 1, P = (u, v) => [x + s * u * L, y + v * L];
    g.beginPath(); g.moveTo(...P(-.05, -.08)); g.bezierCurveTo(...P(.22, -.16), ...P(.36, .3), ...P(.24, .72)); g.quadraticCurveTo(...P(.22, .92), ...P(.08, 1.08)); g.quadraticCurveTo(...P(.06, .94), ...P(-.02, .9)); g.bezierCurveTo(...P(-.1, .6), ...P(.02, .3), ...P(-.05, .08)); g.closePath(); g.fillStyle = hair; g.fill(); g.lineWidth = Math.max(1.5, L * .02); g.strokeStyle = '#1a1412'; g.lineJoin = 'round'; g.stroke();
    for (const u of [.05, .13]) { g.beginPath(); g.moveTo(...P(.03, .04)); g.bezierCurveTo(...P(u + .1, .2), ...P(u + .08, .55), ...P(u, .85)); g.lineWidth = Math.max(1, L * .012); g.stroke(); }
    blob(...P(-.02, 0), L * .045, L * .075, '#b8323a'); area(x + at * L * .08, y + L * .42, L * .42, L * .8);
  }
  else if (z === 'clip') { const x = b.x + (at ? at * b.half * .68 : turn * b.half * .1), y = b.top + H * .3; blob(x, y, H * .09, H * .06, inkOfTag(item.tag, '#e9c14d'), -.4); area(x, y, H * .2, H * .18); }
  else if (z === 'ear') { const x = b.x + (at ? at * b.half * .92 : -turn * b.half * .1), y = b.top + H * .78; blob(x, y, H * .03, H * .05, inkOfTag(item.tag, '#d9b23c')); area(x, y, H * .12, H * .16); }
  else if (z === 'bag' || z === 'held') {
    const col = inkOfTag(item.tag, '#7a5230'), x = b.cx + at * b.wide * 1.05, y = b.top + T * (z === 'held' ? .6 : .5), w = T * (at ? .085 : .12), hh = T * .1, sy = b.top + T * .175, over = /crossbody/i.test(item.tag) ? -1 : 1; // 크로스백 끈은 반대쪽 어깨에서 내려옵니다.
    if (z === 'bag') line(T * .011, col, [b.cx + over * at * b.wide * .55, sy], [x, y]); else line(T * .01, col, [x - w * .25, y], [x, b.top + T * .52], [x + w * .25, y]);
    g.fillStyle = col; g.fillRect(x - w / 2, y, w, hh); g.lineWidth = T * .004; g.strokeStyle = '#1b1b1b'; g.strokeRect(x - w / 2, y, w, hh); line(T * .004, '#1b1b1b', [x - w / 2, y + hh * .4], [x + w / 2, y + hh * .4]);
    const l = Math.min(x - w * .85, b.cx + at * b.wide * (over < 0 ? -.75 : .3)), r = Math.max(x + w * .85, b.cx + at * b.wide * (over < 0 ? -.75 : .3)), t = z === 'bag' ? sy - T * .015 : y - T * .1; m.beginPath(); m.roundRect(l, t, r - l, y + hh * 1.25 - t, T * .02); m.fill();
  }
  else if (z === 'wrist') { const x = b.cx + at * b.wide * .95, y = b.top + T * .475; line(T * .016, inkOfTag(item.tag, '#2b2b2b'), [x - T * .02, y], [x + T * .02, y]); area(x, y, T * .05, T * .04); }
  else if (z === 'tattoo') { const x = b.cx + at * b.wide * .9, y = b.top + T * .27; line(T * .007, '#26303a', [x - T * .012, y - T * .03], [x + T * .012, y - T * .01], [x - T * .012, y + T * .01], [x + T * .012, y + T * .03]); area(x, y, T * .035, T * .055); }
}
// 덧그리다 인물 옆에 따로 떨어져 생긴 작은 얼룩을 바탕색으로 지웁니다.
async function dropScraps(src) {
  const im = await loadPicture(src), W = im.naturalWidth, H = im.naturalHeight, cv = canvasOf(W, H), g = cv.getContext('2d', { willReadFrequently: true }); g.drawImage(im, 0, 0);
  const d = g.getImageData(0, 0, W, H).data, bg = [d[8], d[9], d[10]], Q = 4, w = Math.floor(W / Q), hh = Math.floor(H / Q), id = new Int8Array(w * hh), parts = [];
  for (let y = 0; y < hh; y++) for (let x = 0; x < w; x++) for (const [a, b] of [[0, 0], [2, 0], [0, 2], [2, 2]]) { const q = ((y * Q + b) * W + x * Q + a) * 4; if (Math.abs(d[q] - bg[0]) + Math.abs(d[q + 1] - bg[1]) + Math.abs(d[q + 2] - bg[2]) > 60) id[y * w + x] = 1; }
  for (let s = 0; s < id.length; s++) if (id[s] === 1) { const cells = [s], todo = [s]; id[s] = 2; while (todo.length) { const c = todo.pop(), x = c % w, y = (c - x) / w; for (let v = -1; v < 2; v++) for (let u = -1; u < 2; u++) { const X = x + u, Y = y + v, t = Y * w + X; if (X >= 0 && X < w && Y >= 0 && Y < hh && id[t] === 1) { id[t] = 2; cells.push(t); todo.push(t); } } } parts.push(cells); }
  // 옷이나 살의 밝은 부분도 바탕색과 비슷하므로, 그림 가장자리에서 이어진 바탕에 닿은 것만 지웁니다.
  const out = [], flood = t => { if (id[t] === 0) { id[t] = 3; out.push(t); } }; for (let x = 0; x < w; x++) { flood(x); flood((hh - 1) * w + x); } for (let y = 0; y < hh; y++) { flood(y * w); flood(y * w + w - 1); }
  while (out.length) { const c = out.pop(), x = c % w; if (x) flood(c - 1); if (x < w - 1) flood(c + 1); if (c >= w) flood(c - w); if (c < w * (hh - 1)) flood(c + w); }
  const most = Math.max(0, ...parts.map(p => p.length)), junk = parts.filter(p => p.length < most * .015 && p.some(c => id[c - 1] === 3 || id[c + 1] === 3 || id[c - w] === 3 || id[c + w] === 3)); if (!junk.length) return src;
  g.fillStyle = `rgb(${bg})`; const keep = new Set(parts.filter(p => !junk.includes(p)).flat());
  for (const c of junk.flat()) { const x = c % w, y = (c - x) / w; for (let v = -1; v < 2; v++) for (let u = -1; u < 2; u++) if (!keep.has((y + v) * w + x + u)) g.fillRect((x + u) * Q, (y + v) * Q, Q, Q); }
  return storeImage(cv.toDataURL('image/png'));
}
// 한 방향 그림에 보이는 것만 덧그립니다. 
async function addSided(src, view, items, c, opt, ratio) {
  const seen = items.map(s => ({ ...s, at: seenAt(s, view) })).filter(s => s.at !== null), base = plainOf(c, items);
  // 반대쪽 것을 함께 그리면 자리가 섞이므로 쪽마다 따로 그립니다.
  const sets = []; for (const s of seen) { const up = HEADED.includes(s.zone), mate = sets.find(x => x.up === up && x.at === s.at); mate ? mate.list.push(s) : sets.push({ up, at: s.at, list: [s] }); }
  for (const { up, list } of sets) {
    const im = await loadPicture(src), W = im.naturalWidth, H = im.naturalHeight, cue = canvasOf(W, H), g = cue.getContext('2d', { willReadFrequently: true }), mask = canvasOf(W, H), m = mask.getContext('2d'); g.drawImage(im, 0, 0); m.fillStyle = '#fff';
    const b = bodyOf(cue, ratio); for (const s of list) cueFor(g, m, s, s.at, view, b, c);
    const say = list.map(s => s.tag.replace(/\b(left|right) /gi, '')).join(', '), look = { 정면: 'facing viewer', 왼쪽: 'from side, profile', 오른쪽: 'from side, profile', 뒤: 'from behind, facing away' }[view];
    // 전신이나 옷 이야기를 넣으면 확대한 조각 안에 작은 사람을 또 그립니다.
    src = await patch(im, mask, up ? `${say}, ${look}, head focus, close-up, simple background, white background` : `close-up of ${say}, ${look}, head out of frame, simple background, white background`, !up ? .72 : list.some(s => s.zone === 'tail') ? .74 : list.some(s => s.zone === 'eyepatch') ? .5 : .55, [{ ...base, ref: '', outfitTags: up ? '' : base.outfitTags, tags: up ? base.tags : segsOf(base.tags).filter(t => !/hair|eyes|bangs|stubble|glasses/i.test(t)).join(', ') }], opt, cue);
  }
  return seen.length ? dropScraps(src) : src;
}
