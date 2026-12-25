'use strict';
// 그림만 따로 크게 보는 창입니다. 주소의 # 뒤에 그림 목록을 받습니다. #here로 시작하면 이 창을 연 창에서 받습니다.
const $ = s => document.querySelector(s), c = $('#c'), g = c.getContext('2d');
let data = { list: [], at: 0 }, im = null, z = 1, cx = 0, cy = 0, drag = null, fitted = true;
const dpr = () => Math.min(2, devicePixelRatio || 1), fitZ = () => im ? Math.min(c.width / im.naturalWidth, c.height / im.naturalHeight) * .97 : 1;
function show() {
  g.setTransform(1, 0, 0, 1, 0, 0); g.clearRect(0, 0, c.width, c.height); if (!im) return;
  g.setTransform(z, 0, 0, z, c.width / 2 - cx * z, c.height / 2 - cy * z); g.imageSmoothingEnabled = z < 3; g.imageSmoothingQuality = 'high'; g.filter = data.mono ? 'grayscale(1)' : 'none'; g.drawImage(im, 0, 0);
  $('#pct').textContent = Math.round(z / dpr() * 100) + '%'; $('#no').textContent = `${data.names ? data.names[data.at] + ' ' : ''}${data.at + 1}/${data.list.length}`;
  $('#prev').disabled = !data.at; $('#next').disabled = data.at >= data.list.length - 1;
}
function fit() { if (!im) return; z = fitZ(); cx = im.naturalWidth / 2; cy = im.naturalHeight / 2; fitted = true; show(); }
function zoom(k, at) { if (!im) return; const n = Math.max(fitZ() * .3, Math.min(20, z * k)); if (at) { cx = at.x - (at.x - cx) * z / n; cy = at.y - (at.y - cy) * z / n; } z = n; fitted = false; show(); }
function load() { const src = data.list[data.at]; if (!src) return; const n = new Image(); n.onload = () => { im = n; fit(); }; n.src = src; }
function go(d) { const n = data.at + d; if (n < 0 || n >= data.list.length) return; data.at = n; load(); }
function read() {
  if (location.hash.startsWith('#here')) { if (!opener?.zoomData) return; data = { ...opener.zoomData }; document.title = `${data.title} - 크게 보기`; load(); return; }
  try { const d = JSON.parse(decodeURIComponent(location.hash.slice(1))); data = { list: d.list.filter(s => /^\/comic-images\/[0-9a-f]{32}\.png$/.test(s)), at: d.at | 0, mono: !!d.mono }; document.title = `${d.title || '그림'} - 크게 보기`; } catch { return; }
  load();
}
const spot = e => ({ x: (e.clientX * dpr() - c.width / 2) / z + cx, y: (e.clientY * dpr() - c.height / 2) / z + cy });
function size() { c.width = innerWidth * dpr(); c.height = innerHeight * dpr(); fitted ? fit() : show(); }
c.onwheel = e => { e.preventDefault(); zoom(Math.exp(-Math.sign(e.deltaY) * .18), spot(e)); };
c.onpointerdown = e => { if (e.button) return; c.setPointerCapture(e.pointerId); drag = e; c.style.cursor = 'grabbing'; };
c.onpointermove = e => { if (!drag) return; const k = dpr() / z; cx -= (e.clientX - drag.clientX) * k; cy -= (e.clientY - drag.clientY) * k; drag = e; fitted = false; show(); };
c.onpointerup = c.onpointercancel = () => { drag = null; c.style.cursor = 'grab'; };
c.ondblclick = e => fitted ? zoom(2.5, spot(e)) : fit();
$('#prev').onclick = () => go(-1); $('#next').onclick = () => go(1); $('#in').onclick = () => zoom(1.3); $('#out').onclick = () => zoom(1 / 1.3); $('#fit').onclick = fit;
addEventListener('keydown', e => { const k = { ArrowLeft: () => go(-1), ArrowRight: () => go(1), '+': () => zoom(1.3), '=': () => zoom(1.3), '-': () => zoom(1 / 1.3), 0: fit, Escape: () => close() }[e.key]; if (k && !e.ctrlKey) { e.preventDefault(); k(); } });
addEventListener('resize', size); addEventListener('hashchange', read); size(); read();
