'use strict';
// 컷의 장면과 구도에 맞춰 3D 인물, 가구, 배경을 알아서 놓고 찍어, 그림 모델에게 밑그림으로 줍니다.
// 자료는 모두 CC0이고 vendor/stage.bin 하나에 들어 있습니다. 길이 단위는 미터, 카메라는 +z에서 -z를 봅니다.
let T3 = null, KIT = null, GL = null, kitWait = null;
const stageReady = () => kitWait ||= (async () => {
  T3 = await import('/vendor/three.module.js');
  const b = await (await fetch('/vendor/stage.bin')).arrayBuffer(), n = new DataView(b).getUint32(0, true), head = JSON.parse(new TextDecoder().decode(new Uint8Array(b, 4, n))), at = 4 + n;
  const f32 = ([o, c]) => new Float32Array(b.slice(at + o, at + o + c * 4)), u16 = ([o, c]) => new Uint16Array(b.slice(at + o, at + o + c * 2)), i16 = ([o, c]) => new Int16Array(b, at + o, c), u8 = ([o, c]) => new Uint8Array(b, at + o, c);
  KIT = { ...head, f32, u16, i16, u8, geo: {}, tex: {} };
  await Promise.all(Object.values(head.bodies).flatMap(d => Object.entries(d.tex)).map(async ([k, src]) => { const im = new Image(); im.src = src; await im.decode(); const t = KIT.tex[k] = new T3.Texture(im); t.flipY = false; t.colorSpace = T3.SRGBColorSpace; t.needsUpdate = true; }));
  GL = new T3.WebGLRenderer({ antialias: true, preserveDrawingBuffer: true }); GL.setPixelRatio(1); GL.shadowMap.enabled = true;
})().catch(e => { kitWait = null; throw new Error('3D 배치를 준비하지 못했습니다. ' + e.message); });

// ---------- 자세 ----------
// 팔만 다른 자세는 팔과 아래팔의 방향(인물 기준 x 왼쪽, y 위, z 앞)만 적습니다.
const ARMS = {
  '손 흔들기': { R: [[-.75, .1, .2], [-.15, 1, .2]] }, 팔짱: { L: [[.35, -1, .25], [-1, .12, .55]], R: [[-.35, -1, .25], [1, .2, .6]] }, '허리에 손': { L: [[.8, -.75, -.1], [-.75, -.5, .3]], R: [[-.8, -.75, -.1], [.75, -.5, .3]] },
  가리키기: { R: [[-.3, .05, 1], [-.1, .08, 1]] }, 만세: { L: [[.5, 1, 0], [.15, 1, 0]], R: [[-.5, 1, 0], [-.15, 1, 0]] }, 놀람: { L: [[.45, -.8, .4], [-.2, 1, .5]], R: [[-.45, -.8, .4], [.2, 1, .5]] },
  '얼굴 가리기': { L: [[.3, -.6, .75], [-.5, 1, .1]], R: [[-.3, -.6, .75], [.5, 1, .1]] }, '턱 괴기': { R: [[-.1, -.7, .75], [.3, 1, .05]] }, 전화: { R: [[-.4, -.8, .35], [.05, 1, .15]] }, '책 읽기': { L: [[.2, -1, .3], [-.35, .15, 1]], R: [[-.2, -1, .3], [.35, .15, 1]] },
  '우산 들기': { R: [[-.2, -1, .2], [.1, .9, .6]] }, '가방 메기': { L: [[.25, -1, .05], [-.35, 1, .5]] }, 안기: { L: [[.35, -.2, 1], [-.5, .1, 1]], R: [[-.35, -.2, 1], [.5, .1, 1]] },
};
const SEATED = { '앉아서 턱 괴기': '턱 괴기', '앉아서 책 읽기': '책 읽기', '앉아서 팔짱': '팔짱', '앉아서 울기': '얼굴 가리기' };
const poseNames = () => [...Object.keys(KIT.poses), ...Object.keys(ARMS), ...Object.keys(SEATED)];
const isSeated = k => /^앉/.test(k) || k in SEATED || k === '운전';
const BONE = ['hips', 'spine', 'chest', 'neck', 'head', 'leftShoulder', 'leftUpperArm', 'leftLowerArm', 'leftHand', 'rightShoulder', 'rightUpperArm', 'rightLowerArm', 'rightHand', 'leftUpperLeg', 'leftLowerLeg', 'leftFoot', 'leftToes', 'rightUpperLeg', 'rightLowerLeg', 'rightFoot', 'rightToes'];
const BONE_UP = [-1, 0, 1, 2, 3, 2, 5, 6, 7, 2, 9, 10, 11, 0, 13, 14, 15, 0, 17, 18, 19];
function poseOf(name) {
  const base = KIT.poses[name] || KIT.poses[name in SEATED ? '앉기' : '서기'], q = base.q.map(v => new T3.Quaternion(...v)), arms = ARMS[SEATED[name] || name];
  if (arms) for (const [s, i, x] of [['L', 6, 1], ['R', 10, -1]]) if (arms[s]) { const turn = d => new T3.Quaternion().setFromUnitVectors(new T3.Vector3(x, 0, 0), new T3.Vector3(...d).normalize()); q[i] = turn(arms[s][0]); q[i + 1] = turn(arms[s][1]); q[i + 2] = q[i + 1].clone(); }
  return { q, h: base.h };
}
function makePerson(c, f) {
  const d = dollOf(c || { sex: '여자', hair: '#4a3a32', skin: '#f0d0b8', top: '#e8e8e8', bottom: '#46506b', tags: '', outfitTags: '' }), key = d.sex === '남자' ? 'm' : 'f', kit = KIT.bodies[key], g = new T3.Group();
  const bones = BONE.map((n, i) => { const b = new T3.Bone(), p = kit.bones[i] || kit.bones[BONE_UP[i]], u = BONE_UP[i] < 0 ? [0, 0, 0] : kit.bones[BONE_UP[i]]; b.position.set(p[0] - u[0], p[1] - u[1], p[2] - u[2]); return b; });
  bones.forEach((b, i) => BONE_UP[i] < 0 ? g.add(b) : bones[BONE_UP[i]].add(b)); g.updateMatrixWorld(true);
  const skel = new T3.Skeleton(bones), wear = d.outfitTags || '', skirt = /skirt|dress\b(?! shoes| shirt)|gown|hanbok|kimono|robe/i.test(wear), long = /long skirt|maxi|gown|hanbok|kimono|robe/i.test(wear);
  const color = { skin: d.skin, top: d.top, bottom: d.bottom, shoes: '#2b2b2f', hair: d.hair };
  const coat = /(rain|trench|long |over)coat|\bcoat\b|\bcape\b|long cardigan|lab coat/i.test(wear);
  for (const part of kit.parts) {
    if (part.kind === 'mouth') continue;
    if (part.kind === 'bottom' && key === 'f' && !skirt) continue;
    const id = key + part.name + part.p[0]; const geo = KIT.geo[id] ||= (() => { const o = new T3.BufferGeometry(); o.setAttribute('position', new T3.BufferAttribute(KIT.f32(part.p), 3)); o.setAttribute('normal', new T3.BufferAttribute(KIT.f32(part.n), 3)); o.setAttribute('uv', new T3.BufferAttribute(KIT.f32(part.u), 2)); o.setAttribute('skinIndex', new T3.BufferAttribute(KIT.u8(part.j), 4)); o.setAttribute('skinWeight', new T3.BufferAttribute(KIT.u8(part.w), 4, true)); o.setIndex(new T3.BufferAttribute(KIT.u16(part.i), 1)); return o; })();
    const mat = part.t ? new T3.MeshBasicMaterial({ map: KIT.tex[part.t], transparent: true, alphaTest: .02, side: T3.DoubleSide, polygonOffset: true, polygonOffsetFactor: part.kind === 'white' ? 0 : part.kind === 'iris' ? -2 : -4 }) : new T3.MeshLambertMaterial({ color: color[part.kind] || '#cccccc', side: T3.DoubleSide });
    if (/_Body_/.test(part.name)) { // 소매와 바지 길이에 맞춰 팔다리 색을 나눕니다.
      const n = part.j[1] / 4, J = KIT.u8(part.j), W = KIT.u8(part.w), c = new Float32Array(n * 3), pick = i => i === 6 || i === 10 ? d.arm : i === 7 || i === 11 ? d.cuff : [14, 18].includes(i) ? d.shin || d.bottom : [0, 1, 13, 17].includes(i) ? (skirt ? d.shin : d.bottom) || d.bottom : d.skin, tint = new Map();
      for (let v = 0; v < n; v++) { let b = 0; for (let k = 1; k < 4; k++) if (W[v * 4 + k] > W[v * 4 + b]) b = k; const j = J[v * 4 + b], hex = pick(j); if (!tint.has(hex)) tint.set(hex, new T3.Color(hex)); const q = tint.get(hex); c.set([q.r, q.g, q.b], v * 3); }
      const own = geo.clone(); own.setAttribute('color', new T3.BufferAttribute(c, 3)); mat.vertexColors = true; mat.color.set('#ffffff'); geo.own = own;
    }
    const m = new T3.SkinnedMesh(mat.vertexColors ? geo.own : geo, mat); m.frustumCulled = false; m.castShadow = !part.t; m.receiveShadow = part.kind !== 'skin' && !part.t; m.renderOrder = { white: 1, iris: 2, light: 3, line: 4, mouth: 1 }[part.kind] || 0; m.bind(skel, new T3.Matrix4()); g.add(m);
  }
  hairOf(d, bones[4]);
  if (skirt || coat) { const len = long ? .72 : coat ? .5 : .4, m = new T3.Mesh(new T3.CylinderGeometry(coat ? .15 : .125, long ? .3 : .24, len, 20, 1, true), new T3.MeshLambertMaterial({ color: coat ? d.top : d.bottom, side: T3.DoubleSide })); m.position.y = -len / 2 + .07; m.castShadow = true; m.userData.skirt = true; bones[0].add(m); }
  // 자세: 뼈마다 세계 기준 회전이므로 부모의 회전을 뺍니다.
  const { q, h: hip } = poseOf(f.pose), H = kit.bones[0][1]; bones.forEach((b, i) => b.quaternion.copy(BONE_UP[i] < 0 ? q[i] : q[BONE_UP[i]].clone().invert().multiply(q[i])));
  bones[0].position.set(0, H * (1 + hip[1]), 0);
  if ((skirt || coat) && isSeated(f.pose)) bones[0].children.filter(o => o.userData.skirt).forEach(o => { o.rotation.x = -1.35; o.scale.set(1, .8, .5); o.position.set(0, .02, .15); });
  g.updateMatrixWorld(true);
  // 발이나 몸이 바닥에 닿게 맞추고, 앉은 자세는 자리 높이에 맞춥니다.
  const low = Math.min(...[15, 16, 19, 20, 0, 4, 8, 12].map(i => bones[i].getWorldPosition(new T3.Vector3()).y - ([16, 20].includes(i) ? .02 : [15, 19].includes(i) ? .09 : .1)));
  const lift = f.pose === '점프' ? .25 : 0, seat = isSeated(f.pose) && f.seat ? f.seat - (bones[0].getWorldPosition(new T3.Vector3()).y - .1) : null;
  const k = /child|kid|초등|어린/.test((d.tags || '') + (d.look || '')) ? .78 : 1; g.scale.setScalar(k);
  g.position.set(f.x, (seat ?? -low + lift) * (seat == null ? k : 1) + (seat != null && k < 1 ? f.seat * (1 - k) : 0), f.z); g.rotation.y = (f.turn || 0) * Math.PI / 180;
  if (f.look) bones[4].quaternion.multiply(new T3.Quaternion().setFromEuler(new T3.Euler(0, f.look * Math.PI / 180, 0)));
  g.userData.bones = bones; return g;
}
// 머리카락: 길이와 묶은 모양만 덩어리로 보여 줍니다.
function hairOf(d, head) {
  const t = d.tags || '', mat = new T3.MeshLambertMaterial({ color: d.hair, side: T3.DoubleSide }), add = (geo, x, y, z, s = [1, 1, 1], r = [0, 0, 0]) => { const m = new T3.Mesh(geo, mat); m.position.set(x, y, z); m.scale.set(...s); m.rotation.set(...r); m.castShadow = true; head.add(m); };
  if (/\bbald\b/i.test(t)) return;
  const ball = new T3.SphereGeometry(1, 24, 16), man = d.sex === '남자', long = /very long|long hair|waist/i.test(t) || !t && !man, mid = /medium hair|shoulder-length|bob/i.test(t) || !man && !long;
  // 윗머리: 얼굴 쪽을 비운 껍질
  add(new T3.SphereGeometry(1, 28, 16, 0, Math.PI * 2, 0, 1.18), 0, .1, -.002, [.108, .125, .118], [-.42, 0, 0]);
  add(ball, 0, .075, -.045, [.098, .115, .085]);
  for (const [x, r] of [[-.06, .3], [-.022, .1], [.022, -.1], [.06, -.3]]) add(new T3.ConeGeometry(.024, .085, 6), x, .135, .088 - Math.abs(x) * .35, [1.25, 1, .5], [Math.PI + .1, 0, r]);
  const tied = /ponytail|bun\b|twintails|braid/i.test(t);
  if (/twintails|twin braids|pigtails/i.test(t)) for (const s of [-1, 1]) add(ball, s * .15, -.06, -.04, [.045, .2, .05], [0, 0, s * .15]);
  else if (/ponytail|single braid/i.test(t)) add(ball, 0, -.03, -.165, [.045, .2, .055], [.25, 0, 0]);
  else if (/\bbun\b/i.test(t)) add(ball, 0, .2, -.08, [.055, .055, .055]);
  if (!tied && (long || mid)) { add(ball, 0, long ? -.14 : -.01, -.065, [.115, long ? .27 : .15, .06]); for (const s of [-1, 1]) add(ball, s * .092, long ? -.07 : .01, .015, [.022, long ? .2 : .12, .05]); }
}

