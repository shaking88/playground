/**
 * component-rule: AI·사람이 자주 틀리는 UI 시맨틱(잘못된 primitive 선택)을 잡는 룰셋.
 *
 * 각 룰은 "기계가 읽는 ground truth"이자 사람이 보는 레퍼런스다.
 * 블로그가 다루는 "개념"에 더해, 우리는 "코드로 올바르게 + AI가 틀리는 지점"을 담는다.
 */

export interface CodeExample {
  /** 짧은 라벨(무엇을 보여주는지). */
  label: string;
  /** 코드 조각(JSX/HTML). */
  code: string;
}

export interface Rule {
  id: string;
  /** "버튼 vs 체크박스/스위치" 같은 제목. */
  title: string;
  /** 한 줄 핵심 구분. */
  summary: string;
  /** AI·사람이 흔히 이렇게 만든다(증상). */
  symptom: string;
  /** 왜 틀렸나(핵심 이유들). */
  why: string[];
  /** 언제 무엇을 써야 하나. */
  pick: { when: string; use: string }[];
  /** (선택) 값의 종류 → 쓸 요소 매핑표. */
  valueMap?: { type: string; use: string }[];
  bad: CodeExample;
  good: CodeExample;
  /** 라이브 데모가 있는지(demos.tsx 에 같은 id 로 등록). */
  hasDemo?: boolean;
}

