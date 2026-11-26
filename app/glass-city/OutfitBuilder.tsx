"use client";

import { useMemo, useState } from "react";
import styles from "./glass-city.module.css";
import AvatarStage from "./AvatarStage";
import ItemCombobox from "./ItemCombobox";
import ShoppingCart from "./ShoppingCart";
import { ALL_ITEMS, HAIR_SPRAYS, BODY_SPRAYS } from "./lib/game-data";
import type { CatalogItem, HairSpray } from "./lib/game-data";
import {
  accessoryHeadSlot,
  accessorySupportsSpray,
  bodySupportsSpray,
  headSupportsSpray,
  isHoldable,
  partCoords,
} from "./lib/avatar";
import type { BodyPart, HeadPart } from "./lib/avatar";

interface Slot {
  key: string;
  label: string;
  /** 이 슬롯 후보를 고르는 기준. kind 목록 또는 "held"(손에 드는 것). */
  kinds: string[] | "held";
  /** 장식 슬롯이면 붙는 머리 자리(0 정수리 · 1 눈 · 2 턱/목). */
  anchor?: number;
}

// 장식은 머리 자리마다 하나씩, 총 3개만 낄 수 있다(모자·안경·목걸이).
const SLOTS: Slot[] = [
  { key: "head", label: "머리", kinds: ["head"] },
  { key: "body", label: "몸", kinds: ["body"] },
  { key: "accHead", label: "머리 장식", kinds: ["accessory"], anchor: 0 },
  { key: "accEyes", label: "눈·귀 장식", kinds: ["accessory"], anchor: 1 },
  { key: "accNeck", label: "목·옷 장식", kinds: ["accessory"], anchor: 2 },
  { key: "hand", label: "손", kinds: "held" },
];

// 코디에 쓸 후보는 "살 수 있는" 것만. 종류별로 미리 갈라 둔다.
const BY_KIND = new Map<string, CatalogItem[]>();
for (const item of ALL_ITEMS) {
  if (item.notSold) continue;
  const list = BY_KIND.get(item.kind) ?? BY_KIND.set(item.kind, []).get(item.kind)!;
  list.push(item);
}
for (const list of BY_KIND.values()) list.sort((a, b) => a.name.localeCompare(b.name));

// 장식을 머리 자리(0 정수리 / 1 눈·귀 / 2 목·옷)별로 미리 갈라 둔다.
const ACCESSORY_BY_ANCHOR: Record<number, CatalogItem[]> = { 0: [], 1: [], 2: [] };
for (const item of BY_KIND.get("accessory") ?? []) {
  const c = partCoords(item);
  if (!c) continue;
  const anchor = accessoryHeadSlot(c.style, item.name);
  (ACCESSORY_BY_ANCHOR[anchor] ?? ACCESSORY_BY_ANCHOR[0]).push(item);
}

// 손에 드는 것: 물건·수납·종이·주사위.
const HELD_OPTIONS = ALL_ITEMS.filter((i) => !i.notSold && isHoldable(i)).sort((a, b) =>
  a.name.localeCompare(b.name),
);

function optionsFor(slot: Slot): CatalogItem[] {
  if (slot.kinds === "held") return HELD_OPTIONS;
  if (slot.anchor !== undefined) return ACCESSORY_BY_ANCHOR[slot.anchor] ?? [];
  return slot.kinds.flatMap((k) => BY_KIND.get(k) ?? []);
}

/** 한 색 선택 드롭다운이 가리키는 부위. */
interface ColorPart {
  part: string;
  label: string;
  list: HairSpray[];
}

/**
 * 이 슬롯에서 고를 수 있는 색 부위들.
 * 머리 = 머리색·피부색(마스크 있는 머리만), 몸 = 상의·하의·피부색, 장식 = 색(마스크 있는 장식만).
 */
function colorPartsFor(slot: Slot, item: CatalogItem | null): ColorPart[] {
  if (!item) return [];
  const c = partCoords(item);
  if (!c) return [];
  if (slot.key === "head") {
    if (!headSupportsSpray(c.classNumber, c.style)) return [];
    return [
      { part: "hair", label: "머리색", list: HAIR_SPRAYS },
      { part: "skin", label: "피부색", list: HAIR_SPRAYS },
    ];
  }
  if (slot.key === "body") {
    if (!bodySupportsSpray(c.classNumber, c.style)) return [];
    return [
      { part: "top", label: "상의색", list: BODY_SPRAYS },
      { part: "bottom", label: "하의색", list: BODY_SPRAYS },
      { part: "skin", label: "피부색", list: BODY_SPRAYS },
    ];
  }
  if (Array.isArray(slot.kinds) && slot.kinds.includes("accessory")) {
    if (!accessorySupportsSpray(c.classNumber, c.style)) return [];
    return [{ part: "color", label: "색", list: HAIR_SPRAYS }];
  }
  if (slot.kinds === "held") {
    // 손 아이템은 마스크·팔레트가 없지만 밝기 기준으로 색을 입힌다.
    return [{ part: "color", label: "색", list: BODY_SPRAYS }];
  }
  return [];
}

interface Props {
  onGoToRegion: (regionId: string) => void;
  cart: string[];
  onAddToCart: (keys: string[]) => void;
  onRemoveFromCart: (key: string) => void;
  onClearCart: () => void;
}

