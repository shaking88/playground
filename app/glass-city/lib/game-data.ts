import regionsFile from "./data/regions.json";
import productsFile from "./data/products.json";
import imagesFile from "./data/images.json";
import vendorsFile from "./data/vendors.json";
import bundleItemsFile from "./data/bundle-items.json";
import vendorStockFile from "./data/vendor-stock.json";
import type { Facility, Product, Region } from "./types";

export const REGIONS = regionsFile.regions as unknown as Region[];
export const PRODUCTS = productsFile.products as unknown as Product[];

export const REGIONS_FETCHED_AT = regionsFile.fetchedAt;
export const PRODUCTS_FETCHED_AT = productsFile.fetchedAt;

export const REGION_BY_ID = new Map(REGIONS.map((r) => [r.id, r]));

/** 자판기·가게가 놓인 자리. 아이템에서 지도로 건너뛸 때 쓴다. */
export interface MachineSpot {
  facility: Facility;
  region: Region;
}

/**
 * 자판기 이름 -> 그게 놓인 지역.
 *
 * 아이템 데이터의 `machine` 값과 지역 데이터의 시설 이름이 그대로 맞아떨어진다.
 */
export const MACHINE_SPOTS = new Map<string, MachineSpot>(
  REGIONS.flatMap((region) =>
    region.facilities.map((facility) => [facility.name, { facility, region }] as const),
  ),
);

/** 아이템이 어느 지역에서 팔리는지. 자판기 이름을 거쳐 찾는다. */
export function regionOfProduct(product: Product): Region | null {
  return MACHINE_SPOTS.get(product.machine)?.region ?? null;
}

export const PRODUCTS_BY_MACHINE = new Map<string, Product[]>();
for (const product of PRODUCTS) {
  const list = PRODUCTS_BY_MACHINE.get(product.machine);
  if (list) list.push(product);
  else PRODUCTS_BY_MACHINE.set(product.machine, [product]);
}

/** 한 지역에서 살 수 있는 물건 전부. */
export function productsInRegion(region: Region): Product[] {
  return region.facilities.flatMap((f) => PRODUCTS_BY_MACHINE.get(f.name) ?? []);
}

export const KIND_LABELS: Record<string, string> = {
  head: "머리",
  accessory: "장식",
  spray: "스프레이",
  furniture: "가구",
  body: "몸",
  object: "물건",
  container: "수납",
  paper: "종이",
  dice: "주사위",
};

export const FACILITY_LABELS: Record<string, string> = {
  shop: "가게",
  head: "머리 자판기",
  spray: "스프레이 자판기",
  body: "신체 변환기",
  bank: "은행",
  elevator: "엘리베이터",
  house: "집",
  mailbox: "우편함",
  recycler: "재활용",
};

/** 종이·주사위는 따로 분류할 만큼 많지 않아 "물건"으로 합친다. */
export function normalizeKind(kind: string): string {
  if (kind === "paper" || kind === "dice") return "object";
  return kind;
}

/**
 * 스프레이로 색을 바꿀 수 있는 종류.
 *
 * 게임의 스프레이는 몸(canType 0)·머리(1)·집(2)용으로 나뉘고, 각각 몸·머리와 착용
 * 장식·집 안의 가구와 수납을 칠한다. 그 외(물건·종이·주사위·스프레이 자신)는 못 칠한다.
 */
export const SPRAYABLE_KINDS = new Set(["head", "body", "accessory", "furniture", "container"]);

export function isSprayable(kind: string): boolean {
  return SPRAYABLE_KINDS.has(kind);
}

/** colorMap(RGB 정수 배열)에서 대표 색 하나를 뽑아 CSS 색으로. 스프레이 색 표시에 쓴다. */
export function swatchFromColorMap(colorMap: number[] | null | undefined): string | null {
  if (!colorMap || colorMap.length === 0) return null;
  // 앞 5개는 한 색의 명암 단계다. 가운데(index 2)가 대표색에 가깝다.
  const rgb = colorMap[Math.min(2, colorMap.length - 1)];
  return `#${rgb.toString(16).padStart(6, "0")}`;
}

export function kindLabel(kind: string): string {
  return KIND_LABELS[kind] ?? kind;
}

export function facilityLabel(kind: string): string {
  return FACILITY_LABELS[kind] ?? kind;
}

/* ------------------------------------------------------------- 이미지 */

const IMG_BY_CLASS_STYLE = imagesFile.byClassStyle as Record<string, string>;
const IMG_BY_STYLE = imagesFile.byStyle as Record<string, string>;

