'use strict';
const $ = s => document.querySelector(s);
const TOKEN = $('meta[name=token]').content, OLLAMA = 'http://127.0.0.1:11434', STRATA = 'strata:qwen4';
const S = { list: [], cast: [], work: null, tab: 'plan', page: 0, sel: null, bub: null, engine: null, engines: {}, models: [], job: null, queue: [] };
const KINDS = ['말', '외침', '생각', '속삭임', '내레이션', '효과음'];
const SHOTS = { '알아서': '', '얼굴 클로즈업': 'close-up, face focus', '상반신': 'upper body', '무릎 위': 'cowboy shot', '전신': 'full body', '넓은 배경': 'wide shot, scenery', '위에서': 'from above', '아래에서': 'from below', '뒤에서': 'from behind', '옆에서': 'from side, profile' };
const SEX = { 여자: ['girl', 'girl'], 남자: ['boy', 'boy'], 기타: ['other', 'character'] };
const uid = () => Math.random().toString(36).slice(2, 10) + Date.now().toString(36).slice(-4);
const sleep = ms => new Promise(r => setTimeout(r, ms));

// ---------- 화면 조각 ----------
function h(tag, props = {}, ...kids) {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(props)) {
    if (v == null || v === false) continue;
    if (k === 'class') e.className = v; else if (k === 'data') Object.assign(e.dataset, v);
    else if (k in e && k !== 'list') e[k] = v; else e.setAttribute(k, v);
  }
  e.append(...kids.flat().filter(k => k != null && k !== false));
  return e;
}
const btn = (t, run, cls = '', props = {}) => h('button', { class: 'btn ' + cls, type: 'button', textContent: t, onclick: guard(run), ...props });
const select = (items, value, on, cls = 'in') => { const s = h('select', { class: cls }, items.map(i => { const [v, t] = Array.isArray(i) ? i : [i, i]; return h('option', { value: v, textContent: t }); })); s.value = value; s.onchange = guard(() => on(s.value)); return s; };
const field = (t, el) => h('label', { class: 'f' }, t, el);
const area = (value, on, rows = 2, ph = '') => h('textarea', { class: 'in', rows, placeholder: ph, value: value || '', oninput: e => on(e.target.value) });
const input = (value, on, ph = '') => h('input', { class: 'in', type: 'text', placeholder: ph, value: value || '', oninput: e => on(e.target.value) });
// 쪽수: 1~35쪽까지 숫자로 넣고 "적용"을 눌러 정합니다.
const pageCountControl = (value, on) => {
  const inp = h('input', { class: 'in', type: 'number', min: 1, max: 35, value: value, style: 'width:72px', 'aria-label': '쪽수 (1~35)' });
  const apply = () => { const n = Math.max(1, Math.min(35, Math.round(+inp.value) || 1)); inp.value = n; on(n); };
  inp.onkeydown = e => { if (e.key === 'Enter') { e.preventDefault(); apply(); } };
  return h('span', { style: 'display:inline-flex;gap:4px;align-items:center' }, inp, btn('적용', apply, 's'));
};
const range = (min, max, step, value, on, done) => h('input', { type: 'range', min, max, step, value, oninput: e => on(+e.target.value), onchange: () => done?.() });
const check = (t, on, run) => h('label', { class: 'check' }, h('input', { type: 'checkbox', checked: !!on, onchange: e => run(e.target.checked) }), t);
function fail(e) { const m = e?.message || e || ''; $('#error').hidden = !m; $('#error span').textContent = m; }
const guard = fn => async (...a) => { try { await fn(...a); } catch (e) { if (e.name !== 'AbortError') { console.error(e); fail(e); } } };
let toastTimer;
function toast(t) { $('#toast').textContent = t; $('#toast').classList.add('on'); clearTimeout(toastTimer); toastTimer = setTimeout(() => $('#toast').classList.remove('on'), 2600); }
// 되돌릴 수 없는 일은 한 번 더 눌러야 실행합니다.
function sure(t, run, cls = 's bad') {
  const b = btn(t, async () => { if (!b.sure) { b.sure = true; b.textContent = t.includes('취소') ? '한 번 더 누르면 지움' : '한 번 더 누르면 삭제'; setTimeout(() => { b.sure = false; b.textContent = t; }, 3000); return; } await run(); }, cls);
  return b;
}

// ---------- 서버 ----------
async function api(method, path, body, signal) {
  let res;
  try { res = await fetch('/api/' + path, { method, signal, headers: { 'X-Token': TOKEN, 'Content-Type': 'application/json' }, body: body && JSON.stringify(body) }); }
  catch (e) { if (e.name === 'AbortError') throw e; throw new Error('큐쳇이 꺼져 있습니다. 앱을 다시 실행해 주세요.'); }
  const data = await res.json();
  if (!res.ok) throw new Error(data.error);
  return data;
}
async function* lines(res) {
  const reader = res.body.pipeThrough(new TextDecoderStream()).getReader(); let buf = '';
  for (;;) {
    const { value, done } = await reader.read(); buf += value || '';
    const all = buf.split(/\r?\n/); buf = done ? '' : all.pop();
    for (const l of all) if (l.trim()) yield l;
    if (done) return;
  }
}
const storeImage = async data => (await api('POST', 'comic/image', { data })).src;

// ---------- 저장과 되돌리기 ----------
let saveTimer, castTimer, dirty = false, castDirty = false, past = [], future = [], shot = '';
function changed(record = true) {
  if (S.tab === 'ink') requestAnimationFrame(inkPaint);
  dirty = true; clearTimeout(saveTimer); saveTimer = setTimeout(guard(flush), 700);
  if (record) { clearTimeout(changed.t); changed.t = setTimeout(remember, 350); }
}
function remember() {
  clearTimeout(changed.t);
  if (!S.work) return;
  const now = JSON.stringify(S.work); if (now === shot) return;
  if (shot) past.push(shot); if (past.length > 60) past.shift();
  shot = now; future = [];
}
let foldersDirty = false;
function castChanged() {
  // 아직 확인을 누르지 않은 새 인물은 목록에 넣지 않고 따로 적어 둡니다.
  if (S.draft) localStorage.comicDraft = JSON.stringify(S.draft); else localStorage.removeItem('comicDraft');
  castDirty = true; clearTimeout(castTimer); castTimer = setTimeout(guard(flush), 700);
}
// 인물과 폴더는 이 창에서 바꾼 것만 보내고, 다른 창에서 바꾼 것을 받아 합칩니다. synced은 서버와 마지막으로 맞춘 내용입니다.
const synced = { characters: new Map(), folders: new Map() };
const noted = (kind, list) => { synced[kind] = new Map(list.map(x => [x.id, JSON.stringify(x)])); };
let syncing = Promise.resolve();
function sync(kind) { const run = syncing.then(() => syncNow(kind)); syncing = run.catch(() => {}); return run; }
async function syncNow(kind) {
  const list = kind === 'characters' ? S.cast : S.folders, was = synced[kind], sent = new Map(list.map(x => [x.id, JSON.stringify(x)])), set = list.filter(x => was.get(x.id) !== sent.get(x.id)), del = [...was.keys()].filter(id => !sent.has(id));
  const { list: now } = await api('PUT', 'comic/' + kind, { set, del }); let other = false;
  const here = kind === 'characters' ? S.cast : S.folders, ids = new Set(now.map(x => x.id));
  // 보내는 동안 이 창에서 또 고친 것은 건드리지 않습니다.
  const calm = x => JSON.stringify(x) === sent.get(x.id);
  const kept = here.filter(x => ids.has(x.id) || !sent.has(x.id) || !calm(x)); if (kept.length !== here.length) other = true;
  now.forEach((x, i) => {
    const mine = kept.find(y => y.id === x.id), text = JSON.stringify(x);
    if (!mine) { if (!sent.has(x.id)) { kept.splice(i, 0, x); other = true; } }
    else if (calm(mine) && JSON.stringify(mine) !== text) { for (const k of Object.keys(mine)) if (!(k in x)) delete mine[k]; Object.assign(mine, x); other = true; }
  });
  noted(kind, now); if (kind === 'characters') S.cast = kept; else S.folders = kept;
  if (other) render(true);
}
async function flush() {
  if (castDirty) { castDirty = false; try { await sync('characters'); } catch (e) { castDirty = true; throw e; } }
  if (foldersDirty) { foldersDirty = false; try { await sync('folders'); } catch (e) { foldersDirty = true; throw e; } }
  if (dirty && S.work) { dirty = false; S.work.updated = Date.now(); try { await api('PUT', 'comic/work/' + S.work.id, S.work); } catch (e) { dirty = true; throw e; } }
}
function travel(from, to) {
  remember();
  if (!from.length || S.job) return;
  const imgs = new Map(allPanels().map(p => [p.id, p.imgs]));
  to.push(shot); shot = from.pop(); S.work = JSON.parse(shot);
  // 그 사이에 그린 그림은 되돌려도 버리지 않습니다.
  for (const p of allPanels()) for (const src of imgs.get(p.id) || []) if (!p.imgs.includes(src)) p.imgs.push(src);
  shot = JSON.stringify(S.work); S.page = Math.min(S.page, S.work.pages.length - 1);
  if (!panelById(S.sel)) S.sel = null; if (!bubbleById(S.bub)) S.bub = null;
  changed(false); render();
}

// ---------- 작품 ----------
const allPanels = () => S.work ? S.work.pages.flatMap(p => p.panels) : [];
const panelById = id => allPanels().find(p => p.id === id);
const pageOf = panel => S.work.pages.find(p => p.panels.includes(panel));
const bubbleById = id => allPanels().flatMap(p => p.bubbles).find(b => b.id === id);
const who = id => S.cast.find(c => c.id === id);
const newPanel = (o = {}) => ({ id: uid(), scene: '', shot: '알아서', chars: [], prompt: '', promptOf: '', imgs: [], cur: 0, bubbles: [], ...o });
const newPage = (panels = [newPanel(), newPanel(), newPanel(), newPanel()], i = 0) => ({ id: uid(), rows: layoutFor(panels.length, i), panels });
const newWork = () => ({ id: uid(), title: '새 만화', updated: Date.now(), ratio: RATIOS['만화책 (B5)'], rtl: false, tone: '없음', style: '흑백 만화', styleLora: '', size: 1, story: '', pageCount: 2, 편: 0, pages: [newPage()] });
async function openWork(id) {
  await flush();
  S.work = id ? await api('GET', 'comic/work/' + id) : newWork();
  S.page = 0; S.sel = S.bub = null; past = []; future = []; shot = JSON.stringify(S.work); localStorage.comic = S.work.id;
  if (!id) { dirty = true; await flush(); }
  render();
}
function newBubble(panel, o = {}) {
  const n = panel.bubbles.filter(b => b.kind !== '효과음').length, sfx = o.kind === '효과음', box = o.kind === '내레이션';
  const b = { id: uid(), kind: '말', who: '', text: '', x: sfx ? .7 : box ? .5 : n % 2 ? .26 : .74, y: sfx ? .68 : box ? .1 : Math.min(.86, .18 + n * .2), ...o };
  if (sfx) b.rot ??= -8;
  if (['말', '외침', '생각'].includes(b.kind)) b.tail ??= { x: b.x > .5 ? -46 : 46, y: 82 };
  panel.bubbles.push(b); return b;
}
// 말풍선이 컷 밖으로 나가거나 서로 겹치지 않게 자리를 잡습니다.
function arrange(page) {
  const { cells } = cellsOf(page, S.work), g = canvasOf(4, 4).getContext('2d');
  page.panels.forEach((p, i) => {
    const c = cells[i], put = []; if (!c) return;
    for (const b of p.bubbles) {
      if (b.moved) continue;
      if (b.kind === '효과음') { b.size = Math.round(Math.max(34, Math.min(84, c.w / Math.max(2.4, b.text.length * 1.25)))); }
      let f = fitBubble(g, b);
      if (f.w > c.w * .94 && b.kind !== '효과음') { b.size = Math.max(15, Math.floor((b.size || 24) * c.w * .94 / f.w)); f = fitBubble(g, b); }
      const hx = f.w / 2 + 8, hy = f.h / 2 + 8;
      let x = Math.max(hx, Math.min(c.w - hx, b.x * c.w)), y = Math.max(hy, Math.min(c.h - hy, b.y * c.h));
      for (let t = 0; t < 14; t++) { const hit = put.find(q => Math.abs(q.x - x) < q.hx + hx && Math.abs(q.y - y) < q.hy + hy); if (!hit) break; y = hit.y + hit.hy + hy + 2; }
      y = Math.max(hy, Math.min(Math.max(hy, c.h - hy), y));
      b.x = x / c.w; b.y = y / c.h; put.push({ x, y, hx, hy });
    }
  });
}
function relayout(page, i) {
  // 직접 그린 칸은 배치를 새로 고르기 전까지 그대로 둡니다.
  if (page.free && i == null) { while (page.free.length < page.panels.length) page.free.push({ x: 350, y: 300, w: 300, h: 300 }); return arrange(page); }
  i ??= 0; delete page.free; page.rows = layoutFor(page.panels.length, i); page.lay = i; arrange(page); }
