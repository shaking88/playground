# glass-city

퍼니즈 시티(https://city.funiz.com) 게임 자료집.

## 데이터

`lib/data/` 에 게임 데이터를 받아서 저장해 둔다. 앱이 돌 때는 이 파일만 읽고 퍼니즈 서버는 치지 않는다.

| 파일 | 내용 | 받는 법 |
|---|---|---|
| `regions.json` | 지역 126곳과 출구 연결, 시설 | `node scripts/extract.mjs` |
| `images.json` | 아이템 썸네일 주소 | 〃 (클라이언트 번들에서 추출) |
| `vendors.json` | 백화점 카탈로그에 없는 판매처 품목 | 〃 |
| `furniture.json` | 가구·소품 리그 93개 (가구만이 아니다 — 머리·장식도 섞여 있다) | `node scripts/extract.mjs` |
| `house-surfaces.json` | 1칸 방의 벽지·바닥·문 스프라이트 정의 | 〃 |
| `products.json` | 아이템 565개 이름·가게·가격 | 로그인한 브라우저 콘솔에서 아래 실행 |

```js
// products.json 갱신용 — 로그인한 상태의 city.funiz.com 콘솔에서
const j = await (await fetch('/api/department-products/')).json();
copy({ source: '/api/department-products/', fetchedAt: new Date().toISOString(),
       count: j.products.length, products: j.products });
```

가격이나 지역이 개편되면 다시 받으면 된다.

## 아는 것과 모르는 것

아이템이 백화점에만 있는 건 아니다. 지역에 놓인 시설 58개 중 물건을 파는 곳을
세 갈래로 나누면:

- **카탈로그에 있음** — 백화점과 각 매장의 자판기 40곳. `products.json` 이 덮는다.
- **번들에만 있음** — 겨울 소품 자판기(눈쌓인 동산 #113). `vendors.json` 으로 메웠다.
  단 `container-ice-chest` 는 이름·가격이 어디에도 없다.
- **알 수 없음** — 편의점 판매대, 초보 머리 판매기, 재활용 기계. 재고를 서버가 들고
  있어서(운영자가 `operator-stock-*` 로 채우는 구조) 게임에 들어가야 보인다.
  화면에서는 "게임에서 직접 확인" 으로 표시한다.

## 참고

- `API-MAP.md` — 퍼니즈 시티가 쓰는 API와 WebSocket 프로토콜 정리
