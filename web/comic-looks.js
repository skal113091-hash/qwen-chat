'use strict';
// 외모와 옷 선택지입니다. 고른 말은 외모·옷 칸에 글로 들어가므로 자유롭게 섞어 쓸 수 있습니다.
// 오른쪽 영어는 그림 모델에 그대로 넘겨, 글 모델이 잘못 옮기는 일을 막습니다.
const COLORS = {
  검은색: ['black', '#1c1c1c'], 진회색: ['dark grey', '#4a4d52'], 회색: ['grey', '#8a8d92'], 연회색: ['light grey', '#c4c7cb'], 은색: ['silver', '#d3d8de'], 흰색: ['white', '#ffffff'], 아이보리색: ['ivory', '#f3ecd8'],
  베이지색: ['beige', '#dccbaa'], 카키색: ['khaki', '#a89b72'], 밝은갈색: ['light brown', '#b0804f'], 갈색: ['brown', '#7a5230'], 진갈색: ['dark brown', '#46301f'],
  분홍색: ['pink', '#eda6b8'], 진분홍색: ['magenta', '#cf3a82'], 산호색: ['coral', '#ee7d68'], 살구색: ['peach', '#f3bf9d'], 빨간색: ['red', '#c22f28'], 와인색: ['burgundy', '#6e1f33'],
  주황색: ['orange', '#e07f2c'], 겨자색: ['mustard yellow', '#c39a2e'], 노란색: ['yellow', '#ecd04a'], 금색: ['gold', '#cfa84a'],
  연두색: ['light green', '#a5cf7a'], 민트색: ['mint green', '#a5dcc6'], 초록색: ['green', '#3f8f4b'], 진초록색: ['dark green', '#1f4a30'], 올리브색: ['olive green', '#666b34'], 청록색: ['teal', '#23808a'],
  하늘색: ['light blue', '#a8cdea'], 파란색: ['blue', '#2f64b8'], 남색: ['navy blue', '#26345c'], 연보라색: ['lavender', '#c4b2e0'], 보라색: ['purple', '#7650a6'],
};
const SAME = { 검정색: '검은색', 검정: '검은색', 하얀색: '흰색', 흰: '흰색', 곤색: '남색', 핑크색: '분홍색', 자주색: '와인색' };
// 그림 모델은 색 이름만 알아듣습니다. 고른 RGB와 눈으로 보기에 가장 가까운 이름을 찾습니다.
function labOf(hexv) {
  const [r, g, b] = [1, 3, 5].map(i => { const v = parseInt(hexv.slice(i, i + 2), 16) / 255; return v > .04045 ? ((v + .055) / 1.055) ** 2.4 : v / 12.92; }), f = t => t > .008856 ? Math.cbrt(t) : 7.787 * t + 16 / 116;
  const x = f((.4124 * r + .3576 * g + .1805 * b) / .9505), y = f(.2126 * r + .7152 * g + .0722 * b), z = f((.0193 * r + .1192 * g + .9505 * b) / 1.089);
  return [116 * y - 16, 500 * (x - y), 200 * (y - z)];
}
function colorName(hexv) { const a = labOf(hexv); return Object.keys(COLORS).map(k => [k, Math.hypot(...labOf(COLORS[k][1]).map((v, i) => v - a[i]))]).sort((x, y) => x[1] - y[1])[0][0]; }
// "와인색(#6a2035)"처럼 적습니다. 준비된 색 그대로면 이름만 씁니다.
const colorText = hexv => { const n = colorName(hexv); return COLORS[n][1] === hexv ? n : `${n}(${hexv})`; };
function readColor(t) {
  const m = /^(\S+?)(?:\((#[0-9a-f]{6})\))?$/i.exec(t), n = m && (COLORS[m[1]] ? m[1] : SAME[m[1]]);
  return n ? { color: n, hex: (m[2] || COLORS[n][1]).toLowerCase() } : null;
}
// [작은 묶음, { 이름: 영어 }, 여러 개 고르기, 큰 묶음]
const LOOKS = {
  look: [
    ['나이', { 어린이: 'child', 청소년: 'teenager', '20대': 'young adult', '30대': 'adult, mature', '40-50대': 'middle-aged', 노인: 'elderly, wrinkled skin' }, 0, '몸'],
    ['체형', { '마른 체형': 'slim build', '보통 체형': 'average build', '탄탄한 체형': 'toned build', '근육질 체형': 'muscular build, broad shoulders', '통통한 체형': 'plump build', '큰 체격': 'large build' }, 0, '몸'],
    ['키', { '키가 작음': 'short stature', '보통 키': 'average height', '키가 큼': 'tall' }, 0, '몸'],
    ['피부', { '하얀 피부': 'pale skin', '보통 피부': 'fair skin', '그을린 피부': 'tanned skin', '어두운 피부': 'dark skin' }, 0, '몸'],
    ['머리 길이', { '아주 짧은 머리': 'very short hair', '짧은 머리': 'short hair', 단발: 'bob cut, short hair', '중간 길이 머리': 'medium hair', '긴 머리': 'long hair', '허리까지 오는 머리': 'very long hair', 삭발: 'shaved head, bald' }, 0, '머리'],
    ['머리 모양', { 생머리: 'straight hair', '웨이브 머리': 'wavy hair', 곱슬머리: 'curly hair', 포니테일: 'ponytail', '높은 포니테일': 'high ponytail', '옆으로 묶은 머리': 'side ponytail', 양갈래: 'twintails', '땋은 머리': 'braid', '양갈래로 땋은 머리': 'twin braids', '올림 머리': 'hair bun', '양쪽 올림 머리': 'double bun', 반묶음: 'half updo', '뒤로 넘긴 머리': 'slicked back hair', '가르마 머리': 'parted hair', 투블럭: 'undercut', 울프컷: 'wolf cut', '뻗친 머리': 'spiked hair', '헝클어진 머리': 'messy hair' }, 1, '머리'],
    ['앞머리', { '일자 앞머리': 'blunt bangs', '시스루 앞머리': 'wispy bangs', '커튼 앞머리': 'curtain bangs, parted bangs', '옆으로 넘긴 앞머리': 'swept bangs', '앞머리 없음': 'forehead, no bangs', '눈을 가린 앞머리': 'hair over eyes', '한쪽 눈을 가린 앞머리': 'hair over one eye' }, 0, '머리'],
    ['머리색', { '검은 머리': 'black hair', '갈색 머리': 'brown hair', 금발: 'blonde hair', 은발: 'silver hair', 흰머리: 'white hair', '회색 머리': 'grey hair', '붉은 머리': 'red hair', '분홍 머리': 'pink hair', '파란 머리': 'blue hair', '보라 머리': 'purple hair' }, 0, '머리'],
    ['눈매', { '큰 눈': 'large round eyes', '날카로운 눈매': 'sharp narrow eyes, tsurime', '처진 눈매': 'droopy eyes, tareme', '졸린 눈': 'half-closed eyes', '긴 속눈썹': 'long eyelashes', '짙은 눈썹': 'thick eyebrows' }, 1, '얼굴'],
    ['눈 색', { '검은 눈': 'black eyes', '갈색 눈': 'brown eyes', '파란 눈': 'blue eyes', '초록 눈': 'green eyes', '붉은 눈': 'red eyes', '금색 눈': 'golden eyes', '보라 눈': 'purple eyes' }, 0, '얼굴'],
    ['수염', { '옅은 수염': 'light stubble', 콧수염: 'mustache', 턱수염: 'goatee', '덥수룩한 수염': 'full beard' }, 0, '얼굴'],
    ['점·흉터', { 눈물점: 'mole under eye', '입가의 점': 'mole under mouth', 주근깨: 'freckles', 보조개: 'dimples', '얼굴의 흉터': 'scar on face', '눈가의 흉터': 'scar across eye', 덧니: 'fang', 문신: 'arm tattoo', 다크서클: 'bags under eyes' }, 1, '얼굴'],
    ['안경', { '뿔테 안경': 'black-framed glasses', '둥근 안경': 'round glasses', '무테 안경': 'rimless glasses', '반무테 안경': 'semi-rimless glasses', 선글라스: 'sunglasses', 안대: 'eyepatch' }, 0, '얼굴'],
  ],
  outfit: [
    ['셔츠', { 셔츠: 'collared shirt', '반팔 셔츠': 'short-sleeved collared shirt', '체크 셔츠': 'plaid shirt', '줄무늬 셔츠': 'striped shirt', '데님 셔츠': 'denim shirt', '하와이안 셔츠': 'hawaiian shirt', '교복셔츠': 'school uniform shirt', '소매를 걷은 셔츠': 'rolled-sleeve collared shirt' }, 1, '윗옷'],
    ['블라우스', { 블라우스: 'blouse', '리본 블라우스': 'bow blouse', '프릴 블라우스': 'frilled blouse', '퍼프소매 블라우스': 'puffy sleeve blouse', '오프숄더 블라우스': 'off-shoulder blouse' }, 1, '윗옷'],
    ['티셔츠', { 티셔츠: 't-shirt', '긴팔 티셔츠': 'long-sleeved t-shirt', '브이넥 티셔츠': 'v-neck t-shirt', '줄무늬 티셔츠': 'striped t-shirt', '프린트 티셔츠': 'print t-shirt', '오버핏 티셔츠': 'oversized t-shirt', '크롭 티셔츠': 'cropped t-shirt', 폴로셔츠: 'polo shirt' }, 1, '윗옷'],
    ['니트·터틀넥', { 니트: 'knit sweater', '브이넥 니트': 'v-neck sweater', '꽈배기 니트': 'cable knit sweater', '골지 니트': 'ribbed sweater', '오버핏 니트': 'oversized sweater', '반팔 니트': 'short-sleeved sweater', 터틀넥: 'turtleneck sweater', '민소매 터틀넥': 'sleeveless turtleneck', '반팔 터틀넥': 'short-sleeved turtleneck', '오프숄더 니트': 'off-shoulder sweater' }, 1, '윗옷'],
    ['민소매', { 민소매: 'sleeveless shirt', '민소매 셔츠': 'sleeveless collared shirt', 탱크톱: 'tank top', 캐미솔: 'camisole', 홀터넥: 'halter top', '크롭 톱': 'crop top' }, 1, '윗옷'],
    ['후드·맨투맨', { 후드티: 'hoodie', '지퍼 후드': 'zip-up hoodie', '오버핏 후드티': 'oversized hoodie', '민소매 후드': 'sleeveless hoodie', 맨투맨: 'sweatshirt' }, 1, '윗옷'],
    ['정장·재킷', { '정장 재킷': 'suit jacket', '더블 재킷': 'double-breasted suit jacket', 블레이저: 'blazer', '교복 재킷': 'school blazer', '가죽 재킷': 'leather jacket', '라이더 재킷': 'biker jacket', 청재킷: 'denim jacket', '항공 점퍼': 'bomber jacket', '야구 점퍼': 'letterman jacket', '트레이닝 재킷': 'track jacket', 바람막이: 'windbreaker jacket' }, 1, '겉옷'],
    ['코트·패딩', { 코트: 'long coat', 트렌치코트: 'trench coat', 더플코트: 'duffel coat', 피코트: 'pea coat', '털 코트': 'fur coat', 패딩: 'puffer jacket', '긴 패딩': 'long puffer coat', 야상: 'military parka', '의사 가운': 'lab coat' }, 1, '겉옷'],
    ['카디건·조끼', { 카디건: 'cardigan', '긴 카디건': 'long cardigan', 조끼: 'vest', '정장 조끼': 'waistcoat', '니트 조끼': 'sweater vest', '패딩 조끼': 'puffer vest', 숄: 'shawl', 망토: 'cape' }, 1, '겉옷'],
    ['바지', { '정장 바지': 'suit pants', 청바지: 'jeans', '찢어진 청바지': 'torn jeans', '스키니 바지': 'skinny pants', '통 넓은 바지': 'wide-leg pants', 면바지: 'chino pants', '카고 바지': 'cargo pants', '가죽 바지': 'leather pants', '트레이닝 바지': 'sweatpants', 레깅스: 'leggings', '멜빵 바지': 'overalls' }, 1, '아래옷'],
    ['반바지', { 반바지: 'shorts', '청 반바지': 'denim shorts', '무릎 반바지': 'knee-length shorts', '운동 반바지': 'gym shorts' }, 1, '아래옷'],
    ['치마', { '짧은 치마': 'miniskirt', '긴 치마': 'long skirt', '정장 치마': 'pencil skirt', 주름치마: 'pleated skirt', '체크 치마': 'plaid skirt', '청 치마': 'denim skirt', '가죽 치마': 'leather skirt', '퍼지는 치마': 'flared skirt', '프릴 치마': 'frilled skirt', '옆트임 치마': 'side slit skirt' }, 1, '아래옷'],
    ['원피스·드레스', { 원피스: 'dress', '민소매 원피스': 'sleeveless dress', '여름 원피스': 'sundress', '셔츠 원피스': 'shirt dress', '니트 원피스': 'sweater dress', 드레스: 'evening gown', '웨딩드레스': 'wedding dress', '메이드복': 'maid dress' }, 1, '한 벌'],
    ['교복·제복', { 세일러복: 'sailor school uniform', 체육복: 'track suit', '경찰 제복': 'police uniform', 군복: 'military uniform', '간호사복': 'nurse uniform', '요리사복': 'chef uniform', 작업복: 'work coveralls' }, 1, '한 벌'],
    ['전통·판타지', { 한복: 'hanbok', 기모노: 'kimono', 치파오: 'china dress', '무협 도포': 'hanfu, wuxia robe', 도복: 'dougi, martial arts uniform', 갑옷: 'plate armor', 로브: 'hooded robe' }, 1, '한 벌'],
    ['집·일', { 잠옷: 'pajamas', '목욕 가운': 'bathrobe', 앞치마: 'apron' }, 1, '한 벌'],
    ['신발', { 구두: 'dress shoes', 하이힐: 'high heels', '스트랩 힐': 'strappy heels', 로퍼: 'loafers', 단화: 'flat shoes', 메리제인: 'mary janes', 운동화: 'sneakers', '하이톱 운동화': 'high-top sneakers', 부츠: 'boots', '발목 부츠': 'ankle boots', '긴 부츠': 'knee boots', '전투화': 'combat boots', 샌들: 'sandals', 슬리퍼: 'slippers' }, 1, '신발·양말'],
    ['양말·스타킹', { 양말: 'socks', '긴 양말': 'kneehighs', '허벅지 양말': 'thighhighs', 스타킹: 'pantyhose', '망사 스타킹': 'fishnet pantyhose' }, 1, '신발·양말'],
    ['목', { 넥타이: 'necktie', '느슨한 넥타이': 'loose necktie', 리본: 'neck ribbon', 나비넥타이: 'bowtie', 목도리: 'scarf', 스카프: 'neckerchief', 초커: 'choker', 목걸이: 'necklace', '진주 목걸이': 'pearl necklace' }, 1, '소품'],
    ['모자', { 야구모자: 'baseball cap', 비니: 'beanie', 중절모: 'fedora', 베레모: 'beret', 버킷햇: 'bucket hat', '밀짚모자': 'straw hat', '헬멧': 'helmet' }, 1, '소품'],
    ['머리 장식', { '머리띠': 'hairband', '머리핀': 'hairclip', '머리 리본': 'hair ribbon', '머리 꽃': 'hair flower' }, 1, '소품'],
    ['장신구', { 귀걸이: 'earrings', 피어싱: 'ear piercing', 손목시계: 'wristwatch', 팔찌: 'bracelet', 반지: 'ring', 벨트: 'belt', 멜빵: 'suspenders', 장갑: 'gloves', '반장갑': 'fingerless gloves', 마스크: 'mouth mask', 헤드폰: 'headphones around neck', '사원증': 'id card lanyard' }, 1, '소품'],
    ['가방', { 가방: 'shoulder bag', 핸드백: 'handbag', 배낭: 'backpack', '서류 가방': 'briefcase', '크로스백': 'crossbody bag', '책가방': 'school bag' }, 1, '소품'],
  ],
};
// 한쪽에만 있는 것들입니다. '가방(왼쪽)'처럼 적고, 쪽을 적지 않으면 왼쪽으로 봅니다. 귀걸이와 피어싱은 양쪽도 됩니다.
const ONESIDE = {
  '가르마 머리': 'hair parted on # side', '옆으로 묶은 머리': 'side ponytail on # side', '옆으로 넘긴 앞머리': 'bangs swept to # side', '한쪽 눈을 가린 앞머리': 'hair over # eye', 눈물점: 'mole under # eye', '입가의 점': 'mole on # side of mouth', '얼굴의 흉터': 'scar on # cheek', '눈가의 흉터': 'scar across # eye', 문신: 'tattoo on # arm', 안대: 'eyepatch over # eye',
  가방: 'shoulder bag on # shoulder', 크로스백: 'crossbody bag on # hip', 책가방: 'school bag on # shoulder', 핸드백: 'handbag in # hand', '서류 가방': 'briefcase in # hand', 손목시계: 'wristwatch on # wrist', 팔찌: 'bracelet on # wrist', 머리핀: 'hairclip on # side of hair', '머리 꽃': 'hair flower on # side of hair', 귀걸이: 'earring on # ear', 피어싱: 'ear piercing on # ear',
};
const PAIRED = ['귀걸이', '피어싱'];
const segsOf = t => String(t || '').split(',').map(s => s.trim()).filter(Boolean);
const sideWord = (ko, en, side) => ONESIDE[ko] && (side || !PAIRED.includes(ko)) ? ONESIDE[ko].replace('#', side === '오른쪽' ? 'right' : 'left') : en;
// 글 한 토막이 선택지 가운데 하나면 { group, cat, ko, color, hex, en }을 돌려줍니다.
function knownPart(kind, seg) {
  const tail = /\((왼쪽|오른쪽)\)$/.exec(seg.replace(/[.\s]+$/, '')), s = seg.replace(/[.\s]+$/, '').replace(/\((왼쪽|오른쪽)\)$/, '').trim();
  for (const [cat, items, , group] of LOOKS[kind]) for (const [ko, en] of Object.entries(items).map(([ko, en]) => [ko, sideWord(ko, en, tail?.[1])])) {
    const side = ONESIDE[ko] ? tail?.[1] || (PAIRED.includes(ko) ? '' : '왼쪽') : '';
    if (s === ko) return { group, cat, ko, color: '', hex: '', side, en };
    const tint = kind === 'outfit' && s.endsWith(' ' + ko) && readColor(s.slice(0, -ko.length - 1).trim());
    if (tint) return { group, cat, ko, ...tint, side, en: `${COLORS[tint.color][0]} ${en}` };
  }
  return null;
}
function splitKnown(kind, text) {
  const parts = segsOf(text), known = parts.map(s => knownPart(kind, s)).filter(Boolean);
  return { known, rest: parts.filter(s => !knownPart(kind, s)).join(', ') };
}
// 글 모델이 자주 틀리는 것을 원래 글에 맞춰 바로잡습니다.
function fixTags(c) {
  const wear = c.outfit || '', look = c.look || '';
  if (/바지|슬랙스|팬츠|청바지|pants/i.test(wear) && !/치마|스커트|원피스|드레스|skirt|dress/i.test(wear)) c.outfitTags = c.outfitTags.replace(/\b(mini|pencil |pleated |long )?skirt\b/gi, 'suit pants');
  if (!/긴 머리|장발|롱|허리|long/i.test(look)) c.tags = c.tags.split(/,\s*/).filter(t => !/^(very )?long hair$/i.test(t)).join(', ');
}
const pickOpen = new Set();
// 접었다 펴는 칸입니다. 다시 그려도 열어 둔 칸은 그대로 열려 있습니다.
function fold(key, cls, title, ...kids) {
  return h('details', { class: cls, open: pickOpen.has(key), ontoggle: e => { e.target.open ? pickOpen.add(key) : pickOpen.delete(key); } }, h('summary', {}, title), ...kids);
}
function pickBox(c, kind, box) {
  const key = c.id + kind, wear = kind === 'outfit', body = h('div', { class: 'pick' }); let edit = '';
  const textOf = k => `${k.hex ? colorText(k.hex) + ' ' : ''}${k.ko}${ONESIDE[k.ko] && k.side ? `(${k.side})` : ''}`;
  const chosen = () => segsOf(c[kind]).map(s => knownPart(kind, s)).filter(Boolean);
  const write = list => { c[kind] = box.value = list.map(s => s.replace(/[.\s]+$/, '')).join(', '); castChanged(); };
  const drop = ko => { write(segsOf(c[kind]).filter(s => knownPart(kind, s)?.ko !== ko)); if (edit === ko) edit = ''; draw(); };
  const press = (cat, many, ko) => {
    if (chosen().some(k => k.ko === ko)) { if (!wear && !ONESIDE[ko]) return drop(ko); edit = edit === ko ? '' : ko; return draw(); }
    write([...segsOf(c[kind]).filter(s => many || knownPart(kind, s)?.cat !== cat), ko]); edit = wear || ONESIDE[ko] ? ko : ''; draw();
  };
  const dye = (ko, hexv) => write(segsOf(c[kind]).map(s => knownPart(kind, s)?.ko === ko ? textOf({ ...knownPart(kind, s), hex: hexv }) : s));
  const turn = (ko, side) => { write(segsOf(c[kind]).map(s => knownPart(kind, s)?.ko === ko ? textOf({ ...knownPart(kind, s), side }) : s)); draw(); };
  const dot = k => k?.hex ? h('i', { style: `background:${k.hex}` }) : null;
  const chips = () => h('div', { class: 'tags chosen' }, chosen().map(k => h('button', { class: 'on', title: '빼기', 'aria-label': `${k.ko} 빼기`, onclick: () => drop(k.ko) }, dot(k), `${k.color ? k.color + ' ' : ''}${k.ko}${k.side ? ` (${k.side})` : ''}`, ' ×')));
  // 인물 자신의 왼쪽·오른쪽입니다.
  const sideBox = ko => ONESIDE[ko] ? h('div', { class: 'line' }, h('span', {}, '인물의'), h('div', { class: 'tags', style: 'margin:0' }, [['왼쪽', '왼쪽'], ['오른쪽', '오른쪽'], ...(PAIRED.includes(ko) ? [['', '양쪽']] : [])].map(([v, t]) => h('button', { class: chosen().find(k => k.ko === ko)?.side === v ? 'on' : '', textContent: t, onclick: () => turn(ko, v) })))) : null;
  // 색을 끄는 동안에는 색 창이 닫히지 않게 바뀐 곳만 고칩니다.
  function dyeBox(ko) {
    const wheel = h('input', { type: 'color', 'aria-label': `${ko} 색` }), nums = ['R', 'G', 'B'].map(n => h('input', { type: 'number', min: 0, max: 255, class: 'in', 'aria-label': `${ko} ${n}` })), name = h('b'), now = () => chosen().find(k => k.ko === ko);
    const sync = () => {
      const k = now(), v = k?.hex || ''; wheel.value = v || '#ffffff'; name.textContent = v ? k.color : '색 지정 안 함';
      nums.forEach((n, i) => { if (n !== document.activeElement) n.value = v ? parseInt(v.slice(1 + i * 2, 3 + i * 2), 16) : ''; });
      el.querySelectorAll('.sw').forEach(b => b.classList.toggle('on', b.title === k?.color && COLORS[b.title][1] === v));
      body.querySelector('.chosen')?.replaceWith(chips());
      const b = body.querySelector(`[data-ko="${ko}"]`); b?.replaceChildren(...[dot(k), ko].filter(Boolean));
    };
    const to = v => { dye(ko, v); sync(); };
    wheel.oninput = () => to(wheel.value);
    nums.forEach(n => { n.oninput = () => { if (nums.every(x => x.value !== '')) to('#' + nums.map(x => Math.max(0, Math.min(255, Math.round(+x.value) || 0)).toString(16).padStart(2, '0')).join('')); }; n.onblur = () => sync(); });
    const el = h('div', { class: 'dye' }, sideBox(ko), h('div', { class: 'line' }, h('span', {}, `${ko}:`), name, h('span', { class: 'grow' }), btn('색 없음', () => to(''), 's'), btn('옷 빼기', () => drop(ko), 's bad')),
      h('div', { class: 'line' }, Object.entries(COLORS).map(([n, [, v]]) => h('button', { class: 'sw', title: n, 'aria-label': n, style: `background:${v}`, onclick: () => to(v) }))),
      h('div', { class: 'line rgb' }, wheel, nums.map((n, i) => h('label', {}, 'RGB'[i], n))));
    setTimeout(sync); return el;
  }
  function draw() {
    const on = chosen(), top = body.scrollTop, groups = [...new Set(LOOKS[kind].map(x => x[3]))], names = list => list.length ? h('em', {}, list.map(k => k.ko).join(', ')) : null;
    body.replaceChildren(chips(), ...groups.map(g => fold(`${key}/${g}`, 'pg1', [g, names(on.filter(k => k.group === g))].filter(Boolean),
      ...LOOKS[kind].filter(x => x[3] === g && (x[0] !== '수염' || c.sex !== '여자')).map(([cat, items, many]) => fold(`${key}/${g}/${cat}`, 'pg2', [cat, names(on.filter(k => k.cat === cat))].filter(Boolean),
        h('div', { class: 'tags' }, Object.keys(items).map(ko => { const k = on.find(x => x.ko === ko); return h('button', { class: k ? 'on' : '', 'aria-pressed': !!k, data: { ko }, onclick: () => press(cat, many, ko) }, dot(k), ko); })),
        edit && items[edit] && on.some(k => k.ko === edit) ? (wear ? dyeBox(edit) : h('div', { class: 'dye' }, sideBox(edit), h('div', { class: 'line' }, btn('빼기', () => drop(edit), 's bad')))) : null)))));
    body.scrollTop = top;
  }
  box.addEventListener('input', draw); draw();
  return fold(key, 'more', wear ? '옷 고르기' : '외모 고르기', body);
}
