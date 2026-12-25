'use strict';
const $ = s => document.querySelector(s);
const TOKEN = $('meta[name=token]').content;
const NEED = { 캐릭터: 20, 그림체: 30 };
let sets = [], job = null, kind = '캐릭터', name = '', adding = '';
const urls = new Map();
const cur = () => sets.find(s => s.kind === kind && s.name === name);
const where = file => ({ kind, name, file });

async function api(method, path, body) {
  let res;
  try {
    res = await fetch('/api/train' + path, { method, headers: { 'X-Token': TOKEN, 'Content-Type': 'application/json' }, body: body && JSON.stringify(body) });
  } catch { throw new Error('큐쳇이 꺼져 있습니다. 앱을 다시 실행해 주세요.'); }
  const data = await res.json();
  if (!res.ok) throw new Error(data.error);
  return data;
}
const fail = e => { $('#error').hidden = !e; $('#error').textContent = e?.message || e || ''; };
const guard = fn => async (...a) => { fail(); try { await fn(...a); } catch (e) { fail(e); } };

// 그림은 토큰이 있어야 받을 수 있어 직접 받아 보여 줍니다.
async function picture(img, at) {
  const key = [at.kind, at.name, at.file].join('/');
  if (!urls.has(key)) {
    const res = await fetch('/api/train/image?' + new URLSearchParams(at), { headers: { 'X-Token': TOKEN } });
    if (!res.ok) return;
    urls.set(key, URL.createObjectURL(await res.blob()));
  }
  img.src = urls.get(key);
}
const seen = new IntersectionObserver(items => items.forEach(i => { if (i.isIntersecting) { seen.unobserve(i.target); picture(i.target, i.target.at); } }), { rootMargin: '300px' });

function card(item, locked) {
  const box = document.createElement('div'), img = new Image(), text = document.createElement('textarea'), del = document.createElement('button');
  const at = where(item.file);
  box.className = 'card'; box.del = del; box.at = at;
  img.alt = item.file; img.at = at; seen.observe(img);
  text.value = item.caption; text.placeholder = '설명 (영어). 비워 두면 자동으로 답니다.';
  text.setAttribute('aria-label', item.file + ' 설명'); text.readOnly = locked;
  text.onchange = guard(async () => { await api('POST', '/caption', { ...at, text: text.value }); item.caption = text.value.trim(); bar(); });
  del.textContent = '삭제'; del.hidden = locked;
  // 실수로 지우지 않게 두 번 눌러야 지웁니다.
  del.onclick = guard(async () => {
    if (!del.sure) { del.sure = true; del.textContent = '한 번 더 누르면 삭제'; setTimeout(() => { del.sure = false; del.textContent = '삭제'; }, 3000); return; }
    await api('POST', '/remove', at);
    const key = [at.kind, at.name, at.file].join('/');
    URL.revokeObjectURL(urls.get(key)); urls.delete(key);
    await load();
  });
  box.append(img, text, del);
  return box;
}

function bar() {
  const s = cur(), on = !!job?.active, n = s?.images.length || 0;
  $('#job').hidden = !on;
  if (on) {
    const part = job.steps ? ` ${job.step}/${job.steps}` : '';
    $('#stage').textContent = `${job.name}: ${job.stage}${part}${job.left ? ` · 남은 시간 ${job.left}` : ''}`;
    if (job.steps) $('#prog').value = job.step / job.steps; else $('#prog').removeAttribute('value');
  }
  $('#go').hidden = on || !s;
  if (!s) return;
  const empty = s.images.filter(i => !i.caption).length;
  $('#count').textContent = `그림 ${n}장`;
  $('#note').textContent = !n ? '' : n < NEED[kind] ? `${kind}는 ${NEED[kind]}장 이상을 권합니다.` : s.trained ? '이미 학습했습니다. 다시 학습하면 결과가 바뀝니다.' : empty ? `설명 없는 그림 ${empty}장` : '';
  $('#caption').disabled = !empty; $('#start').disabled = !n; $('#add').disabled = !!adding;
  $('#add').textContent = adding || '그림 추가';
}

function render() {
  document.querySelectorAll('.seg button').forEach(b => { b.classList.toggle('on', b.dataset.kind === kind); b.setAttribute('aria-pressed', b.dataset.kind === kind); });
  const mine = sets.filter(s => s.kind === kind);
  if (!cur()) name = mine[0]?.name || '';
  $('#sets').replaceChildren(...mine.map(s => {
    const b = document.createElement('button'), n = document.createElement('small');
    b.textContent = s.name; n.textContent = s.trained ? '학습함' : s.images.length + '장'; b.append(n);
    b.classList.toggle('on', s.name === name);
    b.onclick = () => { name = s.name; fail(); render(); };
    return b;
  }));
  $('#name').placeholder = kind === '캐릭터' ? '새 캐릭터 이름' : '새 그림체 이름';
  const s = cur(), locked = !!job?.active && job.kind === kind && job.name === name; $('#more').hidden = !s?.trained; guard(steps)();
  $('#work').hidden = !s; $('#add').hidden = locked; $('#wipe').hidden = !!job?.active; wipeReset();
  if (s) {
    const none = document.createElement('div');
    none.className = 'void'; none.textContent = '그림을 여기에 끌어다 놓으세요';
    $('#grid').replaceChildren(...(s.images.length ? s.images.map(i => card(i, locked)) : [none]));
  }
  bar(); check();
}

