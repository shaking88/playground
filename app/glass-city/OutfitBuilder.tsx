"use client";

import { useMemo, useState } from "react";
import styles from "./glass-city.module.css";
import AvatarCanvas from "./AvatarCanvas";
import ItemCombobox from "./ItemCombobox";
import ShoppingCart from "./ShoppingCart";
import { ALL_ITEMS, HAIR_SPRAYS, BODY_SPRAYS } from "./lib/game-data";
import type { CatalogItem } from "./lib/game-data";
import { headSupportsSpray, isHoldable, partCoords } from "./lib/avatar";
import type { BodyPart } from "./lib/avatar";

// 몸 스프레이로 칠할 수 있는 세 부위.
const BODY_SPRAY_PARTS: { part: BodyPart; label: string }[] = [
  { part: "top", label: "상의" },
  { part: "bottom", label: "하의" },
  { part: "skin", label: "피부" },
];

interface Slot {
  key: string;
  label: string;
  /** 이 슬롯 후보를 고르는 기준. kind 목록 또는 "held"(손에 드는 것). */
  kinds: string[] | "held";
}

const SLOTS: Slot[] = [
  { key: "head", label: "머리", kinds: ["head"] },
  { key: "body", label: "몸", kinds: ["body"] },
  { key: "acc1", label: "장식 1", kinds: ["accessory"] },
  { key: "acc2", label: "장식 2", kinds: ["accessory"] },
  { key: "acc3", label: "장식 3", kinds: ["accessory"] },
  { key: "acc4", label: "장식 4", kinds: ["accessory"] },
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

// 손에 드는 것: 물건·수납·종이·주사위.
const HELD_OPTIONS = ALL_ITEMS.filter((i) => !i.notSold && isHoldable(i)).sort((a, b) =>
  a.name.localeCompare(b.name),
);

function optionsFor(slot: Slot): CatalogItem[] {
  if (slot.kinds === "held") return HELD_OPTIONS;
  return slot.kinds.flatMap((k) => BY_KIND.get(k) ?? []);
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
  const [hairSprayIdx, setHairSprayIdx] = useState<number | null>(null);
  const [bodySprayIdx, setBodySprayIdx] = useState<Partial<Record<BodyPart, number>>>({});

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

  // 고른 머리가 스프레이 색을 입힐 수 있는지.
  const headPart = headItem ? partCoords(headItem) : null;
  const canSprayHair = headPart ? headSupportsSpray(headPart.classNumber, headPart.style) : false;
  const hairSpray = hairSprayIdx !== null ? HAIR_SPRAYS[hairSprayIdx]?.colorMap ?? null : null;

  // 고른 부위별 몸 스프레이 색을 렌더러가 쓰는 형태로 모은다.
  const bodySprays: Partial<Record<BodyPart, number[]>> = {};
  for (const { part } of BODY_SPRAY_PARTS) {
    const idx = bodySprayIdx[part];
    const cm = idx != null ? BODY_SPRAYS[idx]?.colorMap : null;
    if (cm) bodySprays[part] = cm;
  }

  const accessoryItems = chosen
    .filter((c) => c.item && c.slot.kinds !== "held" && c.slot.kinds.includes("accessory"))
    .map((c) => c.item!) as (typeof ALL_ITEMS)[number][];

  function pick(slotKey: string, itemKey: string) {
    setPicked((prev) => ({ ...prev, [slotKey]: itemKey }));
  }

  return (
    <div className={styles.outfitTab}>
      <section className={styles.outfitPickers}>
        <h2 className={styles.sectionTitle}>부위별로 골라요</h2>
        {SLOTS.map((slot) => {
          const options = optionsFor(slot);
          const current = picked[slot.key] ?? "";
          const item = ALL_ITEMS.find((i) => i.key === current);
          return (
            <div key={slot.key} className={styles.slotRow}>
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
          );
        })}

        {canSprayHair && (
          <div className={styles.sprayRow}>
            <span className={styles.slotLabel}>머리색</span>
            <div className={styles.spraySwatches}>
              <button
                type="button"
                className={hairSprayIdx === null ? styles.sprayNoneOn : styles.sprayNone}
                onClick={() => setHairSprayIdx(null)}
                title="스프레이 안 함"
              >
                기본
              </button>
              {HAIR_SPRAYS.map((sp, i) => (
                <button
                  type="button"
                  key={sp.name}
                  className={i === hairSprayIdx ? styles.spraySwatchOn : styles.spraySwatch}
                  style={{ background: sp.swatch ?? "#888" }}
                  onClick={() => setHairSprayIdx(i)}
                  title={`${sp.name} · ${sp.price}T`}
                />
              ))}
            </div>
          </div>
        )}

        {bodyItem && (
          <div className={styles.bodySprayBox}>
            {BODY_SPRAY_PARTS.map(({ part, label }) => (
              <div key={part} className={styles.sprayRow}>
                <span className={styles.slotLabel}>{label}색</span>
                <div className={styles.spraySwatches}>
                  <button
                    type="button"
                    className={bodySprayIdx[part] == null ? styles.sprayNoneOn : styles.sprayNone}
                    onClick={() => setBodySprayIdx((p) => ({ ...p, [part]: undefined }))}
                    title="스프레이 안 함"
                  >
                    기본
                  </button>
                  {BODY_SPRAYS.map((sp, i) => (
                    <button
                      type="button"
                      key={sp.name}
                      className={i === bodySprayIdx[part] ? styles.spraySwatchOn : styles.spraySwatch}
                      style={{ background: sp.swatch ?? "#888" }}
                      onClick={() => setBodySprayIdx((p) => ({ ...p, [part]: i }))}
                      title={`${sp.name} · ${sp.price}T`}
                    />
                  ))}
                </div>
              </div>
            ))}
          </div>
        )}

        <h3 className={styles.sideTitle}>아바타 미리보기</h3>
        <AvatarCanvas
          head={headItem}
          body={bodyItem}
          accessories={accessoryItems}
          held={handItem}
          hairSpray={canSprayHair ? hairSpray : null}
          bodySprays={bodyItem ? bodySprays : null}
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
