# 빌라 꾸미기 미리보기 — 인수인계

작성 2026-12-01 · 작업 중단 시점 커밋 `3644bc3`

관련 문서

- spec `docs/superpowers/specs/2026-12-01-glass-city-room-builder-design.md`
- 구현 계획 `docs/superpowers/plans/2026-12-01-glass-city-room-builder.md`
- 실행 기록(레저) `.superpowers/sdd/2026-12-01-glass-city-room-builder/progress.md` — git 추적 안 됨

---

## 한 줄 요약

12개 태스크 중 **10개 완료, 1개는 리뷰 대기, 2개 미착수**. 계산 로직은 전부 끝났고
테스트 67개가 통과한다. **화면에 보이는 건 아직 없다** — 방 탭 UI(Task 11)가 미착수라서
`/glass-city` 에 들어가도 "빌라 꾸미기" 탭이 없다.

## 지금 상태

```
Task 1  vitest 도입 + 좌표 clamp        ✅ 완료
Task 2  화면 투영 + 깊이 정렬           ✅ 완료
Task 3  히트테스트                      ✅ 완료
Task 4  배치 → 장바구니 수량 파생       ✅ 완료
Task 5  수량을 합계에 반영              ✅ 완료
Task 6  장바구니 UI + 저장 형식 이전    ✅ 완료 (수정 1라운드)
Task 7  리컬러를 recolor.ts 로 분리     ✅ 완료
Task 8  가구·방 자실 데이터 추출        ✅ 완료 (수정 1라운드, Critical)
Task 9  가구 스프라이트 로더            ✅ 완료 (수정 1라운드)
Task 10 방 배경 합성 + 캔버스 렌더      ⏳ 수정 커밋은 들어갔고 재리뷰 대기
Task 11 방 탭 UI (RoomBuilder.tsx)      ⬜ 미착수
Task 12 스프레이를 장바구니에 반영      ⬜ 미착수
```

검증 상태: `npm test` 67/67 통과 · `npx tsc --noEmit` 깨끗 · `npm run lint` 깨끗
(단 `app/flextime/page.tsx:76` 경고 1개는 이 작업과 무관한 기존 것)

## 커밋 목록

master 에 직접 쌓았다(사용자 선택). `a9e0128` 이 이 작업의 시작점이다.

| 커밋 | 내용 |
|---|---|
| `a9e0128` | 계획 사전 충돌 스캔 반영 |
| `a1361b3` | vitest 도입과 방 좌표 한계 |
| `fb021d2` | 방 화면 투영과 깊이 정렬 |
| `835fabb` | 방 히트테스트 |
| `6640518` | 배치에서 장바구니 수량 파생 |
| `7731259` | 장바구니 수량을 합계에 반영 |
| `9b87aba` | 장바구니에 수량 붙이기 |
| `23bb87a` | 수량 입력칸 지우는 중 줄이 사라지는 문제 고치기 |
| `7172d26` | 리컬러 함수를 recolor.ts 로 분리 |
| `01f85c4` | 가구 리그와 방 자실 스프라이트 데이터 추출 |
| `c4cadd8` | 번들 청크 자동 탐색과 빈 추출 가드 추가 |
| `5190809` | partCoords 를 game-data 로 옮기기 |
| `356077c` | 가구 스프라이트 로더 |
| `cb98ba2` | 얼음 상자 리그 조회를 SKU 별칭 맵으로 |
| `de40df7` | 방 배경 합성과 캔버스 렌더 |
| `3644bc3` | 에셋 프록시 헬퍼를 asset.ts 로 공통화 |

## 만들어진 것

새 파일

| 파일 | 줄 | 역할 |
|---|---|---|
| `app/glass-city/lib/room.ts` | 212 | 좌표계·투영·깊이 정렬·히트테스트·장바구니 수량. **DOM 없음**(node 테스트 대상) |
| `app/glass-city/lib/room-render.ts` | 127 | 벽지·바닥 합성과 캔버스 렌더. DOM 있음 |
| `app/glass-city/lib/furniture.ts` | 230 | 가구 리그 로드·리컬러·스프라이트 캐시·알파 조회 |
| `app/glass-city/lib/recolor.ts` | 120 | `recolorMasked`·`tintByLuminance` 외 2개 (avatar.ts 에서 이사) |
| `app/glass-city/lib/asset.ts` | 28 | 프록시 경로와 이미지 캐시 (3곳 중복을 합침) |
| `app/glass-city/lib/data/furniture.json` | — | 리그 93개 |
| `app/glass-city/lib/data/house-surfaces.json` | — | 벽지·바닥·문 정의 |
| `vitest.config.ts` | 8 | node 환경, `tests/**/*.test.ts` |
| `tests/glass-city/*.test.ts` | 470 | 67개 테스트 |

