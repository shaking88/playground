// 퍼니즈 시티 게임 데이터 추출기
//
//   node app/glass-city/scripts/extract.mjs
//
// 세 가지를 받아 lib/data/ 에 저장한다.
//   regions.json  지역과 출구, 시설 (공개 API)
//   images.json   아이템 썸네일 주소 (클라이언트 번들에서 추출)
//   vendors.json  백화점 카탈로그에 없는 판매처의 품목 (번들에서 추출)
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

/** index.html 이 불러오는 자바스크립트 번들을 전부 받아 하나로 잇는다. */
async function fetchBundles() {
  const html = await getText('/');
  const paths = [...html.matchAll(/["'](\/assets\/[^"']+\.js)["']/g)].map((m) => m[1]);
  const unique = [...new Set(paths)];
  if (unique.length === 0) throw new Error('index.html 에서 번들을 찾지 못했어요.');

  console.log(`번들 ${unique.length}개 내려받는 중…`);
  const parts = [];
  for (const path of unique) {
    parts.push(await getText(path));
    await sleep(POLITE_DELAY_MS);
  }
  return { source: unique, text: parts.join('\n') };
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
