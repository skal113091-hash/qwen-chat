'use strict';
// 큐쳇 대화에서 등장인물과 이야기를 뽑아 만화에 넣습니다. 넣기 전에 보여 주고 고치게 합니다.
const STORY_ASK = { name: str, sex: { type: 'string', enum: Object.keys(SEX) }, look: str, outfit: str, about: str };

// 대화에서 지금 보이는 갈래만 차례로 읽습니다.
function talkOf(chat) {
  const path = []; for (let id = chat.leaf; id && chat.nodes[id]; id = chat.nodes[id].parent) path.unshift(chat.nodes[id]);
  const out = chat.summary ? [{ who: '요약', text: chat.summary }] : [];
  for (const n of path) {
    if (n.role === 'user') { for (const f of n.files || []) if (f.kind === 'text') out.push({ who: '사용자', name: f.name, text: f.data }); if (n.text) out.push({ who: '사용자', text: n.text }); }
    else { const text = (n.parts || []).filter(p => p.type === 'text').map(p => p.text).join('\n').trim(); if (text) out.push({ who: 'AI', text }); }
  }
  return out;
}
// 모델이 한 번에 읽을 수 있는 길이로 나눕니다. 되도록 줄이 끝나는 곳에서 자릅니다.
function pieces(text, max) {
  const out = []; let rest = text;
  while (rest.length > max) { const cut = rest.lastIndexOf('\n', max), at = cut > max * .6 ? cut : max; out.push(rest.slice(0, at)); rest = rest.slice(at); }
  return [...out, rest];
}
// 이야기를 함께 만든 모델이 정리도 하게 합니다. 지워진 모델이면 콘티에 쓰는 모델을 씁니다.
function talkModel(chat) {
  const all = textModels().map(x => x[0]); for (let id = chat.leaf; id && chat.nodes[id]; id = chat.nodes[id].parent) if (all.includes(chat.nodes[id].model)) return chat.nodes[id].model;
  return writer();
}
async function readTalk(chat, opt) {
  const model = talkModel(chat);
  let text = talkOf(chat).map(t => `[${t.who}${t.name ? ' 파일 ' + t.name : ''}]\n${t.text}`).join('\n\n');
  if (!text.trim()) throw new Error('이 대화에는 아직 내용이 없습니다.');
  const LIMIT = 11000;
  for (let round = 0; text.length > LIMIT && round < 3; round++) {
    const list = pieces(text, LIMIT), notes = [];
    for (const [i, part] of list.entries()) notes.push(await ask(model, `Below is part ${i + 1} of ${list.length} of a conversation or manuscript for a comic. Write compact notes in Korean, at most 1500 characters: every named character with appearance, clothes, personality, way of speaking and relationships; the events in order, noting any part (부) divisions and their titles; key lines of dialogue word for word; decisions the user made or rejected. Only what is in the text. Output only the notes.\n\n${part}`, { ...opt, note: t => opt.note(`긴 글을 나눠 읽는 중 ${i + 1}/${list.length} · ${t}`, (i + .5) / list.length) }));
    text = notes.map((n, i) => `[${i + 1}번째 부분 정리]\n${n}`).join('\n\n');
  }
  const d = await askJson(model, `Below is a conversation in which a user and an AI developed a comic. Extract the final result for a comic maker. Write all values in Korean.

Return only JSON: {"title","story","pages","parts":[{"title","story","pages"}],"characters":[{"name","sex","look","outfit","about"}]}

- Later decisions replace earlier ones. Leave out ideas the user rejected and choices the user never picked. When the AI only suggested something and the user went along with it, keep it. An example or question the AI offered in its last message is not decided yet: leave it out.
- "title": a short title. Use the one they chose, otherwise make a fitting one.
- "story": the story to be drawn, in order: place, events, turning point, ending, and important lines of dialogue in quotes with the speaker's name. If a finished synopsis or scenario exists, follow it closely and keep its dialogue. Up to about 1200 characters. If no story was developed yet, use "".
- "pages": suggested number of comic pages, 1 to 35.
- "parts": if the story is clearly divided into parts (부, 제1부, 챕터 등) each with its own events and turning point, one entry per part in order. Each entry: "title" (short), "story" (same rules as "story", up to about 1200 characters), "pages" (1 to 35). If there are no clear parts, use [].
- "characters": every character who appears, main character first. "sex": 여자, 남자 or 기타.
  "look": only the body, as comma-separated visible facts: age impression, hair color and style, eye color, build, scars, glasses. For one-sided features write 왼쪽 or 오른쪽 if it was decided.
  "outfit": clothes and carried objects with colors, comma-separated.
  "about": personality, way of speaking with one example line in quotes, what they want, weakness, secret, relationships; whatever was decided of these. Two to five short sentences. This guides expressions and dialogue.
- Never invent what was not decided. Use "" for unknown values.

${text}`, { ...opt, schema: obj({ title: str, story: str, pages: { type: 'integer' }, characters: arr(obj(STORY_ASK)) }) });
  const s = v => String(v ?? '').trim().replace(/^(미정|없음|알 수 없음|unknown)$/i, ''), seen = new Set();
  return { title: s(d.title), story: s(d.story), pages: Math.min(35, Math.max(1, Math.round(+d.pages) || 2)), parts: (Array.isArray(d.parts) ? d.parts : []).map(p => ({ title: s(p?.title), story: s(p?.story), pages: Math.min(35, Math.max(1, Math.round(+p?.pages) || 2)) })).filter(p => p.story), cast: (d.characters || []).map(c => ({ name: s(c?.name), sex: SEX[c?.sex] ? c.sex : '기타', look: s(c?.look), outfit: s(c?.outfit), about: s(c?.about) })).filter(c => c.name && !seen.has(c.name) && seen.add(c.name)) };
}

