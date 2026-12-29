import type { ReferenceSource, Source } from "../types";
import { googleReferenceSource } from "./google";
import { naverSource } from "./naver";
import { skyscannerSource } from "./skyscanner";
import { tripSource } from "./trip";

/**
 * 조회할 소스 목록. 순서를 매번 섞어서 같은 패턴으로 움직이지 않게 한다.
 * 구글은 여기 없다 — 조건을 검증할 수 있는 왕복 조합을 못 내놓는다(allReferenceSources).
 */
export function allSources(): Source[] {
  const sources: Source[] = [naverSource, tripSource, skyscannerSource];
  return shuffle(sources);
}

/**
 * 참고가만 내놓는 소스 목록. 최저가 판정·메일에 쓰이지 않는다 — 화면에 "조건
 * 미검증 참고가"로 보여주기 위한 것이다 (sources/google.ts 상단 설명).
 */
export function allReferenceSources(): ReferenceSource[] {
  return [googleReferenceSource];
}

function shuffle<T>(xs: T[]): T[] {
  const out = [...xs];
  for (let i = out.length - 1; i > 0; i -= 1) {
    const j = Math.floor(Math.random() * (i + 1));
    [out[i], out[j]] = [out[j], out[i]];
  }
  return out;
}
