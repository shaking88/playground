// 퍼니즈 시티 게임 데이터 추출기
//
//   node app/glass-city/scripts/extract.mjs
//
// 세 가지를 받아 lib/data/ 에 저장한다.
//   regions.json  지역과 출구, 시설 (공개 API)
//   images.json   아이템 썸네일 주소 (클라이언트 번들에서 추출)
//   vendors.json  백화점 카탈로그에 없는 판매처의 품목 (번들에서 추출)
//   map-layout.json  공식 "리전 지도"의 격자 좌표 (번들에서 추출)
//
// 아이템 카탈로그(products.json)는 로그인이 필요해서 여기서 못 받는다.
// 받는 법은 README.md 참고.

import { mkdir, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const ORIGIN = 'https://city.funiz.com';
const OUT_DIR = join(dirname(fileURLToPath(import.meta.url)), '..', 'lib', 'data');

// 서버에 부담 주지 않도록 요청 사이에 쉬어 간다.
const POLITE_DELAY_MS = 150;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function getJson(path) {
  const res = await fetch(ORIGIN + path);
  if (!res.ok) throw new Error(`${path} -> HTTP ${res.status}`);
  return res.json();
}

async function getText(path) {
  const res = await fetch(ORIGIN + path);
  if (!res.ok) throw new Error(`${path} -> HTTP ${res.status}`);
  return res.text();
}

/* ---------------------------------------------------------------- 지역 */

async function extractRegions() {
  const { regions: index } = await getJson('/api/world/regions/');
  console.log(`지역 ${index.length}곳, 문서를 받는 중…`);

  const regions = [];
  const failed = [];

  for (const [i, entry] of index.entries()) {
    try {
      const { document } = await getJson(`/api/world/region/${encodeURIComponent(entry.id)}/`);
      const { region, scene } = document;
      regions.push({
        id: region.id,
        name: region.name ?? entry.name,
        kind: region.kind,
        world: region.id.split(':')[0],
        look: region.look,
        scene: scene?.id ?? null,
        preview: scene?.preview ?? null,
        spawn: region.spawn ?? null,
        walkBounds: region.walkBounds ?? null,
        maxAvatars: region.maxAvatars ?? null,
        exits: (region.exits ?? []).map((e) => ({
          id: e.id,
          to: e.to,
          label: e.label,
          direction: e.direction,
        })),
        facilities: region.facilities ?? [],
        seats: region.seats ?? [],
      });
    } catch (err) {
      failed.push({ id: entry.id, error: String(err.message) });
    }

    if ((i + 1) % 25 === 0) console.log(`  ${i + 1}/${index.length}`);
    await sleep(POLITE_DELAY_MS);
  }

  // 어디로도 이어지지 않는 출구는 지도를 그릴 때 끊긴 선이 된다. 미리 찾아둔다.
  const known = new Set(regions.map((r) => r.id));
  const danglingExits = regions.flatMap((r) =>
    r.exits.filter((e) => !known.has(e.to)).map((e) => ({ from: r.id, to: e.to, label: e.label })),
  );

  return {
    source: `${ORIGIN}/api/world/region/<id>/`,
    fetchedAt: new Date().toISOString(),
    count: regions.length,
    danglingExits,
    failed,
    regions,
  };
}

/* ---------------------------------------------------------------- 번들 */

/**
 * index.html 이 불러오는 자바스크립트 번들과, 그 번들이 라우트별로 지연 로드하는
 * 하위 청크까지 전부 받아 하나로 잇는다.
 *
 * `index.html` 에는 진입 번들(entry chunk) 하나만 `<script>` 로 걸려 있다. 가구
 * 리그·방 스프라이트처럼 특정 화면에서만 쓰는 데이터는 그 진입 번들이
 * `import()` 로 지연 로드하는 하위 청크 안에 있다. 진입 번들 텍스트 안에 그
 * 청크들의 파일명(`<이름>-<해시>.js`)이 문자열로 그대로 박혀 있어서, 거기서
 * 찾아 한 단계만 더 받으면 충분하다. 해시는 배포마다 바뀌므로 파일명을
 * 하드코딩하지 않고 매번 새로 찾는다.
 */
async function fetchBundles() {
  const html = await getText('/');
  const entryPaths = [...new Set([...html.matchAll(/["'](\/assets\/[^"']+\.js)["']/g)].map((m) => m[1]))];
  if (entryPaths.length === 0) throw new Error('index.html 에서 번들을 찾지 못했어요.');

  console.log(`진입 번들 ${entryPaths.length}개 내려받는 중…`);
  const entryTexts = [];
  for (const path of entryPaths) {
    entryTexts.push(await getText(path));
    await sleep(POLITE_DELAY_MS);
  }

  // 진입 번들 텍스트에서 지연 청크 파일명을 찾는다. 이미 받은 건 다시 안 받는다.
  const chunkNames = new Set();
  for (const text of entryTexts) {
    for (const m of text.matchAll(/[A-Za-z0-9_$-]+-[A-Za-z0-9_-]{8}\.js/g)) chunkNames.add(m[0]);
  }
  const lazyPaths = [...chunkNames]
    .map((name) => `/assets/${name}`)
    .filter((path) => !entryPaths.includes(path));

  console.log(`지연 청크 ${lazyPaths.length}개 내려받는 중…`);
  const lazyTexts = [];
  for (const path of lazyPaths) {
    lazyTexts.push(await getText(path));
    await sleep(POLITE_DELAY_MS);
  }

  const source = [...entryPaths, ...lazyPaths];
  return { source, text: [...entryTexts, ...lazyTexts].join('\n') };
}

/**
 * 아이템 썸네일 주소를 모은다.
 *
 * 번들 안에 세 가지 형태로 흩어져 있다. 묶음 키가 다를 뿐 전부 같은 portrait.png 를 가리킨다.
 *   1. "head:8:401170": { … "portrait": "…" }        2002년 판 아바타
 *   2. { classNumber: 900, style: 12, … portrait: `…` }  가구
 *   3. { id: 500101, name: `수달 머리`, … portrait: `…` }  나중에 추가된 것들
 */
function extractImages(bundle) {
  const byClassStyle = {};
  const byStyle = {};

  for (const m of bundle.matchAll(/"[a-z]+:(\d+):(\d+)":\{[^{}]*?"portrait":"([^"]+)"/g)) {
    byClassStyle[`${m[1]}:${m[2]}`] = m[3];
  }
  for (const m of bundle.matchAll(/classNumber:(\d+),style:(\d+)[^{}]*?portrait:`([^`]+)`/g)) {
    byClassStyle[`${m[1]}:${m[2]}`] = m[3];
  }
  for (const m of bundle.matchAll(/\{id:(\d{3,}),name:`[^`]*`[^{}]*?portrait:`([^`]+)`/g)) {
    byStyle[m[1]] = m[2];
  }

  return { byClassStyle, byStyle };
}

/**
 * 판매처별 취급 품목(SKU)을 모은다.
 *
 * 백화점 카탈로그(`/api/department-products/`)에 안 잡히는 판매처가 있어서, 번들에
 * 박혀 있는 목록으로 메운다. 그래도 재고를 서버가 들고 있는 판매처는 비어 있다.
 */
/**
 * 번들에 통째로 박혀 있는 아이템 정의. `{sku, kind, name, price, item_type}` 꼴.
 *
 * 백화점 카탈로그(`/api/department-products/`)에 안 잡히는 특수 아이템(예: 얼음 상자)이
 * 여기 이름·가격과 함께 들어 있다. SKU 문자열로 자판기 품목과 이어 붙인다.
 */
function extractItemDefs(bundle) {
  const defs = {};
  const re = /\{sku:`([^`]+)`,kind:`([^`]+)`,name:`([^`]+)`,price:([0-9e.]+),item_type:`([^`]+)`\}/g;
  for (const m of bundle.matchAll(re)) {
    defs[m[1]] = {
      sku: m[1],
      kind: m[2],
      name: m[3],
      price: Math.round(Number(m[4])),
      itemType: m[5],
    };
  }
  return defs;
}

/**
 * 번들에 이름이 붙어 있는 모든 아바타/아이템 부품.
 *
 * 백화점에서 파는 565개 말고도, 옛 머리·장식 등 "존재하지만 지금은 안 파는" 부품이
 * 수백 개 더 들어 있다. 여기서는 전부 긁어 두고, 어느 것이 실제 판매품인지는
 * 앱에서 카탈로그(products.json)와 맞춰 가린다.
 *
 * style 번호를 열쇠로 쓴다. 생김새(style)가 같으면 같은 부품이다.
 */
function extractAllItems(bundle) {
  // 외형 키 "head:8:10175" → 그 style 의 종류와 classNumber.
  const kindOf = {};
  const classOf = {};
  for (const m of bundle.matchAll(/"(head|item|body):(\d+):(\d+)"/g)) {
    const style = Number(m[3]);
    kindOf[style] = { head: "head", item: "accessory", body: "body" }[m[1]];
    classOf[style] = Number(m[2]);
  }

  const byStyle = {};
  const put = (classNumber, style, name, portrait) => {
    const cur = byStyle[style];
    if (!cur) byStyle[style] = { style, name, classNumber, portrait: portrait ?? null };
    else if (portrait && !cur.portrait) cur.portrait = portrait;
  };

  // {id:`8-10`,classNumber:8,style:10,name:`머리`,…portrait:`…`}
  for (const m of bundle.matchAll(
    /\{id:`[\w-]+`,classNumber:(\d+),style:(\d+),name:`([^`]+)`(?:[^{}]*?portrait:`([^`]+)`)?/g,
  )) {
    put(Number(m[1]), Number(m[2]), m[3], m[4]);
  }
  // {id:500101,name:`수달 머리`,…portrait:`…`}  (classNumber 는 외형 키에서 채운다)
  for (const m of bundle.matchAll(/\{id:(\d{3,}),name:`([^`]+)`(?:[^{}]*?portrait:`([^`]+)`)?/g)) {
    const style = Number(m[1]);
    if (!byStyle[style]) put(classOf[style] ?? null, style, m[2], m[3]);
  }

  return Object.values(byStyle).map((it) => ({
    style: it.style,
    name: it.name,
    classNumber: it.classNumber,
    kind: kindOf[it.style] ?? null,
    portrait: it.portrait,
  }));
}

/* ------------------------------------------------------- 가구 리그 */

/**
 * 가구·소품 리그 레지스트리를 뽑는다.
 *
 * 번들에 `prepare_furniture_assets.py` 가 만든 목록이 있다. 이름과 달리 가구만
 * 있는 게 아니다 — 머리(class 8) 20개, 장식(116) 29개, 가구(900) 17개, 얼음
 * 상자(901) 1개, 소품·수납이 나머지다. 방에 놓을 수 있는 것만 쓰는 건 앱에서
 * 카탈로그와 맞춰 가린다.
 *
 * 항목마다 `name` 다음에 `resource` 같은 부가 필드가 끼기도 해서 `metadata` 까지
 * 객체 경계(`{}`)를 넘지 않는 선에서 느슨하게 건너뛴다. 그런데 class 116 은 이
 * 리그 말고도 "2002년 판 아바타 장식" 더미(98개)가 같은 모양으로 섞여 있어서,
 * `metadata` 경로 접두사(`attachment-rigs`/`furniture`/`ice-chest`)로 리그
 * 소속만 추려내야 정확히 93개가 나온다.
 */
function extractFurniture(bundle) {
  const items = {};
  const re =
    /id:`(\d+)-(\d+)`,classNumber:(\d+),style:(\d+),name:`([^`]*)`[^{}]*?metadata:`([^`]*)`[^{}]*?portrait:`([^`]*)`/g;
  const isRegistryMetadata = (path) => /^\/data\/(attachment-rigs|furniture|ice-chest)\//.test(path);
  for (const m of bundle.matchAll(re)) {
    const metadata = m[6];
    if (!isRegistryMetadata(metadata)) continue;
    const classNumber = Number(m[3]);
    const style = Number(m[4]);
    items[`${classNumber}:${style}`] = {
      classNumber,
      style,
      name: m[5],
      metadata,
      portrait: m[7],
    };
  }
  return items;
}

/* --------------------------------------------- 방 벽지·바닥·문 */

/**
 * 1칸 빌라 방을 조립할 스프라이트 정의를 뽑는다.
 *
 * 바닥·문은 번들의 `house:{floor:…,door:…}` 에 있고, 벽지는 `base:214:f0` 를
 * 따로 가리킨다. 바닥은 base + mask 쌍이라 마스크 리컬러가 되고, 벽지는
 * 마스크가 없어 밝기 리컬러로 간다.
 *
 * 벽지는 번들에 크기 정보가 없어서 2026-12-01 HAR 로 실측한 231x210 을 하드코딩한다.
 * 바닥·문 크기는 하드코딩이 아니라 번들의 `width`/`height` 필드를 regex 로 직접
 * 캡처한 값이다(현재 640x152, 88x210).
 */
function extractHouseSurfaces(bundle) {
  // house:{floor:{sprite:`…`,image:`…`,width:640,height:152,defaults:[…]},door:{…}}
  const houseRe =
    /house:\{floor:\{sprite:`([^`]+)`,image:`([^`]+)`,width:(\d+),height:(\d+),defaults:\[([^\]]+)\][^}]*\},door:\{sprite:`([^`]+)`,image:`([^`]+)`,width:(\d+),height:(\d+),defaults:\[([^\]]+)\]/;
  const h = houseRe.exec(bundle);
  if (!h) throw new Error('house 바닥·문 정의를 번들에서 못 찾음');

  const nums = (s) => s.split(',').map(Number);
  const floorImage = h[2];

  // 바닥 마스크: 색 리소스 레지스트리에 base/mask 쌍으로 들어 있다.
  const maskRe = new RegExp(
    `"${floorImage.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}":\\{"base":"[^"]+","mask":"([^"]+)"`,
  );
  const maskHit = maskRe.exec(bundle);

  // 벽지: sprite 가 base:214:f0 이고 defaults 를 든 객체.
  const wallRe = /sprite:`(base:214:f0)`,defaults:\[([^\]]+)\]/;
  const w = wallRe.exec(bundle);
  if (!w) throw new Error('벽지(base:214:f0) 정의를 번들에서 못 찾음');

  const wallImgRe = /"base:214:f0":\{"image":"([^"]+)"/;
  const wi = wallImgRe.exec(bundle);
  if (!wi) throw new Error('벽지 이미지 경로를 번들에서 못 찾음');

  return {
    wall: {
      sprite: w[1],
      image: wi[1],
      mask: null,
      width: 231,
      height: 210,
      defaults: nums(w[2]),
    },
    floor: {
      sprite: h[1],
      image: floorImage,
      mask: maskHit ? maskHit[1] : null,
      width: Number(h[3]),
      height: Number(h[4]),
      defaults: nums(h[5]),
    },
    door: {
      sprite: h[6],
      image: h[7],
      mask: null,
      width: Number(h[8]),
      height: Number(h[9]),
      defaults: nums(h[10]),
    },
  };
}

function extractVendors(bundle, facilityNames) {
  const vendors = {};
  const rejected = new Set();

  for (const m of bundle.matchAll(/productSkus:\[((?:`[^`]*`,?)*)\]/g)) {
    const skus = [...m[1].matchAll(/`([^`]*)`/g)].map((x) => x[1]);
    // 객체 시작을 거슬러 찾을 수 없으니, 바로 앞에 나온 name/kind 를 그 시설의 것으로 본다.
    const back = bundle.slice(Math.max(0, m.index - 2500), m.index);
    const names = [...back.matchAll(/name:`([^`]+)`/g)];
    const kinds = [...back.matchAll(/kind:`([^`]+)`/g)];
    const name = names.at(-1)?.[1];
    if (!name) continue;

    // 앞에서 주운 이름이 엉뚱한 객체 것일 수 있다. 실제로 지도에 있는 시설 이름일
    // 때만 받아들인다. 아니면 있지도 않은 판매처를 만들어 내게 된다.
    if (!facilityNames.has(name)) {
      rejected.add(name);
      continue;
    }

    const entry = (vendors[name] ??= { kind: kinds.at(-1)?.[1] ?? null, skus: [] });
    for (const sku of skus) if (!entry.skus.includes(sku)) entry.skus.push(sku);
  }

  return { vendors, rejected: [...rejected] };
}

/**
 * 공식 "리전 지도"(#map)의 배치.
 *
 * 좌표는 계산된 게 아니라 번들에 손으로 박혀 있다. 지역마다 `[id, column, row, major]`
 * 꼴의 격자 좌표가 있고(네 번째가 true 면 큰길), 길이 꺾이는 구간은 따로
 * `[a, b, [[column, row], …]]` 로 중간점을 준다.
 *
 * 바깥 거리만 좌표가 있다(실내는 공식 지도가 안 그린다). 못 받은 지역은 우리가
 * 이어진 바깥 노드 옆에 붙이므로 여기서는 있는 것만 가져온다.
 */
function extractMapLayout(bundle, knownIds) {
  // 최소화된 자바스크립트는 0.5 를 .5 로 쓴다. JSON 으로 읽으려면 0 을 붙여야 한다.
  const fixNumbers = (text) => text.replace(/(^|[[,])(-?)\.(\d)/g, '$1$20.$3');
  const toJson = (text) =>
    JSON.parse(fixNumbers(text.replace(/`/g, '"').replace(/!0/g, 'true').replace(/!1/g, 'false')));

  /** start 의 '[' 와 짝이 맞는 ']' 까지 잘라낸다. */
  const balanced = (text, start) => {
    let depth = 0;
    for (let i = start; i < text.length; i += 1) {
      if (text[i] === '[') depth += 1;
      else if (text[i] === ']' && (depth -= 1) === 0) return text.slice(start, i + 1);
    }
    return null;
  };

  const nodes = [];
  const seen = new Set();
  for (const m of bundle.matchAll(/\[`([^`]+)`,(-?[\d.]+),(-?[\d.]+)(,!0)?\]/g)) {
    const [, id, column, row, major] = m;
    if (!knownIds.has(id) || seen.has(id)) continue;
    seen.add(id);
    nodes.push({ id, column: Number(column), row: Number(row), major: major !== undefined });
  }
  if (nodes.length < 40) throw new Error('지도 배치를 못 찾음 — 번들 구조가 바뀌었을 수 있다.');

  const bendStart = bundle.search(/\[\[`[^`]+`,`[^`]+`,\[\[/);
  const bends =
    bendStart === -1
      ? []
      : toJson(balanced(bundle, bendStart))
          .filter(([a, b]) => knownIds.has(a) && knownIds.has(b))
          .map(([a, b, points]) => ({ a, b, points: points.map(([column, row]) => ({ column, row })) }));

  const columns = Math.max(...nodes.map((n) => n.column)) + 1;
  const rows = Math.max(...nodes.map((n) => n.row)) + 1;
  return { grid: { columns, rows }, nodes, bends };
}

/* ---------------------------------------------------------------- 실행 */

await mkdir(OUT_DIR, { recursive: true });

const regions = await extractRegions();
await writeFile(join(OUT_DIR, 'regions.json'), JSON.stringify(regions, null, 2) + '\n', 'utf8');
console.log(`\n지역 ${regions.count}곳 → lib/data/regions.json`);
if (regions.danglingExits.length) console.log(`  끊긴 출구 ${regions.danglingExits.length}개`);
if (regions.failed.length) console.log(`  실패 ${regions.failed.length}곳:`, regions.failed);

const { source, text } = await fetchBundles();
const fetchedAt = new Date().toISOString();

const images = extractImages(text);
await writeFile(
  join(OUT_DIR, 'images.json'),
  JSON.stringify({ source, fetchedAt, ...images }, null, 2) + '\n',
  'utf8',
);
console.log(
  `아이템 이미지 ${Object.keys(images.byClassStyle).length + Object.keys(images.byStyle).length}건 → lib/data/images.json`,
);

const allItems = extractAllItems(text);
await writeFile(
  join(OUT_DIR, 'bundle-items.json'),
  JSON.stringify({ source, fetchedAt, count: allItems.length, items: allItems }, null, 2) + '\n',
  'utf8',
);
console.log(`번들 아이템 ${allItems.length}개 → lib/data/bundle-items.json`);

// 가구 리그·방 표면 둘 다 뽑아서 검증까지 마친 뒤에만 쓴다. 번들 구조가 바뀌어
// 하나라도 비거나 못 찾으면 여기서 멈추고, lib/data 의 기존 파일은 그대로 둔다 —
// 빈 결과로 멀쩡한 파일을 덮어쓰는 것보다 스크립트가 시끄럽게 죽는 게 낫다.
const furniture = extractFurniture(text);
if (Object.keys(furniture).length === 0) {
  throw new Error('가구·소품 리그를 하나도 못 찾음 — 번들 구조가 바뀌었을 수 있다.');
}
const surfaces = extractHouseSurfaces(text);

await writeFile(
  join(OUT_DIR, 'furniture.json'),
  JSON.stringify(
    {
      source,
      fetchedAt,
      count: Object.keys(furniture).length,
      items: furniture,
    },
    null,
    2,
  ) + '\n',
  'utf8',
);
console.log(`가구·소품 리그 ${Object.keys(furniture).length}개`);

await writeFile(
  join(OUT_DIR, 'house-surfaces.json'),
  JSON.stringify({ source, fetchedAt, ...surfaces }, null, 2) + '\n',
  'utf8',
);
console.log('방 벽지·바닥·문 정의 저장');

const mapLayout = extractMapLayout(text, new Set(regions.regions.map((r) => r.id)));
await writeFile(
  join(OUT_DIR, 'map-layout.json'),
  JSON.stringify({ source, fetchedAt, ...mapLayout }, null, 2) + '\n',
  'utf8',
);
console.log(
  `공식 지도 배치 ${mapLayout.nodes.length}곳(큰길 ${mapLayout.nodes.filter((n) => n.major).length}) · 꺾임 ${mapLayout.bends.length}개 → lib/data/map-layout.json`,
);

const facilityNames = new Set(regions.regions.flatMap((r) => r.facilities.map((f) => f.name)));
const { vendors, rejected } = extractVendors(text, facilityNames);
const itemDefs = extractItemDefs(text);
await writeFile(
  join(OUT_DIR, 'vendors.json'),
  JSON.stringify({ source, fetchedAt, vendors, itemDefs }, null, 2) + '\n',
  'utf8',
);
console.log(`판매처 품목 ${Object.keys(vendors).length}곳, SKU 정의 ${Object.keys(itemDefs).length}개 → lib/data/vendors.json`);
if (rejected.length) console.log(`  시설로 확인 안 돼 버린 이름: ${rejected.join(', ')}`);