고친 파일: `page.tsx`(장바구니 상태) · `ShoppingCart.tsx`(수량 UI) · `OutfitBuilder.tsx`(prop 전달)
· `glass-city.module.css`(수량 칸) · `lib/plan.ts`(수량 곱) · `lib/game-data.ts`(`partCoords` 이사)
· `lib/avatar.ts`(함수 4+1개 이사) · `lib/outfit.ts`(import) · `scripts/extract.mjs`(추출 2종+청크 탐색)
· `README.md`(데이터 표)

---

## 남은 일

### 0. Task 10 재리뷰 (제일 먼저)

`3644bc3` 이 `PROXY`·`src`·`loadImg` 를 `lib/asset.ts` 로 합친 수정 커밋이다. 아직
스코프 재리뷰를 안 돌렸다. 확인할 것은 세 가지다.

- 옮긴 `loadImg` 본문이 글자 단위로 같은지 (구현자는 `diff` 가 비었다고 보고)
- `avatar.ts`·`furniture.ts`·`room-render.ts` 에 사본이 안 남았는지
  (`grep -rn "PROXY\|const src =\|function loadImg\|imgCache" app/glass-city/lib/` → `asset.ts` 만)
- `avatar.ts` 가 삭제+import 외에 바뀐 게 없는지 (테스트가 없는 파일이라 중요)

이게 깨끗하면 Task 10 완료 처리.

### 1. Task 11 — 방 탭 UI

브리프: `.superpowers/sdd/2026-12-01-glass-city-room-builder/task-11-brief.md` (578줄, 가장 큼)

만들 것

- `app/glass-city/RoomBuilder.tsx` — 캔버스 + 배치 목록 + 선택 인스펙터
- `lib/game-data.ts` 에 `HOME_SPRAYS` 추가 (`spraysFor("집용")`, 9색)
- `page.tsx` 에 "빌라 꾸미기" 탭, 배치 상태, `localStorage` 키 `glass-city-room`
- `glass-city.module.css` 에 `.room*` 클래스

**Task 11 에 반드시 실어야 하는 요구 하나** — Task 10 리뷰가 남긴 것이다.
`drawRoom` 호출을 직렬화해야 한다. 정렬 루프 안에 `await loadSprite` 가 있어서, 호출자가
앞 호출을 기다리지 않고 다시 부르면 두 프레임이 섞인다. 리렌더가 몰릴 때 실제로 겹친다.

**이미 확정된 사실** (브리프에 반영돼 있지만 재확인용)

- `ItemCombobox` props 는 `{options, value, onChange, placeholder}` — `value` 는 빈 문자열로
  고정하고 `onChange` 마다 방에 하나 놓는다
- `WALL_DEFAULTS`·`FLOOR_DEFAULTS` 를 import 하지 말 것 (기본색은 `colorMap: null` 로 표현)
- `spriteBoxOf(item, colorMap, facing)` · `isOpaqueAt(item, colorMap, facing, lx, ly)` —
  `colorMap` 인자 있음

### 2. Task 12 — 스프레이를 장바구니에 반영

브리프: `task-12-brief.md` (254줄)

- `lib/room.ts` 에 `sprayUsage`·`cartFromSprays`
- `HairSpray` 에 `key` 필드 추가. **이름 접미사를 떼기 전** 원본으로
  `itemKey(p.name, p.classNumber, p.style)` 를 만들어야 `buildPlan` 이 찾는다
- `page.tsx` 에서 합산, `ShoppingCart.tsx` 에 "N회 칠함" 표시

카탈로그에 `charges`(캔 하나의 칠하기 횟수)가 없어서 필요한 캔 수는 계산하지 않는다.
쓴 색마다 1개씩 담고 횟수만 보여준다.

### 3. 최종 횡단 리뷰

12개 다 끝나면 `a9e0128^..HEAD` 전체를 한 번에 리뷰. 아래 "지연 처리한 지적"을
입력으로 줘서 머지 전에 고쳐야 할 게 있는지 선별하게 한다.

---

## 끝까지 검증되지 않은 것

**브라우저 상호작용을 한 번도 확인하지 못했다.** 이게 가장 큰 공백이다.

처음엔 환경 문제였다. `curl` 은 `http://localhost:3000/glass-city` 에 200 을 주는데
Chrome 확장은 `localhost` 와 `127.0.0.1` 둘 다 "Frame is showing error page" 로 실패했다
(navigate 2회 + read_page 1회 시도, 확장 사이트 권한 문제로 추정). 그 뒤에는 회의 화면
공유 때문에 브라우저 사용을 중단했다.

그래서 아래는 코드 읽기와 `tsc` 로만 확인됐고, 실제로 눌러본 적이 없다.

