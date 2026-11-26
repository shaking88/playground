import styles from "./component-rule.module.css";

/**
 * 갤러리 카드용 '정적' 미리보기. 카드 전체가 링크이므로 여기엔 button/input/a 같은
 * 인터랙티브 요소를 넣지 않는다(링크 안의 인터랙티브 = 이 사이트가 지적하는 바로 그 실수).
 * 실제로 눌러보는 건 상세 페이지의 라이브 데모에서.
 */
export const PREVIEWS: Record<string, () => React.JSX.Element> = {
  "button-vs-checkbox": () => (
    <div className={styles.demoRow}>
      <span className={styles.demoCheck}>
        <span className={styles.pvCheck} aria-hidden="true">
          ✓
        </span>
        약관 동의
      </span>
      <span className={styles.demoSwitch} data-on="true">
        <span className={styles.demoSwitchTrack} aria-hidden="true">
          <span className={styles.demoSwitchThumb} />
        </span>
        알림
      </span>
    </div>
  ),
  "div-vs-button": () => <span className={styles.demoBtn}>저장</span>,
  "link-vs-button": () => (
    <div className={styles.demoRow}>
      <span className={styles.demoBtn}>삭제</span>
      <span className={styles.demoLink}>문서 열기 →</span>
    </div>
  ),
  "chip-vs-button": () => (
    <div className={styles.demoChips}>
      <span className={styles.filterChip} data-on="true">
        디자인
      </span>
      <span className={styles.filterChip}>개발</span>
      <span className={styles.filterChip}>기획</span>
    </div>
  ),
};