const untouched = w => !w.story.trim() && w.title === '새 만화' && !w.pages.some(p => p.panels.some(x => x.scene || x.imgs.length || x.bubbles.length || hasInk(x)));
async function fromTalk(id) {
  if (!/^[\w-]+$/.test(id)) throw new Error('대화를 찾을 수 없습니다.');
  const chat = await api('GET', 'chat/' + id), got = await work('대화에서 가져오기', opt => readTalk(chat, opt));
  if (got) showTalk(chat, got);
}
function showTalk(chat, got) {
  const d = $('#dlg'), w = S.work, fresh = untouched(w), long = talkOf(chat).filter(t => t.text.length >= 300 && t.who !== '요약').reverse();
  let to = fresh ? 'here' : 'new', pages = got.pages, title = got.title || chat.title || '새 만화';
  const story = area(got.story, () => {}, 9, '아직 정해진 줄거리가 없습니다. 비워 두면 등장인물만 넣습니다.');
  const people = got.cast.map(c => { const old = S.cast.find(x => x.name === c.name); return { ...c, old, how: old ? 'keep' : 'add' }; });
  const parts = (got.parts || []).map(p => ({ ...p }));
  let split = parts.length > 0;
  const partEdits = parts.map((p, i) => h('div', { class: 'tcard' },
    h('div', { class: 'line' }, input(p.title, v => { p.title = v; }, `제${i + 1}부 제목`), pageCountControl(p.pages, v => { p.pages = v; })),
    area(p.story, v => { p.story = v; }, 5, `${i + 1}부 이야기`)));
  const card = c => h('div', { class: 'tcard' },
    h('div', { class: 'line' }, input(c.name, v => { c.name = v; }, '이름'), select(Object.keys(SEX), c.sex, v => { c.sex = v; }, 'in fit'),
      select(c.old ? [['keep', '있는 인물 그대로 쓰기'], ['swap', '있는 인물을 이 내용으로 바꾸기'], ['add', '다른 인물로 추가'], ['no', '넣지 않기']] : [['add', '추가'], ['no', '넣지 않기']], c.how, v => { c.how = v; }, 'in fit')),
    field('외모', area(c.look, v => { c.look = v; }, 2, '아직 정하지 않았습니다')), field('옷', area(c.outfit, v => { c.outfit = v; }, 2, '아직 정하지 않았습니다')), field('성격과 말투', area(c.about, v => { c.about = v; }, 5)));
  // 위쪽 오류 줄은 이 창에 가려지므로 안내는 창 안에 보여 줍니다.
  const warn = h('p', { class: 'warn', role: 'alert' });
  const put = async plan => {
    const text = story.value.trim(), made = [], useParts = split && parts.length, partList = parts.filter(p => p.story.trim());
    const stop = S.job ? '다른 작업이 끝난 뒤 넣어 주세요.' : plan && to === 'cast' ? '등장인물만 넣을 때는 콘티를 만들지 않습니다. "넣을 곳"을 바꾸거나 "넣기"를 눌러 주세요.' : useParts ? !partList.length ? '넣을 부가 없습니다. 부 이야기를 채워 주세요.' : '' : plan && !text ? '콘티를 만들려면 이야기가 있어야 합니다.' : !text && !people.some(c => c.how !== 'no') ? '넣을 내용이 없습니다.' : '';
    warn.textContent = stop; if (stop) return;
    for (const c of people) {
      const info = { name: c.name.trim(), sex: c.sex, look: c.look.trim(), outfit: c.outfit.trim(), about: c.about.trim() };
      if (c.how === 'add' && info.name) {
        // 이름으로 대사와 컷을 잇기 때문에 같은 이름이 둘이면 구별되게 합니다.
        let name = info.name; for (let n = 2; S.cast.some(x => x.name === name); n++) name = `${info.name} ${n}`;
        made.push(newCharacter({ ...info, name }));
      } else if (c.how === 'swap' && S.cast.includes(c.old)) Object.assign(c.old, info, { look: info.look || c.old.look, outfit: info.outfit || c.old.outfit, about: info.about || c.old.about || '' });
      // 그대로 쓰더라도 비어 있던 성격은 채웁니다.
      else if (c.how === 'keep' && S.cast.includes(c.old) && !c.old.about) c.old.about = info.about;
    }
    S.cast.unshift(...made); S.edit = null; showFolder(''); castChanged();
    if (useParts) {
      // 부마다 새 작품을 만들고 편 번호를 자동으로 붙입니다. 인물은 모든 작품이 함께 씁니다.
      const ids = [];
      for (const [i, p] of parts.entries()) {
        if (!p.story.trim()) continue;
        await openWork();
        const now = S.work;
        now.title = p.title.trim() || (parts.length > 1 ? `${title.trim() || chat.title || '새 만화'} 제${i + 1}부` : title.trim() || chat.title || '새 만화');
        now.story = p.story.trim(); now.pageCount = p.pages; now.편 = i + 1;
        changed(); await flush(); ids.push(now.id);
      }
      d.close();
      if (!ids.length) return toast('넣을 부가 없습니다');
      await openWork(ids[0]); S.tab = localStorage.comicTab = 'plan'; render();
      if (plan) for (const id of ids) { await openWork(id); await makePlan(false); }
      return toast(`부 ${ids.length}개 작품을 만들었습니다. 편 번호가 자동으로 붙었습니다`);
    }
    if (to === 'new') await openWork();
    const now = S.work;
    if (to !== 'cast') {
      if (text) now.story = to === 'after' && now.story.trim() ? `${now.story.trim()}\n\n${text}` : text;
      if (to !== 'after') { now.title = title.trim() || now.title; now.pageCount = pages; }
      changed();
    }
    await flush(); d.close();
    S.tab = localStorage.comicTab = plan || !made.length && to !== 'cast' ? 'plan' : 'cast'; render();
    if (plan) return makePlan(false);
    toast(made.length ? `인물 ${made.length}명을 넣었습니다. 대표 그림을 그려 모습을 확인하세요` : '만화에 넣었습니다');
  };
  d.className = 'talkin';
  d.replaceChildren(h('h2', {}, '대화에서 가져온 내용'), h('p', { class: 'lead' }, '넣기 전에 고칠 수 있습니다. 비어 있는 칸은 대화에서 정하지 않은 것입니다.'),
    h('div', { class: 'two' }, field('제목', input(title, v => { title = v; })), field('넣을 곳', select([...(fresh ? [['here', '지금 작품 (비어 있음)']] : [['new', '새 작품 만들기'], ['swap', `"${w.title}"의 이야기 바꾸기`], ['after', `"${w.title}"의 이야기 뒤에 붙이기`]]), ['cast', '등장인물만 넣기']], to, v => { to = v; }))),
    h('h3', {}, `등장인물 ${people.length}명`), people.length ? h('div', { class: 'tcards' }, people.map(card)) : h('p', { class: 'none' }, '대화에서 이름이 정해진 인물을 찾지 못했습니다.'),
    h('div', { class: 'line' }, h('h3', {}, '이야기'), h('span', { class: 'grow' }), long.length ? select([['', 'AI가 정리한 이야기'], ...long.slice(0, 12).map((t, i) => [i, `원문 그대로: ${t.name || t.who + ' · ' + t.text.replace(/[#*\s]+/g, ' ').trim().slice(0, 28)}…`])], '', v => { story.value = v === '' ? got.story : long[+v].text; }, 'in fit') : null, pageCountControl(pages, v => { pages = v; })),
    story, ...(parts.length ? [h('h3', {}, `부별 분할 — 작품 ${parts.length}개`), check('부마다 새 작품으로 넣고 편 번호 자동 (제1편~)', split, v => { split = v; }), h('div', { class: 'tcards' }, partEdits)] : []),
    h('div', { class: 'acts' }, warn, btn('취소', () => d.close()), btn('넣기', () => put(false)), btn('넣고 콘티까지 만들기', () => put(true), 'pri')));
  if (!d.open) d.showModal(); d.scrollTop = 0;
}
// 대화 창에서 "만화에 적용"을 누르면 주소 뒤에 대화 번호가 붙어 옵니다.
async function storyFromUrl() {
  const m = location.hash.match(/^#story=([\w-]+)/); if (!m) return;
  history.replaceState(null, '', location.pathname);
  await fromTalk(m[1]);
}
addEventListener('hashchange', guard(() => S.work && storyFromUrl()));
const talkBtn = () => btn('대화에서 가져오기', async function () {
  const at = document.activeElement, chats = (await api('GET', 'state')).chats.filter(c => !c.archived).sort((a, b) => !!b.story - !!a.story || b.updated - a.updated).slice(0, 14);
  menu(at?.closest?.('.btn') || $('#works'), chats.length ? [{ h: '어느 대화에서 가져올까요?' }, ...chats.map(c => ({ t: c.title, d: `${c.story ? '만화 이야기 · ' : ''}${new Date(c.updated).toLocaleDateString('ko')}`, run: guard(() => fromTalk(c.id)) }))] : [{ h: '저장된 대화가 없습니다' }]);
}, '', { title: '큐쳇에서 나눈 대화의 인물과 줄거리를 넣습니다' });