// ---------- 소품과 장소 ----------
const box = (w, h, d, x, y, z, color, turn = 0) => ({ box: [w, h, d], x, y, z, color, turn }), item = (n, x, z, turn = 0, y = 0, s = 1) => ({ n, x, z, turn, y, s });
const rows = (nx, nz, f) => Array.from({ length: nx * nz }, (_, i) => f(i % nx, Math.floor(i / nx))).flat();
const bench = (x, z) => [box(1.6, .06, .45, x, .44, z, '#a8713f'), box(1.6, .4, .05, x, .74, z - .22, '#a8713f'), box(.07, .42, .4, x - .65, .21, z, '#4a4f55'), box(.07, .42, .4, x + .65, .21, z, '#4a4f55')];
const tree = (x, z, n = 'tree_oak', s = 1.4) => item(n, x, z, (x * 77 + z * 31) % 360, 0, s);
const street = far => [box(60, .02, 6, 0, .01, -5.2, '#6f7378'), ...[-12, -8, -4, 0, 4, 8, 12].map(x => box(1.6, .02, .14, x, .025, -5.2, '#f1f1f1')), box(60, .12, 2, 0, .06, -9, '#c3c4c2'), ...far];
// room: [폭, 높이, 깊이], act: 인물이 서는 자리, seats: [x, z, 방향, 높이], tops: 작은 물건을 올릴 자리 [x, y, z]
const SETS = {
  '빈 배경': { room: null, sky: '#dfe3e8', ground: '#c4c8cc', items: [] },
  교실: { near: 'side', room: [8, 3, 8], wall: '#efe9d8', floor: '#c79a68', act: [0, .9], items: [box(4, 1.2, .06, 0, 1.55, -3.95, '#2f5a47'), box(4.2, .06, .12, 0, .93, -3.9, '#8a5a34'), item('table', 0, -3, 0, 0, .85), ...rows(4, 2, (x, z) => [item('table', -2.7 + x * 1.8, -1.5 + z * 1.6, 0, 0, .5), box(.62, .04, .44, -2.7 + x * 1.8, .7, -1.5 + z * 1.6, '#d9b27a'), item('chair', -2.7 + x * 1.8, -.95 + z * 1.6, 0, 0, .92)]), ...[-2.4, 0, 2.4].map(z => box(.05, 1.4, 1.7, -3.96, 1.75, z, '#bfe0f2'))], seats: [[-.9, -.95, 180, .46], [.9, -.95, 180, .46], [-.9, .65, 180, .46], [.9, .65, 180, .46]], tops: [[-.9, .72, -1.4], [.9, .72, -1.4]] },
  침실: { room: [4.6, 2.6, 4.4], wall: '#e7dfe6', floor: '#b98a5c', act: [.3, .4], items: [item('bedSingle', -1.5, -1, 0), item('sideTable', -.65, -1.85), item('lampRoundTable', -.65, -1.85, 0, .55), item('desk', 1.45, -1.85), item('chairDesk', 1.45, -1.2, 0), item('bookcaseOpen', .45, -2), item('rugRound', .3, .2), box(1.3, 1.1, .05, -1.5, 1.7, -2.17, '#bfe0f2')], seats: [[-1.05, -.7, 90, .5], [-1.05, .1, 90, .5], [1.45, -1.2, 180, .48]], tops: [[1.3, .75, -1.85]], bed: [-1.5, -.9, .62] },
  거실: { room: [6, 2.7, 5], wall: '#e9e4d8', floor: '#b98a5c', act: [0, 1], items: [item('loungeSofaLong', 0, -1.75), item('tableCoffee', 0, -.35), item('rugRectangle', 0, -.4), item('pottedPlant', -2.6, -2), item('lampRoundFloor', 2.3, -2), item('bookcaseClosedWide', 2.6, -1, -90), box(2, 1.2, .05, 0, 1.75, -2.47, '#bfe0f2')], seats: [[-.6, -1.6, 0, .42], [.6, -1.6, 0, .42], [0, -1.6, 0, .42]], tops: [[-.25, .4, -.35], [.3, .4, -.35]] },
  부엌: { room: [4.4, 2.6, 3.8], wall: '#edf0ea', floor: '#d6cbb8', act: [0, .2], items: [item('kitchenFridge', -1.7, -1.5), item('kitchenCabinet', -.85, -1.55), item('kitchenSink', 0, -1.55), item('kitchenStove', .85, -1.55), item('kitchenCabinet', 1.7, -1.55), item('kitchenCabinetUpper', -.85, -1.7, 0, 1.55), item('kitchenCabinetUpper', .85, -1.7, 0, 1.55), item('kitchenMicrowave', 1.7, -1.6, 0, .9)], seats: [], tops: [[-.85, .88, -1.5]] },
  욕실: { room: [3.2, 2.5, 3], wall: '#dcebee', floor: '#b9ccd1', act: [.2, .4], items: [item('bathtub', -.9, -.9, 90), item('bathroomSink', .6, -1.2), item('bathroomMirror', .6, -1.42, 0, 1.2), item('toilet', 1.3, -.6, -90)], seats: [], tops: [] },
  식당: { near: 'far', room: [8, 2.9, 6.5], wall: '#ead9bf', floor: '#9c6b43', act: [0, 1.2], items: [...rows(3, 2, (x, z) => { const X = -2.6 + x * 2.6, Z = -2 + z * 2.1; return [item('table', X, Z, 0, 0, .75), item('chair', X - .85, Z, -90), item('chair', X + .85, Z, 90)]; }), ...[-2.6, 0, 2.6].map(x => item('lampSquareCeiling', x, -.9, 0, 2.3)), item('pottedPlant', -3.6, -2.9)], seats: [[-.8, .1, 90, .47], [.8, .1, -90, .47]], tops: [[-.2, .48, .1], [.25, .48, .1]] },
  카페: { near: 'far', room: [7, 2.9, 6], wall: '#d8c6ad', floor: '#8c6242', act: [0, 1.3], items: [item('kitchenBar', -1.6, -2.1), item('kitchenBar', -.75, -2.1), item('kitchenBar', .1, -2.1), item('kitchenCoffeeMachine', -.75, -2.1, 0, .95), item('stoolBar', -1.6, -1.4), item('stoolBar', -.75, -1.4), item('tableRound', 0, .2, 0, 0, .75), item('chairRounded', -.8, .2, -90), item('chairRounded', .8, .2, 90), item('tableRound', 2.5, -1, 0, 0, .75), item('chairRounded', 1.75, -1, -90), item('pottedPlant', 3.1, -2.5), box(2.2, 1.5, .05, 2.2, 1.6, -2.97, '#bfe0f2')], seats: [[-.75, .2, 90, .47], [.75, .2, -90, .47]], tops: [[-.15, .5, .25], [.2, .5, .15]] },
  사무실: { near: 'side', room: [8, 2.8, 7], wall: '#e6e9ec', floor: '#8f979e', act: [0, 1.5], items: [...rows(3, 2, (x, z) => { const X = -2.6 + x * 2.6, Z = -2.4 + z * 2.2; return [item('desk', X, Z), item('computerScreen', X, Z - .12, 180, .73), item('chairDesk', X, Z - .85, 180)]; }), item('bookcaseClosedWide', -3.3, -3.2), item('pottedPlant', 3.5, -3.1), item('lampSquareCeiling', 0, -.5, 0, 2.4)], seats: [[0, -1.05, 0, .5], [-2.6, -1.05, 0, .5], [2.6, -1.05, 0, .5]], tops: [[.45, .73, -.15], [-.45, .73, -.15]] },
  병실: { room: [5, 2.7, 4.6], wall: '#e8f0ef', floor: '#c5d2d0', act: [.6, .5], items: [item('bedSingle', -.9, -1), item('sideTableDrawers', .1, -1.9), item('sideTable', .1, -1.9), item('chair', .5, -.6, 90), box(1.5, 1.2, .05, 1.2, 1.7, -2.27, '#bfe0f2'), box(.04, 1.7, 2.4, -2, 1.3, -1, '#a9d3cf')], seats: [[.5, -.6, -90, .47], [-.45, -.4, 90, .5]], tops: [[.1, .56, -1.9]], bed: [-.9, -.9, .62] },
  복도: { room: [3, 2.8, 12], wall: '#ece7da', floor: '#a9b3a9', act: [0, 2.5], items: [...[-4, -1.2, 1.6].flatMap(z => [box(.06, 2.05, .95, 1.47, 1.03, z, '#a97c50'), box(.06, 1.2, 1.7, -1.47, 1.6, z, '#bfe0f2')]), box(1.4, 1.5, .05, 0, 1.6, -5.97, '#d2e8f4')], seats: [], tops: [] },
  '가게 (편의점)': { room: [7, 2.8, 6], wall: '#eef1f3', floor: '#d5d8da', act: [0, 1.2], items: [...[-2, 0, 2].flatMap(x => [item('bookcaseOpen', x, -2.6, 0, 0, 1), item('bookcaseOpen', x + .8, -2.6)]), item('bookcaseOpenLow', -1.4, -.6), item('bookcaseOpenLow', -.5, -.6), item('kitchenFridge', 3.1, -1.5, -90), item('kitchenBar', 2.3, .4, 90), item('computerScreen', 2.3, .4, 90, .95), item('cardboardBoxClosed', -2.9, -.6)], seats: [], tops: [[2.3, .95, .8]] },
  '지하철 안': { room: [2.9, 2.3, 12], wall: '#dfe4e8', floor: '#8e979f', act: [0, 1.2], items: [...[-1, 1].flatMap(s => [-3.5, .2, 3.9].flatMap(z => [box(.5, .12, 2.9, s * 1.15, .43, z, '#3f7f8f'), box(.1, .55, 2.9, s * 1.38, .8, z, '#3f7f8f'), box(.04, .8, 2.3, s * 1.43, 1.6, z, '#27313f'), box(.04, .04, 3.2, s * .75, 1.95, z, '#b9c0c6')])), ...[-1.8, 2.1].flatMap(z => [-1, 1].map(s => box(.04, 2.2, .04, s * .8, 1.1, z, '#c9cfd4'))), box(1, 1.9, .05, 0, .95, -5.95, '#aeb7bf')], seats: [[-1.02, .2, 90, .5], [-1.02, 1, 90, .5], [1.02, .2, -90, .5], [1.02, -.7, -90, .5]], tops: [] },
  지하철역: { room: [14, 3.4, 9], wall: '#d8dcdc', floor: '#a7aeb0', act: [0, 1], items: [...[-5, 0, 5].map(x => box(.55, 3.4, .55, x, 1.7, -1.2, '#c2c8c9')), box(14, .04, .35, 0, .02, -2.2, '#e2c044'), box(14, 2.5, .3, 0, 1.25, -4.2, '#c9d2d9'), ...[-5.5, -3, -.5, 2, 4.5].map(x => box(1.5, .9, .05, x, 1.6, -4.03, '#26303d')), box(14, .25, .05, 0, .8, -4.03, '#3f7f8f'), ...bench(2.6, -.4), box(2.6, .45, .08, 0, 2.8, -2, '#26466b')], seats: [[2.4, -.35, 0, .45], [2.9, -.35, 0, .45]], tops: [] },
  골목: { sky: '#cfdbe6', ground: '#8f9296', act: [0, 1], items: [box(.3, 2.2, 16, -2.3, 1.1, -4, '#b7a28c'), box(.3, 2.2, 16, 2.3, 1.1, -4, '#c4b7a6'), item('building-type-c', -7.5, -5, 90), item('building-type-h', 7.5, -4, -90), item('building-type-n', 0, -17), item('electricity-pole', -1.8, -3.5), item('dumpster', 1.7, -4.5, -90, 0, .6), item('light-curved', 1.9, -8, -90)], seats: [], tops: [] },
  주택가: { sky: '#c6dcee', ground: '#a9ad9d', act: [0, .8], items: street([item('building-type-a', -11, -14.5), item('building-type-e', 0, -14.5), item('building-type-k', 11, -14.5), item('building-type-q', -22, -14.5), item('building-type-t', 22, -14.5), tree(-5.5, -11.5, 'tree_default'), tree(5.6, -11.5, 'tree_oak'), item('electricity-pole', -3.2, -1.4), item('fence-low', 5.5, -10.2), item('fence-low', -5.5, -10.2)]), seats: [], tops: [] },
  번화가: { sky: '#c9d8e6', ground: '#b9bbbb', act: [0, .8], items: street([['building-a', -18], ['building-d', -9], ['building-g', 0], ['building-j', 9], ['building-m', 18]].map(([n, x]) => item('city-' + n, x, -15)).concat([item('city-building-skyscraper-a', -12, -30), item('city-building-skyscraper-b', 4, -32), item('city-building-skyscraper-c', 17, -30), item('traffic-light', 3.2, -1.7), item('light-curved', -3.6, -1.6), item('trashcan', -2.6, -1.2)])), seats: [], tops: [] },
  공원: { sky: '#bfdcf0', ground: '#8fb46e', act: [0, .8], items: [box(3, .02, 30, 0, .01, 0, '#d8c8a3'), ...bench(-2.1, -.8), item('light-square', 2.2, -1.6), tree(-4.6, -4), tree(4.4, -5, 'tree_default'), tree(-8, -8, 'tree_fat', 1.6), tree(8.5, -7, 'tree_detailed', 1.6), tree(-2.8, -11, 'tree_oak', 1.7), tree(3.4, -13, 'tree_fat', 1.7), tree(0, -18, 'tree_oak', 2), item('plant_bushLarge', -3.2, -2), item('plant_bushLarge', 3.4, -2.6), item('flower_redA', -2.8, 0, 0, 0, .35), item('flower_yellowA', 2.6, -.4, 0, 0, .35)], seats: [[-2.35, -.7, 0, .47], [-1.8, -.7, 0, .47]], tops: [] },
  숲: { sky: '#b9d3c4', ground: '#6c8a55', act: [0, 1], items: [...[[-3, -2.5], [3.2, -3], [-5.5, -5], [5.6, -5.4], [-1.8, -7], [1.9, -8], [-7.5, -9], [7.6, -9.5], [-4, -11], [4.4, -12], [0, -14]].map(([x, z], i) => tree(x, z, ['tree_tall', 'tree_pineTallA', 'tree_oak', 'tree_pineRoundA'][i % 4], 1.9)), item('log_large', -1.8, -1.2, 25), item('stone_largeA', 2.3, -1.4), item('mushroom_red', -1, -.6), item('grass_large', 1.2, -.4), item('grass_large', -2.2, .2), item('plant_bush', 1.6, -3)], seats: [[-1.8, -1, 0, .35]], tops: [] },
  야영장: { sky: '#aebfd8', ground: '#7b9560', act: [0, 1], items: [item('campfire_logs', 0, -.6), item('tent_detailedOpen', -2.7, -2.8, 20, 0, 1.4), item('log', -1.2, -.4, 80), item('log', 1.3, -.5, 100), ...[[-5, -6], [-1, -8], [3, -6], [6, -7], [0, -12]].map(([x, z]) => tree(x, z, 'tree_pineTallA', 1.9))], seats: [[-1.15, -.5, 70, .3], [1.25, -.5, -70, .3]], tops: [] },
  바닷가: { sky: '#a8d5f0', ground: '#e8d7a8', act: [0, .8], items: [box(120, .04, 50, 0, .02, -29, '#4f9fc8'), box(120, .05, .8, 0, .03, -4.2, '#f4fbff'), item('tree_palm', -3.6, -2.4, 0, 0, 1.4), item('city-detail-parasol-a', 2.4, -1.6, 0, 0, 1.3), item('stone_largeC', 5, -4)], seats: [], tops: [] },
  옥상: { sky: '#bcd8ee', ground: '#b5b8b6', act: [0, .8], items: [box(14, 1.1, .12, 0, .55, -3, '#d5d8d6'), ...Array.from({ length: 15 }, (_, i) => box(.04, 1, .04, -7 + i, 1.6, -3, '#8f979b')), box(14, .05, .05, 0, 2.1, -3, '#8f979b'), box(2.6, 2.4, 2, -5, 1.2, -1.4, '#cfcabd'), ...[['a', -26, -34], ['c', -9, -40], ['b', 8, -36], ['a', 25, -42]].map(([n, x, z]) => item('city-building-skyscraper-' + n, x, z, 0, -14))], seats: [], tops: [] },
  다리: { sky: '#bcd8ee', ground: '#5b9dbf', act: [0, .6], items: [box(40, .3, 5, 0, .02, 0, '#b8babb'), box(40, .08, .1, 0, 1.15, -2.4, '#8e979c'), ...Array.from({ length: 21 }, (_, i) => box(.06, 1, .06, -10 + i, .65, -2.4, '#8e979c')), item('city-building-skyscraper-a', -18, -48), item('city-building-skyscraper-c', 0, -52), item('city-building-skyscraper-b', 17, -48)], floorY: .17, seats: [], tops: [] },
};
// 이야기에 자주 나오는 물건을 우리말로 고르게 합니다. 작은 것은 탁자 위에 올립니다.
const GOODS = { 의자: 'chair', '사무용 의자': 'chairDesk', 탁자: 'table', '둥근 탁자': 'tableRound', 책상: 'desk', 침대: 'bedSingle', 소파: 'loungeSofa', 안락의자: 'loungeChair', 책장: 'bookcaseOpen', 화분: 'pottedPlant', 텔레비전: 'televisionModern', 냉장고: 'kitchenFridge', 스탠드: 'lampRoundFloor', '종이 상자': 'cardboardBoxClosed', '열린 상자': 'cardboardBoxOpen', 쓰레기통: 'trashcan', 옷걸이: 'coatRackStanding', 문: 'doorwayFront', 세탁기: 'washer', 나무: 'tree_oak', 소나무: 'tree_pineTallA', 야자수: 'tree_palm', 덤불: 'plant_bushLarge', 꽃: 'flower_redA', 바위: 'stone_largeA', 통나무: 'log_large', 울타리: 'fence_simple', 모닥불: 'campfire_logs', 천막: 'tent_detailedOpen', 가로등: 'light-curved', 신호등: 'traffic-light', 전봇대: 'electricity-pole', 표지판: 'road-sign-stop', '공사 고깔': 'construction-cone', 석상: 'statue_column', 카누: 'canoe', 파라솔: 'city-detail-parasol-a' };
const SMALL = { 노트북: 'laptop', 책: 'books', 라디오: 'radio', 곰인형: 'bear', '작은 화분': 'plantSmall1', '탁상 등': 'lampRoundTable', 모니터: 'computerScreen', 베개: 'pillow' };
const goodsName = n => Object.entries({ ...GOODS, ...SMALL }).find(([, v]) => v === n)?.[0] || '';
function makeItem(o) {
  const g = new T3.Group(); let geo, colors = false;
  if (o.box) geo = new T3.BoxGeometry(...o.box);
  else {
    const d = KIT.props[o.n]; if (!d) return g; colors = true;
    geo = KIT.geo[o.n] ||= (() => { const p = Float32Array.from(KIT.i16(d.p), v => v * d.s), c = new Float32Array(p.length), k = new T3.Color(), src = KIT.u8(d.c); for (let i = 0; i < src.length / 3; i++) { let [r, q, u] = [src[i * 3], src[i * 3 + 1], src[i * 3 + 2]]; if (/^(tree|plant|grass|flower|log|mushroom|stump)/.test(o.n)) { if (q > r && u > r) [r, q, u] = [q * .52, q * .78, q * .34]; else if (r > 190 && q > 90 && q < 160 && u < 120) [r, q, u] = [r * .62, q * .72, u * .75]; } k.setRGB(r / 255, q / 255, u / 255, T3.SRGBColorSpace); for (let v = 0; v < 3; v++) c.set([k.r, k.g, k.b], i * 9 + v * 3); } const b = new T3.BufferGeometry(); b.setAttribute('position', new T3.BufferAttribute(p, 3)); b.setAttribute('color', new T3.BufferAttribute(c, 3)); b.computeVertexNormals(); return b; })();
  }
  const m = new T3.Mesh(geo, new T3.MeshLambertMaterial({ color: o.color || '#ffffff', vertexColors: colors, side: T3.DoubleSide })); m.castShadow = m.receiveShadow = true; g.add(m);
  if (!/building/.test(o.n) && (!o.box || Math.max(...o.box) < 20)) { const e = o.box ? new T3.EdgesGeometry(geo) : KIT.geo[o.n + '|e'] ||= new T3.EdgesGeometry(geo, 28); g.add(new T3.LineSegments(e, new T3.LineBasicMaterial({ color: '#2a2a2e', transparent: true, opacity: .55 }))); }
  g.position.set(o.x, o.y || 0, o.z); g.rotation.y = (o.turn || 0) * Math.PI / 180; g.scale.setScalar(o.s || 1); return g;
}

