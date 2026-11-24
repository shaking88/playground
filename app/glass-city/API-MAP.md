# city.funiz.com (퍼니즈 시티) API 맵

조사일: 2026-11-24 / 비로그인 상태 관측 + JS 번들(`index-_QhpD5oO.js`, `travel-nS7tZk05.js`, `panels-BCTIlFOC.js`) 정적 분석

## 구조 요약

| 계층 | 용도 |
|---|---|
| `GET/POST /api/<path>/` | 계정·게시판·세계 편집 등 REST (쿠키 세션 + `X-CSRFToken`) |
| `wss://city.funiz.com/ws/world/?character=<id>&version=<v>` | 실시간 게임 플레이 전부 (이동·대화·거래 등) |
| `/data/**.json`, `/assets/**` | 아바타 리그/셀 이미지, 폰트, 아이콘 (정적, API 아님) |

### REST 호출 규약 (번들에서 추출)
```js
fetch('/api/' + path + (path.includes('?') ? '' : '/'), {
  method: body === undefined ? 'GET' : 'POST',
  credentials: 'same-origin',
  headers: body ? { 'X-CSRFToken': csrf, 'Content-Type': 'application/json' } : {},
  body: body && JSON.stringify(body),
})
// 401 → 로그인 만료 핸들러 호출
```
CSRF 토큰은 `/api/bootstrap/` 응답의 `csrfToken` 에서 받는다.

## REST 엔드포인트

### 부트스트랩 / 계정
- `GET /api/bootstrap/` → `{ user, csrfToken, contentVersion, pushConfigured }` (비로그인 시 `user: null`)
- `POST /api/login/`, `POST /api/logout/` (body에 `subscription` 포함)
- `POST /api/password-reset/`, `POST /api/password-reset-confirm/` (`{uid, token, ...}`)
- `GET /api/email-availability/?email=<enc>` → `{ available }`
- `GET /api/name-availability/?name=<enc>` → `{ value... }`
- `GET|POST /api/characters/` (`{ slot: number }` 로 캐릭터 선택)
- `POST /api/account/withdraw/`
- `GET|POST /api/settings/` (`timezone`, `quiet_start`, `quiet_end` …)
- `GET /api/wallet/`

### 알림 / 푸시
- `GET /api/notifications/` → `{ unread }`
- `POST /api/notifications/read/` (`{ id }`)
- `GET /api/push/config/`
- `POST /api/push/subscribe/` (`{ subscription, label }`), `POST /api/push/unsubscribe/` (`{ id }`), `POST /api/push/test/`

### 게시판
- `GET /api/board/posts/?<query>`
- `GET /api/board/posts/<id>/?page=<n>`
- `POST /api/board/posts/<id>/comments/`
- `POST /api/board/comments/<id>/edit/`
- `POST /api/board/save/`
- `GET /api/board/files/<id>/`

### 게임 데이터 조회
- `GET /api/houses/`
- `GET /api/department-products/`
- `GET /api/mail/?character=<id>`
- `GET /api/offers/?character=<id>`
- `GET /api/relations/?character=<id>`

### 월드 에디터
- `GET /api/world/regions/`
- `GET /api/world/region/<id>/`
- `GET /api/world/state?character=<id>`
- `GET /api/world/assets/?<query>`
- `GET /api/world/drafts/?character=<id>`
- `GET /api/world/draft/<regionId>/?character=<id>`
- `GET /api/world/legacy/<regionId>/?character=<id>`
- `POST /api/world/apply/`
- `POST /api/world/undo/`
- `POST /api/world/upload/` — **multipart/form-data** (`file`, `character`), 10MB 제한

## WebSocket (실제 게임 플레이)

```
wss://city.funiz.com/ws/world/?character=<activeCharacter>&version=<contentVersion>
```

보내는 메시지 형태:
```json
{ "expectedRegionRevision": 0, "type": "<command>", "id": "<uuid>", "...payload": "" }
```
- `id` 는 `crypto.randomUUID()` — 응답을 매칭하는 request/response 패턴
- 끊겼을 때 보낸 명령은 `sessionStorage['glass-pending-<char>']` 에 쌓아뒀다 재전송
- 30초 주기 하트비트(`setInterval`), 메시지가 커지면 청크 분할·재조립 로직 있음

