'use strict';
// 크게 보기 창: 그림을 확대해 보다가 우클릭한 곳을 묻거나 고칩니다. 얼굴 다듬기도 여기에 있습니다.
const VIEW_KEYS = { KeyW: [0, 1], KeyS: [0, -1], KeyA: [1, 0], KeyD: [-1, 0] };
const PERSON_RULE = cast => cast.length ? `People in this picture: ${cast.map(c => `${c.name} (${SEX[c.sex][1]}, ${[c.tags, c.outfitTags].filter(Boolean).join(', ') || c.look})`).join('; ')}.` : 'There may be no known characters.';
const EDIT = obj({ answer: str, edit: { type: 'boolean' }, box: arr({ type: 'number' }), prompt: str, person: str, change: { type: 'string', enum: ['small', 'medium', 'large'] } });
const clampBox = (b, W, H) => { const x = Math.max(0, Math.min(W - 8, b.x)), y = Math.max(0, Math.min(H - 8, b.y)); return { x, y, w: Math.max(8, Math.min(W - x, b.w)), h: Math.max(8, Math.min(H - y, b.h)) }; };
// 모델이 0~1000으로 답한 네모를 픽셀로 바꿉니다. 이상한 답이면 null입니다.
function readBox(v, area) {
  if (!Array.isArray(v) || v.length !== 4 || v.some(n => !Number.isFinite(+n))) return null;
  const k = v.every(n => n >= 0 && n <= 1) ? 1 : 1000, [a, b, c, d] = v.map(n => Math.max(0, Math.min(1, n / k)));
  if (c - a < .01 || d - b < .01) return null;
  return { x: area.x + a * area.w, y: area.y + b * area.h, w: (c - a) * area.w, h: (d - b) * area.h };
}
function ovalMask(W, H, b) { const m = canvasOf(W, H), g = m.getContext('2d', { willReadFrequently: true }); g.fillStyle = '#fff'; g.beginPath(); g.ellipse(b.x + b.w / 2, b.y + b.h / 2, b.w / 2, b.h / 2, 0, 0, 7); g.fill(); return m; }
const jpeg = c => c.toDataURL('image/jpeg', .9).split(',')[1];
function shrink(im, area, max, mark) {
  const k = Math.min(max / Math.max(area.w, area.h), 3), c = canvasOf(area.w * k, area.h * k), g = c.getContext('2d'); g.imageSmoothingQuality = 'high';
  g.drawImage(im, area.x, area.y, area.w, area.h, 0, 0, c.width, c.height);
  if (mark) { const x = (mark.x - area.x) * k, y = (mark.y - area.y) * k, r = Math.max(9, c.width * .025); g.lineWidth = 5; g.strokeStyle = '#fff'; g.beginPath(); g.arc(x, y, r, 0, 7); g.stroke(); g.lineWidth = 3; g.strokeStyle = '#ff2020'; g.stroke(); }
  return c;
}
// 우클릭한 곳 둘레와 전체 그림을 함께 보여 주고, 답과 고칠 자리를 받습니다.
async function askSpot(im, at, text, cast, history, opt) {
  const W = im.naturalWidth, H = im.naturalHeight, side = Math.min(Math.max(W, H) * .45, W, H), area = { x: Math.max(0, Math.min(W - side, at.x - side / 2)), y: Math.max(0, Math.min(H - side, at.y - side / 2)), w: side, h: side };
  for (const c of cast) await freshCharacter(c, opt);
  const d = await askJson(helper(), `You help a comic artist fix a picture. Image 1 is the whole picture. Image 2 is an enlarged part of it. The red circle marks the exact point the artist clicked; the circle itself is not part of the picture. ${PERSON_RULE(cast)}
${history.length ? `Earlier about this same point:\n${history.map(q => `Artist: ${q.q}\nYou: ${q.a}`).join('\n')}\n` : ''}Artist: ${text}

Return JSON:
- "answer": Korean, 1-2 sentences. Answer the question from what is really visible at the red circle. If a change is wanted, say what will be changed and how.
- "edit": true only if the artist wants something changed, fixed, added or removed. false for a plain question.
- "box": [x1, y1, x2, y2] in image 2, from 0 to 1000: the whole object or body part to repaint, with a little room around it. For a plain question, the thing at the circle.
- "prompt": English lowercase danbooru-style tags describing how that area should look after the change (the wanted result, never what to avoid). Empty if edit is false.
- "person": name of the person that area belongs to, or "" for background and objects.
- "change": "small" to clean up or adjust, "medium" to change shape or expression, "large" to replace, add or remove something.`, { ...opt, schema: EDIT, images: [jpeg(shrink(im, { x: 0, y: 0, w: W, h: H }, 768, at)), jpeg(shrink(im, area, 768, at))] });
  const near = { x: at.x - side * .18, y: at.y - side * .18, w: side * .36, h: side * .36 }; let box = readBox(d.box, area);
  // 네모가 누른 곳에서 벗어나면 믿지 않고 누른 곳 둘레를 씁니다.
  if (!box || at.x < box.x - side * .05 || at.x > box.x + box.w + side * .05 || at.y < box.y - side * .05 || at.y > box.y + box.h + side * .05) box = near;
  const grow = { x: box.x - box.w * .12, y: box.y - box.h * .12, w: box.w * 1.24, h: box.h * 1.24 };
  return { a: String(d.answer || '').trim() || '답을 읽지 못했습니다.', edit: !!d.edit && !!tidy(d.prompt), prompt: tidy(d.prompt), who: cast.find(c => c.name === d.person)?.id || '', power: { small: .5, medium: .7, large: .92 }[d.change] || .7, box: clampBox(grow, W, H) };
}