export default function OutfitBuilder({
  onGoToRegion,
  cart,
  onAddToCart,
  onRemoveFromCart,
  onClearCart,
}: Props) {
  const [picked, setPicked] = useState<Record<string, string>>({});
  // 색 선택: "슬롯키:부위" → 스프레이 목록 인덱스.
  const [colors, setColors] = useState<Record<string, number>>({});

  const chosen = useMemo(
    () =>
      SLOTS.map((slot) => ({ slot, item: ALL_ITEMS.find((i) => i.key === picked[slot.key]) ?? null })),
    [picked],
  );

  const chosenKeys = useMemo(
    () => chosen.map((c) => c.item?.key).filter((k): k is string => !!k),
    [chosen],
  );

  const hasAny = chosenKeys.length > 0;

  const headItem = ALL_ITEMS.find((i) => i.key === picked.head) ?? null;
  const bodyItem = ALL_ITEMS.find((i) => i.key === picked.body) ?? null;
  const handItem = ALL_ITEMS.find((i) => i.key === picked.hand) ?? null;

  const colorMapAt = (key: string, list: HairSpray[]): number[] | null => {
    const idx = colors[key];
    return idx != null ? list[idx]?.colorMap ?? null : null;
  };

  // 머리 부위별 색.
  const headSprays: Partial<Record<HeadPart, number[]>> = {};
  const hairCM = colorMapAt("head:hair", HAIR_SPRAYS);
  if (hairCM) headSprays.hair = hairCM;
  const headSkinCM = colorMapAt("head:skin", HAIR_SPRAYS);
  if (headSkinCM) headSprays.skin = headSkinCM;

  // 몸 부위별 색.
  const bodySprays: Partial<Record<BodyPart, number[]>> = {};
  for (const part of ["top", "bottom", "skin"] as BodyPart[]) {
    const cm = colorMapAt(`body:${part}`, BODY_SPRAYS);
    if (cm) bodySprays[part] = cm;
  }

  // 장식: 아이템과 색을 같은 순서로.
  const accessoryChosen = chosen.filter(
    (c) => c.item && Array.isArray(c.slot.kinds) && c.slot.kinds.includes("accessory"),
  );
  const accessoryItems = accessoryChosen.map((c) => c.item!);
  const accessorySprays = accessoryChosen.map((c) => colorMapAt(`${c.slot.key}:color`, HAIR_SPRAYS));

  // 손 아이템 색.
  const heldSpray = colorMapAt("hand:color", BODY_SPRAYS);

  function pick(slotKey: string, itemKey: string) {
    setPicked((prev) => ({ ...prev, [slotKey]: itemKey }));
  }

  function setColor(key: string, idx: number | undefined) {
    setColors((prev) => {
      const next = { ...prev };
      if (idx == null) delete next[key];
      else next[key] = idx;
      return next;
    });
  }

  return (
    <div className={styles.outfitTab}>
      <section className={styles.outfitPickers}>
        <h2 className={styles.sectionTitle}>부위별로 골라요</h2>
        {SLOTS.map((slot) => {
          const options = optionsFor(slot);
          const current = picked[slot.key] ?? "";
          const item = ALL_ITEMS.find((i) => i.key === current) ?? null;
          const colorParts = colorPartsFor(slot, item);
          return (
            <div key={slot.key} className={styles.slotBlock}>
              <div className={styles.slotRow}>
                <span className={styles.slotLabel}>{slot.label}</span>
                <div className={styles.slotPreview}>
                  {item?.swatch ? (
                    <span className={styles.swatchSm} style={{ background: item.swatch }} />
                  ) : item?.image ? (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img className={styles.slotThumb} src={item.image} alt="" loading="lazy" />
                  ) : (
                    <span className={styles.slotEmpty} />
                  )}
                </div>
                <ItemCombobox
                  options={options}
                  value={current}
                  onChange={(key) => pick(slot.key, key)}
                  placeholder={`${slot.label} 이름 검색…`}
                />
              </div>

              {colorParts.length > 0 && (
                <div className={styles.slotColors}>
                  {colorParts.map((cp) => {
                    const ckey = `${slot.key}:${cp.part}`;
                    return (
                      <label key={cp.part} className={styles.colorSelect}>
                        <span className={styles.colorSelectLabel}>{cp.label}</span>
                        <select
                          value={colors[ckey] ?? ""}
                          onChange={(e) =>
                            setColor(ckey, e.target.value === "" ? undefined : Number(e.target.value))
                          }
                        >
                          <option value="">기본</option>
                          {cp.list.map((sp, i) => (
                            <option key={sp.name} value={i}>
                              {sp.name} · {sp.price}T
                            </option>
                          ))}
                        </select>
                      </label>
                    );
                  })}
                </div>
              )}
            </div>
          );
        })}

        <h3 className={styles.sideTitle}>아바타 미리보기</h3>
        <AvatarStage
          head={headItem}
          body={bodyItem}
          accessories={accessoryItems}
          held={handItem}
          headSprays={headSprays}
          bodySprays={bodyItem ? bodySprays : null}
          accessorySprays={accessorySprays}
          heldSpray={handItem ? heldSpray : null}
        />

        {hasAny && (
          <button
            type="button"
            className={styles.primaryBtn}
            style={{ marginTop: 14, width: "100%" }}
            onClick={() => onAddToCart(chosenKeys)}
          >
            이 코디 장바구니에 담기
          </button>
        )}
      </section>

      <aside className={styles.outfitCart}>
        <ShoppingCart
          cart={cart}
          onRemove={onRemoveFromCart}
          onClear={onClearCart}
          onGoToRegion={onGoToRegion}
          embedded
        />
      </aside>
    </div>
  );
}