// ---------- 알아서 놓기 ----------
const FACING = { 정면: 0, 왼쪽: -90, 오른쪽: 90, 뒤: 180, '비스듬히 왼쪽': -40, '비스듬히 오른쪽': 40 };
// 글 모델이 놓치기 쉬운 장소와 자세는 장면의 낱말로 바로잡습니다.
const PLACE_WORDS = [['지하철 안', /(지하철|전철|열차|객차|막차)\s*(안|칸|좌석|내부)/], ['지하철역', /플랫폼|승강장|지하철역|전철역/], ['교실', /교실/], ['카페', /카페|커피숍/], ['식당', /식당|분식집/], ['옥상', /옥상/], ['병실', /병실|입원실/], ['욕실', /욕실|화장실/], ['부엌', /부엌|주방/], ['거실', /거실/], ['침실', /침실|방 침대/], ['사무실', /사무실|관제실/], ['복도', /복도/], ['골목', /골목/], ['공원', /공원/], ['바닷가', /바닷가|해변|백사장/], ['가게 (편의점)', /편의점|슈퍼마켓/], ['야영장', /야영|캠핑/], ['숲', /숲/], ['다리', /다리 위|대교/]];
const wordPlace = t => PLACE_WORDS.find(([, r]) => r.test(t || ''))?.[0];
const stageKey = p => [p.scene, p.chars.join(), placeText(p), p.shot].join('|');
async function planStage(p, opt) {
  await stageReady();
  const cast = p.chars.map(who).filter(Boolean), pg = pageOf(p), i = pg ? pg.panels.indexOf(p) : -1, prev = pg?.panels[i - 1], last = prev?.stage?.set;
  const d = await askJson(helper(), `You set up a 3D stage for one comic panel. Choose only from the lists, word for word.
Return JSON {"place","people":[{"name","pose","facing"}],"extras":[],"things":[]}.
- "place": where it happens: ${Object.keys(SETS).join(', ')}. Use 빈 배경 only if no place fits.${last ? ` The previous panel is in ${last}; keep it unless this panel clearly moves somewhere else.` : ''}
- "people": exactly these people in this order from left to right: ${cast.map(c => c.name).join(', ') || '(nobody, use an empty list)'}.
- "pose": the closest one (someone who sits needs a pose that starts with 앉; if the scene does not say, 서기 or 이야기): ${poseNames().join(', ')}.
- "facing": which way the person faces as seen by the reader: ${Object.keys(FACING).join(', ')}. Two people talking face each other: the left one 오른쪽, the right one 왼쪽. Someone seen from behind: 뒤.
- "extras": one pose for each other person the scene mentions, such as a passenger or a clerk, at most 3. Usually an empty list.
- "things": at most 3 objects that the scene names and that matter: ${[...Object.keys(GOODS), ...Object.keys(SMALL)].join(', ')}. Usually an empty list.

Scene: ${p.scene}${placeText(p) ? `\nPlace: ${placeText(p)}` : ''}${p.prompt ? `\nIn English: ${p.prompt}` : ''}\nShot: ${p.shot}`, { ...opt, schema: obj({ place: { type: 'string', enum: Object.keys(SETS) }, people: arr(obj({ name: str, pose: { type: 'string', enum: poseNames() }, facing: { type: 'string', enum: Object.keys(FACING) } })), extras: arr({ type: 'string', enum: poseNames() }), things: arr({ type: 'string', enum: [...Object.keys(GOODS), ...Object.keys(SMALL)] }) }) });
  d.place = wordPlace(p.scene) || wordPlace(placeText(p)) || (d.place === '빈 배경' && last) || d.place;
  if (cast.length === 1 && d.people?.[0]) { const q = d.people[0]; if (/앉/.test(p.scene) && !isSeated(q.pose) && !/앉기$/.test(q.pose) && !d.extras?.some(isSeated)) q.pose = '앉기'; if (q.facing === '뒤' && p.shot !== '뒤에서' && !/뒷모습|등을 (보|돌)/.test(p.scene)) q.facing = '비스듬히 오른쪽'; }
  if (d.people?.length === 2 && d.people[0].facing === '왼쪽' && d.people[1].facing === '오른쪽' && !/등을|외면|헤어|떠나|돌아서/.test(p.scene)) { d.people[0].facing = '오른쪽'; d.people[1].facing = '왼쪽'; }
  if (!d.extras?.length) { if (/(승객|손님|행인|학생|직원|관객|구경꾼|주민)들|사람들|군중|인파/.test(p.scene)) d.extras = ['서기', '이야기', '걷기']; else if (/(승객|손님|행인|점원|종업원|웨이터|할머니|할아버지) ?(이|가|을|를|의|에게|옆|앞|뒤|한 명)/.test(p.scene)) d.extras = [d.people?.some(q => isSeated(q.pose)) ? '앉기' : '서기']; }
  // 가까운 컷에 이름 없는 사람을 놓으면 주인공이 그 자리에 그려져서, 넓게 보는 컷의 뒤쪽에만 놓습니다.
  if (cast.length && !/넓은 배경|전신|위에서/.test(p.shot)) d.extras = [];
  d.extras = (d.extras || []).map(q => cast.length && isSeated(q) ? '서기' : q);
  p.stage = { ...layStage(p, d), key: stageKey(p), on: true, auto: true, strength: p.stage?.strength ?? .7 }; changed(false);
}
function layStage(p, d) {
  const name = SETS[d.place] ? d.place : '빈 배경', set = SETS[name], cast = p.chars.map(who).filter(Boolean), [ax, az] = set.act || [0, 0], seats = structuredClone(set.seats || []);
  const wants = cast.map((c, i) => { const q = d.people?.find(x => x.name === c.name) || d.people?.[i] || {}; return { who: c.id, pose: poseNames().includes(q.pose) ? q.pose : '서기', facing: q.facing in FACING ? q.facing : '정면' }; }), named = wants.length;
  for (const q of (d.extras || []).filter(q => poseNames().includes(q)).slice(0, 3)) wants.push({ who: '', pose: q, facing: '정면' });
  const close = /얼굴|상반신/.test(p.shot), gap = close ? .62 : .85, n = named, extra = [];
  // 앉은 사람이 있으면 자리를 가까운 것끼리 고르고, 선 사람은 그 옆에 세웁니다.
  const sitters = wants.filter(w => isSeated(w.pose)), used = seats.slice(0, sitters.length).sort((a, b) => a[0] - b[0]); let k = 0, aim = null;
  // 앉은 자리의 방향은 정해져 있으므로, 원하는 얼굴 방향이 보이도록 카메라가 돌아갑니다.
  if (used.length && used.every(s => s[2] === used[0][2]) && p.shot !== '뒤에서') {
    const f = FACING[sitters[0].facing], at = wants.indexOf(sitters[0]), side = sitters.filter(w => w.who).length === n ? 0 : at < (n - 1) / 2 ? 55 : -55;
    aim = used[0][2] - (n > 1 ? side : Math.abs(f) > 90 ? f : Math.max(-55, Math.min(55, f))); const a = aim * Math.PI / 180; used.sort((m, q) => (m[0] - q[0]) * Math.cos(a) - (m[1] - q[1]) * Math.sin(a));
  }
  const people = wants.map((w, i) => {
    const o = { id: uid(), who: w.who, pose: w.pose, facing: w.facing, x: ax + (i - (n - 1) / 2) * gap, z: az, turn: p.shot === '뒤에서' ? { 오른쪽: 130, 왼쪽: -130, '비스듬히 오른쪽': 155, '비스듬히 왼쪽': -155 }[w.facing] || 180 : FACING[w.facing], y: 0 };
    if (i >= named && !(isSeated(w.pose) && used[k])) return { ...o, x: ax + [-1.3, 1.4, .1][i - named], z: az - 1.7 - (i - named) * .35, turn: [35, -30, 0][i - named], pose: isSeated(w.pose) ? '서기' : w.pose };
    if (isSeated(w.pose)) { const s = used[k++]; if (s) Object.assign(o, { x: s[0], z: s[1], turn: s[2], seat: s[3] }); else { o.seat = .46; const c = item('chair', o.x, o.z, o.turn + 180); extra.push({ ...c, id: uid() }); } }
    else if (w.pose === '눕기' && set.bed && !i) Object.assign(o, { x: set.bed[0], z: set.bed[1], y: set.bed[2], turn: 180 });
    else if (used.length) { // 앉은 사람 앞이나, 책상이 막고 있으면 옆에 서서 마주 봅니다.
      const s = used[Math.min(k, used.length - 1)], a = s[2] * Math.PI / 180, left = i < wants.indexOf(sitters[0]) ? -1 : 1, view = (aim ?? 0) * Math.PI / 180, side = set.near === 'side', go = side ? .15 : set.near === 'far' ? 2 : .95, off = side ? .85 * left * (Math.cos(view - a) < 0 ? -1 : 1) : .15 * left;
      o.x = s[0] + Math.sin(a) * go + Math.cos(a) * off; o.z = s[1] + Math.cos(a) * go - Math.sin(a) * off; o.turn = Math.atan2(s[0] - o.x, s[1] - o.z) * 180 / Math.PI;
    }
    return o;
  });
  const tops = [...(set.tops || [])]; let side = 1;
  for (const t of (d.things || []).slice(0, 3)) {
    const small = SMALL[t], big = GOODS[t]; if (big && set.items.some(x => x.n === big)) continue;
    if (small) { const s = tops.shift(); extra.push({ ...(s ? item(small, s[0], s[2], 0, s[1]) : item(small, ax + side * (n * gap / 2 + .5), az - .1)), id: uid() }); }
    else if (big) { const w = KIT.props[big].size; extra.push({ ...item(big, ax + side * (n * gap / 2 + w[0] / 2 + .35), az - .5 - w[2] / 2, 0), id: uid() }); }
    side = -side;
  }
  return { set: name, people, items: extra, cam: null, aim, auto: true };
}
// 구도에 맞는 카메라: 몸의 어디부터 어디까지 담을지와 각도를 정한 뒤, 칸 비율에 맞춰 물러납니다.
const FRAMES = { '알아서': [.35, 0, 4], '얼굴 클로즈업': [.82, 0, 2], '상반신': [.6, 0, 3], '무릎 위': [.28, 0, 4], '전신': [-.04, 0, 6], '넓은 배경': [-.35, 0, 7], '위에서': [-.02, 0, 38], '아래에서': [.12, 0, -20], '뒤에서': [.3, 180, 6], '옆에서': [.35, 78, 3] };
function camFor(p, st, group, W, H) {
  if (group.some(g => g.userData.pick.who)) group = group.filter(g => g.userData.pick.who);
  const [cut, yaw0, pitch] = FRAMES[p.shot] || FRAMES['알아서'], wide = p.shot === '넓은 배경', fov = 34, V = T3.Vector3, set = SETS[st.set], pts = [], heads = [];
  for (const g of group) { const B = g.userData.bones, at = i => B[i].getWorldPosition(new V()), head = at(4), top = head.y + .24, foot = Math.min(at(15).y, at(19).y, at(0).y) - .09; heads.push(head); const low = foot + (top - foot) * Math.max(0, cut), tall = top - foot;
    pts.push(new V(head.x, top + (p.shot === '얼굴 클로즈업' ? .02 : .1), head.z), new V(head.x, p.shot === '얼굴 클로즈업' ? head.y - .1 : low + Math.min(0, cut) * tall, head.z), new V(head.x - .17, head.y, head.z), new V(head.x + .17, head.y, head.z), new V(head.x, head.y, head.z - .15), new V(head.x, head.y, head.z + .15));
    if (cut < .5) for (const i of [8, 12, 0, 14, 18]) { const q = at(i); if (q.y > low - .1) pts.push(q); } if (cut <= 0) for (const i of [15, 19]) pts.push(at(i)); }
  if (!pts.length) { const [x, z] = set.act || [0, 0], w = wide ? 3.2 : 2; pts.push(new V(x - w, .2, z - 2), new V(x + w, 2.2, z - 2)); }
  // 뒤로 앉은 자리면 앞으로 돌아가 찍고, 좁은 방에서는 덜 비스듬히 찍습니다.
  const turns = group.map(g => g.userData.pick).map(o => (o.turn % 360 + 360) % 360), backs = turns.length && turns.every(t => t > 110 && t < 250), narrow = set.room && set.room[0] < 3.5, sway = (narrow ? 5 : heads.length === 1 ? 14 : heads.length === 2 ? 6 : 12) * (rng(p.id)() < .5 ? -1 : 1);
  const yaw = p.shot === '뒤에서' ? (backs ? 10 : turns.length > 1 ? 160 : (turns[0] || 0) + 170) : p.shot === '옆에서' ? (st.aim ?? 0) + (sway < 0 ? -76 : 76) : (st.aim ?? 0) + sway;
  const a = yaw * Math.PI / 180, b = pitch * Math.PI / 180, dir = new V(Math.sin(a) * Math.cos(b), Math.sin(b), Math.cos(a) * Math.cos(b)), right = new V(Math.cos(a), 0, -Math.sin(a)), up = new V().crossVectors(dir, right), t = Math.tan(fov * Math.PI / 360), pad = p.shot === '얼굴 클로즈업' ? 1.1 : wide ? 2 : 1.14;
  const c = new V(); { const box = new T3.Box3().setFromPoints(pts); box.getCenter(c); }
  let dist = .4; for (let k = 0; k < 3; k++) { let xs = [1e9, -1e9], ys = [1e9, -1e9]; for (const q of pts) { const r = q.clone().sub(c), x = r.dot(right), y = r.dot(up); xs = [Math.min(xs[0], x), Math.max(xs[1], x)]; ys = [Math.min(ys[0], y), Math.max(ys[1], y)]; } c.addScaledVector(right, (xs[0] + xs[1]) / 2).addScaledVector(up, (ys[0] + ys[1]) / 2); dist = 0; for (const q of pts) { const r = q.clone().sub(c), z = r.dot(dir); dist = Math.max(dist, Math.abs(r.dot(up)) * pad / t + z, Math.abs(r.dot(right)) * pad / (t * W / H) + z); } }
  if (wide && heads.length) { c.addScaledVector(right, -.18 * dist * t * W / H * (yaw < 0 ? 1 : -1)); }
  // 방 안에서는 벽 밖으로 나가지 않게, 물러나는 대신 넓은 렌즈로 바꿉니다.
  let lens = fov; dist = Math.max(.55, dist);
  if (set.room) { const [w, , d] = set.room, edge = (v, u, m) => Math.abs(u) < .01 ? 99 : ((u > 0 ? m : -m) - v) / u, most = Math.max(1.2, Math.min(edge(c.x, dir.x, w / 2 + .3), edge(c.z, dir.z, d / 2 + .3))); if (dist > most) { const want = Math.atan(t * dist / most) * 360 / Math.PI; lens = Math.min(62, want); dist = t * dist / Math.tan(lens * Math.PI / 360); } }
  return { yaw, pitch, dist, fov: lens, x: c.x, y: c.y, z: c.z };
}
function buildStage(p, st, W, H) {
  const scene = new T3.Scene(), set = SETS[st.set] || SETS['빈 배경'], mood = MOODS[moodOf(p)], people = st.people.map((o, i) => { const g = makePerson(who(o.who) || { sex: i % 2 ? '여자' : '남자', hair: '#3d3733', skin: '#ecd0b8', top: ['#8b9099', '#a3917d', '#6f7f8c'][i % 3], bottom: '#4a4d55', tags: 'short hair', outfitTags: 'long-sleeved shirt, pants' }, { ...o }); g.position.y += (o.y || 0) + (set.floorY || 0); g.userData.pick = o; g.updateMatrixWorld(true); return g; });
  people.forEach(g => scene.add(g));
  const cam = st.cam || camFor(p, st, people, W, H), a = cam.yaw * Math.PI / 180, b = cam.pitch * Math.PI / 180, dir = new T3.Vector3(Math.sin(a) * Math.cos(b), Math.sin(b), Math.cos(a) * Math.cos(b)), eye = new T3.Vector3(cam.x, cam.y, cam.z).addScaledVector(dir, cam.dist); if (eye.y < .12) eye.y = .12;
  const camera = new T3.PerspectiveCamera(cam.fov, W / H, .05, 300); camera.position.copy(eye); camera.lookAt(cam.x, cam.y, cam.z);
  camera.updateMatrixWorld(true);
  // 얼굴이나 가슴을 가리는 물건과, 바로 앞에서 화면을 크게 덮는 물건은 뺍니다.
  const k = new T3.Raycaster(), marks = people.filter(g => g.userData.pick.who).flatMap(g => [4, 2].map(i => g.userData.bones[i].getWorldPosition(new T3.Vector3())).flatMap(q => [q, q.clone().add(new T3.Vector3(0, .12, 0))])), near = marks.length ? Math.min(...marks.map(q => q.distanceTo(eye))) : cam.dist;
  const inWay = g => { g.updateMatrixWorld(true); const test = far => { k.far = far; return k.intersectObject(g.children[0], false).length > 0; }; if (!g.children[0]) return false;
    for (const q of marks) { k.set(eye, q.clone().sub(eye).normalize()); if (test(q.distanceTo(eye) - .22)) return true; }
    let n = 0; for (const x of [-.8, -.4, 0, .4, .8]) for (const y of [-.8, -.4, 0, .4, .8]) { k.setFromCamera(new T3.Vector2(x, y), camera); if (test(near * .6)) n++; } return n > 6; };
  if (st.auto && marks.length) for (const g of people.filter(g => !g.userData.pick.who)) { const B = [0, 2, 4].map(i => g.userData.bones[i].getWorldPosition(new T3.Vector3())); if (marks.some(q => { const seg = new T3.Line3(eye, q), at = new T3.Vector3(); return B.some(b => { const t = seg.closestPointToPointParameter(b, true); return t > .02 && t < .93 && seg.at(t, at).distanceTo(b) < .3; }); })) scene.remove(g); }
  for (const o of set.items) if (!(st.gone || []).includes(set.items.indexOf(o))) { const g = makeItem(o); if (o.box && Math.max(...o.box) > 9 || !inWay(g)) scene.add(g); }
  for (const o of st.items) { const g = makeItem(o); g.userData.pick = o; if (!st.auto || !inWay(g)) scene.add(g); }
  const plane = (w, h, color, x, y, z, rx, ry) => { const m = new T3.Mesh(new T3.PlaneGeometry(w, h), new T3.MeshLambertMaterial({ color })); m.position.set(x, y, z); m.rotation.set(rx, ry, 0); m.receiveShadow = true; m.userData.ground = !y && rx < 0; scene.add(m); };
  if (set.room) { const [w, h, d] = set.room, P = Math.PI; plane(w + 12, d + 12, set.floor, 0, 0, 0, -P / 2, 0); plane(w, h, set.wall, 0, h / 2, -d / 2, 0, 0); plane(w, h, set.wall, 0, h / 2, d / 2, 0, P); const long = Math.cos(a) > .7 ? 6 : 0; plane(d + long, h, set.wall, -w / 2, h / 2, long / 2, 0, P / 2); plane(d + long, h, set.wall, w / 2, h / 2, long / 2, 0, -P / 2); plane(w, d + long, '#f5f3ee', 0, h, long / 2, P / 2, 0); scene.background = new T3.Color(set.wall); }
  else { scene.background = new T3.Color(mood?.sky || set.sky); plane(240, 240, set.ground, 0, 0, 0, -Math.PI / 2, 0); if (st.set !== '빈 배경') scene.fog = new T3.Fog(mood?.sky || set.sky, 25, 130); }
  const dark = /^(밤|긴장)$/.test(moodOf(p)), warm = mood && !dark ? mood.sky : '#ffffff';
  scene.add(new T3.HemisphereLight(dark ? '#8d9bd0' : '#ffffff', dark ? '#30344a' : '#b9b2a8', dark ? 1.4 : 2.1));
  const sun = new T3.DirectionalLight(new T3.Color(warm).lerp(new T3.Color('#ffffff'), .6), dark ? .8 : 1.7), side = Math.sin(a + .8), front = Math.cos(a + .8); sun.position.set(cam.x + side * 6, 7, cam.z + front * 6); sun.target.position.set(cam.x, .8, cam.z); sun.castShadow = true; sun.shadow.mapSize.set(1024, 1024); Object.assign(sun.shadow.camera, { left: -5, right: 5, top: 5, bottom: -5, far: 25 }); sun.shadow.bias = -.002; sun.shadow.normalBias = .02; if (!set.room || set.room[1] > 0) scene.add(sun, sun.target);
  return { scene, camera, people, cam };
}
function shootStage(p, st, W, H, keep) {
  const b = buildStage(p, st, W, H); GL.setSize(W, H, false); GL.render(b.scene, b.camera);
  const c = canvasOf(W, H), g = c.getContext('2d', { willReadFrequently: true }); g.drawImage(GL.domElement, 0, 0, W, H); if (keep) return { ...b, canvas: c };
  dropStage(b); return c;
}
const shared = () => new Set(Object.values(KIT.geo));
function dropStage(b) { const keep = shared(); b.scene.traverse(o => { if (o.geometry && !keep.has(o.geometry)) o.geometry.dispose(); o.material?.dispose?.(); o.skeleton?.dispose?.(); if (o.isLight) o.dispose(); }); }
// 밑그림의 방향을 그림 모델이 놓치지 않게, 카메라에서 본 방향을 짧은 영어로 함께 넣습니다.
function stageTags(p, yaw) {
  const cast = p.stage.people.filter(o => o.who), see = o => ((o.turn - yaw + 540) % 360 + 360) % 360 - 180, [m, q] = cast.map(see);
  if (cast.length === 1) return Math.abs(m) > 130 ? 'from behind' : Math.abs(m) > 60 ? 'from side, profile' : '';
  if (cast.length === 2 && m > 35 && m < 145 && q < -35 && q > -145) return 'from side, facing each other, looking at another';
  return cast.length && cast.every(o => Math.abs(see(o)) > 130) ? 'from behind' : '';
}
async function stageImage(p, W, H) { await stageReady(); const b = shootStage(p, p.stage, W, H, true); p.stage.tags = [stageTags(p, b.cam.yaw), p.stage.people.some(o => !o.who) && 'other people in the background'].filter(Boolean).join(', '); dropStage(b); return finishBase(b.canvas, 10).toDataURL('image/png'); }
// 그리기 전에 부릅니다. 직접 만진 배치는 그대로 두고, 장면이 바뀐 자동 배치만 새로 놓습니다.
const wantsStage = p => S.work.stage !== false && (!p.stage || p.stage.on) || !!(p.stage?.on && !p.stage.auto);
// 사람도 장소도 못 정한 컷은 빈 회색 그림이 되므로 쓰지 않습니다.
const usesStage = p => wantsStage(p) && !!p.stage && (p.stage.people.length > 0 || !p.stage.auto || !/얼굴|상반신/.test(p.shot)) && (p.stage.set !== '빈 배경' || p.stage.people.length > 0 || p.stage.items.length > 0);
// 직접 맞춘 배치에서 인물이 바뀌면 장소와 카메라는 두고 사람만 맞춥니다. 빠진 사람 자리에 새 사람을 넣고, 남으면 고른 순서에 맞춰 왼쪽이나 오른쪽 끝에 세웁니다.
function fitPeople(p, st) {
  const free = st.people.filter(o => o.who && !p.chars.includes(o.who)), add = p.chars.filter(id => who(id) && !st.people.some(o => o.who === id)); if (!free.length && !add.length) return false;
  const yaw = st.cam?.yaw ?? st.aim ?? 0, a = yaw * Math.PI / 180, side = o => o.x * Math.cos(a) - o.z * Math.sin(a);
  for (const id of add) {
    const o = free.shift(); if (o) { o.who = id; continue; }
    const row = st.people.filter(o => o.who && p.chars.includes(o.who)).sort((x, y) => side(x) - side(y)), way = row.length && row.every(q => p.chars.indexOf(q.who) > p.chars.indexOf(id)) ? -1 : 1, last = way < 0 ? row[0] : row.at(-1), [x, z] = last ? [last.x + way * Math.cos(a) * .8, last.z - way * Math.sin(a) * .8] : SETS[st.set]?.act || [0, 0];
    st.people.push({ id: uid(), who: id, pose: '서기', x, z, turn: yaw, y: 0 });
    if (st.cam && last) { st.cam.x += way * Math.cos(a) * .4; st.cam.z -= way * Math.sin(a) * .4; st.cam.dist *= 1.25; }
  }
  st.people = st.people.filter(o => !free.includes(o)).sort((x, y) => !x.who - !y.who || side(x) - side(y)); return true;
}
async function freshStage(p, opt) {
  if (p.sketch?.on || hasInk(p) || !wantsStage(p)) return;
  if (p.stage && !p.stage.auto && fitPeople(p, p.stage)) changed(false);
  if (p.stage && (!p.stage.auto || p.stage.key === stageKey(p)) && p.stage.people.every(o => !o.who || p.chars.includes(o.who))) { await stageReady(); return; }
  await planStage(p, opt);
}

