'use strict';
// 컷을 Krita로 열고, Krita에서 저장할 때마다 원고에 새 그림으로 넣습니다.
const kritaOpened = new Map(); // 되돌리기로 연결 정보가 빠져도 이번에 연 컷은 계속 받습니다.
let kritaBusy = false;
async function kritaEdit(p) {
  const src = p.imgs[p.cur], again = src && p.krita?.src === src;
  const link = again ? p.krita : { id: uid(), src: src || '' };
  let data;
  if (!src) {
    const page = pageOf(p), cell = cellsOf(page, S.work).cells[page.panels.indexOf(p)], [W, H] = sizeFor(cell.w, cell.h);
    if (hasInk(p)) data = (await inkBase(p, W, H, true)).toDataURL('image/png');
    else { const c = canvasOf(W, H), g = c.getContext('2d'); g.fillStyle = '#fff'; g.fillRect(0, 0, W, H); data = c.toDataURL('image/png'); }
  }
  await api('POST', 'comic/krita/open', { id: link.id, src, data });
  const at = panelById(p.id); if (!at) return;
  kritaOpened.set(link.id, p.id);
  if (!again) { at.krita = link; changed(false); }
  toast('Krita에서 고친 뒤 Ctrl+S를 누르면 이 컷에 들어옵니다');
}
async function kritaCheck() {
  if (kritaBusy || !S.work) return;
  const ids = new Map(kritaOpened);
  for (const p of allPanels()) if (p.krita) ids.set(p.krita.id, p.id);
  for (const [id, panel] of ids) if (!panelById(panel)) ids.delete(id);
  if (!ids.size) return;
  kritaBusy = true;
  try {
    const got = (await api('POST', 'comic/krita/check', { ids: [...ids.keys()] })).saved;
    for (const { id, src } of got) {
      await loadPicture(src);
      const p = panelById(ids.get(id)); if (!p) continue;
      p.imgs.push(src); p.cur = p.imgs.length - 1; p.krita = { id, src }; changed(false);
    }
    if (got.length) { remember(); render(true); toast('Krita에서 고친 그림을 넣었습니다'); }
  } finally { kritaBusy = false; }
}
setInterval(() => kritaCheck().catch(() => {}), 2000);
addEventListener('focus', () => kritaCheck().catch(() => {}));
