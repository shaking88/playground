"use client";

import { useEffect, useMemo, useState } from "react";
import styles from "./glass-city.module.css";
import AvatarStage from "./AvatarStage";
import AvatarThumb from "./AvatarThumb";
import ItemCombobox from "./ItemCombobox";
import ShoppingCart from "./ShoppingCart";
import { ALL_ITEMS, HAIR_SPRAYS, BODY_SPRAYS, partCoords } from "./lib/game-data";
import type { CatalogItem, HairSpray } from "./lib/game-data";
import {
  accessoryHeadSlot,
  accessorySupportsSpray,
  bodySupportsSpray,
  headSupportsSpray,
  isHoldable,
} from "./lib/avatar";
import { SLOTS, buildRenderOptions, outfitName } from "./lib/outfit";
import type { Slot } from "./lib/outfit";
import type { CartLine } from "./lib/room";

// 코디는 미리보기라 살 수 없는 아이템(옛 머리 등)도 입혀 본다. 종류별로 미리 갈라 둔다.
const BY_KIND = new Map<string, CatalogItem[]>();
for (const item of ALL_ITEMS) {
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
const HELD_OPTIONS = ALL_ITEMS.filter((i) => isHoldable(i)).sort((a, b) =>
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

/** 저장한 코디 한 벌. */
interface SavedOutfit {
  id: string;
  name: string;
  picked: Record<string, string>;
  colors: Record<string, number>;
}

const SAVED_KEY = "glass-city:outfits";

function loadSaved(): SavedOutfit[] {
  try {
    const raw = localStorage.getItem(SAVED_KEY);
    if (!raw) return [];
    const list = JSON.parse(raw);
    return Array.isArray(list) ? list : [];
  } catch {
    return [];
  }
}

interface Props {
  onGoToRegion: (regionId: string) => void;
  cart: CartLine[];
  /** 장바구니 키별로 "손으로 담은" 수량만. source가 both인 줄에서 몫을 가르는 데 쓴다. */
  manualQty: Map<string, number>;
  /** 집용 스프레이별로 칠한 횟수. ShoppingCart 에 그대로 넘겨 보여준다. */
  sprayUsage: { key: string; times: number }[];
  onAddToCart: (keys: string[]) => void;
  onRemoveFromCart: (key: string) => void;
  onChangeQty: (key: string, qty: number) => void;
  onClearCart: () => void;
}

export default function OutfitBuilder({
  onGoToRegion,
  cart,
  manualQty,
  sprayUsage,
  onAddToCart,
  onRemoveFromCart,
  onChangeQty,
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

  // 아바타 렌더 옵션(미리보기용). 저장 썸네일과 같은 변환을 쓴다.
  const renderOpts = useMemo(() => buildRenderOptions(picked, colors), [picked, colors]);

  // 저장한 코디(브라우저 localStorage).
  const [saved, setSaved] = useState<SavedOutfit[]>([]);
  useEffect(() => {
    // 마운트 후 localStorage 에서 불러온다(SSR 하이드레이션 불일치 방지).
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setSaved(loadSaved());
  }, []);

  function persist(list: SavedOutfit[]) {
    setSaved(list);
    try {
      localStorage.setItem(SAVED_KEY, JSON.stringify(list));
    } catch {
      /* 사생활 모드 등에서 저장 실패 시 무시 */
    }
  }

  function saveCurrent() {
    const outfit: SavedOutfit = {
      id: Date.now().toString(36),
      name: outfitName(picked),
      picked: { ...picked },
      colors: { ...colors },
    };
    persist([outfit, ...saved].slice(0, 30));
  }

  function removeSaved(id: string) {
    persist(saved.filter((o) => o.id !== id));
  }

  function loadOutfit(o: SavedOutfit) {
    setPicked({ ...o.picked });
    setColors({ ...o.colors });
  }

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
        <AvatarStage opts={renderOpts} />

        {hasAny && (
          <div className={styles.outfitActions}>
            <button type="button" className={styles.secondaryBtn} onClick={saveCurrent}>
              코디 저장
            </button>
            <button type="button" className={styles.primaryBtn} onClick={() => onAddToCart(chosenKeys)}>
              장바구니에 담기
            </button>
          </div>
        )}

        {saved.length > 0 && (
          <div className={styles.savedBox}>
            <h3 className={styles.sideTitle}>저장한 코디</h3>
            <div className={styles.savedList}>
              {saved.map((o) => (
                <figure key={o.id} className={styles.savedCard}>
                  <button
                    type="button"
                    className={styles.savedThumbBtn}
                    onClick={() => loadOutfit(o)}
                    title="불러오기"
                  >
                    <AvatarThumb opts={buildRenderOptions(o.picked, o.colors)} />
                  </button>
                  <figcaption className={styles.savedName}>{o.name}</figcaption>
                  <button
                    type="button"
                    className={styles.savedDelete}
                    onClick={() => removeSaved(o.id)}
                    title="삭제"
                  >
                    ×
                  </button>
                </figure>
              ))}
            </div>
          </div>
        )}
      </section>

      <aside className={styles.outfitCart}>
        <ShoppingCart
          cart={cart}
          manualQty={manualQty}
          sprayUsage={sprayUsage}
          onRemove={onRemoveFromCart}
          onChangeQty={onChangeQty}
          onClear={onClearCart}
          onGoToRegion={onGoToRegion}
          embedded
        />
      </aside>
    </div>
  );
}