export const RULES: Rule[] = [
  {
    id: "button-vs-input",
    title: "버튼(command) vs 입력(input)",
    summary: "값·상태를 담아야 하면 버튼이 아니다. 버튼은 '동작(command)'이고, 값을 받는 건 '입력(input)'이다.",
    symptom: "버튼을 체크박스·토글처럼 꾸며 놓고 onClick 으로 값을 토글/보관한다.",
    why: [
      "ARIA는 위젯을 command(동작 — 버튼·링크)와 input(값을 받는 것 — 체크박스·라디오·슬라이더…)으로 나눈다. 버튼은 명세상 '입력 데이터를 받지 않는' command 다.",
      "버튼은 그 자체로 켜짐/선택됨/입력값을 의미하지 않는다 → 스크린리더가 상태·값을 읽어 주지 않는다.",
      "input 류는 checked·value 를 네이티브로 갖고, 읽히고, 폼으로 전송되고, 키보드 조작이 공짜다.",
      "버튼으로 흉내 내면 그 전부를 직접 재구현해야 한다 (= 결국 input 재발명).",
    ],
    pick: [
      { when: "눌러서 동작을 한 번 실행", use: "<button>" },
      { when: "값·상태를 담아야 함", use: "값 타입에 맞는 input (아래 표)" },
    ],
    valueMap: [
      { type: "boolean 하나 (on/off)", use: "checkbox / role=switch" },
      { type: "여럿 중 하나", use: "radio / select" },
      { type: "여럿 중 여러 개", use: "checkbox 그룹" },
      { type: "숫자", use: "type=number / type=range(슬라이더)" },
      { type: "텍스트", use: "type=text / textarea" },
      { type: "날짜·색·파일", use: "type=date / color / file" },
    ],
    bad: {
      label: "❌ 버튼으로 값을 표현",
      code: `function Notify() {
  const [on, setOn] = useState(false);
  return (
    <button
      className="switch-looking"
      onClick={() => setOn(!on)}
    >
      {on ? "ON" : "OFF"} 알림
    </button>
  );
}`,
    },
    good: {
      label: "✅ 값 타입에 맞는 input",
      code: `function Notify() {
  const [on, setOn] = useState(false);
  return (
    <button
      type="button"
      role="switch"
      aria-checked={on}
      onClick={() => setOn(!on)}
    >
      알림 {on ? "켜짐" : "꺼짐"}
    </button>
  );
}`,
    },
    hasDemo: true,
  },
  {
    id: "div-vs-button",
    title: "div / span vs 버튼",
    summary: "클릭 동작이 있으면 div·span 이 아니라 button 을 쓴다.",
    symptom: "클릭되는 요소를 <div onClick> / <span onClick> 으로 만든다.",
    why: [
      "div·span 은 탭 순서에 없어서 키보드·스크린리더 사용자는 도달조차 못 한다.",
      "진짜 button 은 Enter·Space 로 자동 실행된다. div 는 직접 keydown 을 달지 않으면 안 된다.",
      "스크린리더가 div 를 '버튼'이라고 안 읽는다 → 누를 수 있는지도 모른다.",
      "disabled 같은 상태도 공짜로 안 준다. role+tabindex+key 핸들러를 다 직접 붙이면 결국 button 재구현이다.",
    ],
    pick: [
      { when: "클릭으로 동작 실행", use: "<button type=\"button\">" },
      { when: "정말 button 을 못 쓸 때", use: "role=\"button\" + tabindex=\"0\" + Enter/Space 핸들러(권장 X)" },
    ],
    bad: {
      label: "❌ 클릭되는 div",
      code: `<div className="btn" onClick={handleSave}>
  저장
</div>`,
    },
    good: {
      label: "✅ button",
      code: `<button type="button" onClick={handleSave}>
  저장
</button>`,
    },
    hasDemo: true,
  },
  {
    id: "link-vs-button",
    title: "a(링크) vs 버튼",
    summary: "주소로 '이동'하면 a(href), 같은 자리에서 '동작'하면 button.",
    symptom: "동작인데 <a href=\"#\">, 이동인데 <button onClick=location.href> 로 만든다.",
    why: [
      "a 는 '이동'의 의미 — 새 탭/우클릭/북마크/크롤러가 다 동작한다. href 가 핵심이다.",
      "button 은 '동작'의 의미 — 같은 페이지에서 뭔가를 실행한다.",
      "href 없는 a 는 키보드 포커스·Enter 동작이 깨진다. href=\"#\" 는 눌렀을 때 맨 위로 튄다.",
      "이동을 button 으로 하면 새 탭·뒤로가기·공유가 안 된다.",
    ],
    pick: [
      { when: "다른 주소/페이지로 이동", use: "<a href=\"...\">" },
      { when: "같은 페이지에서 동작(삭제, 열기, 제출)", use: "<button>" },
    ],
    bad: {
      label: "❌ 동작인데 링크",
      code: `<a href="#" onClick={handleDelete}>
  삭제
</a>`,
    },
    good: {
      label: "✅ 동작은 button, 이동은 a",
      code: `<button type="button" onClick={handleDelete}>
  삭제
</button>

<a href="/next">다음 페이지</a>`,
    },
    hasDemo: true,
  },
  {
    id: "chip-vs-button",
    title: "칩 vs 버튼",
    summary: "칩은 '선택·필터·제거할 수 있는 객체(데이터 조각)', 버튼은 '동작을 실행하는 트리거'다.",
    symptom: "모든 칩을 그냥 <button> 으로 만들어 선택 상태·제거를 버튼 하나로 뭉갠다.",
    why: [
      "칩은 상태(선택됨)나 제거 가능한 데이터를 나타낸다 → 버튼 하나로는 의미가 뭉개진다.",
      "필터 칩(눌러서 선택 토글)은 사실상 체크박스/라디오의 의미다 → checked 상태가 읽혀야 한다.",
      "입력 칩(이메일 토큰처럼 제거 가능)은 '데이터 + 제거 버튼' 구조다 → 칩 전체가 버튼이면 안 된다.",
      "동작만 하는 거면 칩이 아니라 그냥 버튼이다.",
    ],
    pick: [
      { when: "눌러서 선택을 토글하는 필터 칩", use: "체크박스/라디오 (칩 모양으로 스타일)" },
      { when: "제거 가능한 입력 토큰(이메일 등)", use: "텍스트 + 내부에 제거 <button aria-label>" },
      { when: "그냥 동작 실행", use: "<button> (칩 아님)" },
    ],
    bad: {
      label: "❌ 칩을 통째로 버튼",
      code: `// 필터 칩인데 선택 상태를 버튼으로
<button
  className="chip"
  aria-pressed={selected}
  onClick={toggle}
>
  옵션 A
</button>`,
    },
    good: {
      label: "✅ 필터 칩 = 체크박스",
      code: `<label className="chip">
  <input
    type="checkbox"
    checked={selected}
    onChange={toggle}
  />
  옵션 A
</label>

// 제거 가능한 입력 칩(토큰)
<span className="chip">
  항목 A
  <button type="button" aria-label="제거" onClick={remove}>
    ×
  </button>
</span>`,
    },
    hasDemo: true,
  },
];