function removePanel(p) { const page = pageOf(p); if (page.free) page.free.splice(page.panels.indexOf(p), 1); page.panels = page.panels.filter(x => x !== p); if (page.panels.length || page.free) relayout(page); else dropPage(page); if (S.sel === p.id) S.sel = S.bub = null; }
function dropPage(page) { S.work.pages = S.work.pages.filter(x => x !== page); if (!S.work.pages.length) S.work.pages.push(newPage()); S.page = Math.min(S.page, S.work.pages.length - 1); S.sel = S.bub = null; }

// ---------- 글 모델 ----------
const textModels = () => [...(S.engines.strata ? [[STRATA, S.engines.strata.name + ' (느리지만 정확)']] : []), ...S.models.map(m => [m, m])];
const writer = () => { const all = textModels().map(x => x[0]), saved = localStorage.comicModel; return all.includes(saved) ? saved : all[0]; };
const helper = () => ['qwen3.5:4b', 'qwen3.5:9b', 'qwen3.5:2b'].find(n => S.models.includes(n)) || writer();
let lastOllama = null;  // 직전에 올린 Ollama 모델. 바꾸면 이전 모델을 내립니다.
async function ask(model, prompt, { signal, schema, images, note = () => {} } = {}) {
  if (!model) throw new Error('글을 쓰는 모델이 없습니다. 큐쳇에서 모델을 먼저 받아 주세요.');
  const messages = [{ role: 'user', content: !images ? prompt : model === STRATA ? [...images.map(i => ({ type: 'image_url', image_url: { url: 'data:image/jpeg;base64,' + i } })), { type: 'text', text: prompt }] : prompt, ...(images && model !== STRATA ? { images } : {}) }]; let text = '', ended = false;
  if (model === STRATA) {
    note('Qwen4를 켜는 중 (20~30초)');
    await api('POST', 'strata/start', {}, signal);
    note('쓰는 중');
    const res = await fetch('/api/strata/chat', { method: 'POST', signal, headers: { 'X-Token': TOKEN, 'Content-Type': 'application/json' }, body: JSON.stringify({ messages, stream: true, temperature: .6, chat_template_kwargs: { enable_thinking: false }, reasoning_effort: 'none' }) });
    if (!res.ok) throw new Error((await res.json()).error);
    for await (const l of lines(res)) {
      if (!l.startsWith('data:')) continue;
      const d = l.slice(5).trim(); if (d === '[DONE]') { ended = true; continue; }
      const ev = JSON.parse(d); if (ev.error) throw new Error(ev.error.message || String(ev.error));
      text += ev.choices?.[0]?.delta?.content || ''; ended ||= !!ev.choices?.[0]?.finish_reason; note(`쓰는 중 (${text.length}자)`);
    }
  } else {
    if (S.engines.strata || lastOllama !== model) await api('POST', 'gpu/ollama', { model }, signal);
    lastOllama = model;
    note('모델을 불러오는 중');
    let res;
    const send = think => fetch(OLLAMA + '/api/chat', { method: 'POST', signal, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ model, messages, stream: true, ...(think ? { think: false } : {}), format: schema, options: { num_ctx: 16384, temperature: .6 } }) });
    try { res = await send(true); if (res.status === 400) res = await send(false); } catch (e) { if (e.name === 'AbortError') throw e; throw new Error('Ollama에 연결할 수 없습니다.'); }
    if (!res.ok) throw new Error((await res.json().catch(() => ({}))).error || `Ollama 오류 ${res.status}`);
    for await (const l of lines(res)) { const ev = JSON.parse(l); if (ev.error) throw new Error(ev.error); text += ev.message?.content || ''; ended ||= !!ev.done; note(`쓰는 중 (${text.length}자)`); }
  }
  if (!ended) throw new Error('답변이 도중에 끊겼습니다. 다시 시도해 주세요.');
  return text.replace(/<think>[\s\S]*?<\/think>/g, '').trim();
}
function readJson(text) {
  const a = text.indexOf('{'), z = text.lastIndexOf('}');
  if (a < 0 || z < a) throw new Error('형식이 틀렸습니다.');
  return JSON.parse(text.slice(a, z + 1).replace(/,\s*([}\]])/g, '$1'));
}
async function askJson(model, prompt, opt) {
  for (let t = 0; ; t++) {
    try { return readJson(await ask(model, prompt, opt)); }
    catch (e) { if (!(e instanceof SyntaxError || e.message === '형식이 틀렸습니다.')) throw e; if (t) throw new Error('모델이 형식에 맞는 답을 주지 못했습니다. 다시 누르거나 다른 모델을 골라 주세요.'); }
  }
}
const str = { type: 'string' }, obj = p => ({ type: 'object', properties: p, required: Object.keys(p) }), arr = items => ({ type: 'array', items });
const LOOK = { sex: { type: 'string', enum: Object.keys(SEX) }, look: str, outfit: str, tags: str, outfitTags: str, hair: str, skin: str, top: str, bottom: str };
const LOOK_RULE = `"tags": English lowercase danbooru-style tags for the unchanging body only: hair color, hair length and style, eye color, age impression, build, marks, glasses. "outfitTags": English tags for clothes and accessories, each with its color. Be specific. Add nothing about pose, expression, background or art style. "hair","skin","top","bottom": the main colors as #rrggbb.`;
const lookKey = c => [c.sex, c.look, c.outfit].join('|');
async function freshCharacter(c, opt) {
  if (c.tagsOf === lookKey(c) && c.tags) { if (!c.checked) { fixTags(c); c.checked = true; castChanged(); } return; }
  if (!c.look && !c.outfit) throw new Error(`${c.name || '이름 없는 인물'}의 외모를 적어 주세요.`);
  const key = lookKey(c), body = splitKnown('look', c.look), wear = splitKnown('outfit', c.outfit), en = q => q.known.map(k => k.en).join(', ');
  const paint = {}; { const hair = body.known.find(k => k.cat === '머리색'), worn = (...list) => list.map(g => wear.known.find(k => k.hex && k.group === g)).find(Boolean), top = worn('겉옷', '윗옷', '한 벌'), low = worn('아래옷', '한 벌'); if (hair) paint.hair = { '검은 머리': '#1c1c1c', '갈색 머리': '#6b4427', 금발: '#e3c676', 은발: '#c9ced6', 흰머리: '#eeeeee', '회색 머리': '#8a8d92', '붉은 머리': '#a63a2c', '분홍 머리': '#e79ab0', '파란 머리': '#3f66a8', '보라 머리': '#76569e' }[hair.ko]; if (top) paint.top = top.hex; if (low) paint.bottom = low.hex; }
  // 모두 선택지에서 골랐으면 글 모델을 부르지 않습니다.
  if (!body.rest && !wear.rest) { Object.assign(c, { tags: en(body), outfitTags: en(wear), tagsOf: key, checked: true }, paint); castChanged(); return; }
  const d = await askJson(helper(), `Turn this comic character description into JSON for an anime image model. ${LOOK_RULE} Keep every stated detail. Do not guess details that are not stated.\nReturn {"tags","outfitTags","hair","skin","top","bottom"}.\n\nGender: ${SEX[c.sex][1]}\nAppearance: ${body.rest || '(nothing more)'}\nClothes: ${wear.rest || '(nothing more)'}${body.known.length || wear.known.length ? `\nAlready translated, do not repeat or contradict: ${[en(body), en(wear)].filter(Boolean).join(', ')}` : ''}`, { ...opt, schema: obj({ tags: str, outfitTags: str, hair: str, skin: str, top: str, bottom: str }) });
  Object.assign(c, cleanLook(d), paint, { tagsOf: key, checked: true });
  if (!body.rest) c.tags = ''; if (!wear.rest) c.outfitTags = '';
  fixTags(c); c.tags = [en(body), c.tags].filter(Boolean).join(', '); c.outfitTags = [en(wear), c.outfitTags].filter(Boolean).join(', '); castChanged();
}
const hex = (v, d) => /^#[0-9a-f]{6}$/i.test(v || '') ? v.toLowerCase() : d;
const tidy = t => String(t || '').replace(/\s+/g, ' ').replace(/^[\s,]+|[\s,.]+$/g, '');
const cleanLook = d => ({ tags: tidy(d.tags), outfitTags: tidy(d.outfitTags), hair: hex(d.hair, '#3a2a22'), skin: hex(d.skin, '#f2d3bd'), top: hex(d.top, '#ffffff'), bottom: hex(d.bottom, '#2f3a55') });
const SCENE_RULE = 'short lowercase danbooru-style tags separated by commas (pose, action, expression, props, background, lighting), then one plain English sentence saying who does what and where. Do not describe hair, eyes, body or clothes of the characters, do not write names, speech, text, speech bubbles, panels or art style';
// 분위기: 영어 태그와 밑그림 바탕에 깔 위아래 색
const MOODS = { '맑은 낮': { tags: 'day, blue sky, bright sunlight', sky: '#a9d0ee', ground: '#cfd6c4' }, 노을: { tags: 'sunset, orange sky, warm backlighting, long shadows', sky: '#e9955f', ground: '#a5695c' }, 밤: { tags: 'night, dark, moonlight, dim lighting', sky: '#232c4d', ground: '#39415c' }, 비: { tags: 'rain, overcast, wet ground, gloomy', sky: '#8793a0', ground: '#666f7a' }, 눈: { tags: 'snowing, winter, snow, soft light', sky: '#bcc8d6', ground: '#eef2f6' }, 따뜻함: { tags: 'warm lighting, cozy, soft glow', sky: '#f0d6a8', ground: '#cfa477' }, 설렘: { tags: 'sparkle, soft focus background, light particles, romantic atmosphere', sky: '#f6cfd8', ground: '#eab9c6' }, 쓸쓸함: { tags: 'melancholic, empty space, muted light', sky: '#aeb4bd', ground: '#8a8f98' }, 긴장: { tags: 'dramatic shadows, high contrast, tense atmosphere', sky: '#6d6470', ground: '#37323c' }, 공포: { tags: 'horror theme, dark, heavy shadows, eerie', sky: '#2c2f33', ground: '#141517' }, 회상: { tags: 'faded, soft white vignette, hazy, nostalgic', sky: '#ece6da', ground: '#d3cabb' } };
const placeText = p => p.place || pageOf(p)?.place || '', moodOf = p => p.mood || pageOf(p)?.mood || '';
const moodSelect = (value, on, none) => select([['', none], ...Object.keys(MOODS).map(m => [m, m])], value, on);
const sceneKey = p => [p.scene, p.chars.join(), placeText(p)].join('|');
async function freshPrompt(p, opt) {
  if (!p.scene.trim() && hasInk(p)) await readInk(p, opt);
  if (p.promptOf === sceneKey(p) && p.prompt) return;
  if (!p.scene.trim() && !placeText(p)) throw new Error('장면 설명이 빈 컷이 있습니다. 콘티에서 장면을 적어 주세요.');
  const key = sceneKey(p), cast = p.chars.map(who).filter(Boolean), order = ['on the left', 'on the right', 'in the back'];
  const names = cast.length > 1 ? `The characters are, in this order: ${cast.map((c, i) => `${c.name} = "the ${SEX[c.sex][1]} ${order[i] || 'behind'}"`).join(', ')}. Use these phrases instead of names. ` : cast.length ? `Refer to ${cast[0].name} as "the ${SEX[cast[0].sex][1]}". ` : '';
  const text = await ask(helper(), `Translate this comic panel description into an English prompt for an anime image model: ${SCENE_RULE}. ${names}Keep every detail, add nothing that is not described. Output only the prompt, on one line.\n\n${[p.scene, placeText(p) && `배경: ${placeText(p)}`].filter(Boolean).join('\n')}`, opt);
  p.prompt = tidy(text); p.promptOf = key; changed(false);
}