async function viewer(p, start) {
  let im = await loadPicture(p.imgs[p.cur]), W = im.naturalWidth, H = im.naturalHeight, z = 1, cx = W / 2, cy = H / 2, pins = [], cur = null, held = false, raf = 0, last = 0, drag = null, busy = '', open = true;
  const c = canvasOf(100, 100), g = c.getContext('2d'), side = h('div', { class: 'opt' }), box = h('div', { class: 'area view' }, c), keys = new Set(), first = im, d = $('#dlg'), cast = () => p.chars.map(who).filter(Boolean);
  const dpr = () => Math.min(2, devicePixelRatio || 1), fitZ = () => Math.min(c.width / W, c.height / H) * .96, toImg = e => { const r = c.getBoundingClientRect(), k = dpr(); return { x: ((e.clientX - r.left) * k - c.width / 2) / z + cx, y: ((e.clientY - r.top) * k - c.height / 2) / z + cy }; };
  const show = () => {
    cx = Math.max(0, Math.min(W, cx)); cy = Math.max(0, Math.min(H, cy));
    g.setTransform(1, 0, 0, 1, 0, 0); g.clearRect(0, 0, c.width, c.height); g.setTransform(z, 0, 0, z, c.width / 2 - cx * z, c.height / 2 - cy * z); g.imageSmoothingEnabled = z < 3; g.imageSmoothingQuality = 'high'; g.drawImage(held ? first : im, 0, 0, W, H);
    if (held) return;
    for (const [i, q] of pins.entries()) {
      const on = q === cur; if (on && q.box && q.edit) { g.beginPath(); g.ellipse(q.box.x + q.box.w / 2, q.box.y + q.box.h / 2, q.box.w / 2, q.box.h / 2, 0, 0, 7); g.fillStyle = '#e2553d33'; g.fill(); g.lineWidth = 2.5 / z; g.strokeStyle = '#e2553d'; g.setLineDash([8 / z, 6 / z]); g.stroke(); g.setLineDash([]); }
      const r = 12 * dpr() / z; g.beginPath(); g.arc(q.at.x, q.at.y, r, 0, 7); g.fillStyle = on ? '#e2553d' : '#33403b'; g.fill(); g.lineWidth = 2 / z; g.strokeStyle = '#fff'; g.stroke(); g.fillStyle = '#fff'; g.font = `700 ${r * 1.15}px sans-serif`; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText(i + 1, q.at.x, q.at.y + r * .06);
    }
  };
  const zoom = (k, at) => { const n = Math.max(fitZ() * .5, Math.min(16, z * k)); if (at) { cx = at.x - (at.x - cx) * z / n; cy = at.y - (at.y - cy) * z / n; } z = n; show(); };
  const size = () => { const k = dpr(), was = c.width, w = box.clientWidth, hh = box.clientHeight; if (!w || !hh) return; c.style.width = w + 'px'; c.style.height = hh + 'px'; c.width = w * k; c.height = hh * k; if (was === 100) z = fitZ(); show(); };
  // 누르고 있는 동안 같은 빠르기로 움직입니다.
  const loop = t => { if (!open || !keys.size) { raf = 0; return; } const dt = Math.min(.05, (t - last) / 1000 || .016); last = t; let mx = 0, my = 0, s = 0; for (const k of keys) { if (VIEW_KEYS[k]) { mx -= VIEW_KEYS[k][0]; my -= VIEW_KEYS[k][1]; } if (k === 'KeyE') s++; if (k === 'KeyQ') s--; } const v = 900 * dpr() * dt / z; cx += mx * v; cy += my * v; if (s) zoom(Math.exp(s * 1.7 * dt)); else show(); raf = requestAnimationFrame(loop); };
  const down = e => {
    if (isText(e.target) || e.ctrlKey || e.metaKey || e.altKey) return;
    if (VIEW_KEYS[e.code] || e.code === 'KeyE' || e.code === 'KeyQ') { e.preventDefault(); keys.add(e.code); if (!raf) { last = performance.now(); raf = requestAnimationFrame(loop); } }
    if (e.code === 'Digit0') { z = fitZ(); cx = W / 2; cy = H / 2; show(); }
  }, up = e => keys.delete(e.code), blur = () => keys.clear();
  const spot = at => { const old = pins.find(q => !q.talk.length); if (old) pins = pins.filter(q => q !== old); cur = { at: { x: Math.max(0, Math.min(W, at.x)), y: Math.max(0, Math.min(H, at.y)) }, talk: [], text: '' }; pins.push(cur); show(); panel(); setTimeout(() => $('#asktext')?.focus()); };
  c.onpointerdown = e => { document.activeElement?.blur(); if (e.button) return; const at = toImg(e), q = [...pins].reverse().find(q => Math.hypot(q.at.x - at.x, q.at.y - at.y) < 14 * dpr() / z); if (q && q !== cur) { cur = q; show(); panel(); } c.setPointerCapture(e.pointerId); drag = { x: e.clientX, y: e.clientY }; c.style.cursor = 'grabbing'; };
  c.onpointermove = e => { if (!drag) return; const k = dpr() / z; cx -= (e.clientX - drag.x) * k; cy -= (e.clientY - drag.y) * k; drag = { x: e.clientX, y: e.clientY }; show(); };
  c.onpointerup = c.onpointercancel = () => { drag = null; c.style.cursor = 'grab'; };
  c.onwheel = e => { e.preventDefault(); zoom(Math.exp(-Math.sign(e.deltaY) * .16), toImg(e)); };
  c.oncontextmenu = e => { e.preventDefault(); e.stopPropagation(); if (busy) return; const at = toImg(e); if (at.x < 0 || at.y < 0 || at.x > W || at.y > H) return; spot(at); };
  const run = async (name, fn) => {
    busy = '준비 중'; panel();
    try { return await work(name, o => fn({ ...o, note: (t, k) => { o.note(t, k); busy = t; const el = $('#viewnote'); if (el) el.textContent = t; } })); }
    catch (e) { if (e.name !== 'AbortError') toastIn(e.message); return null; } finally { busy = ''; if (open) panel(); }
  };
  let warn = ''; const toastIn = t => { warn = t; };
  const put = async src => { im = await loadPicture(src); p.imgs.push(src); p.cur = p.imgs.length - 1; changed(); show(); };
  const askIt = async () => {
    const q = cur, text = q.text.trim(); if (!text) return $('#asktext')?.focus(); warn = '';
    const got = await run('그림 보고 답하기', o => askSpot(im, q.at, text, cast(), q.talk, o)); if (!got) return;
    q.talk.push({ q: text, a: got.a }); q.text = ''; Object.assign(q, { edit: got.edit, prompt: got.prompt, who: got.who, power: got.power, box: got.box, base: got.box });
    q.grow = 1; if (open) { show(); panel(); } if (got.edit && localStorage.viewAuto === '1') await fixIt();
  };
  const fixIt = async () => {
    const q = cur; if (!q?.prompt) return; warn = '';
    const src = await run('누른 곳 고치기', async o => { const chars = [who(q.who)].filter(Boolean); for (const x of chars) await freshCharacter(x, o); return patch(im, ovalMask(W, H, q.box), q.prompt, q.power, chars, o); });
    if (src) { await put(src); q.done = true; q.talk.push({ q: '(고치기)', a: '고쳤습니다. 마음에 안 들면 다시 고치거나 이전 그림으로 돌아가세요.' }); if (open) panel(); }
  };
  function panel() {
    const q = cur, top = side.scrollTop;
    side.replaceChildren(...[h('h2', {}, '크게 보기'),
      h('p', { class: 'lead', style: 'margin-bottom:12px' }, '고치고 싶은 곳을 우클릭하세요.'),
      h('div', { class: 'keys', style: 'margin-bottom:14px;font-size:13px' }, ...[['WASD, 좌클릭 끌기', '이동'], ['E / Q, 휠', '확대 / 축소'], ['우클릭', '묻기, 고치기'], ['0', '전체 보기']].flatMap(([a, b]) => [h('span', {}, a), h('span', { style: 'color:var(--dim)' }, b)])),
      q ? h('div', {}, h('hr'), h('h3', { style: 'font-size:15px;margin:0 0 8px' }, `${pins.indexOf(q) + 1}번 자리`, h('span', { style: 'color:var(--dim);font-weight:400;font-size:13px' }, `  x ${Math.round(q.at.x)}, y ${Math.round(q.at.y)}`)),
        ...q.talk.map(t => h('div', { class: 'talk' }, h('b', {}, t.q), h('p', {}, t.a))),
        h('textarea', { id: 'asktext', class: 'in', rows: 2, value: q.text, disabled: !!busy, placeholder: q.talk.length ? '이어서 말하기' : '손가락이 이상해, 주먹 쥔 손으로 바꿔 줘 / 이게 뭐야?', oninput: e => { q.text = e.target.value; }, onkeydown: e => { if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) { e.preventDefault(); askIt(); } } }),
        h('div', { class: 'line', style: 'margin:8px 0' }, busy ? btn('중지', () => $('#stop').onclick(), 'bad') : btn('보내기', askIt, q.edit ? '' : 'pri')),
        q.edit && !busy ? h('div', { class: 'fix' }, field('고칠 넓이', range(.5, 2.4, .02, q.grow, v => { q.grow = v; const b = q.base; q.box = clampBox({ x: b.x + b.w * (1 - v) / 2, y: b.y + b.h * (1 - v) / 2, w: b.w * v, h: b.h * v }, W, H); show(); })),
          field('바꾸는 정도', range(.3, 1, .02, q.power, v => { q.power = v; })), field('인물', select([['', '없음'], ...S.cast.map(x => [x.id, x.name || '이름 없음'])], q.who, v => { q.who = v; })),
          h('details', { class: 'more' }, h('summary', {}, '영어 프롬프트'), area(q.prompt, v => { q.prompt = v; }, 3)),
          btn(q.done ? '다시 고치기' : '이대로 고치기', fixIt, 'pri')) : null) : null,
      h('p', { id: 'viewnote', class: 'lead', role: 'status', style: `min-height:1.6em;margin:10px 0;${warn && !busy ? 'color:var(--bad)' : ''}` }, busy || warn),
      h('hr'), check('묻지 않고 바로 고치기', localStorage.viewAuto === '1', v => { localStorage.viewAuto = v ? '1' : ''; }),
      h('div', { class: 'line', style: 'margin-top:8px' }, btn('이전 그림', async () => { if (p.cur) { p.cur--; im = await loadPicture(p.imgs[p.cur]); swap(); } }, 's', { disabled: !p.cur || !!busy }), btn('다음 그림', async () => { if (p.cur < p.imgs.length - 1) { p.cur++; im = await loadPicture(p.imgs[p.cur]); swap(); } }, 's', { disabled: p.cur >= p.imgs.length - 1 || !!busy }), h('span', { class: 'none' }, `${p.cur + 1}/${p.imgs.length}`)),
      h('div', { class: 'line', style: 'margin-top:8px' }, h('button', { class: 'btn s', textContent: '누르는 동안 처음 그림', onpointerdown: () => { held = true; show(); }, onpointerup: () => { held = false; show(); }, onpointerleave: () => { held = false; show(); } }), btn('닫기', () => d.close(), 's', { disabled: !!busy }))].filter(Boolean));
    side.scrollTop = top;
  }
  // 크기가 다른 그림으로 바뀌면 찍어 둔 자리는 맞지 않으므로 지웁니다.
  function swap() { if (im.naturalWidth !== W || im.naturalHeight !== H) { W = im.naturalWidth; H = im.naturalHeight; pins = []; cur = null; cx = W / 2; cy = H / 2; z = fitZ(); } changed(); show(); panel(); }
  d.className = 'tool'; d.replaceChildren(h('div', { class: 'in2' }, box, side)); c.style.cursor = 'grab';
  const watch = new ResizeObserver(size);
  d.oncancel = e => { if (busy) e.preventDefault(); };
  d.onclose = () => { open = false; d.onclose = d.oncancel = null; watch.disconnect(); removeEventListener('keydown', down); removeEventListener('keyup', up); removeEventListener('blur', blur); render(); };
  d.showModal(); watch.observe(box); addEventListener('keydown', down); addEventListener('keyup', up); addEventListener('blur', blur); size(); panel();
  if (start) { z = Math.min(16, fitZ() * 1.8); cx = start.x * W; cy = start.y * H; spot({ x: start.x * W, y: start.y * H }); }
}