- 수량 입력칸에 숫자 타이핑 → 합계가 곱해지는지
- 새로고침 후 장바구니·배치가 남는지
- 옛 형식 `localStorage` (`["키1","키2"]`) 가 실제로 수량 1 짜리 줄로 이전되는지
- 방 캔버스가 제대로 그려지는지 (벽지·바닥 비율, 가구 위치)
- 드래그로 가구가 옮겨지는지, 겹친 가구에서 앞것이 집히는지
- 벽지·바닥·가구 색이 바뀌는지
- 아바타 코디가 여전히 멀쩡한지 (리컬러 함수 2번, 에셋 헬퍼 1번 이사했다)

직접 확인하는 법

```bash
npm run dev
# http://localhost:3000/glass-city
```

아바타가 깨졌는지는 코디 탭에서 머리·몸·장식·손 아이템에 색을 입혀보면 바로 보인다.
옛 형식 이전은 DevTools 콘솔에서:

```js
localStorage.setItem("glass-city-cart", '["900:3:1인 안락의자"]')
// 새로고침 → 수량 1 짜리 줄로 보여야 함
```

---

## 내가 내린 판정 (11건)

사용자 대신 결정한 것들이다. 틀렸다고 보이면 되돌리면 된다.

### 실행 전 스캔에서 (4건)

1. **`furniture.ts` 의 안 쓰는 `recolorMasked` import 제거.** 가구 리그에는 마스크가 없어
   `tintByLuminance` 만 쓴다. 안 빼면 lint 가 태스크를 막는다. 비용: 없음.
2. **`RoomBuilder.tsx` 의 안 쓰는 `WALL_DEFAULTS`·`FLOOR_DEFAULTS` import 제거.** 비용: 없음.
3. **`PLACEABLE_ITEMS` 종류 테스트를 다시 씀.** 원래 코드가 기대값을 자기 입력으로 만들어서
   사실상 아무것도 주장하지 않았다. 허용된 5종 밖이 없는지 주장하는 형태로 바꿨다.
   비용: 없음 — 더 강한 주장이다.
4. **`pricedItem` 테스트 헬퍼가 region 까지 있는 아이템을 고르게 함.** 가격만 보면 카탈로그
   순서가 바뀔 때 "들러야 할 지역" 테스트가 흔들린다. 비용: 없음.

### 실행 중 (7건)

5. **브라우저 상호작용 검증을 포기하고 계속 진행.** 유닛 테스트 67개와 코드 리뷰로 갈음했다.
   비용: UI 배선 버그가 테스트를 통과한 채 남을 수 있다. 위 "검증되지 않은 것" 참고.
6. **수량 입력칸 수정은 호출부만.** 비우면 `Number("")=0` → 줄이 삭제되는 문제를
   `ShoppingCart.tsx` 가 유효한 수(≥1)일 때만 전달하게 고쳤다. `setQty` 의 "0 이하면 삭제"
   동작 자체는 Task 4 테스트가 보증하므로 그대로 뒀다. 비용: 입력칸이 빈 상태를 잠깐도
   못 보여줘 지우고 치는 느낌이 뻣뻣하다. 데이터가 사라지는 쪽보다 낫다고 봤다.
7. **`extract.mjs:256` 독스트링(minor)을 수정 라운드에 함께 넣음.** 원래 minor 는 루프에
   넣지 않지만 같은 함수를 어차피 손대고 한 줄이었다. 비용: 없음.
8. **지연 청크 탐색을 커밋된 스크립트에 넣게 함.** 구현자가 임시로 넣고 되돌렸는데, 그러면
   `node scripts/extract.mjs` 가 데이터를 재현하지 못하고 — 더 나쁘게 — 좋은
   `furniture.json` 을 빈 파일로 덮은 뒤 터진다. 되돌린 건 내가 "커밋을 좁게"를 과하게
   강조한 탓이다. 비용: 없음, 명백한 개선.
9. **얼음 상자 리그 조회를 이름 매칭 대신 SKU 별칭 맵으로.** 이름 매칭은 엉뚱한 리그에
   붙을 수 있고, 위험은 "못 찾음"이 아니라 "틀린 걸 찾음"이다. 비용: 앞으로 글자 SKU
   아이템이 생기면 맵에 한 줄 추가해야 한다. 그게 의도다.
10. **에셋 헬퍼를 `lib/asset.ts` 로 합침.** 처음엔 `avatar.ts` 를 빼려 했는데 grep 해보니
    사본이 셋이고 전부 같았다. `avatar.ts` 를 빼면 공유 모듈이 가장 큰 소비자와 공유되지
    않고 캐시가 갈라진 채 남는다(아바타와 손 아이템 리그가 같은 아틀라스를 쓴다).
    비용: 테스트 없는 `avatar.ts` 를 건드렸다. 글자 단위 동일 증명을 요구해 위험을 묶었다.
