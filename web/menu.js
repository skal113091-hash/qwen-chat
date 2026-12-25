'use strict';
// 메뉴와 우클릭 메뉴입니다. 큐쳇 창과 그림 학습 창이 함께 씁니다.
// 항목: { t 이름, d 설명, h 묶음 제목, k 바로 가기 키, on 선택됨, bad 위험, sub 하위 항목, run 실행 }, '-'는 구분선
const menuBox = document.getElementById('menu');
let menuFrom = null, menuAt = null;
function menu(at, items) {
  // at은 버튼이거나 마우스 위치 { x, y }입니다.
  const from = at.getBoundingClientRect ? at : null;
  const r = from ? at.getBoundingClientRect() : { left: at.x, top: at.y, bottom: at.y };
  const back = from || at.back || document.activeElement;
  closeMenu(); menuFrom = back; menuAt = at;
  for (const it of items) {
    if (it.h) { const h = document.createElement('div'); h.className = 'mh'; h.textContent = it.h; menuBox.append(h); continue; }
    if (it === '-') { menuBox.append(document.createElement('hr')); continue; }
    const b = document.createElement('button'), text = document.createElement('span');
    b.setAttribute('role', 'menuitem'); if (it.bad) b.className = 'bad'; b.disabled = !!it.off;
    text.textContent = it.t;
    if (it.d) { const d = document.createElement('span'); d.className = 'd'; d.textContent = it.d; text.append(d); }
    b.append(text);
    const end = it.on ? '✓' : it.sub ? '›' : it.k ? it.k : '';
    if (end) { const e = document.createElement('span'); e.className = it.on ? 'c' : 'k'; e.textContent = end; b.append(e); }
    if (it.k) { b.dataset.k = it.k; b.setAttribute('aria-keyshortcuts', it.k); }
    b.onclick = e => { e.stopPropagation(); const f = menuFrom, a = menuAt; closeMenu(); if (it.sub) menu(a.getBoundingClientRect ? a : { ...a, back: f }, it.sub); else it.run(); };
    menuBox.append(b);
  }
  // 대화상자가 열려 있으면 그 안에 넣어야 위에 보입니다.
  (document.querySelector('dialog[open]') || document.body).append(menuBox);
  menuBox.hidden = false;
  const h = menuBox.offsetHeight, w = menuBox.offsetWidth, gap = from ? 4 : 0;
  menuBox.style.left = Math.max(8, Math.min(r.left, innerWidth - w - 8)) + 'px';
  menuBox.style.top = (r.bottom + h + 8 < innerHeight ? r.bottom + gap : Math.max(8, r.top - h - gap)) + 'px';
  menuBox.querySelector('button:not(:disabled)')?.focus();
}
function closeMenu() { menuBox.hidden = true; menuBox.replaceChildren(); menuFrom = menuAt = null; document.body.append(menuBox); }
menuBox.addEventListener('keydown', e => {
  const list = [...menuBox.querySelectorAll('button:not(:disabled)')], i = list.indexOf(document.activeElement);
  if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { e.preventDefault(); list[(i + (e.key === 'ArrowDown' ? 1 : list.length - 1)) % list.length].focus(); }
  if (e.key === 'Escape' || e.key === 'Tab') { e.preventDefault(); e.stopPropagation(); const f = menuFrom; closeMenu(); f?.focus(); }
  if (e.ctrlKey || e.altKey || e.metaKey) return;
  // 한글 자판에서도 되도록 글자가 아니라 키 위치로 봅니다.
  const hit = list.find(b => b.dataset.k && (e.code === 'Key' + b.dataset.k || e.key === b.dataset.k));
  if (hit) { e.preventDefault(); e.stopPropagation(); hit.click(); }
});
addEventListener('blur', () => closeMenu());
addEventListener('resize', () => closeMenu());

// 글 입력칸과 선택한 글의 메뉴입니다. tell은 안내를 보여 주는 함수, paste는 그림 붙여넣기를 대신 처리하는 함수입니다.
function textMenu(el, tell, paste) {
  const a = el.selectionStart, z = el.selectionEnd, picked = el.value.slice(a, z), fixed = el.readOnly || el.disabled;
  const back = () => { el.focus(); el.setSelectionRange(a, z); };
  const put = text => { back(); document.execCommand(text ? 'insertText' : 'delete', false, text); };
  return [
    { t: '잘라내기', k: 'X', off: !picked || fixed, run: async () => { await navigator.clipboard.writeText(picked); put(''); } },
    { t: '복사', k: 'C', off: !picked, run: async () => { await navigator.clipboard.writeText(picked); back(); } },
    { t: '붙여넣기', k: 'V', off: fixed, run: async () => {
      try {
        if (paste && await paste()) return;
        const text = await navigator.clipboard.readText(); if (text) put(text);
      } catch { back(); tell('브라우저가 붙여넣기를 막았습니다. Ctrl+V를 눌러 주세요.'); }
    } },
    '-', { t: '모두 선택', k: 'A', off: !el.value, run: () => { el.focus(); el.select(); } },
  ];
}
const isText = el => el?.matches?.('textarea, input:not([type]), input[type=text], input[type=search], input[type=number], input[type=password]');
// 우클릭할 때 make가 돌려준 항목으로 메뉴를 엽니다. Shift를 누르면 브라우저 메뉴가 나옵니다.
function onContextMenu(make) {
  document.addEventListener('contextmenu', e => {
    if (e.shiftKey) return;
    e.preventDefault();
    if (menuBox.contains(e.target)) return;
    const items = make(e.target.nodeType === 1 ? e.target : e.target.parentElement, e);
    if (items?.length) menu({ x: e.clientX, y: e.clientY }, items); else closeMenu();
  });
}

// 이미 열린 창이면 새로 읽지 않고 앞으로만 가져옵니다. 새로 읽으면 하던 일이 끊깁니다.
function openOnce(url, name, size) {
  const w = window.open('', name, 'popup,' + size); if (!w) return;
  let blank = true; try { blank = w.location.href === 'about:blank'; } catch { /* 다른 주소로 가 있으면 다시 엽니다. */ }
  if (blank) w.location.href = url;
  w.focus();
}