// ---------- 얼굴 다듬기 ----------
// 얼굴을 찾아 그 인물의 학습 결과만 걸고 크게 다시 그립니다. 여러 명이 나온 컷에서 학습한 얼굴이 섞이는 것도 풀어 줍니다.
async function findFaces(im, cast, opt) {
  const W = im.naturalWidth, H = im.naturalHeight, all = { x: 0, y: 0, w: W, h: H };
  // 작은 모델은 네모를 가끔 엉뚱하게 크게 잡으므로 세 번 물어 가운뎃값을 씁니다.
  const picture64 = jpeg(shrink(im, all, 1024)), got = new Map(), mid = v => v.sort((a, b) => a - b)[v.length >> 1];
  for (let k = 0; k < 3; k++) {
    const d = await askJson(helper(), `Find every clearly visible human face in this picture. ${PERSON_RULE(cast)} From left to right they are most likely: ${cast.map(c => c.name).join(', ')}. Return JSON {"faces":[{"name","box"}]}. "name" is the matching person's name from the list, or "" if it is nobody in the list. "box" is [x1, y1, x2, y2] from 0 to 1000 around the face from hairline to chin. Skip people seen from behind. Use an empty list if there is no face.`, { ...opt, schema: obj({ faces: arr(obj({ name: str, box: arr({ type: 'number' }) })) }), images: [picture64] });
    const list = (d.faces || []).map(f => ({ c: cast.find(c => c.name === f.name), b: readBox(f.box, all) })).filter(f => f.b);
    const one = cast.length === 1 ? list.sort((a, b) => b.b.w * b.b.h - a.b.w * a.b.h).slice(0, 1).map(f => ({ ...f, c: cast[0] })) : list, seen = new Set();
    for (const f of one) if (f.c && !seen.has(f.c)) { seen.add(f.c); got.set(f.c, [...(got.get(f.c) || []), f.b]); }
  }
  const out = [];
  for (const [c, v] of got) {
    if (v.length < 2) continue;
    const x = mid(v.map(b => b.x)), y = mid(v.map(b => b.y)), b = { x, y, w: mid(v.map(b => b.x + b.w)) - x, h: mid(v.map(b => b.y + b.h)) - y };
    // 얼굴이라기엔 너무 크거나 납작한 자리는 배경까지 바꾸므로 건너뜁니다.
    if (b.w > 0 && b.h > 0 && b.w < W * (cast.length > 1 ? .55 : .95) && b.w / b.h > .4 && b.w / b.h < 2) out.push({ c, b });
  }
  return out;
}
async function refineFaces(ids) {
  let n = 0, seen = 0;
  await work('얼굴 찾기', async opt => {
    const plan = [];
    for (const [i, id] of ids.entries()) {
      const p = panelById(id), cast = p?.chars.map(who).filter(Boolean) || []; if (!cast.length || !p.imgs[p.cur]) continue;
      S.job.name = `얼굴 찾기 ${i + 1}/${ids.length}`; for (const c of cast) await freshCharacter(c, opt);
      const src = p.imgs[p.cur], im = await loadPicture(src), faces = await findFaces(im, cast, opt); seen++; if (faces.length) plan.push({ id, src, faces });
    }
    for (const [i, q] of plan.entries()) {
      let src = q.src;
      for (const f of q.faces) {
        S.job.name = `얼굴 다듬기 ${i + 1}/${plan.length}: ${f.c.name}`;
        const im = await loadPicture(src), W = im.naturalWidth, H = im.naturalHeight, b = clampBox({ x: f.b.x - f.b.w * .22, y: f.b.y - f.b.h * .3, w: f.b.w * 1.44, h: f.b.h * 1.5 }, W, H);
        // 표정은 원래 그림을 따르도록 약하게 바꿉니다.
        src = await patch(im, ovalMask(W, H, b), 'close-up, face focus, detailed face, detailed eyes', .45, [f.c], opt); n++;
      }
      const p = panelById(q.id); if (p && src !== q.src) { const at = p.imgs.indexOf(q.src); await loadPicture(src); p.imgs.push(src); p.cur = p.imgs.length - 1; if (at < 0) p.cur = p.imgs.indexOf(src); changed(false); }
      render(true);
    }
  });
  remember(); render(true);
  if (n) toast(`얼굴 ${n}개를 다듬었습니다`); else if (seen) toast('다듬을 얼굴을 찾지 못했습니다');
}