### 확인된 command type
- 이동/자세: `travel`, `walk`, `turn`, `sit`, `stand`, `stop`, `follow`, `unfollow`, `ghost`
- 대화/표현: `chat`, `say`, `think`, `whisper`, `gesture`, `mood`, `composing`, `avatar-double-click`
- 아이템: `pickup`, `drop`, `put`, `give`, `use`, `equip`, `unequip`, `write`, `appraise`
- 컨테이너: `container-inspect`, `container-put`, `container-take`
- 상점/은행: `vendor-buy`, `vendor-cycle`, `bank`, `tokens-in`, `tokens-out`, `tokens-split`
- 집: `house-enter`, `house-end`, `house-rent`, `house-pay`, `house-decorate`, `house-settings`
- 프로필: `name`, `nickname`, `body`, `homepage`, `relation`, `block`, `report`
- 세션: `visibility`
- 운영자: `operator-duty`, `operator-tool`, `operator-kick`, `operator-lock`, `operator-sanction`,
  `operator-set-role`, `operator-owner`, `operator-relocate`, `operator-document`,
  `operator-stock-in|out|list|mode`, `operator-help-join|resolve`, `city-announcement`

## 실측 기록 (2026-11-24, 로그인 세션 관찰)

DevTools 세션에서 `WebSocket`/`fetch` 를 수동적으로 래핑해 관찰. 가입 → 캐릭터 입장 → 이름 설정까지의 트래픽.

### 추가 확인된 REST
- `POST /api/signup/` → **201**
  - req `{email, password, confirmation}` (암호 평문 전송 — HTTPS 의존)
  - res `{user: {email, staff, characters: [{id, slot, chat_name, nickname, body_style, color_map, role, displayName, homepageUrl, head_style, head_color_map}]}}`
- `GET /api/bootstrap/` → `{user, csrfToken, contentVersion, pushConfigured}`
  - **CSRF 토큰은 호출마다 새로 발급됨** (요청 간 값이 달라짐)
  - `contentVersion` 은 WS 접속 쿼리의 `version` 파라미터로 그대로 쓰임
- `GET /api/push/config/` → `{publicKey, configured}` (Web Push VAPID 공개키)
- `GET /api/notifications/` → `{notifications: [], unread: 0}`
- `GET /api/email-availability/?email=` → `{available: bool}`
- `GET /api/name-availability/?name=` → `{available: bool}`

로그인 직후 호출 순서: `bootstrap` → `push/config` → `notifications`.

### WebSocket 프로토콜 (실측)

접속: `wss://city.funiz.com/ws/world/?character=61&version=8698ba06c463425fd71a`

**클라 → 서버**
```json
{"expectedRegionRevision": 0, "visible": true, "type": "visibility", "id": "89e7d03c-…"}
{"expectedRegionRevision": 0, "name": "shaking",  "type": "name",       "id": "7e1cd2e9-…"}
```
공통 필드 `expectedRegionRevision`(낙관적 동시성 체크), `type`, `id`(uuid). 나머지는 커맨드별 payload 가 **평평하게(flat)** 같은 레벨에 들어간다 — 중첩 `payload` 객체가 아니다.

**서버 → 클라** — 관찰된 타입은 2종
- `{"type": "result", "id": "<보낸 id>", "ok": true}` — 커맨드 ACK
- `{"type": "snapshot", …}` — 전체 상태. 커맨드 성공 직후 + **약 12초 주기로 무조건 푸시**(델타가 아니라 매번 풀 스냅샷, ~2.7KB)

`snapshot` 구조:
```
type, serverTime(epoch ms), chatSessionId, contentVersion, contentRevision
self      : 내 캐릭터 전체 상태
region    : 현재 지역 정의
people[]  : 같은 지역의 사람들 (self 와 거의 같은 스키마, 소유 정보 제외)
messages[]: 말풍선/채팅 로그
groundItems[]: 바닥에 놓인 물건
```

`self` 주요 필드
```
id, name, nickname, displayName, chatName, homepageUrl
position[3], facing, mood, seated, motionId, following, ghost/ghostReason
bodyStyle, colorMap, head, headStyle, headColorMap, wearingHead, headAccessories[4], hand
cash, bank, nextGrantAt(다음 토큰 지급 시각)
role("citizen"), operator, onDuty, isAi, slot, espEnabled, leftStart, regionId
authority  : {level, flags, explicitFlags, revision}   ← 비트플래그 권한
sanctions  : {freeze, mute, forcedGhost}
items[]    : {id(uuid), kind, name, style, classNumber, place("head"|"hand"|…), slot,
              colorMap, defaultColorMap[16], accessories[4], charges, title, text, token_amount}
```

`region` 주요 필드
```
id("post99:arrival-tent"), name, number, world("post99"), scene, kind("start")
background(/assets/… png), backgroundAuthority, look("post99-99client")
spawn[3], walkBounds[4], maxAvatars
exits[]     : {id, to(목적지 region id), label, direction("east"|"door"|…), authority, evidence[]}
facilities[], seats[], editionNumbers[]
```

### 아직 안 본 것
`walk` `chat` `pickup` `give` `vendor-buy` 등 **상호작용 커맨드의 payload 필드**. 이번 세션은 관찰만 해서 전송된 커맨드가 `visibility`/`name` 둘뿐이었다. 서버 → 클라도 `result`/`snapshot` 외의 이벤트(예: 에러, 강제 이동)는 아직 미관측.
