import type { Source } from "../types";
import { googleSource } from "./google";
import { naverSource } from "./naver";
import { skyscannerSource } from "./skyscanner";
import { tripSource } from "./trip";

/**
 * 조회할 소스 목록. 순서를 매번 섞어서 같은 패턴으로 움직이지 않게 한다.
 */
export function allSources(): Source[] {
  const sources: Source[] = [naverSource, tripSource, googleSource, skyscannerSource];
  return shuffle(sources);
}

function shuffle<T>(xs: T[]): T[] {
  const out = [...xs];
  for (let i = out.length - 1; i > 0; i -= 1) {
    const j = Math.floor(Math.random() * (i + 1));
    [out[i], out[j]] = [out[j], out[i]];
  }
  return out;
}