export const ASSET_ORIGIN = "https://city.funiz.com";

/** 아이템 썸네일 주소. 없으면 null. */
export function imageFor(product: Product): string | null {
  const path =
    IMG_BY_CLASS_STYLE[`${product.classNumber}:${product.style}`] ??
    IMG_BY_STYLE[String(product.style)];
  return path ? ASSET_ORIGIN + path : null;
}

/* ------------------------------------------------------------- 판매처 */

interface VendorEntry {
  kind: string | null;
  skus: string[];
}

interface ItemDef {
  sku: string;
  kind: string;
  name: string;
  price: number;
  itemType: string;
}

/** 번들에 박혀 있는 판매처별 취급 품목. 백화점 카탈로그에 없는 곳을 메운다. */
export const VENDOR_SKUS = vendorsFile.vendors as Record<string, VendorEntry>;

/** 카탈로그에 없는 특수 아이템의 이름·가격 (얼음 상자 등). SKU 문자열로 찾는다. */
const ITEM_DEFS = (vendorsFile.itemDefs ?? {}) as Record<string, ItemDef>;

/** `item_type`("901-431")에서 이미지 주소를 찾는다. */
function imageForItemType(itemType: string): string | null {
  const [cn, st] = itemType.split("-");
  const path = IMG_BY_CLASS_STYLE[`${cn}:${st}`] ?? IMG_BY_STYLE[st];
  return path ? ASSET_ORIGIN + path : null;
}

/** 물건을 파는 시설인데 카탈로그에도 번들에도 품목이 없는 곳 (재고를 서버가 들고 있다). */
const SELLING_KINDS = new Set(["shop", "head", "spray", "body", "recycler"]);

export function vendorStockUnknown(facility: Facility): boolean {
  return (
    SELLING_KINDS.has(facility.kind) &&
    !PRODUCTS_BY_MACHINE.has(facility.name) &&
    !VENDOR_SKUS[facility.name]
  );
}

/** SKU 를 카탈로그 상품으로 되돌린다. `116-1012` 처럼 숫자 꼴만 짝지을 수 있다. */
export function productForSku(sku: string): Product | null {
  const m = /^(\d+)-(\d+)$/.exec(sku);
  if (!m) return null;
  return (
    PRODUCTS.find((p) => p.classNumber === Number(m[1]) && p.style === Number(m[2])) ?? null
  );
}

/* --------------------------------------------------- 아이템 한 벌로 묶기 */

/** 한 아이템을 파는 곳 하나. 같은 물건을 여러 자판기에서 파는 일이 흔하다. */
export interface Seller {
  machine: string;
  shop: string | null;
  floor: string | null;
  region: Region | null;
  /** 이 판매처에서의 가격. null 이면 모른다. */
  price: number | null;
  /** 카탈로그에 가격이 없는 판매처. 게임에서 확인해야 한다. */
  priceUnknown: boolean;
}

export interface CatalogItem {
  key: string;
  name: string;
  kind: string;
  /** null 이면 가격을 모른다. */
  price: number | null;
  image: string | null;
  /** 스프레이처럼 그림은 공용이고 색이 본체인 아이템의 대표 색(CSS). */
  swatch: string | null;
  sellers: Seller[];
  /** 백화점·자판기 어디서도 팔지 않는 아이템(옛 머리 등). 데이터에만 존재한다. */
  notSold: boolean;
}

/** 아이템 키에서 classNumber·style 을 뽑는다. 종류별 기본 classNumber 로 보정. */
export function partCoords(
  item: CatalogItem,
): { classNumber: number; style: number } | null {
  const m = /^(\d+):(\d+):/.exec(item.key);
  if (m) return { classNumber: Number(m[1]), style: Number(m[2]) };
  // bundle:/stock: 형식은 style 만 있다. 종류로 classNumber 를 메운다.
  const m2 = /^(?:bundle|stock):(\d+):/.exec(item.key);
  if (m2) {
    const cn =
      item.kind === "head" ? 8 : item.kind === "body" ? 3 : item.kind === "accessory" ? 116 : null;
    if (cn !== null) return { classNumber: cn, style: Number(m2[1]) };
  }
  return null;
}

interface BundleItem {
  style: number;
  name: string;
  classNumber: number | null;
  kind: string | null;
  portrait: string | null;
}

