import { ALL_ITEMS, HAIR_SPRAYS, BODY_SPRAYS } from "./game-data";
import type { HairSpray } from "./game-data";
import { accessoryHeadSlot, partCoords } from "./avatar";
import type { BodyPart, HeadPart, RenderAccessory, RenderOptions } from "./avatar";

export interface Slot {
  key: string;
  label: string;
  /** 후보 기준: kind 목록 또는 "held"(손에 드는 것). */
  kinds: string[] | "held";
  /** 장식 슬롯이면 붙는 머리 자리(0 정수리 · 1 눈 · 2 턱/목). */
  anchor?: number;
}

// 장식은 머리 자리마다 하나씩, 총 3개만 낄 수 있다(모자·안경·목걸이).
export const SLOTS: Slot[] = [
  { key: "head", label: "머리", kinds: ["head"] },
  { key: "body", label: "몸", kinds: ["body"] },
  { key: "accHead", label: "머리 장식", kinds: ["accessory"], anchor: 0 },
  { key: "accEyes", label: "눈·귀 장식", kinds: ["accessory"], anchor: 1 },
  { key: "accNeck", label: "목·옷 장식", kinds: ["accessory"], anchor: 2 },
  { key: "hand", label: "손", kinds: "held" },
];

/** 코디 선택 상태. picked: 슬롯키→아이템키, colors: "슬롯키:부위"→스프레이 인덱스. */
export interface OutfitState {
  picked: Record<string, string>;
  colors: Record<string, number>;
}

/** 고른 코디(picked·colors)를 아바타 렌더 옵션으로 변환한다. 미리보기·저장 썸네일 공용. */
export function buildRenderOptions(picked: Record<string, string>, colors: Record<string, number>): RenderOptions {
  const itemOf = (key?: string) => (key ? ALL_ITEMS.find((i) => i.key === key) ?? null : null);
  const cm = (ckey: string, list: HairSpray[]): number[] | null => {
    const idx = colors[ckey];
    return idx != null ? list[idx]?.colorMap ?? null : null;
  };

  const head = itemOf(picked.head);
  const body = itemOf(picked.body);
  const held = itemOf(picked.hand);

  const headSprays: Partial<Record<HeadPart, number[]>> = {};
  const hair = cm("head:hair", HAIR_SPRAYS);
  if (hair) headSprays.hair = hair;
  const headSkin = cm("head:skin", HAIR_SPRAYS);
  if (headSkin) headSprays.skin = headSkin;

  const bodySprays: Partial<Record<BodyPart, number[]>> = {};
  for (const part of ["top", "bottom", "skin"] as BodyPart[]) {
    const c = cm(`body:${part}`, BODY_SPRAYS);
    if (c) bodySprays[part] = c;
  }

  const accessories: RenderAccessory[] = [];
  for (const slot of SLOTS) {
    if (slot.anchor === undefined) continue;
    const it = itemOf(picked[slot.key]);
    if (!it) continue;
    const pc = partCoords(it);
    if (!pc) continue;
    accessories.push({
      ...pc,
      headSlot: accessoryHeadSlot(pc.style, it.name),
      spray: cm(`${slot.key}:color`, HAIR_SPRAYS),
    });
  }

  return {
    head: head ? partCoords(head) : null,
    body: body ? partCoords(body) : null,
    accessories,
    held: held ? partCoords(held) : null,
    headSprays,
    bodySprays,
    heldSpray: cm("hand:color", BODY_SPRAYS),
  };
}

/** 코디 요약 이름(저장 기본 이름용). 머리·몸 이름을 쓴다. */
export function outfitName(picked: Record<string, string>): string {
  const nm = (key?: string) => (key ? ALL_ITEMS.find((i) => i.key === key)?.name : undefined);
  return nm(picked.body) ?? nm(picked.head) ?? "내 코디";
}