async function makePlan(add) {
  const w = S.work;
  if (!w.story.trim()) throw new Error('이야기를 먼저 적어 주세요.');
  if (!add && allPanels().some(p => p.imgs.length) && !makePlan.sure) { makePlan.sure = true; setTimeout(() => { makePlan.sure = false; }, 4000); return toast('이미 그린 원고가 새 콘티로 바뀝니다. 계속하려면 한 번 더 누르세요. (Ctrl+Z로 되돌릴 수 있습니다)'); }
  makePlan.sure = false;
  await work('콘티', async (opt) => {
    const cast = S.cast.map(c => `- ${c.name} (${c.sex}): ${c.look} / ${c.outfit}${c.about ? ` / personality and way of speaking: ${c.about}` : ''}`).join('\n') || '(none yet)';
    const before = add ? `\nThe comic so far (continue right after it, do not repeat it):\n${allPanels().map((p, i) => `${i + 1}. ${p.scene} ${p.bubbles.map(b => `[${b.who ? who(b.who)?.name + ': ' : ''}${b.text}]`).join(' ')}`).join('\n').slice(-5000)}\n` : '';
    const n = w.pageCount;
    const d = await askJson(writer(), `You are a professional comic storyboard artist. Break the story into exactly ${n} comic page${n > 1 ? 's' : ''}, 3 to 6 panels per page. Vary camera distance and angle between neighbouring panels, show reactions, and end each page with something that makes the reader turn the page. Each panel shows a single moment. Reading order is the order of the list.

Return only JSON:
{"characters":[...],"pages":[{"panels":[{"scene","shot","characters":["name"],"prompt","lines":[{"who","kind","text"}]}]}]}

- "scene": Korean, 1-2 sentences: what is visible (place, action, expression).
- "shot": one of ${Object.keys(SHOTS).join(', ')}.
- "characters": names of the people visible in the panel, from left to right, at most 3. Empty for scenery.
- "prompt": the same scene in English: ${SCENE_RULE}. Call people "the girl", "the boy", or with two or three people "the girl on the left" and so on.
- "lines": Korean, short enough for a speech bubble (at most about 25 characters each), 0 to 3 per panel. "kind": 말 speech, 외침 shout, 생각 thought, 속삭임 whisper, 내레이션 narration box, 효과음 sound effect (like 쾅, 두근). "who": the speaker's name, or "" for 내레이션 and 효과음.
- Top-level "characters": only people who appear in the story but are not in the cast below. Each has "name", "sex" (여자, 남자, 기타), "look" (Korean, face, hair and build), "outfit" (Korean, clothes with colors), "tags", "outfitTags", "hair", "skin", "top", "bottom". ${LOOK_RULE} Make each person easy to tell apart. Use an empty list if everyone is in the cast.
- Let each person act and speak according to their personality and way of speaking in the cast. Do not explain secrets outright unless the story does.

Cast:
${cast}
${before}
Story:
${w.story}`, { ...opt, schema: obj({ characters: arr(obj({ name: str, ...LOOK })), pages: arr(obj({ panels: arr(obj({ scene: str, shot: { type: 'string', enum: Object.keys(SHOTS) }, characters: arr(str), prompt: str, lines: arr(obj({ who: str, kind: { type: 'string', enum: KINDS }, text: str })) })) })) }) });
    const pages = (d.pages || []).filter(p => p?.panels?.length);
    if (!pages.length) throw new Error('콘티가 비어 있습니다. 다시 만들어 주세요.');
    remember();
    const byName = name => S.cast.find(c => c.name === String(name || '').trim());
    for (const c of d.characters || []) if (c?.name && !byName(c.name)) { const made = newCharacter({ name: String(c.name).trim(), sex: SEX[c.sex] ? c.sex : '기타', look: c.look || '', outfit: c.outfit || '', ...cleanLook(c) }); if (made.tags) made.tagsOf = lookKey(made); S.cast.push(made); }
    castChanged();
    const made = pages.map((page, pi) => {
      const panels = page.panels.slice(0, 9).map(x => {
        const p = newPanel({ scene: x.scene || '', shot: x.shot in SHOTS ? x.shot : '알아서', chars: [...new Set((x.characters || []).map(byName).filter(Boolean).map(c => c.id))], prompt: tidy(x.prompt) });
        p.promptOf = p.prompt ? sceneKey(p) : '';
        for (const l of x.lines || []) if (l?.text) newBubble(p, { kind: KINDS.includes(l.kind) ? l.kind : '말', who: byName(l.who)?.id || '', text: String(l.text).trim() });
        return p;
      });
      return newPage(panels, pi);
    });
    await document.fonts.ready;
    if (add) { w.pages.push(...made); S.page = w.pages.length - made.length; } else { w.pages = made; S.page = 0; }
    made.forEach(arrange); S.sel = S.bub = null; remember(); changed(false);
  });
  render();
}

// ---------- 등장인물 ----------
const newCharacter = (o = {}) => ({ id: uid(), name: '', sex: '여자', look: '', outfit: '', about: '', tags: '', outfitTags: '', tagsOf: '', lora: 'auto', power: 1, hair: '#3a2a22', skin: '#f2d3bd', top: '#ffffff', bottom: '#2f3a55', imgs: [], ref: '', folder: S.folders.find(f => f.work === S.work?.id)?.id || '', ...o });
const loraList = kind => (S.engine?.loras || []).filter(x => x.kind === kind);
const loraOf = c => c.lora === 'auto' ? loraList('캐릭터').find(x => x.name === c.name) : loraList('캐릭터').find(x => x.id === c.lora);
// 다른 그림을 보고 그리는 LoRA입니다. json의 kind가 "레퍼런스"이거나 파일 이름으로 알아봅니다.
const refLora = () => (S.engine?.loras || []).find(x => x.kind === '레퍼런스' || /anima.?edit|incontext|snapref/i.test(x.id));

// 흑백 그림에 '갈색 눈' 같은 말을 넣으면 그 자리에만 색이 붙으므로 밝기만 남깁니다.
function noColor(t) {
  return t.replace(/\b(?:light |dark |pale |deep |bright )?(?:brown|red|blue|green|purple|violet|pink|orange|yellow|golden|gold|aqua|amber|hazel|silver) eyes\b(?:, )?/gi, '').replace(/\b(?:blue|orange|red|pink|purple) sky\b/gi, 'sky').replace(/\bwarm (?=backlighting|lighting)/gi, 'soft ')
    .replace(/\b(?:(?:light |pale )(?:brown|blue|green|purple|orange)|mint green|mustard yellow)\b/gi, 'light').replace(/\bolive green\b/gi, 'dark').replace(/\b(?:blonde|blond|yellow|pink|beige|cream|golden|gold|ivory|khaki|coral|peach|lavender)\b/gi, 'light').replace(/\b(?:dark |deep |navy )?(?:brown|red|blue|navy|green|purple|orange|crimson|maroon|burgundy|magenta|teal|olive)\b/gi, 'dark').replace(/, ,/g, ',');
}
// 학습용 그림은 작품 설정과 상관없이 컬러로, 그림체 없이 그립니다.
const drawStyle = () => S.plain ? '컬러' : S.work.style, drawMono = () => /흑백/.test(drawStyle());
function composePrompt(o) { const t = fullPrompt(o); return drawMono() ? noColor(t) : t; }
// 겉옷이 셔츠보다 뒤에 오거나 '팔 근육이 드러남' 같은 말과 함께 있으면 그림에서 빠지므로, 겉옷을 앞에 쓰고 부딪치는 말은 뺍니다.
// 여러 벌을 겹쳐 입으면 바깥 옷부터 'A over B over C'로 적습니다.
const OUTER = /\b(coat|parka|cape|shawl|jacket|blazer|cardigan|vest|waistcoat)$/i, INNER = /\b(t-shirt|sweatshirt|shirt|blouse|sweater|hoodie|turtleneck|top|camisole)$/i;
const DEPTH = [/\b(coat|parka|cape|shawl)$/i, /\b(jacket|blazer)$/i, /\bcardigan$/i, /\b(vest|waistcoat)$/i, /\bhoodie$/i, /\b(?<!turtleneck )(sweater|sweatshirt)$/i, /\b(shirt|blouse)$/i, /./];
function dressOf(c) {
  const wear = segsOf(c.outfitTags), head = t => (OUTER.exec(t) || INNER.exec(t))[1].toLowerCase(), deep = t => DEPTH.findIndex(x => x.test(t));
  const layers = wear.filter(t => OUTER.test(t) || INNER.test(t)).filter((t, i, a) => a.findIndex(x => head(x) === head(t)) === i).sort((a, b) => deep(a) - deep(b)), coat = layers.some(t => OUTER.test(t));
  if (!coat && layers.length < 2) return { body: c.tags, wear: c.outfitTags };
  const body = coat ? segsOf(c.tags).filter(t => !/^(biceps|triceps|muscles?|arms?|shoulders?|deltoids?)( are)? (showing|visible)$|^bare (arms|shoulders)$/i.test(t)).join(', ') : c.tags;
  // 소매가 있는 겉옷 안의 '민소매'는 보이지 않는데도 겉옷 소매를 없애므로 뺍니다.
  const sleeved = layers.some(t => OUTER.test(t) && !/\b(vest|waistcoat|cape|shawl)$/i.test(t)), show = layers.map(t => sleeved && !OUTER.test(t) ? t.replace(/\b(sleeveless|short-sleeved) /i, '') : t);
  return { body, wear: [show.join(' over '), ...wear.filter(t => !layers.includes(t))].join(', ') };
}
// 같은 인물은 어느 컷에서나 같은 글, 같은 순서로 넣습니다.
function fullPrompt({ chars, shot = '', text = '' }) {
  const n = {}; for (const c of chars) { const k = SEX[c.sex][0]; n[k] = (n[k] || 0) + 1; }
  const count = chars.length ? [...Object.entries(n).map(([k, v]) => v + k + (v > 1 ? 's' : '')), chars.length === 1 ? 'solo' : ''].filter(Boolean).join(', ') : 'no humans, scenery';
  const call = c => loraOf(c)?.trigger, base = [count, shot];
  if (chars.length === 1) { const c = chars[0], d = dressOf(c); return [call(c), ...base, d.body, d.wear, text].filter(Boolean).join(', '); }
  const where = chars.length === 2 ? ['On the left', 'On the right'] : ['On the left', 'In the middle', 'On the right'];
  const say = chars.map((c, i) => { const d = dressOf(c); return `${where[i] || 'Behind them'} is ${call(c) ? call(c) + ', ' : ''}a ${SEX[c.sex][1]} with ${d.body}, wearing ${d.wear || 'the same clothes'}.`; });
  return [[...base, text].filter(Boolean).join(', ').replace(/([^.])$/, '$1.'), ...say].join(' ');
}
function lorasFor(chars) {
  const out = {};
  if (!S.plain && S.work.styleLora && loraList('그림체').some(x => x.id === S.work.styleLora)) out[S.work.styleLora] = S.work.stylePower ?? loraList('그림체').find(x => x.id === S.work.styleLora).strength;
  // 인물 LoRA가 여럿이면 서로 섞이므로 조금 약하게 겁니다.
  for (const c of chars) { const l = loraOf(c); if (l) out[l.id] = +(l.strength * c.power * (chars.length > 1 ? .75 : 1)).toFixed(2); }
  return out;
}