function sellerAt(machine: string, product: Product | null, price: number | null = null): Seller {
  return {
    machine,
    shop: product?.shop ?? null,
    floor: product?.floor ?? null,
    region: MACHINE_SPOTS.get(machine)?.region ?? null,
    price: product?.price ?? price,
    priceUnknown: (product?.price ?? price) === null,
  };
}

const KIND_NAMES = new Set(Object.keys(KIND_LABELS));

/** `container-ice-chest` 처럼 글자로 된 SKU 에서 종류를 읽어낸다. */
function kindOfSku(sku: string): string {
  const prefix = sku.split("-")[0];
  return KIND_NAMES.has(prefix) ? prefix : "object";
}

/**
 * 아이템은 이름·종류·생김새(style)가 같으면 같은 것으로 본다.
 *
 * 스프레이는 색이 90가지가 넘는데 전부 같은 style 을 쓴다(색은 따로 입힌다).
 * 그래서 style 만으로 묶으면 모든 색이 한 줄로 뭉친다. 이름까지 넣어 가른다.
 */
function itemKey(name: string, classNumber: number, style: number): string {
  return `${classNumber}:${style}:${name}`;
}

/**
 * 아이템 한 벌. 카탈로그(565개)를 기준으로 삼되,
 *   - 같은 물건을 파는 다른 자판기를 찾아 붙이고
 *   - 카탈로그에 아예 없는 물건은 따로 추가한다.
 */
export const ALL_ITEMS: CatalogItem[] = (() => {
  const items = new Map<string, CatalogItem>();
  // 숫자 SKU(`116-1012`)로 카탈로그 아이템을 되찾기 위한 색인.
  const byStyle = new Map<string, CatalogItem[]>();

  for (const product of PRODUCTS) {
    const key = itemKey(product.name, product.classNumber, product.style);
    const existing = items.get(key);
    if (existing) {
      // 같은 물건을 다른 자판기에서도 판다. 판매처만 더한다.
      if (!existing.sellers.some((s) => s.machine === product.machine)) {
        existing.sellers.push(sellerAt(product.machine, product));
      }
      if (existing.price !== null && product.price < existing.price) existing.price = product.price;
      continue;
    }
    const item: CatalogItem = {
      key,
      name: product.name,
      kind: normalizeKind(product.kind),
      price: product.price,
      image: imageFor(product),
      swatch: product.kind === "spray" ? swatchFromColorMap(product.colorMap) : null,
      sellers: [sellerAt(product.machine, product)],
      notSold: false,
    };
    items.set(key, item);
    const styleKey = `${product.classNumber}-${product.style}`;
    (byStyle.get(styleKey) ?? byStyle.set(styleKey, []).get(styleKey)!).push(item);
  }

  for (const [machine, vendor] of Object.entries(VENDOR_SKUS)) {
    const inCatalog = PRODUCTS_BY_MACHINE.has(machine);
    for (const sku of vendor.skus) {
      // 숫자 SKU 는 카탈로그 아이템을 가리킨다. 그 물건들에 이 자판기를 더한다.
      const numeric = /^\d+-\d+$/.test(sku) ? byStyle.get(sku) : undefined;
      if (numeric && numeric.length > 0) {
        for (const item of numeric) {
          if (!item.sellers.some((s) => s.machine === machine)) {
            item.sellers.push(sellerAt(machine, null));
          }
        }
        continue;
      }
      // 카탈로그가 덮는 자판기면 품목이 이미 들어 있다.
      if (inCatalog || items.has(sku)) continue;

      // 번들에 완전한 정의(이름·가격·이미지)가 있으면 그걸로. 없으면 "이름 미상".
      const def = ITEM_DEFS[sku];
      items.set(sku, {
        key: sku,
        name: def?.name ?? sku,
        kind: normalizeKind(def?.kind ?? kindOfSku(sku)),
        price: def?.price ?? null,
        image: def ? imageForItemType(def.itemType) : null,
        swatch: null,
        sellers: [sellerAt(machine, null, def?.price ?? null)],
        notSold: false,
      });
    }
  }

  // 게임에서 직접 자판기를 돌려 확인한 재고(서버가 쥔 것). 같은 머리를 백화점보다
  // 싸게 파는 곳 등. style 로 카탈로그 아이템을 찾아 판매처로 더한다.
  const stock = (vendorStockFile.stock ?? {}) as Record<
    string,
    { region: string; items: { style: number; name: string; kind: string; price: number }[] }
  >;
  const byItemStyle = new Map<number, CatalogItem[]>();
  for (const item of items.values()) {
    const st = Number(item.key.split(":")[1]);
    if (!Number.isNaN(st)) (byItemStyle.get(st) ?? byItemStyle.set(st, []).get(st)!).push(item);
  }
  for (const [machine, entry] of Object.entries(stock)) {
    const region = REGION_BY_ID.get(entry.region) ?? null;
    for (const stk of entry.items) {
      const seller: Seller = {
        machine,
        shop: null,
        floor: null,
        region,
        price: stk.price,
        priceUnknown: false,
      };
      const matches = byItemStyle.get(stk.style);
      if (matches && matches.length > 0) {
        for (const item of matches) {
          if (item.sellers.some((s) => s.machine === machine)) continue;
          item.sellers.push(seller);
          if (item.price === null || stk.price < item.price) item.price = stk.price;
        }
      } else {
        // 카탈로그에 없던 아이템이면 새로 넣는다.
        const key = `stock:${stk.style}:${stk.name}`;
        if (!items.has(key)) {
          items.set(key, {
            key,
            name: stk.name,
            kind: normalizeKind(stk.kind),
            price: stk.price,
            image: imageForItemType(`8-${stk.style}`),
            swatch: null,
            sellers: [seller],
            notSold: false,
          });
        }
      }
    }
  }

  // 번들엔 있지만 어디서도 안 파는 아이템(옛 머리 등)을 끝에 더한다.
  // 카탈로그에 이미 있는 style 은 뺀다.
  const soldStyles = new Set(PRODUCTS.map((p) => p.style));
  const bundleItems = (bundleItemsFile.items ?? []) as BundleItem[];
  for (const it of bundleItems) {
    if (soldStyles.has(it.style) || !it.kind) continue;
    const key = `bundle:${it.style}:${it.name}`;
    if (items.has(key)) continue;
    items.set(key, {
      key,
      name: it.name,
      kind: normalizeKind(it.kind),
      price: null,
      image: it.portrait ? ASSET_ORIGIN + it.portrait : null,
      swatch: null,
      sellers: [],
      notSold: true,
    });
  }

  return [...items.values()];
})();