async function load() { ({ sets, job } = await api('GET', '')); render(); }

async function add(files) {
  files = [...files];
  const s = cur();
  if (!files.length || adding) return;
  if (!s) throw new Error('먼저 이름을 적고 만들기를 눌러 주세요.');
  const at = { kind, name }, bad = [];
  for (const [i, f] of files.entries()) {
    adding = `추가하는 중 ${i + 1}/${files.length}`; bar();
    try {
      const data = await new Promise((ok, no) => { const r = new FileReader(); r.onload = () => ok(r.result.split(',')[1] || ''); r.onerror = () => no(new Error(f.name + ': 읽지 못했습니다.')); r.readAsDataURL(f); });
      fresh.add([at.kind, at.name, (await api('POST', '/add', { ...at, file: f.name, data })).file].join('/'));
    } catch (e) { bad.push(e.message); }
  }
  adding = '';
  await load();
  if (bad.length) throw new Error(bad.join('\n'));
}

let timer;
async function watch() {
  clearTimeout(timer);
  const step = async () => {
    try {
      const was = job?.stage; job = await api('GET', '/job');
      if (!job?.active) { await load(); finish(); return; }
      // 설명은 하나씩 채워지므로 단계가 바뀔 때만 목록을 새로 그립니다.
      if (was !== job.stage) await load(); else bar();
    } catch (e) { fail(e); }
    timer = setTimeout(step, 1000);
  };
  timer = setTimeout(step, 700);
}
function finish() {
  if (job?.error) fail('끝까지 가지 못했습니다.\n' + job.error);
  else if (job?.done) $('#note').textContent = job.mode === 'caption' ? '설명을 달았습니다. 훑어보고 고친 뒤 학습을 시작하세요.' : `${job.name} 학습이 끝났습니다. 큐쳇의 "학습한 그림"에서 고르세요.`;
}
// ---------- 학습 단계 비교 ----------
let testing = null, found = null;
const made = new Map(); // 단계 파일과 세기마다 그린 그림
async function steps() {
  const s = cur(), box = $('#steps'), at = kind + '/' + name;
  if (!s?.trained || job?.active) { box.hidden = true; return; }
  if (box.at !== at) { box.at = at; made.clear(); $('#test').value = ''; }
  const got = await api('GET', '/steps?' + new URLSearchParams({ kind, name }));
  if (kind + '/' + name !== at) return;
  found = got; box.hidden = !found.list.length;
  if (box.hidden) return;
  $('#test').value ||= kind === '캐릭터' ? '1girl, solo, upper body, facing viewer, smile, simple background' : '1girl, solo, cowboy shot, looking at viewer, classroom, window, daylight';
  if (box.power !== at) { box.power = at; $('#power').value = found.strength; }
  shots();
}
function dials() {
  $('#powertext').textContent = (+$('#power').value).toFixed(2); $('#roundstext').textContent = $('#rounds').value + '번';
  $('#sizetext').textContent = `${$('#size').value}×${$('#size').value / 3 * 4}`; $('#seedtext').textContent = $('#seed').value;
}
function shots() {
  // 그리는 동안 바꾸면 그림과 표시된 값이 어긋나므로 잠급니다.
  dials(); for (const el of document.querySelectorAll('#dials input')) el.disabled = !!testing;
  $('#compare').textContent = testing ? '중지' : '비교 그림 그리기';
  const cards = found.list.map((c, i) => {
    const box = document.createElement('div'), img = new Image(), t = document.createElement('b'), b = document.createElement('button'), src = made.get(c.file);
    box.className = 'shot' + (c.used ? ' on' : ''); t.textContent = c.step ? `${c.step}단계` : '마지막'; img.alt = t.textContent; if (src) img.src = src; else img.classList.add('empty');
    b.className = 'btn'; b.textContent = c.used ? '쓰는 중' : '이걸로 쓰기'; b.disabled = !!testing;
    b.onclick = guard(async () => { await api('POST', '/choose', { kind, name, file: c.file, strength: +$('#power').value }); await steps(); $('#note').textContent = `${t.textContent}, 세기 ${$('#powertext').textContent}로 바꿨습니다.`; });
    box.append(img, t, b); return box;
  });
  const box = document.createElement('div'), img = new Image(), t = document.createElement('b'), b = document.createElement('button'), ref = refOf();
  box.className = 'shot'; t.textContent = '원본'; b.className = 'btn'; b.textContent = '원본 고르기'; b.onclick = pickRef;
  if (ref.src) img.src = ref.src; else if (ref.file) picture(img, where(ref.file)); else img.classList.add('empty');
  box.append(img, t, b); cards.unshift(box);
  $('#shots').replaceChildren(...cards);
  for (const img of $('#shots').querySelectorAll('img:not(.empty)')) {
    img.tabIndex = 0; img.setAttribute('role', 'button'); img.title = '눌러서 크게 보기';
    img.onclick = () => enlarge(img); img.onkeydown = e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); enlarge(img); } };
  }
}
// ---------- 비교할 원본 ----------
// 고른 원본은 이름마다 이 컴퓨터에만 기억합니다. 학습에 넣은 그림은 파일 이름으로, 다른 파일은 줄인 그림으로 남깁니다.
const refs = new Map(), refKey = () => `trainRef:${kind}/${name}`;
function refOf() {
  const v = refs.get(refKey()) ?? localStorage.getItem(refKey()) ?? '', list = cur()?.images || [];
  if (v.startsWith('data:image/')) return { src: v };
  return { file: (list.find(i => 'file:' + i.file === v) || list[0])?.file };
}
function setRef(v) {
  refs.set(refKey(), v);
  // 저장할 자리가 모자라면 창을 닫을 때까지만 기억합니다.
  try { localStorage.setItem(refKey(), v); } catch { localStorage.removeItem(refKey()); }
  $('#refs').close(); shots();
}
function pickRef() {
  const list = cur()?.images || [], now = refOf();
  $('#refsbad').textContent = '';
  $('#refsnote').textContent = list.length ? '학습에 넣은 그림을 누르거나, 다른 파일을 고르세요. 다른 파일은 비교에만 쓰고 학습에는 넣지 않습니다.' : '학습에 넣은 그림이 없습니다. 다른 파일을 고르세요. 비교에만 쓰고 학습에는 넣지 않습니다.';
  $('#refgrid').replaceChildren(...list.map(i => {
    const b = document.createElement('button'), img = new Image(), on = i.file === now.file;
    b.type = 'button'; b.title = i.file; b.classList.toggle('on', on); b.setAttribute('aria-pressed', on); img.alt = i.file; img.at = where(i.file); seen.observe(img);
    b.append(img); b.onclick = () => setRef('file:' + i.file); return b;
  }));
  $('#refs').showModal();
}
$('#refclose').onclick = () => $('#refs').close();
$('#reffile').onclick = () => $('#refpick').click();
$('#refpick').onchange = async e => {
  const f = e.target.files[0], key = refKey(); e.target.value = ''; if (!f) return;
  try {
    const im = await createImageBitmap(f), k = Math.min(1, 1280 / Math.max(im.width, im.height)), c = document.createElement('canvas'), g = c.getContext('2d');
    c.width = Math.max(1, Math.round(im.width * k)); c.height = Math.max(1, Math.round(im.height * k)); g.fillStyle = '#fff'; g.fillRect(0, 0, c.width, c.height); g.imageSmoothingQuality = 'high'; g.drawImage(im, 0, 0, c.width, c.height);
    if (key === refKey()) setRef(c.toDataURL('image/jpeg', .88));
  } catch { $('#refsbad').textContent = `${f.name}: 그림으로 읽지 못했습니다.`; }
};
// 그린 그림은 저장하지 않으므로 주소 대신 이 창에 두고, 크게 보기 창이 가져갑니다.
let opened = 0;
function enlarge(img) {
  const all = [...$('#shots').querySelectorAll('img:not(.empty)')].filter(i => i.src);
  if (!all.includes(img)) return;
  window.zoomData = { title: `${name} 단계 비교`, list: all.map(i => i.src), names: all.map(i => i.alt || '원본'), at: all.indexOf(img) };
  window.open('/zoom.html#here' + ++opened, 'qwen-zoom-train', 'popup,width=1000,height=900')?.focus();
}
$('#dials').oninput = dials;
$('#compare').onclick = guard(async () => {
  if (testing) { testing.abort(); await fetch('/api/kill', { method: 'POST', headers: { 'X-Token': TOKEN, 'Content-Type': 'application/json' }, body: '{"runId":"train-test"}' }); return; }
  const engines = await (await fetch('/api/engines', { headers: { 'X-Token': TOKEN } })).json(), engine = engines.images?.find(i => i.trainable), word = found.trigger, list = found.list, strength = +$('#power').value, rounds = +$('#rounds').value, width = +$('#size').value, seed = +$('#seed').value;
  if (!engine) throw new Error('학습한 그림을 쓸 수 있는 모델이 없습니다.');
  const ctl = testing = new AbortController(), at = $('#steps').at; made.clear(); shots();
  try {
    for (const [i, c] of list.entries()) {
      const res = await fetch('/api/image', { method: 'POST', signal: ctl.signal, headers: { 'X-Token': TOKEN, 'Content-Type': 'application/json' }, body: JSON.stringify({ engine: engine.id, temp: true, runId: 'train-test', seed, width, height: width / 3 * 4, prompt: `${word}, ${$('#test').value}`, checkpoint: { word, file: c.file, strength, steps: rounds } }) });
      if (!res.ok) throw new Error((await res.json()).error);
      const reader = res.body.pipeThrough(new TextDecoderStream()).getReader(); let buf = '';
      for (;;) {
        const { value, done } = await reader.read(); buf += value || ''; const all = buf.split('\n'); buf = done ? '' : all.pop();
        for (const l of all) { if (!l.trim()) continue; const ev = JSON.parse(l); if (ev.error) throw new Error(ev.error); if (ev.stage) $('#compare').textContent = `중지 (${i + 1}/${list.length})`; if (ev.done && $('#steps').at === at) made.set(c.file, ev.done.src); }
        if (done) break;
      }
      if ($('#steps').at !== at) return;
      shots();
    }
  } catch (e) { if (e.name !== 'AbortError' && !ctl.signal.aborted) throw e; }
  finally { testing = null; shots(); }
});
const run = mode => guard(async () => {
  document.activeElement?.blur();
  for (const b of ['#start', '#caption']) $(b).disabled = true;
  try { job = await api('POST', '/start', { kind, name, mode, careful: $('#how').value === 'careful', resume: !$('#more').hidden && $('#resume').checked }); } finally { render(); }
  watch();
});