// ---------- 그리기 ----------
function sizeFor(w, h, size = S.work.size) {
  const r = Math.max(.42, Math.min(2.4, w / h)), px = size * 1024 * 1024, f = v => Math.max(256, Math.min(2048, Math.round(v / 32) * 32));
  return [f(Math.sqrt(px * r)), f(Math.sqrt(px / r))];
}
async function toPng(src, max = 1024) {
  const im = await loadPicture(src), k = Math.min(1, max / Math.max(im.naturalWidth, im.naturalHeight)), c = canvasOf(im.naturalWidth * k, im.naturalHeight * k), g = c.getContext('2d');
  g.fillStyle = '#fff'; g.fillRect(0, 0, c.width, c.height); g.drawImage(im, 0, 0, c.width, c.height); return c.toDataURL('image/png');
}
async function drawOne({ prompt, chars = [], width, height, extra = {} }, { signal, note, runId }) {
  if (!S.engine) throw new Error('그림 모델이 설치되어 있지 않습니다.');
  const loras = lorasFor(chars), ref = refLora(), refs = [];
  if (ref && S.work.useRef !== false && !extra.mask) for (const c of chars) if (c.ref) refs.push(await toPng(c.ref));
  if (refs.length) loras[ref.id] = ref.strength;
  const res = await fetch('/api/image', { method: 'POST', signal, headers: { 'X-Token': TOKEN, 'Content-Type': 'application/json' }, body: JSON.stringify({ comic: true, engine: S.engine.id, style: drawStyle(), loras, refs, prompt, width, height, runId, ...extra, temp: extra.temp || drawMono() }) });
  if (!res.ok) throw new Error((await res.json()).error);
  if (S.engines.strata) S.engines.strata.running = false;
  let done = null;
  for await (const l of lines(res)) { const ev = JSON.parse(l); if (ev.error) throw new Error(ev.error); if (ev.stage) note(ev.step ? `${ev.stage} (${ev.step}/${ev.steps})` : ev.stage, ev.step && ev.step / ev.steps); if (ev.done) done = ev.done; }
  if (!done) throw new Error('그림을 받지 못했습니다. 다시 시도해 주세요.');
  if (extra.temp || !drawMono()) return done.src;
  const im = new Image(); im.src = done.src; await im.decode();
  const c = canvasOf(im.naturalWidth, im.naturalHeight), g = c.getContext('2d', { willReadFrequently: true }); g.drawImage(im, 0, 0); grayOut(g, c.width, c.height);
  return storeImage(c.toDataURL('image/png'));
}
// 오래 걸리는 일은 한 번에 하나만 합니다. 중지하면 서버의 작업도 끝냅니다.
async function work(name, fn) {
  if (S.job) throw new Error('다른 작업이 진행 중입니다. 끝나거나 중지한 뒤 다시 눌러 주세요.');
  fail();
  const ctl = new AbortController(), job = S.job = { name, ctl, runId: 'comic-' + uid() };
  const began = Date.now(), note = (t, part) => { job.text = t; job.part = part || 0; markJob(); trayTip(`${job.name} · ${t}`); $('#stage').textContent = `${job.name} · ${t}`; const p = $('#prog'); if (part) p.value = part; else p.removeAttribute('value'); };
  $('#job').hidden = false; note('준비 중'); document.body.classList.add('busy');
  try { return await fn({ signal: ctl.signal, note, runId: job.runId }); }
  catch (e) { if (e.name === 'AbortError' || ctl.signal.aborted) { toast('중지했습니다'); job.quiet = true; return null; } job.bad = e.message; throw e; }
  finally { S.job = null; markJob(); trayDone(job, Date.now() - began); $('#job').hidden = true; document.body.classList.remove('busy'); }
}
$('#stop').onclick = guard(async () => { const j = S.job; if (!j) return; j.ctl.abort(); await api('POST', 'kill', { runId: j.runId }); });