11. **master 에 직접 작업.** 이건 사용자가 고른 것이다(워크트리·새 브랜치 제안했으나 master
    선택). 커밋 16개가 master 에 쌓여 있다.

## 계획에서 발견된 오류 (내 실수)

구현 중에 드러난 것들이다. 계획 문서는 일부만 고쳤으니 참고할 때 주의.

| 계획이 말한 것 | 실제 |
|---|---|
| 배치 가능 아이템 35개 | **36개.** 얼음 상자는 키가 `container-ice-chest` 라 `partCoords` 가 못 읽는다 |
| `avatar.ts` 가 `partCoords` 를 내부에서 쓴다 | **안 쓴다.** 정의만 있었다 |
| 리컬러 함수 이름 `recolorBySlots` | 실제 이름은 `recolorMasked` (spec 은 고쳤음) |
| `--muted` CSS 변수 | 없다. `.muted` 가 `var(--text-dim)` 을 쓴다 |
| `ItemCombobox` props `{items, onPick}` | `{options, value, onChange, placeholder}` |
| `HairSpray` 에 `key` 있음 | 없다. Task 12 가 추가해야 한다 |
| 가구 레지스트리 93개가 모두 가구 | 머리 20·장식 29·가구 17·기타가 섞여 있다 |
| `extract.mjs` 에 `bundlePath` 변수 | 없다. `fetchBundles()` 가 `{source, text}` 를 준다 |

## 지연 처리한 지적 (최종 리뷰에서 선별할 것)

- `tests/glass-city/room.test.ts:72-82` — 새 value import 가 알파벳순 아님
- `lib/room.ts:56` — `toScreen` JSDoc 이 `sx` 도 clamp 된다는 걸 덜 드러냄
- `tests/glass-city/room.test.ts:131-133` — 주석의 좌표(`y=305/356`)가 실제 쓰는
  값(`y=349/362`)과 불일치. 내 계획에 1차 계산 잔재가 남은 것
- `tests/glass-city/room.test.ts` mergeCart 블록 — 겹치는 키 여러 개를 한 번에 합치는
  경우가 테스트에 없음
- `glass-city.module.css:313,375` — 그리드 트랙 수가 `li.cartItem` 자식 수에 암묵적으로
  묶여 있어 Task 11/12 추가 때 깨지기 쉬움
- `lib/room.ts` `parseStoredCart` — `entry` 이중 캐스팅이 일관되지 않음
- `lib/room.ts` `setQty` — 일치하지 않는 줄까지 얕게 복사 (무해한 비효율)
- `lib/room-render.ts:50,56` — `?? 231`/`?? 640` 는 JSON 에 `width` 가 항상 있어 죽은 코드
- `lib/room-render.ts` — 정렬 루프 안의 `await loadSprite` 재진입 (Task 11 에서 직렬화로 처리)

## 후속 과제 (이 계획 범위 밖)

**`extract.mjs` 청크 탐색이 다른 데이터 파일에 미치는 영향.** 청크 커버리지가 1→7 로
늘었으니 다음에 스크립트를 돌리면 기존 파일들이 바뀐다. 커밋된 파일은 되돌려서 지금은
멀쩡하지만 잠복 문제다.

| 파일 | 변화 |
|---|---|
| `images.json` | byClassStyle 704 → 706 (개선) |
| `bundle-items.json` | 690 → 692 (개선) |
| `vendors.json` | vendors 2 → **1 (회귀)** — 시설명 매칭 하나가 어긋남 |

`vendors.json` 회귀는 조사가 필요하다. 지금 `node scripts/extract.mjs` 를 돌리면
`vendors.json` 이 나빠진다.

**`avatar.ts` 는 여전히 테스트가 없다.** 547줄이고 캔버스를 쓴다. 이 작업에서 세 번
건드렸다(리컬러 4개 이사, `partCoords` 이사, 에셋 헬퍼 이사). 매번 글자 단위 동일 증명을
받았지만 자동 검증은 없다.

## 다시 시작하는 법

```bash
cd C:\Users\sh.kim\playground
npm test                    # 67/67 통과해야 함
npx tsc --noEmit            # 깨끗해야 함
git log --oneline -1         # 3644bc3 이어야 함
```

레저 `.superpowers/sdd/2026-12-01-glass-city-room-builder/progress.md` 에 태스크별
완료 줄과 판정이 전부 남아 있다. `Task <N>: complete` 줄이 있는 태스크는 다시 돌리지 말 것.
브리프 12개도 같은 디렉터리에 `task-N-brief.md` 로 남아 있다.