document.querySelectorAll('.seg button').forEach(b => b.onclick = () => { kind = b.dataset.kind; name = ''; fail(); render(); });
$('#new').onsubmit = guard(async e => { e.preventDefault(); const made = await api('POST', '/new', { kind, name: $('#name').value }); name = made.name; $('#name').value = ''; await load(); });
let wipeTimer;
function wipeReset() { clearTimeout(wipeTimer); $('#wipe').sure = false; $('#wipe').textContent = '전체 삭제'; }
$('#wipe').onclick = guard(async () => {
  const b = $('#wipe');
  if (!b.sure) { b.sure = true; b.textContent = '한 번 더 누르면 모두 삭제'; wipeTimer = setTimeout(wipeReset, 4000); return; }
  await api('POST', '/delete', { kind, name });
  refs.delete(refKey()); localStorage.removeItem(refKey());
  for (const [key, url] of urls) if (key.startsWith(`${kind}/${name}/`)) { URL.revokeObjectURL(url); urls.delete(key); }
  name = ''; await load();
});
$('#add').onclick = () => $('#pick').click();
$('#pick').onchange = guard(async e => { const f = [...e.target.files]; e.target.value = ''; await add(f); });
$('#caption').onclick = run('caption');
$('#start').onclick = run('train');
$('#stop').onclick = guard(() => api('POST', '/stop', {}));
document.addEventListener('click', e => { if (!menuBox.contains(e.target)) closeMenu(); });
onContextMenu(el => {
  if (isText(el)) return textMenu(el, fail);
  const c = el.closest('.card');
  if (c) return [
    { t: '설명 고치기', k: 'E', off: c.del.hidden, run: () => c.querySelector('textarea').focus() }, '-',
    { t: '삭제', k: 'Backspace', bad: true, off: c.del.hidden, run: () => { c.del.focus(); c.del.click(); } },
  ];
  return [{ t: '그림 추가', k: 'N', off: !cur() || $('#add').hidden || !!adding, run: () => $('#pick').click() }];
});
let depth = 0;
addEventListener('dragenter', e => { if (e.dataTransfer?.types.includes('Files')) { depth++; $('#drop').hidden = false; } });
addEventListener('dragleave', () => { if (--depth <= 0) { depth = 0; $('#drop').hidden = true; } });
addEventListener('dragover', e => e.preventDefault());
addEventListener('drop', guard(async e => { e.preventDefault(); depth = 0; $('#drop').hidden = true; await add(e.dataTransfer.files); }));

// 이 창만 열려 있어도 앱이 꺼지지 않게 연결을 유지합니다.
(async () => {
  for (;;) {
    try { const r = (await fetch('/api/live', { headers: { 'X-Token': TOKEN } })).body.getReader(); while (!(await r.read()).done); } catch { /* 다시 연결 */ }
    await new Promise(r => setTimeout(r, 2000));
  }
})();
addEventListener('load', guard(async () => { await load(); if (job?.active) watch(); }));