async function drawPanels(panels) {
  if (!panels.length) return toast('그릴 컷이 없습니다');
  if (S.job?.ids) { const more = panels.map(p => p.id).filter(id => S.job.at !== id && !S.job.wait.has(id)); S.job.ids.push(...more); more.forEach(id => S.job.wait.add(id)); markJob(); return toast(more.length ? '그릴 순서에 넣었습니다' : '이미 그릴 순서에 있습니다'); }
  const ids = panels.map(p => p.id), flat = new Set();
  // 3D 배치는 거드는 일이라, 실패하면 그 컷만 3D 없이 그립니다.
  const stageOr = async (p, opt) => { if (flat.has(p.id)) return; try { await freshStage(p, opt); } catch (e) { if (e.name === 'AbortError' || opt.signal.aborted) throw e; console.error(e); flat.add(p.id); } };
  const ok = await work('그림', async opt => {
    // 글 모델과 그림 모델을 번갈아 올리지 않게 번역을 한꺼번에 먼저 합니다.
    const cast = new Set(panels.flatMap(p => p.chars).map(who).filter(Boolean));
    Object.assign(S.job, { name: '영어로 옮기기', ids, at: ids[0], wait: new Set(ids.slice(1)) }); markJob();
    for (const c of cast) await freshCharacter(c, opt);
    for (const id of [...ids]) { const p = panelById(id); if (p) await freshPrompt(p, opt); }
    S.job.name = '3D로 구도 잡기'; for (const id of [...ids]) { const p = panelById(id); if (p) await stageOr(p, opt); }
    // 그리는 동안 다른 컷을 누르면 ids 뒤에 붙습니다.
    for (const [i, id] of ids.entries()) {
      S.job.at = id; S.job.wait = new Set(ids.slice(i + 1)); S.job.part = 0; markJob();
      const p = panelById(id); if (!p) continue;
      for (const c of p.chars.map(who).filter(Boolean)) await freshCharacter(c, opt);
      await freshPrompt(p, opt); await stageOr(p, opt);
      S.job.name = ids.length > 1 ? `컷 그리기 ${i + 1}/${ids.length}` : '컷 그리기';
      const page = pageOf(p), cell = cellsOf(page, S.work).cells[page.panels.indexOf(p)], [width, height] = sizeFor(cell.w, cell.h), chars = p.chars.map(who).filter(Boolean), extra = {};
      if (p.sketch?.on) { extra.init = await sketchImage(p, width, height); extra.strength = p.sketch.strength ?? .8; }
      else if (hasInk(p)) { extra.init = await inkImage(p, width, height); extra.strength = page.hold || .8; }
      else if (!flat.has(p.id) && usesStage(p)) { extra.init = await stageImage(p, width, height); extra.strength = p.stage.strength ?? .7; }
      const src = await drawOne({ prompt: composePrompt({ chars, shot: SHOTS[p.shot], text: [MOODS[moodOf(p)]?.tags, extra.init && !flat.has(p.id) && usesStage(p) && p.stage.tags, p.prompt].filter(Boolean).join(', ') }), chars, width, height, extra }, opt);
      await loadPicture(src);
      const at = panelById(id); if (at) { at.imgs.push(src); at.cur = at.imgs.length - 1; delete at.fit; changed(false); }
      render(true);
    }
    return true;
  });
  remember(); render(true);
  if (ok && flat.size) toast(`컷 ${flat.size}개는 3D 배치에 실패해 3D 없이 그렸습니다`);
  if (ok && S.work.refine) await refineFaces(ids);
}
// 네 방향을 한 장에 나란히 그린 뒤 나눕니다. 따로 그리면 방향마다 옷과 머리가 달라집니다.
// 그림 모델이 오른쪽을 보라는 말을 잘 듣지 않아, 오른쪽은 왼쪽 그림을 뒤집어 씁니다.
const VIEWS = ['정면', '왼쪽', '오른쪽', '뒤'], DRAWN = ['정면', '왼쪽', '뒤'];
const SIDEWAYS = { lsh: [-.03, -.285], rsh: [.03, -.285], lel: [-.03, -.15], rel: [.03, -.15], lha: [-.02, -.02], rha: [.04, -.02], lhi: [-.02, .01], rhi: [.02, .01], lkn: [-.02, .2], rkn: [.02, .2], lfo: [-.03, .4], rfo: [.03, .4] };
// 밑그림 인형에 실제 옷의 색과 소매, 바지 길이를 입힙니다. 셔츠 색 인형을 주면 재킷이 빠집니다.
const hueOf = t => { const k = Object.keys(COLORS).filter(k => new RegExp(`\\b${COLORS[k][0].replace('grey', 'gr[ae]y')}\\b`, 'i').test(t)).sort((a, b) => COLORS[b][0].length - COLORS[a][0].length)[0]; return k && COLORS[k][1]; };
function dollOf(c) {
  const [first, ...more] = segsOf(dressOf(c).wear), out = first?.split(' over ')[0] || '', top = OUTER.test(out) || INNER.test(out) || /dress|gown|robe|hanbok|kimono|uniform|suit$/i.test(out) ? hueOf(out) || c.top : c.top;
  const coat = OUTER.test(out) && !/vest|waistcoat|cape|shawl/i.test(out), all = c.outfitTags || '', bare = !coat && /sleeveless|tank top|camisole|halter|sundress|vest$/i.test(all), short = !coat && /short-sleeved|(?<!long-sleeved )t-shirt|polo shirt|hawaiian/i.test(all);
  const low = [first, ...more].find(t => /pants|jeans|leggings|overalls|shorts|skirt/i.test(t || ''));
  return { ...c, top, bottom: low && hueOf(low) || c.bottom, arm: bare ? c.skin : top, cuff: bare || short ? c.skin : top, shin: /shorts|skirt|dress\b(?! shoes)/i.test(all) && !/long skirt|wedding dress|pantyhose|thighhighs/i.test(all) ? c.skin : '' };
}
function viewBase(c, W, H) {
  const cv = canvasOf(W, H), g = cv.getContext('2d', { willReadFrequently: true }); g.fillStyle = '#fff'; g.fillRect(0, 0, W, H);
  const body = dollOf(c); DRAWN.forEach((face, i) => { const f = figure({ body, face, s: 1.04, x: (i + .5) / 3, y: .52 }); if (face === '왼쪽') Object.assign(f.pts, structuredClone(SIDEWAYS)); drawFigure(g, f, W, H); });
  return finishBase(cv).toDataURL('image/png');
}
// 세로로 자르면 벌린 손이 옆 그림에 남으므로, 이어진 덩어리를 찾아 인물별로 나눕니다.
function splitViews(im) {
  const W = im.naturalWidth || im.width, H = im.naturalHeight || im.height, all = canvasOf(W, H), g = all.getContext('2d', { willReadFrequently: true }); g.drawImage(im, 0, 0);
  const data = g.getImageData(0, 0, W, H), d = data.data, bg = [d[8], d[9], d[10]], Q = 4, w = Math.floor(W / Q), hh = Math.floor(H / Q), id = new Int32Array(w * hh).fill(-1);
  for (let y = 0; y < hh; y++) for (let x = 0; x < w; x++) { let n = 0; for (let b = 0; b < Q; b += 2) for (let a = 0; a < Q; a += 2) { const q = ((y * Q + b) * W + x * Q + a) * 4; if (Math.abs(d[q] - bg[0]) + Math.abs(d[q + 1] - bg[1]) + Math.abs(d[q + 2] - bg[2]) > 100) n++; } if (n) id[y * w + x] = 0; }
  const parts = [null];
  for (let s = 0; s < id.length; s++) if (id[s] === 0) {
    const k = parts.length, o = { n: 0, a: w, b: 0, own: -1 }, todo = [s]; id[s] = k;
    while (todo.length) { const c = todo.pop(), x = c % w, y = (c - x) / w; o.n++; if (x < o.a) o.a = x; if (x > o.b) o.b = x; for (let v = -1; v < 2; v++) for (let u = -1; u < 2; u++) { const X = x + u, Y = y + v, t = Y * w + X; if (X >= 0 && X < w && Y >= 0 && Y < hh && id[t] === 0) { id[t] = k; todo.push(t); } } }
    parts.push(o);
  }
  const mid = o => (o.a + o.b) / 2, most = Math.max(1, ...parts.slice(1).map(o => o.n)), big = parts.slice(1).filter(o => o.n > most * .4).sort((a, b) => mid(a) - mid(b));
  // 모델이 옆모습을 여러 번 그리는 일이 있습니다. 그때는 맨 앞, 둘째, 맨 뒤만 씁니다.
  const main = big.length >= 3 ? [big[0], big[1], big[big.length - 1]] : [];
  // 두 인물이 붙어 있으면 세 칸으로 똑같이 자릅니다.
  const apart = main.length === 3 && main.every(o => o && o.n > w * hh * .02 && o.b - o.a < w * .5), out = {};
  if (apart) for (const o of parts.slice(1)) o.own = big.includes(o) && !main.includes(o) ? -1 : main.includes(o) ? main.indexOf(o) : main.map((m, i) => [Math.max(m.a - o.b, o.a - m.b, 0) + Math.abs(mid(m) - mid(o)) / w, i]).sort((x, y) => x[0] - y[0])[0][1];
  const wide = Math.round(Math.max(W / 3 * 1.12, apart ? Math.max(...main.map(o => (o.b - o.a) * Q * 1.12)) : 0)), one = {};
  DRAWN.forEach((k, i) => {
    const cv = canvasOf(wide, H), t = cv.getContext('2d'), c0 = apart ? mid(main[i]) * Q : W * (i + .5) / 3, lim = apart ? wide / 2 : W / 6, px = t.createImageData(wide, H), left = Math.round(c0 - wide / 2);
    for (let y = 0; y < H; y++) for (let x = 0; x < wide; x++) {
      const X = left + x, to = (y * wide + x) * 4; let ok = X >= 0 && X < W && Math.abs(X - c0) <= lim;
      if (ok && apart) { const cx = Math.min(w - 1, X >> 2), cy = Math.min(hh - 1, y >> 2); let mine = false, other = false; for (let v = -1; v < 2; v++) for (let u = -1; u < 2; u++) { const X2 = cx + u, Y2 = cy + v; if (X2 < 0 || X2 >= w || Y2 < 0 || Y2 >= hh) continue; const p = id[Y2 * w + X2]; if (p > 0) parts[p].own === i ? mine = true : other = true; } ok = mine || !other; }
      const q = (y * W + X) * 4; px.data[to] = ok ? d[q] : bg[0]; px.data[to + 1] = ok ? d[q + 1] : bg[1]; px.data[to + 2] = ok ? d[q + 2] : bg[2]; px.data[to + 3] = 255;
    }
    t.putImageData(px, 0, 0); one[k] = cv;
  });
  out.apart = apart;
  for (const k of VIEWS) { const cv = canvasOf(wide, H), t = cv.getContext('2d'); if (k === '오른쪽') { t.translate(wide, 0); t.scale(-1, 1); } t.drawImage(one[k === '오른쪽' ? '왼쪽' : k], 0, 0); out[k] = cv; }
  return out;
}
// 네 방향은 대표 그림마다 따로 남깁니다. sets의 열쇠는 그때의 정면 그림입니다.
const viewsOf = c => c.sets?.[c.ref] || (c.views?.정면 === c.ref ? c.views : null);
function keepViews(c, views) { c.sets = { ...(c.views ? { [c.views.정면]: c.views } : {}), ...c.sets }; if (views) c.sets[views.정면] = views; delete c.views; }
async function drawFace(c) {
  await work(`${c.name} 대표 그림`, async opt => {
    S.job.at = c.id; markJob();
    await freshCharacter(c, opt);
    const key = lookKey(c), items = sidedOf(c), plain = plainOf(c, items), W = 1344, H = 960, prompt = composePrompt({ chars: [plain], shot: 'character turnaround, reference sheet, multiple views, full body, standing, arms at sides', text: 'neutral expression, simple background, plain white background. The same person three times in a row from left to right, in the same clothes: front view, side view facing left, back view.' }).replace('solo, ', '');
    // 인물이 서로 붙어 나뉘지 않으면 두 번까지 다시 그립니다.
    const views = { key }; let cuts;
    for (let t = 0; t < 3 && !cuts?.apart; t++) {
      const src = await drawOne({ prompt, chars: c.ref && refLora() ? [c] : [{ ...c, ref: '' }], width: W, height: H, extra: { init: viewBase(c, W, H), strength: .85 } }, opt);
      cuts = splitViews(await loadPicture(src));
    }
    for (const k of VIEWS) views[k] = await storeImage(cuts[k].toDataURL('image/png'));
    if (await facesRight(views['왼쪽'], views['정면'], c)) [views['왼쪽'], views['오른쪽']] = [views['오른쪽'], views['왼쪽']];
    // 가방이나 흉터처럼 한쪽에만 있는 것은 몸을 그린 뒤 보이는 방향에만 더합니다.
    const ratio = items.length ? await headRatio(views['정면'], c) : 0;
    if (items.length) for (const [i, k] of VIEWS.entries()) { S.job.name = `${c.name} 대표 그림 ${k} (${i + 1}/4)`; views[k] = await addSided(views[k], k, items, c, opt, ratio); }
    keepViews(c, views); c.imgs.push(views.정면); c.ref = views.정면; castChanged();
  });
  render(true);
}
const POSES = ['upper body, facing viewer, neutral expression', 'close-up, face focus, smile', 'close-up, face focus, angry, clenched teeth', 'close-up, face focus, crying, tears', 'upper body, from side, profile', 'upper body, surprised, open mouth, wide-eyed', 'full body, standing, facing viewer', 'full body, walking, from side', 'full body, running, dynamic pose', 'full body, from behind, looking back', 'cowboy shot, arms crossed, serious', 'cowboy shot, hand on own hip, smirk', 'sitting on chair, full body', 'sitting on floor, hugging own knees, sad', 'from above, looking up, upper body', 'from below, looking down, cowboy shot', 'upper body, waving, happy, closed eyes', 'upper body, pointing at viewer, shouting', 'lying on back, upper body, sleepy', 'three quarter view, upper body, looking to the side', 'cowboy shot, reading a book, indoors', 'full body, jumping, outdoors, blue sky', 'upper body, embarrassed, blush, looking away', 'close-up, face focus, from side, thinking, hand on own chin'];
async function makeTraining(c) {
  if (!c.name.trim()) throw new Error('이름을 먼저 적어 주세요.');
  const at = { kind: '캐릭터', name: c.name.trim() }, sets = (await api('GET', 'train')).sets;
  if (!sets.some(s => s.kind === at.kind && s.name === at.name)) await api('POST', 'train/new', at);
  const ok = await work(`${c.name} 학습용 그림`, async opt => {
    await freshCharacter(c, opt);
    try {
      S.plain = true;
      for (const [i, pose] of POSES.entries()) {
        S.job.name = `${c.name} 학습용 그림 ${i + 1}/${POSES.length}`;
        const src = await drawOne({ prompt: composePrompt({ chars: [c], text: pose + ', simple background' }), chars: [c], width: 832, height: 1088 }, opt);
        const data = await toPng(src, 2048);
        await api('POST', 'train/add', { ...at, file: `${String(i + 1).padStart(2, '0')}.png`, data: data.split(',')[1] });
      }
      return true;
    } finally { S.plain = false; }
  });
  if (ok) { toast('학습 창에서 얼굴이나 옷이 다른 그림을 지우고 학습을 시작하세요'); window.open('/train.html', 'qwen-train', 'popup,width=1000,height=880'); }
}