/** 두 곳 이상에서 파는 아이템. */
export const MULTI_SELLER_ITEMS = ALL_ITEMS.filter((i) => i.sellers.length > 1);

export const ALL_KINDS = [...new Set(ALL_ITEMS.map((i) => i.kind))].sort(
  (a, b) =>
    ALL_ITEMS.filter((i) => i.kind === b).length - ALL_ITEMS.filter((i) => i.kind === a).length,
);

export const ALL_SHOPS = [
  ...new Set(ALL_ITEMS.flatMap((i) => i.sellers.map((s) => s.shop ?? s.machine))),
].sort();
export const ALL_FLOORS = [...new Set(PRODUCTS.map((p) => p.floor))].sort();
export const MAX_PRICE = Math.max(...PRODUCTS.map((p) => p.price));

/** 머리용 스프레이 한 종류. 색 스와치와 머리에 입힐 colorMap. */
export interface HairSpray {
  /** 카탈로그 아이템 키. 장바구니에 담으려면 CatalogItem.key 와 같아야 한다. */
  key: string;
  name: string;
  price: number;
  swatch: string | null;
  colorMap: number[];
  region: Region | null;
}

function spraysFor(suffix: string): HairSpray[] {
  return PRODUCTS.filter((p) => p.kind === "spray" && p.name.includes(suffix) && p.colorMap)
    .map((p) => ({
      // 키는 접미사를 떼기 전 원본 이름으로 만든다 — ALL_ITEMS 가 그 이름으로 키를 만든다.
      key: itemKey(p.name, p.classNumber, p.style),
      name: p.name.replace(new RegExp(`\\s*\\(${suffix}\\)\\s*`), ""),
      price: p.price,
      swatch: swatchFromColorMap(p.colorMap),
      colorMap: p.colorMap as number[],
      region: regionOfProduct(p),
    }))
    .sort((a, b) => a.name.localeCompare(b.name));
}

/** 머리용 스프레이 목록(머리 색 바꾸기용). */
export const HAIR_SPRAYS: HairSpray[] = spraysFor("머리용");

/** 몸용 스프레이 목록(상의·하의·피부 색 바꾸기용). */
export const BODY_SPRAYS: HairSpray[] = spraysFor("몸용");

/** 집용 스프레이. 벽지·바닥·바닥에 놓인 물건을 칠한다(canType 2). */
export const HOME_SPRAYS: HairSpray[] = spraysFor("집용");