// ---------- 배치 고치기 ----------
function stageTool(p) {
  const cell = cellsOf(pageOf(p), S.work).cells[pageOf(p).panels.indexOf(p)], [W, H] = sizeFor(cell.w, cell.h, .5), c = canvasOf(W, H), g = c.getContext('2d'), opt = h('div');
  const facingOf = t => Object.entries(FACING).sort((a, b) => Math.abs(((a[1] - t + 540) % 360) - 180) - Math.abs(((b[1] - t + 540) % 360) - 180))[0][0];
  let bad = '', st = null, live = null, cur = null, move = null, wait = 0; const V = () => new T3.Vector3();
  const show = () => { if (live) dropStage(live); live = shootStage(p, st, W, H, true); g.drawImage(live.canvas, 0, 0); mark(); };
  const soon = () => { if (!wait) wait = requestAnimationFrame(() => { wait = 0; if (st) show(); }); };
  const mark = () => { // 고른 것의 발밑에 고리를 그립니다.
    if (!cur) return; g.beginPath(); for (let i = 0; i <= 40; i++) { const a = i / 20 * Math.PI, q = V().set(cur.x + Math.cos(a) * .45, .03, cur.z + Math.sin(a) * .45).project(live.camera); if (q.z < 1) g.lineTo((q.x + 1) / 2 * W, (1 - q.y) / 2 * H); } g.strokeStyle = '#1f9e80'; g.lineWidth = 4; g.stroke();
  };
  const freeze = () => { st.cam ||= { ...live.cam }; st.auto = false; };
  const ray = e => { const r = c.getBoundingClientRect(), k = new T3.Raycaster(); k.setFromCamera(new T3.Vector2((e.clientX - r.left) / r.width * 2 - 1, 1 - (e.clientY - r.top) / r.height * 2), live.camera); return k; };
  const hit = e => {
    const k = ray(e); // 인물은 가슴과 머리 둘레로, 물건은 겉면으로 찾습니다.
    const who = live.people.map(o => ({ o: o.userData.pick, d: Math.min(...[0, 2, 4, 14, 18].map(i => k.ray.distanceToPoint(o.userData.bones[i].getWorldPosition(V())))) })).filter(x => x.d < .2).sort((a, b) => a.d - b.d)[0]; if (who) return who.o;
    for (const q of k.intersectObjects(live.scene.children.filter(o => o.userData.pick && !o.userData.bones), true)) { let o = q.object; while (o && !o.userData.pick) o = o.parent; if (o) return o.userData.pick; } return null;
  };
  c.oncontextmenu = e => e.preventDefault();
  c.onpointerdown = e => { if (!st) return; c.setPointerCapture(e.pointerId); const o = e.button || e.shiftKey ? null : hit(e); move = { x: e.clientX, y: e.clientY, pan: !!(e.button || e.shiftKey), o }; if (o) freeze(); if (!move.pan) { cur = o; show(); panel(); } };
  c.onpointermove = e => {
    if (!move) return; const dx = e.clientX - move.x, dy = e.clientY - move.y; if (!dx && !dy) return; move.x = e.clientX; move.y = e.clientY; freeze();
    if (move.o) { const far = live.camera.position.distanceTo(V().set(move.o.x, .8, move.o.z)), k = far * Math.tan(st.cam.fov * Math.PI / 360) * 2 / c.getBoundingClientRect().height, a = st.cam.yaw * Math.PI / 180; move.o.x += Math.cos(a) * dx * k + Math.sin(a) * dy * k * 1.5; move.o.z += -Math.sin(a) * dx * k + Math.cos(a) * dy * k * 1.5; }
    else if (move.pan) { const k = st.cam.dist * Math.tan(st.cam.fov * Math.PI / 360) * 2 / c.getBoundingClientRect().height, a = st.cam.yaw * Math.PI / 180; st.cam.x -= Math.cos(a) * dx * k; st.cam.z += Math.sin(a) * dx * k; st.cam.y = Math.max(.1, st.cam.y + dy * k); }
    else { st.cam.yaw -= dx * .4; st.cam.pitch = Math.max(-35, Math.min(85, st.cam.pitch + dy * .3)); }
    soon();
  };
  c.onpointerup = c.onpointercancel = () => { move = null; };
  c.onwheel = e => { if (!st) return; e.preventDefault(); freeze(); st.cam.dist = Math.max(.4, Math.min(60, st.cam.dist * (e.deltaY > 0 ? 1.1 : .91))); soon(); };
  const relay = place => { const s = st.strength; st = { ...st, ...layStage(p, { place, extras: st.people.filter(o => !o.who).map(o => o.pose), people: st.people.filter(o => o.who).map(o => ({ name: who(o.who)?.name, pose: o.pose, facing: o.facing || facingOf(o.turn) })), things: st.items.map(x => goodsName(x.n)).filter(Boolean) }), strength: s }; cur = null; show(); panel(); };
  const auto = guard(async () => { note('글 모델이 장면을 읽고 놓는 중입니다…'); const keep = p.stage; try { await planStage(p); st = structuredClone(p.stage); cur = null; show(); } catch (e) { console.error(e); bad = e.message; } finally { p.stage = keep; } if (st) panel(); bad = ''; });
  const note = t => opt.replaceChildren(h('p', { class: 'lead' }, t));
  const panel = () => {
    const person = cur && st.people.includes(cur), re = fn => v => { fn(v); show(); };
    opt.replaceChildren(...[
      bad && h('p', { class: 'warn', role: 'alert' }, `알아서 놓지 못했습니다. 장소와 자세를 직접 고르거나 다시 눌러 주세요. (${bad})`),
      h('p', { class: 'lead', style: 'margin:0 0 10px;font-size:13px' }, '인물과 더한 물건은 끌어서 옮깁니다. 빈 곳을 끌면 카메라가 돌고, 휠은 거리, 오른쪽 단추로 끌면 화면이 움직입니다.'),
      field('장소', select(Object.keys(SETS), st.set, relay)),
      field('카메라', select([['', p.shot === '알아서' ? '구도에 맞춰 알아서' : `구도에 맞춰 (${p.shot})`], ...Object.keys(SHOTS).filter(k => k !== '알아서' && k !== p.shot).map(k => [k, k]), ...(st.cam ? [['-', '직접 맞춤']] : [])], st.cam ? '-' : '', v => { if (v === '-') return; st.cam = null; if (v) { const b = buildStage({ ...p, shot: v }, st, W, H); st.cam = b.cam; dropStage(b); } show(); panel(); })),
      cur ? h('h3', { style: 'margin-top:16px' }, person ? who(cur.who)?.name || '다른 사람' : goodsName(cur.n) || '물건') : h('p', { class: 'lead', style: 'margin:14px 0 6px;font-size:13px' }, '자세를 바꾸려면 인물을 누르세요.'),
      person && field('자세', select(poseNames(), cur.pose, re(v => { freeze(); cur.pose = v; if (isSeated(v)) cur.seat ||= .46; }))),
      cur && field('방향', range(-180, 180, 5, ((Math.round(cur.turn || 0) + 540) % 360) - 180, re(v => { freeze(); cur.turn = v; delete cur.facing; }))),
      cur && !person && field('크기', range(.4, 2.5, .05, cur.s || 1, re(v => { cur.s = v; }))),
      cur && !person && btn('이 물건 빼기', () => { st.items = st.items.filter(x => x !== cur); cur = null; show(); panel(); }, 's bad'),
      field('물건 더하기', select([['', '고르기'], ...[...Object.keys(GOODS), ...Object.keys(SMALL)].map(k => [k, k])], '', v => { if (!v) return; freeze(); const n = GOODS[v] || SMALL[v], a = st.cam.yaw * Math.PI / 180; cur = { ...item(n, st.cam.x + Math.cos(a) * .7, st.cam.z - Math.sin(a) * .7, 0), id: uid() }; st.items.push(cur); show(); panel(); })),
      field('배치를 따르는 정도', h('div', { class: 'tags', style: 'margin-top:3px' }, [[.8, '느슨하게'], [.7, '보통'], [.62, '가깝게'], [.52, '거의 그대로']].map(([v, t]) => h('button', { class: (st.strength ?? .7) === v ? 'on' : '', onclick: () => { st.strength = v; panel(); } }, t)))),
      h('div', { class: 'acts', style: 'margin-top:14px;flex-wrap:wrap' }, btn('저장', () => save(true), 'pri'), btn('저장하고 그리기', () => { save(true); return drawPanels([p]); }), btn('다시 알아서 배치', auto), btn('이 컷은 3D 배치 안 쓰기', () => save(false))),
    ].filter(Boolean));
  };
  const save = on => { p.stage = { ...st, on, auto: on ? false : st.auto, key: stageKey(p) }; if (on && p.sketch?.on) p.sketch.on = false; changed(); $('#dlg').close(); inspector(); };
  openTool(`3D 배치 - ${pageOf(p).panels.indexOf(p) + 1}번 컷`, c, opt, () => { if (live) dropStage(live); live = st = null; }); fitTool(c, W, H); note('3D 자료를 여는 중입니다…');
  guard(async () => {
    await stageReady(); if (!$('#dlg').open) return;
    if (p.stage && !p.stage.auto) { st = structuredClone(p.stage); fitPeople(p, st); show(); panel(); return; }
    if (p.stage && p.chars.every(id => p.stage.people.some(o => o.who === id)) && p.stage.people.every(o => !o.who || p.chars.includes(o.who)) && (!p.stage.auto || p.stage.key === stageKey(p))) { st = structuredClone(p.stage); show(); panel(); return; }
    st = { ...layStage(p, { place: p.stage?.set || '빈 배경', people: [], things: [] }), on: true, strength: .7 }; show(); if (p.scene.trim() || placeText(p)) await auto(); else panel();
  })();
}