// ---------- 화면: 등장인물 ----------
// 폴더는 { id, name, work }입니다. work가 있으면 그 만화의 콘티나 대화에서 나온 새 인물이 저절로 들어갑니다.
const folderOf = c => S.folders.some(f => f.id === c.folder) ? c.folder : '';
function showFolder(id) { S.folder = id; localStorage.comicFolder = id; }
function moveCast(c, id) { c.folder = id; castChanged(); render(); toast(id ? `${c.name || '인물'}: "${S.folders.find(f => f.id === id).name}" 폴더로 옮겼습니다` : `${c.name || '인물'}: 폴더에서 뺐습니다`); }
function foldersChanged() { foldersDirty = true; castChanged(); render(); }
function addFolder(name, work = '') { const f = { id: uid(), name, work }; S.folders.push(f); showFolder(f.id); foldersChanged(); toast(`"${name}" 폴더를 만들었습니다`); }
// 만화 이름으로 만들면, 그 만화의 컷에 나오면서 아직 폴더가 없는 인물을 바로 넣습니다.
async function comicFolder(w) {
  const work = w.id === S.work.id ? S.work : await api('GET', 'comic/work/' + w.id), used = new Set(work.pages.flatMap(g => g.panels).flatMap(x => x.chars)), mine = S.cast.filter(c => used.has(c.id) && !folderOf(c));
  addFolder(w.title || '제목 없음', w.id); const id = S.folder; mine.forEach(c => { c.folder = id; }); castChanged(); render();
  if (mine.length) toast(`"${w.title}" 폴더를 만들고 그 만화의 인물 ${mine.length}명을 넣었습니다`);
}
// 이름을 적는 칸을 누른 자리에 바로 엽니다.
function nameFolder(at, value, run) {
  let over = false; const end = ok => { if (over) return; over = true; const v = el.value.trim(); if (ok && v) run(v); else render(); };
  const el = h('input', { class: 'in', value, placeholder: '폴더 이름', maxLength: 40, onkeydown: e => { if (e.isComposing) return; if (e.key === 'Enter') end(true); if (e.key === 'Escape') { e.stopPropagation(); end(false); } }, onblur: () => end(true) });
  at.replaceWith(el); el.focus(); el.select();
}
const newFolder = guard(async e => {
  const tile = e.currentTarget; await flush(); S.list = (await api('GET', 'comic')).list;
  const left = S.list.filter(w => !S.folders.some(f => f.work === w.id));
  const type = () => nameFolder(tile, '', v => addFolder(v));
  if (!left.length) return type();
  menu(tile, [{ t: '이름 직접 적기', run: type }, '-', { h: '만화 이름으로 만들기' }, ...left.map(w => ({ t: w.title || '제목 없음', run: guard(() => comicFolder(w)) }))]);
});
function folderRow() {
  const tile = (id, name, list) => h('button', { class: 'fold' + (S.folder === id ? ' on' : ''), 'aria-pressed': S.folder === id, onclick: () => { showFolder(id); render(); },
    ...(id ? { ondragover: e => { if (S.drag) { e.preventDefault(); e.currentTarget.classList.add('drop'); } }, ondragleave: e => e.currentTarget.classList.remove('drop'), ondrop: e => { e.preventDefault(); const c = who(S.drag); S.drag = null; if (c) moveCast(c, id === '-' ? '' : id); } } : {}) },
    h('span', { class: 'mini' }, list.filter(c => c.ref).slice(0, 3).map(c => h('img', { src: c.ref, alt: '' }))), h('b', {}, name), h('span', { class: 'none' }, `${list.length}명`));
  const loose = S.cast.filter(c => !folderOf(c));
  return h('div', { id: 'folders' }, tile('', '전체', S.cast), S.folders.map(f => tile(f.id, f.name, S.cast.filter(c => c.folder === f.id))), S.folders.length ? tile('-', '폴더 없음', loose) : null,
    h('button', { class: 'fold add', onclick: newFolder }, h('b', {}, '+ 폴더 추가')));
}
// 목록은 대표 그림 격자이고, 누르면 한 명만 여는 수정 화면으로 바뀝니다.
function openCast(c) { S.edit = { id: c.id, old: structuredClone(c) }; $('#body').scrollTop = 0; render(); $('#body').scrollTop = 0; }
function closeCast() { S.edit = null; castChanged(); render(); }
function castView() {
  const c = S.edit && (S.draft?.id === S.edit.id ? S.draft : who(S.edit.id));
  if (c) return castEditor(c);
  S.edit = null;
  if (S.folder && S.folder !== '-' && !S.folders.some(f => f.id === S.folder) || S.folder === '-' && !S.folders.length) showFolder('');
  const here = S.folders.find(f => f.id === S.folder), shown = S.cast.filter(c => !S.folder || (S.folder === '-' ? !folderOf(c) : c.folder === S.folder));
  const places = c => [{ h: '폴더로 옮기기' }, ...S.folders.map(f => ({ t: f.name, on: c.folder === f.id, run: () => moveCast(c, f.id) })), { t: '폴더 없음', on: !folderOf(c), run: () => moveCast(c, '') }];
  const card = (c, draft) => h('button', { class: 'ccard' + (draft ? ' draft' : ''), title: draft || !S.folders.length ? '눌러서 수정' : '눌러서 수정, 폴더로 끌어서 옮기기', onclick: () => openCast(c), ...(draft || !S.folders.length ? {} : { draggable: true, ondragstart: e => { S.drag = c.id; e.dataTransfer.setData('text/plain', c.name); e.dataTransfer.effectAllowed = 'move'; }, ondragend: () => { S.drag = null; }, oncontextmenu: e => { e.preventDefault(); e.stopPropagation(); menu({ x: e.clientX, y: e.clientY }, places(c)); } }) },
    h('div', { class: 'cutpic', data: { cut: c.id } }, c.ref ? h('img', { class: 'face', src: c.ref, alt: '' }) : h('div', { class: 'face' }, '대표 그림 없음')),
    h('b', {}, c.name || '이름 없음'), h('span', {}, draft ? '작성 중 · 아직 목록에 없음' : c.look || '외모를 적지 않음'));
  return h('div', { class: 'wrap' }, h('div', { class: 'line' }, h('h2', { style: 'font-size:18px;margin:0' }, '등장인물'), h('span', { class: 'none' }, `${S.cast.length}명`), h('span', { class: 'grow' }), talkBtn(), btn(S.draft ? '작성 중인 인물 열기' : '인물 추가', () => { S.draft ||= newCharacter({ folder: here?.id || '' }); openCast(S.draft); $('#body input')?.focus(); }, 'pri')),
    h('p', { class: 'lead' }, '인물을 누르면 수정할 수 있습니다. 여기에 적은 외모와 옷이 모든 컷에 똑같이 들어갑니다.'),
    folderRow(),
    here && h('div', { class: 'line foldbar' }, h('h3', {}, here.name), btn('이름 바꾸기', e => nameFolder($('.foldbar h3'), here.name, v => { here.name = v; foldersChanged(); }), 's'), sure('폴더 삭제', () => { for (const c of S.cast) if (c.folder === here.id) c.folder = ''; S.folders = S.folders.filter(f => f !== here); showFolder(''); foldersChanged(); toast('폴더만 지웠습니다. 인물은 "폴더 없음"에 있습니다'); })),
    shown.length || S.draft ? h('div', { id: 'castgrid' }, S.draft && card(S.draft, true), shown.map(c => card(c))) : S.cast.length ? h('div', { class: 'void' }, '이 폴더에는 아직 인물이 없습니다. "인물 추가"를 누르거나, 전체 목록에서 인물을 이 폴더로 끌어 놓으세요.') : h('div', { class: 'void' }, '인물이 없습니다. 직접 추가하거나, 콘티를 만들면 이야기에 나온 인물이 자동으로 채워집니다.'));
}
function castEditor(c) {
  const draft = c === S.draft, old = S.edit.old;
  const done = () => {
    if (!c.name.trim()) { $('#body input')?.focus(); return toast('이름을 먼저 적어 주세요'); }
    if (draft) { S.draft = null; S.cast.unshift(c); if (S.folder) showFolder(folderOf(c) || '-'); }
    closeCast(); toast(draft ? `${c.name} 인물을 목록에 넣었습니다` : '저장했습니다');
  };
  // 취소하면 적은 내용과 뺀 그림을 되돌리고, 그 사이에 그린 그림은 남깁니다.
  const cancel = () => { const { imgs, sets, views, ref, ...rest } = structuredClone(old); if (c.views) keepViews(c); Object.assign(c, rest, { imgs: [...imgs, ...c.imgs.filter(x => !imgs.includes(x))], sets: { ...(views ? { [views.정면]: views } : {}), ...sets, ...c.sets } }, ref ? { ref } : {}); closeCast(); };
  const box = h('div', { id: 'cast', class: 'one' }, [c].map(c => {
    const views = viewsOf(c);
    const face = h('div', { class: 'cutpic', data: { cut: c.id } }, c.ref ? h('img', { class: 'face big', src: c.ref, alt: c.name, title: '눌러서 크게 보기', onclick: () => openZoom(c.name || '대표 그림', c.imgs.includes(c.ref) ? c.imgs : [c.ref], Math.max(0, c.imgs.indexOf(c.ref))) }) : h('div', { class: 'face' }, '대표 그림 없음'));
    const lookBox = area(c.look, v => { c.look = v; castChanged(); }, 2, '어깨까지 오는 검은 단발, 갈색 눈, 마른 체형, 고등학생'), wearBox = area(c.outfit, v => { c.outfit = v; castChanged(); }, 2, '흰 반팔 교복 셔츠, 검은 리본, 회색 체크 치마')
    const l = loraOf(c), set = k => v => { c[k] = v; castChanged(); };
    return h('div', { class: 'who' },
      h('div', {}, face,
        h('div', { class: 'shots' }, c.imgs.map(src => h('div', { class: 'shot' + (src === c.ref ? ' on' : '') }, h('img', { src, alt: '', title: '대표 그림으로 (네 방향도 함께 바뀝니다)', onclick: () => { c.ref = src; castChanged(); render(); } }), h('button', { textContent: '×', title: '목록에서 빼기', onclick: () => { keepViews(c); delete c.sets[src]; c.imgs = c.imgs.filter(x => x !== src); if (c.ref === src) c.ref = c.imgs[0] || ''; castChanged(); render(); } })))),
        views ? h('div', { class: 'views' }, VIEWS.map((k, i) => h('button', { title: `${k} 크게 보기`, onclick: () => openZoom(`${c.name || '인물'} 네 방향`, VIEWS.map(x => views[x]), i) }, h('img', { src: views[k], alt: `${c.name} ${k}` }), k))) : c.ref ? h('p', { class: 'lead', style: 'margin:6px 0 0;font-size:12.5px' }, '이 그림에는 저장된 네 방향이 없습니다.') : null,
        views && views.key !== lookKey(c) ? h('p', { class: 'lead', style: 'margin:6px 0 0;font-size:12.5px' }, '그린 뒤에 외모나 옷이 바뀌었습니다. 다시 그리면 맞춰집니다.') : null,
        h('div', { class: 'line', style: 'margin-top:8px' }, btn(c.imgs.length ? '네 방향 다시 그리기' : '대표 그림 그리기', () => drawFace(c), 's pri'), btn('그림 넣기', async () => { const src = await pickImage(); if (src) { c.imgs.push(src); c.ref = src; castChanged(); render(); } }, 's'))),
      h('div', {},
        h('div', { class: 'two' }, field('이름', input(c.name, set('name'), '하나')), field('성별', select(Object.keys(SEX), c.sex, v => { c.sex = v; castChanged(); render(); }))),
        S.folders.length ? field('폴더', select([['', '폴더 없음'], ...S.folders.map(f => [f.id, f.name])], folderOf(c), v => { c.folder = v; castChanged(); })) : null,
        field('외모', lookBox), pickBox(c, 'look', lookBox),
        field('옷', wearBox), pickBox(c, 'outfit', wearBox),
        field('성격과 말투 (콘티의 표정과 대사에 반영)', area(c.about, v => { c.about = v; castChanged(); }, 2, '겁이 많지만 티를 안 낸다. 말끝을 흐린다. 형을 찾고 있다')),
        field('학습한 캐릭터', select([['auto', l && c.lora === 'auto' ? `자동: ${l.name}` : '자동 (이름이 같은 것)'], ['', '사용 안 함'], ...loraList('캐릭터').map(x => [x.id, x.name])], c.lora, v => { c.lora = v; castChanged(); render(); })),
        h('details', { class: 'more' }, h('summary', {}, '영어 설명과 색'),
          field('외모 (영어)', area(c.tags, v => { c.tags = v; c.tagsOf = lookKey(c); castChanged(); }, 2, '비워 두면 그릴 때 자동으로 만듭니다')),
          field('옷 (영어)', area(c.outfitTags, v => { c.outfitTags = v; c.tagsOf = lookKey(c); castChanged(); }, 2)),
          h('div', { class: 'colors' }, [['hair', '머리'], ['skin', '피부'], ['top', '윗옷'], ['bottom', '아래옷']].map(([k, t]) => h('label', {}, h('input', { type: 'color', value: c[k], oninput: e => { c[k] = e.target.value; castChanged(); } }), t))),
          l && field(`학습 세기 ${c.power}`, range(.3, 1.3, .05, c.power, v => { c.power = v; castChanged(); }, render))),
        h('div', { class: 'line' }, S.engines.train && btn(`학습용 그림 ${POSES.length}장 만들기`, () => makeTraining(c), 's'), h('span', { class: 'grow' }), !draft && sure('인물 삭제', () => { S.edit = null; S.cast = S.cast.filter(x => x !== c); for (const p of allPanels()) p.chars = p.chars.filter(x => x !== c.id); castChanged(); changed(); render(); }))));
  }));
  return h('div', { class: 'wrap' }, h('div', { class: 'line castbar' }, btn('← 목록', () => { S.edit = null; render(); }), h('h2', { style: 'font-size:18px;margin:0' }, draft ? '새 인물' : c.name || '이름 없음'), h('span', { class: 'grow' }),
      draft ? sure('추가 취소', () => { S.draft = null; closeCast(); }, '') : btn('취소', cancel), btn('확인', done, 'pri')),
    h('p', { class: 'lead' }, draft ? '다 적었으면 "확인"을 누르세요. 그때 등장인물 목록에 들어갑니다.' : '글만으로는 얼굴이 조금씩 달라지니, 주인공은 학습용 그림을 만들어 학습시키는 것이 가장 확실합니다.'), box);
}
function pickImage() {
  return new Promise((ok, no) => {
    const el = $('#pick'); el.value = ''; el.oncancel = () => ok(null);
    el.onchange = async () => { try { const f = el.files[0]; if (!f) return ok(null); const bmp = await createImageBitmap(f), k = Math.min(1, 2048 / Math.max(bmp.width, bmp.height)), c = canvasOf(bmp.width * k, bmp.height * k); c.getContext('2d').drawImage(bmp, 0, 0, c.width, c.height); ok(await storeImage(c.toDataURL('image/png'))); } catch { no(new Error('그림 파일을 읽지 못했습니다.')); } };
    el.click();
  });
}

// ---------- 화면: 콘티 ----------
function planView() {
  const w = S.work, models = textModels();
  const top = h('div', {}, area(w.story, v => { w.story = v; changed(); }, 5, '이야기를 적으세요. 예: 비 오는 날 하굣길, 하나는 우산이 없는 전학생에게 우산을 씌워 준다. 그런데 전학생이 하나의 이름을 이미 알고 있다.'),
    h('div', { class: 'line', style: 'margin-top:10px' }, h('span', {}, '편'), select([[0, '편 없음'], ...[1, 2, 3, 4, 5, 6, 7, 8, 9, 10].map(n => [n, `제${n}편`])], w.편 || 0, v => { w.편 = +v; changed(); render(); }, 'in fit'), h('span', {}, '쪽수'), pageCountControl(w.pageCount, v => { w.pageCount = v; changed(); }),
      models.length ? select(models, writer(), v => { localStorage.comicModel = v; }, 'in fit') : h('span', { class: 'none' }, '글 모델 없음'),
      btn('콘티 만들기', () => makePlan(false), 'pri'), btn('이어서 추가', () => makePlan(true)), talkBtn(), h('span', { class: 'grow' }),
      btn('빈 컷 모두 그리기', () => { S.tab = 'page'; render(); return drawPanels(allPanels().filter(p => !p.imgs.length)); }, 'pri')));
  top.firstChild.id = 'story';
  return h('div', { class: 'wrap' }, top, w.pages.map((page, pi) => h('section', { class: 'pg' },
    h('div', { class: 'line' }, h('h2', {}, `${pi + 1}쪽`), h('span', { class: 'none' }, `컷 ${page.panels.length}개`), h('span', { class: 'grow' }), btn('원고 보기', () => { S.page = pi; S.tab = 'page'; render(); }, 's'), sure('쪽 삭제', () => { dropPage(page); changed(); render(); })),
    h('div', { class: 'cuts' }, page.panels.map((p, i) => cutRow(page, p, i))),
    h('div', { class: 'line', style: 'margin-top:8px' }, btn('컷 추가', () => { page.panels.push(newPanel()); relayout(page); changed(); render(); }, 's')))),
    h('div', { class: 'line', style: 'margin-top:20px' }, btn('쪽 추가', () => { w.pages.push(newPage()); changed(); render(); }), btn('흰 쪽에 직접 그리기', () => { addBlank(); S.tab = 'ink'; render(); })));
}
function cutRow(page, p, i) {
  const src = p.imgs[p.cur], move = d => () => { const a = page.panels; [a[i], a[i + d]] = [a[i + d], a[i]]; arrange(page); changed(); render(); };
  return h('div', { class: 'cut' }, h('div', { class: 'no' }, String(i + 1)),
    h('div', { class: 'cutpic', data: { cut: p.id } }, src ? h('img', { class: 'thumb big', src, alt: '', title: '눌러서 크게 보기', onclick: () => openZoom(`${i + 1}번 컷`, p.imgs, p.cur) }) : h('div', { class: 'thumb' }, '아직 안 그림')),
    h('div', {}, sceneFields(p),
      h('div', { class: 'line', style: 'margin-top:8px' }, btn('↑', move(-1), 's', { disabled: !i, title: '앞으로' }), btn('↓', move(1), 's', { disabled: i === page.panels.length - 1, title: '뒤로' }), btn(src ? '다시 그리기' : '그리기', () => drawPanels([p]), 's'), select(Object.keys(SHAPES).map(k => [k, '모양: ' + k]), p.shape || '사각형', v => { p.shape = v; changed(); }, 'in fit small'), sure('컷 삭제', () => { removePanel(p); changed(); render(); }))),
    h('div', {}, p.bubbles.map(b => sayRow(p, b)), btn('대사 추가', () => { newBubble(p); arrange(page); changed(); render(); }, 's')));
}
function sceneFields(p) {
  return [area(p.scene, v => { p.scene = v; changed(); }, 3, '무엇이 보이나요? 장소, 행동, 표정'),
    h('div', { class: 'tags' }, S.cast.map(c => h('button', { class: p.chars.includes(c.id) ? 'on' : '', textContent: (p.chars.length > 1 && p.chars.includes(c.id) ? p.chars.indexOf(c.id) + 1 + ' ' : '') + (c.name || '이름 없음'), title: '컷에 나오는 인물. 고른 순서대로 왼쪽부터 놓입니다.', onclick: () => { p.chars = p.chars.includes(c.id) ? p.chars.filter(x => x !== c.id) : [...p.chars, c.id]; changed(); render(); } }))),
    h('div', { style: 'margin-top:8px' }, select(Object.keys(SHOTS).map(k => [k, '구도: ' + k]), p.shot, v => { p.shot = v; changed(); })),
    h('div', { class: 'two', style: 'margin-top:6px' }, input(p.place, v => { p.place = v; changed(); }, pageOf(p)?.place ? '배경: ' + pageOf(p).place : '배경'), moodSelect(p.mood || '', v => { p.mood = v; changed(); }, pageOf(p)?.mood ? `분위기: ${pageOf(p).mood}` : '분위기'))];
}
function sayRow(p, b) {
  return h('div', { class: 'say' }, select(KINDS, b.kind, v => { setKind(b, v); arrange(pageOf(p)); changed(); render(); }),
    select([['', '누구'], ...S.cast.map(c => [c.id, c.name || '이름 없음'])], b.who, v => { b.who = v; changed(); }),
    h('input', { class: 'in', type: 'text', value: b.text, placeholder: '대사', oninput: e => { b.text = e.target.value; changed(); if (S.tab === 'page') repaint(); }, onchange: () => arrange(pageOf(p)) }),
    h('button', { class: 'x', textContent: '↑', title: '먼저 말하기', disabled: p.bubbles[0] === b, onclick: () => moveSay(p, b, -1) }), h('button', { class: 'x', textContent: '↓', title: '나중에 말하기', disabled: p.bubbles.at(-1) === b, onclick: () => moveSay(p, b, 1) }),
    h('button', { class: 'x', textContent: '×', title: '대사 삭제', onclick: () => { p.bubbles = p.bubbles.filter(x => x !== b); changed(); render(); } }));
}
// 대사 순서를 바꾸면 원고의 높낮이도 맞바꿔, 위에서 아래로 읽는 순서와 같게 합니다.
function moveSay(p, b, d) {
  const a = p.bubbles, i = a.indexOf(b), o = a[i + d]; if (!o) return;
  [a[i], a[i + d]] = [o, b];
  if (b.kind !== '효과음' && o.kind !== '효과음') { const first = d < 0 ? b : o, next = d < 0 ? o : b; if (first.y > next.y) [first.y, next.y] = [next.y, first.y]; }
  arrange(pageOf(p)); changed(); render();
}
function setKind(b, kind) {
  b.kind = kind; delete b.w; delete b.h; delete b.size; delete b.font;
  if (kind === '효과음') b.rot = -8; else delete b.rot;
  if (['말', '외침', '생각'].includes(kind)) b.tail ??= { x: b.x > .5 ? -46 : 46, y: 82 }; else delete b.tail;
}

// ---------- 진행 표시, 새 창, 트레이 ----------
// 그리는 컷에는 동그라미와 %를, 차례를 기다리는 컷에는 '대기'를 보여 줍니다.
const jobState = id => S.job?.at === id ? 'now' : S.job?.wait?.has(id) ? 'wait' : '';
const jobText = () => S.job?.part ? Math.round(S.job.part * 100) + '%' : '준비';
function markJob() {
  for (const el of document.querySelectorAll('[data-cut]')) {
    const st = jobState(el.dataset.cut); let r = el.querySelector('.ring');
    if (!st) { r?.remove(); continue; }
    if (!r) { r = h('div', { class: 'ring' }, h('div', {}, h('span'))); el.append(r); }
    r.classList.toggle('idle', st === 'wait' || !S.job.part); r.classList.toggle('wait', st === 'wait');
    r.style.setProperty('--p', st === 'now' ? (S.job.part || 0) * 100 : 0); r.querySelector('span').textContent = st === 'wait' ? '대기' : jobText();
  }
  if (S.tab === 'page') repaint();
}
function openZoom(title, list, at) { window.open('/zoom.html#' + encodeURIComponent(JSON.stringify({ title, list, at, mono: isMono() })), 'qwen-zoom', 'popup,width=1000,height=900')?.focus(); }
let trayOn = false, tipAt = 0;
function trayTip(text) { if (!trayOn || Date.now() - tipAt < 2000) return; tipAt = Date.now(); api('POST', 'tray/tip', { text }).catch(() => {}); }
function trayDone(job, ms) { if (!trayOn) return; tipAt = 0; api('POST', 'tray/tip', { text: '' }).catch(() => {}); if (!job.quiet && ms > 8000 && (document.hidden || !document.hasFocus())) api('POST', 'tray/notify', { text: job.bad ? `${job.name}: ${job.bad}` : `${job.name} 끝났습니다` }).catch(() => {}); }
$('#tray').onclick = guard(async () => {
  await flush();
  // 어느 창인지 알 수 있게 제목에 잠깐 표시를 붙입니다.
  const old = document.title, mark = `${old} ${uid()}`; document.title = mark;
  try { await sleep(400); await api('POST', 'tray/hide', { title: mark }); } finally { document.title = old; }
});

// ---------- 화면 전체 ----------
function render(soft) {
  if (!S.work) return;
  document.body.classList.toggle('mono', isMono()); requestAnimationFrame(markJob);
  $('#name').value = S.work.title; document.title = `${S.work.title} - 만화 만들기`;
  document.querySelectorAll('[data-tab]').forEach(b => { b.classList.toggle('on', b.dataset.tab === S.tab); b.setAttribute('aria-selected', b.dataset.tab === S.tab); });
  // 그림이 도착했을 때 글을 쓰는 중이면 입력칸을 새로 만들지 않습니다.
  const typing = document.activeElement?.closest?.('#body') && isText(document.activeElement);
  if (S.tab === 'page') return pageView(soft && typing);
  if (S.tab === 'ink') { if (!(soft && typing)) inkView(); return; }
  if (soft && typing) {
    // 인물을 고치는 중이면 글 칸은 그대로 두고 그림 쪽만 바꿉니다.
    const pics = S.tab === 'cast' && S.edit && $('#cast .who > div'), fresh = pics && castView().querySelector('#cast .who > div'); if (fresh) pics.replaceWith(fresh);
    return;
  }
  const top = $('#body').scrollTop, same = render.tab === S.tab;
  $('#body').replaceChildren(S.tab === 'cast' ? castView() : planView());
  $('#body').scrollTop = same ? top : 0; render.tab = S.tab;
}
document.querySelectorAll('[data-tab]').forEach(b => b.onclick = () => { if (S.tab === 'cast' && b.dataset.tab === 'cast') S.edit = null; S.tab = b.dataset.tab; localStorage.comicTab = S.tab; render(); });
$('#error button').onclick = () => fail();
$('#name').oninput = e => { S.work.title = e.target.value || '제목 없음'; changed(); };
$('#works').onclick = guard(async e => {
  e.stopPropagation(); await flush(); S.list = (await api('GET', 'comic')).list;
  const stop = () => { if (S.job) throw new Error('작업이 끝나거나 중지한 뒤 다른 작품을 열어 주세요.'); };
  menu($('#works'), [{ t: '새 작품', run: guard(() => { stop(); return openWork(); }) }, '-', ...S.list.map(w => ({ t: (w.편 ? `제${w.편}편 ` : '') + w.title, d: `${w.pages}쪽 · ${new Date(w.updated).toLocaleDateString('ko')}`, on: w.id === S.work.id, run: guard(() => { stop(); return openWork(w.id); }) })), '-',
    { t: '이 작품 삭제', bad: true, sub: [{ h: '그림까지 지워지고 되돌릴 수 없습니다' }, { t: `"${S.work.title}" 삭제`, bad: true, run: guard(async () => { stop(); clearTimeout(saveTimer); dirty = false; const id = S.work.id; await api('DELETE', 'comic/work/' + id); S.work = null; await openWork(S.list.find(w => w.id !== id)?.id); }) }] }]);
});
$('#fresh').onclick = guard(async () => {
  if (S.job) throw new Error('작업이 끝나거나 중지한 뒤 새 작품을 만들어 주세요.');
  await flush(); await openWork(); S.tab = localStorage.comicTab = 'plan'; render(); toast('새 작품을 만들었습니다. 앞 작품은 "작품"에 있습니다');
});
$('#setup').onclick = () => {
  const w = S.work, d = $('#dlg'), ref = refLora(); d.className = '';
  const redo = () => { w.pages.forEach(arrange); changed(); };
  d.replaceChildren(...[h('h2', {}, '작품 설정'),
    field('편', select([[0, '편 없음'], ...[1, 2, 3, 4, 5, 6, 7, 8, 9, 10].map(n => [n, `제${n}편`])], w.편 || 0, v => { w.편 = +v; changed(); render(); })),
    field('그림', select((S.engine?.styles || [{ name: '컬러' }]).filter(s => s.name !== '만화 컷').map(s => s.name), w.style, v => { w.style = v; changed(); render(); })),
    field('학습한 그림체', select([['', '사용 안 함'], ...loraList('그림체').map(x => [x.id, x.name])], w.styleLora, v => { w.styleLora = v; delete w.stylePower; changed(); $('#setup').onclick(); })),
    w.styleLora ? field('그림체 세기 (약함 ~ 강함)', range(.3, 1.5, .05, w.stylePower ?? loraList('그림체').find(x => x.id === w.styleLora)?.strength ?? 1, v => { w.stylePower = v; changed(); })) : null,
    check('컷을 그린 뒤 얼굴을 자동으로 다듬기 (더 오래 걸림)', w.refine, v => { w.refine = v; changed(); }),
    check('장면과 구도에 맞춰 3D 인물과 배경을 먼저 놓고 그리기', w.stage !== false, v => { w.stage = v; changed(); }),
    field('그림 크기', select([[.6, '빠르게 (약 60만 화소)'], [1, '보통 (약 100만 화소)'], [1.5, '선명하게 (약 150만 화소, 느림)']], w.size, v => { w.size = +v; changed(); })),
    field('흑백 처리', select([['없음', '그대로'], ['회색', '회색으로'], ['스크린톤', '스크린톤 점으로']], w.tone, v => { w.tone = v; changed(); render(); })),
    field('판형', select(Object.entries(RATIOS).map(([t, v]) => [v, t]), w.ratio, v => { w.ratio = +v; redo(); render(); })),
    check('오른쪽에서 왼쪽으로 읽기 (일본식)', w.rtl, v => { w.rtl = v; redo(); render(); }),
    ref ? check(`대표 그림을 보고 그리기 (${ref.name})`, w.useRef !== false, v => { w.useRef = v; changed(); }) : null,
    h('div', { class: 'acts' }, btn('닫기', () => d.close(), 'pri'))].filter(Boolean));
  if (!d.open) d.showModal();
};
function download(blob, name) { const a = h('a', { href: URL.createObjectURL(blob), download: name.replace(/[<>:"/\\|?*]/g, '_') }); a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 60000); }
async function exportAs(kind) {
  const w = S.work, name = w.title.trim() || '만화', files = [];
  const done = await work('내보내기', async ({ note, signal }) => {
    if (kind === 'strip') {
      const H = PW * w.ratio, scale = Math.min(1.2, 32000 / (H * w.pages.length)), all = canvasOf(PW * scale, H * scale * w.pages.length), g = all.getContext('2d');
      for (const [i, p] of w.pages.entries()) { note(`${i + 1}/${w.pages.length}쪽`); g.drawImage(await pageCanvas(p, w, scale), 0, Math.round(i * H * scale)); }
      download(await blobOf(all, 'image/png'), name + '.png'); return true;
    }
    const list = kind === 'one' ? [w.pages[S.page]] : w.pages;
    for (const [i, p] of list.entries()) {
      signal.throwIfAborted(); note(`${i + 1}/${list.length}쪽`, (i + 1) / list.length); await sleep(0);
      const c = await pageCanvas(p, w, 2.2);
      files.push({ name: `${String(i + 1).padStart(3, '0')}.png`, blob: await blobOf(c, kind === 'pdf' ? 'image/jpeg' : 'image/png', .93), w: c.width, h: c.height });
    }
    if (kind === 'pdf') download(await makePdf(files), name + '.pdf');
    else if (files.length === 1) download(files[0].blob, `${name}${kind === 'one' ? ` ${S.page + 1}쪽` : ''}.png`);
    else download(await makeZip(files), name + '.zip');
    return true;
  });
  if (done) toast('다운로드 폴더에 저장했습니다');
}
$('#export').onclick = e => { e.stopPropagation(); menu($('#export'), [{ t: 'PDF', d: '모든 쪽', run: guard(() => exportAs('pdf')) }, { t: 'PNG', d: '모든 쪽 (여러 장이면 ZIP)', run: guard(() => exportAs('png')) }, { t: '지금 쪽만 PNG', run: guard(() => exportAs('one')) }, { t: '세로로 이어 붙인 PNG', d: '웹툰처럼 한 장으로', run: guard(() => exportAs('strip')) }]); };
document.addEventListener('click', e => { if (!menuBox.contains(e.target)) closeMenu(); });
onContextMenu((el, e) => {
  if (isText(el)) return textMenu(el, fail);
  if (el.id !== 'paper' || S.tab !== 'page') return null;
  // 원고의 컷을 우클릭하면 그 자리를 크게 열어 바로 묻거나 고칩니다.
  const at = spot(e), pg = page(), { cells } = cellsOf(pg, S.work), i = cells.findIndex((c, k) => inPoly(at, shapeOf(c, pg.panels[k]))), p = pg.panels[i], im = p && picture(p.imgs[p.cur]);
  if (!im) return null;
  const q = placeOf(cells[i], im, p.fit); S.sel = p.id; S.bub = null; inspector(); repaint();
  return [{ t: '여기를 묻거나 고치기', k: 'F', off: !!S.job, run: guard(() => viewer(p, { x: (at.x - q.x) / q.w, y: (at.y - q.y) / q.h })) }, { t: '크게 보며 고치기', k: 'V', off: !!S.job, run: guard(() => viewer(p)) }, { t: '새 창에서 크게 보기', k: 'N', run: () => openZoom(`${i + 1}번 컷`, p.imgs, p.cur) }, { t: '얼굴 다듬기', k: 'G', off: !!S.job || !p.chars.length, run: guard(() => refineFaces([p.id])) }, { t: 'Krita에서 고치기', k: 'K', run: guard(() => kritaEdit(p)) }, '-', { t: '다시 그리기', k: 'R', run: guard(() => drawPanels([p])) }];
});
addEventListener('beforeunload', e => { if (dirty || castDirty || S.job) { guard(flush)(); e.preventDefault(); } });
document.addEventListener('visibilitychange', () => { if (document.hidden) guard(flush)(); });

(async () => {
  for (;;) {
    try { const r = (await fetch('/api/live', { headers: { 'X-Token': TOKEN } })).body.getReader(); while (!(await r.read()).done); } catch { /* 다시 연결 */ }
    await sleep(2000);
  }
})();
async function refreshEngines() {
  S.engines = await api('GET', 'engines');
  S.engine = S.engines.images?.find(i => i.trainable && i.styles) || S.engines.images?.[0] || null;
}
// 학습 창에서 돌아오면 새로 학습한 캐릭터가 바로 보이게 합니다.
// 다른 만화 창에서 바꾼 인물과 폴더도 함께 받아 옵니다.
addEventListener('focus', guard(async () => { if (S.job || !S.work) return; await sync('characters'); await sync('folders'); const old = JSON.stringify(S.engine?.loras); await refreshEngines(); if (old !== JSON.stringify(S.engine?.loras)) render(true); }));
addEventListener('load', guard(async () => {
  const data = await api('GET', 'comic'); S.list = data.list; S.cast = data.characters; S.folders = data.folders || []; noted('characters', S.cast); noted('folders', S.folders); S.folder = localStorage.comicFolder || '';
  try { S.draft = JSON.parse(localStorage.comicDraft || 'null'); } catch { S.draft = null; }
  await refreshEngines();
  trayOn = (await api('GET', 'tray')).on; $('#tray').hidden = !trayOn;
  try { S.models = (await (await fetch(OLLAMA + '/api/tags')).json()).models.map(m => m.name); } catch { S.models = []; }
  S.tab = ['cast', 'page'].includes(localStorage.comicTab) ? localStorage.comicTab : 'plan'; // 빈 종이부터 보이지 않게 직접 그리기로는 시작하지 않습니다.
  await openWork((S.list.find(w => w.id === localStorage.comic) || S.list[0])?.id);
  await storyFromUrl();
}));
