"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { companyPolicy } from "./policy";
import type { DayPlan, LeaveKind, TimeString } from "./types";
import {
  buildMonthlyPlan,
  formatDuration,
  isThirdWeekFriday,
  LEAVE_HOURS,
  leaveCreditMinutes,
  leaveCreditForDay,
  countWorkingDays,
  monthlyBaseHours,
  monthlyMaxHours,
  usesWorkingDayBasis,
  netForDay,
  workCreditMinutes,
  toTime,
  nightMealGrossNeed,
  nightMealStatus,
  nightMealSummary,
  nightTaxiEligible,
  nightTaxiSummary,
  toMinutes,
  totalNetMinutes,
  validatePlan,
} from "./lib/calc";
import { loadAndPrune, saveData } from "./lib/storage";

const WEEKDAY_LABEL = ["일", "월", "화", "수", "목", "금", "토"];
const WORK_WEEKDAYS = [1, 2, 3, 4, 5]; // 월~금

type Manual = "work" | "holiday" | "off" | LeaveKind;

const TYPE_LABEL: Record<DayPlan["type"], string> = {
  work: "근무",
  holiday: "공휴일",
  weekend: "주말",
  off: "미출근",
  annual: "연차",
  half: "반차",
  quarter: "반반차",
};

const TYPE_OPTIONS: { kind: Manual; label: string }[] = [
  { kind: "work", label: "근무" },
  { kind: "holiday", label: "공휴일" },
  { kind: "annual", label: "연차" },
  { kind: "half", label: "반차" },
  { kind: "quarter", label: "반반차" },
];

const isLeave = (t: DayPlan["type"]): t is LeaveKind =>
  t === "annual" || t === "half" || t === "quarter";
/** 출퇴근 시간 블록을 갖는 날 (근무 + 반차 + 반반차) */
const isWorkLike = (t: DayPlan["type"]): boolean =>
  t === "work" || t === "half" || t === "quarter";

export default function FlexTimePage() {
  const today = new Date();
  const [year, setYear] = useState(today.getFullYear());
  const [month, setMonth] = useState(today.getMonth() + 1);
  const [selected, setSelected] = useState<string | null>(null);

  // 일괄 변경 모드
  const [bulkMode, setBulkMode] = useState(false);
  const [bulkSelected, setBulkSelected] = useState<string[]>([]);
  const [bulkStart, setBulkStart] = useState<TimeString>("09:00");
  const [bulkEnd, setBulkEnd] = useState<TimeString>("18:00");

  const [apiHolidays, setApiHolidays] = useState<Record<string, string>>({});
  const [manual, setManual] = useState<Record<string, Manual>>({});
  const [overrides, setOverrides] = useState<
    Record<string, { start?: TimeString; end?: TimeString }>
  >({});
  // 반차·반반차를 신청한 시간대의 시작 시각 (비어 있으면 겹침을 따지지 않고 명목 시간을 더한다)
  const [leaveStarts, setLeaveStarts] = useState<Record<string, TimeString>>({});
  const [savedAt, setSavedAt] = useState<string | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const [menuOpen, setMenuOpen] = useState(false);
  const menuRef = useRef<HTMLDivElement>(null);

  // 저장된 계획 불러오기 + 오래된 달(3개월+) 정리 — 최초 1회.
  // localStorage 하이드레이션은 마운트 후에 해야 SSR 불일치가 없어 setState 사용.
  useEffect(() => {
    const now = new Date();
    const data = loadAndPrune(now.getFullYear(), now.getMonth() + 1);
    /* eslint-disable react-hooks/set-state-in-effect */
    setManual(data.manual);
    setOverrides(data.overrides);
    setLeaveStarts(data.leaveStarts);
    setSavedAt(data.savedAt ?? null);
    /* eslint-enable react-hooks/set-state-in-effect */
  }, []);

  /** 변경 내용을 즉시 저장하고 저장 시각을 갱신 */
  function persist(
    nextManual: Record<string, Manual>,
    nextOverrides: Record<string, { start?: TimeString; end?: TimeString }>,
    nextLeaveStarts: Record<string, TimeString> = leaveStarts,
  ) {
    const at = new Date().toISOString();
    saveData({
      manual: nextManual,
      overrides: nextOverrides,
      leaveStarts: nextLeaveStarts,
      savedAt: at,
    });
    setSavedAt(at);
  }

  useEffect(() => {
    let alive = true;
    fetch(`/flextime/holidays?year=${year}`)
      .then((r) => (r.ok ? r.json() : []))
      .then((list: { date: string; name: string }[]) => {
        if (!alive || !Array.isArray(list)) return;
        setApiHolidays(Object.fromEntries(list.map((h) => [h.date, h.name])));
      })
      .catch(() => {});
    return () => {
      alive = false;
    };
  }, [year]);

  // 더보기 메뉴: 바깥 클릭 시 닫기
  useEffect(() => {
    if (!menuOpen) return;
    const handler = (e: MouseEvent) => {
      if (menuRef.current && !menuRef.current.contains(e.target as Node)) setMenuOpen(false);
    };
    document.addEventListener("mousedown", handler);
    return () => document.removeEventListener("mousedown", handler);
  }, [menuOpen]);

  function effectiveType(date: string): Manual {
    return manual[date] ?? (apiHolidays[date] ? "holiday" : "work");
  }

  const { holidays, leaveByDate, offDates } = useMemo(() => {
    const holidays = new Set<string>();
    const leaveByDate: Record<string, LeaveKind> = {};
    const offDates = new Set<string>();
    const dates = new Set([...Object.keys(apiHolidays), ...Object.keys(manual)]);
    for (const date of dates) {
      const t = manual[date] ?? (apiHolidays[date] ? "holiday" : "work");
      if (t === "holiday") holidays.add(date);
      else if (t === "off") offDates.add(date);
      else if (t === "annual" || t === "half" || t === "quarter") leaveByDate[date] = t;
    }
    return { holidays, leaveByDate, offDates };
  }, [apiHolidays, manual]);

  const days = useMemo<DayPlan[]>(
    () =>
      buildMonthlyPlan(
        year,
        month,
        holidays,
        leaveByDate,
        offDates,
        overrides,
        companyPolicy,
        leaveStarts,
      ),
    [year, month, holidays, leaveByDate, offDates, overrides, leaveStarts],
  );

  const dayByDate = useMemo(
    () => Object.fromEntries(days.map((d) => [d.date, d])),
    [days],
  );

  // 집계
  const baseHours = monthlyBaseHours(year, month, holidays, companyPolicy);
  // 산정 근거 — 2027-01 부터는 근무일수 기준, 그 전은 역일 기준
  const baseHint = usesWorkingDayBasis(year, month, companyPolicy)
    ? `근무일수 ${countWorkingDays(year, month, holidays)}일 × ${companyPolicy.standardDailyHours}h`
    : "역일 기준";
  const maxHours = monthlyMaxHours(year, month, companyPolicy);
  const leaveMin = leaveCreditMinutes(days, companyPolicy); // 휴가로 면제되는 실근무
  const requiredMin = Math.max(0, baseHours * 60 - leaveMin);
  const actualMin = totalNetMinutes(days, companyPolicy);
  const overtimeMin = Math.max(0, actualMin - requiredMin);
  const met = actualMin >= requiredMin;
  const nightMeal = nightMealSummary(days, companyPolicy); // 근무(실근무+휴가) 10h30m 이상인 날 수 × 야근식대 금액
  const nightTaxi = nightTaxiSummary(days, companyPolicy); // 23시 이후 퇴근 + 근무 8h 이상인 날 수

  const issues = useMemo(() => validatePlan(days, companyPolicy), [days]);
  const issueDates = useMemo(() => new Set(issues.map((i) => i.date)), [issues]);

  function setType(date: string, kind: Manual) {
    const nextManual = { ...manual, [date]: kind };
    // 구분을 바꾸면 그 날 출퇴근은 자동 계산값으로 리셋 (반차/반반차는 자동으로 퇴근 -4h/-2h)
    const nextOverrides = { ...overrides };
    delete nextOverrides[date];
    // 반차·반반차가 아니게 되면 휴가 시간대도 의미가 없으니 지운다
    const nextLeaveStarts = { ...leaveStarts };
    if (kind !== "half" && kind !== "quarter") delete nextLeaveStarts[date];
    setManual(nextManual);
    setOverrides(nextOverrides);
    setLeaveStarts(nextLeaveStarts);
    persist(nextManual, nextOverrides, nextLeaveStarts);
  }

  /** 반차·반반차 신청 시간대의 시작 시각. 빈 값이면 "모름"으로 되돌린다 */
  function setLeaveStart(date: string, value: string) {
    const next = { ...leaveStarts };
    if (value) next[date] = value;
    else delete next[date];
    setLeaveStarts(next);
    persist(manual, overrides, next);
  }

  function setOverride(date: string, field: "start" | "end", value: string) {
    // 현재 표시값(출근·퇴근 둘 다)을 기준으로 고정한 뒤 한쪽만 변경
    const cur = dayByDate[date];
    const base = overrides[date] ?? { start: cur?.startTime, end: cur?.endTime };
    const next = { ...overrides, [date]: { ...base, [field]: value } };
    setOverrides(next);
    persist(manual, next);
  }

  function resetOverrides() {
    // 보고 있는 월의 수동 조정만 초기화 (다른 월은 유지)
    const prefix = `${year}-${String(month).padStart(2, "0")}-`;
    const next = Object.fromEntries(
      Object.entries(overrides).filter(([d]) => !d.startsWith(prefix)),
    );
    setOverrides(next);
    persist(manual, next);
  }

  function saveNow() {
    persist(manual, overrides);
  }

  // JSON 내보내기 (현재 계획 전체를 파일로)
  function exportJson() {
    const data = {
      type: "flextime-plan",
      version: 1,
      exportedAt: new Date().toISOString(),
      manual,
      overrides,
      leaveStarts,
    };
    const blob = new Blob([JSON.stringify(data, null, 2)], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `flextime-${year}-${String(month).padStart(2, "0")}.json`;
    a.click();
    URL.revokeObjectURL(url);
  }

  // JSON 가져오기 (현재 계획을 덮어씀)
  function importJson(file: File) {
    const reader = new FileReader();
    reader.onload = () => {
      try {
        const parsed = JSON.parse(String(reader.result));
        if (typeof parsed !== "object" || !parsed.manual || !parsed.overrides) {
          throw new Error("형식 오류");
        }
        if (!confirm("현재 계획을 가져온 내용으로 덮어쓸까요?")) return;
        const nextLeaveStarts = parsed.leaveStarts ?? {};
        setManual(parsed.manual);
        setOverrides(parsed.overrides);
        setLeaveStarts(nextLeaveStarts);
        persist(parsed.manual, parsed.overrides, nextLeaveStarts);
      } catch {
        alert("가져오기 실패: 올바른 flextime JSON 파일이 아니에요.");
      }
    };
    reader.readAsText(file);
  }

  function toggleBulkMode() {
    setBulkMode((on) => !on);
    setBulkSelected([]);
    setSelected(null);
  }

  function toggleBulkDate(date: string) {
    setBulkSelected((prev) =>
      prev.includes(date) ? prev.filter((d) => d !== date) : [...prev, date],
    );
  }

  // 선택한 날짜들에 출퇴근을 한 번에 적용 (근무·반차·반반차만)
  function applyBulk() {
    const next = { ...overrides };
    for (const date of bulkSelected) {
      const day = dayByDate[date];
      if (day && isWorkLike(day.type)) next[date] = { start: bulkStart, end: bulkEnd };
    }
    setOverrides(next);
    persist(manual, next);
    setBulkSelected([]);
  }

  // 선택한 날짜들만 자동 분배로 초기화 (수동 시간 조정 제거)
  function resetBulk() {
    const next = { ...overrides };
    for (const date of bulkSelected) delete next[date];
    setOverrides(next);
    persist(manual, next);
    setBulkSelected([]);
  }

  function shiftMonth(delta: number) {
    let m = month + delta;
    let y = year;
    if (m < 1) {
      m = 12;
      y -= 1;
    } else if (m > 12) {
      m = 1;
      y += 1;
    }
    setMonth(m);
    setYear(y);
    setSelected(null);
  }

  // 오늘(로컬) 날짜 문자열 — 이 날짜 이하(지난 날 + 오늘)는 "실제 근무"로 표시
  const pad2 = (n: number) => String(n).padStart(2, "0");
  const todayIso = `${today.getFullYear()}-${pad2(today.getMonth() + 1)}-${pad2(today.getDate())}`;

  // 달력 그리드 (월~금)
  const workdays = days.filter((d) => WORK_WEEKDAYS.includes(d.weekday));
  const leadingBlanks = workdays.length > 0 ? workdays[0].weekday - 1 : 0;
  const cells: (DayPlan | null)[] = [...Array(leadingBlanks).fill(null), ...workdays];
  while (cells.length % 5 !== 0) cells.push(null);

  const selectedDay = selected ? dayByDate[selected] : null;

  return (
    <div className="mx-auto max-w-5xl px-6 py-10 font-sans">
      <p className="text-sm text-zinc-500">
        선택적 근로시간제 — 월 단위 총량 안에서 출퇴근을 설계합니다. 날짜를 클릭해 수정하세요.
      </p>

      {/* 월 이동 */}
      <div className="mt-5 flex flex-wrap items-center gap-x-3 gap-y-2">
        <button
          onClick={() => shiftMonth(-1)}
          className="rounded border border-zinc-300 px-3 py-1.5 text-sm hover:bg-zinc-50"
        >
          ←
        </button>
        <span className="min-w-28 text-center text-lg font-semibold">
          {year}년 {month}월
        </span>
        <button
          onClick={() => shiftMonth(1)}
          className="rounded border border-zinc-300 px-3 py-1.5 text-sm hover:bg-zinc-50"
        >
          →
        </button>
        <span className="ml-auto text-xs text-zinc-400">
          {savedAt ? `저장됨 · ${formatSavedAt(savedAt)}` : "아직 저장 안 됨"}
        </span>
        <button
          onClick={saveNow}
          className="rounded border border-zinc-300 px-3 py-1.5 text-sm hover:bg-zinc-50"
        >
          지금 저장
        </button>
        <button
          onClick={toggleBulkMode}
          className={`rounded px-3 py-1.5 text-sm ${
            bulkMode
              ? "bg-indigo-600 text-white hover:bg-indigo-500"
              : "border border-zinc-300 hover:bg-zinc-50"
          }`}
        >
          {bulkMode ? "일괄 변경 종료" : "일괄 변경"}
        </button>

        {/* 기능 더보기 메뉴 */}
        <div className="relative" ref={menuRef}>
          <button
            onClick={() => setMenuOpen((o) => !o)}
            className="rounded border border-zinc-300 px-3 py-1.5 text-sm hover:bg-zinc-50"
          >
            기능 더보기
          </button>
          {menuOpen && (
            <div className="absolute right-0 z-10 mt-1 w-44 overflow-hidden rounded-lg border border-zinc-200 bg-white py-1 text-sm shadow-lg">
              <MenuItem onClick={() => { exportJson(); setMenuOpen(false); }}>내보내기 (JSON)</MenuItem>
              <MenuItem onClick={() => { fileRef.current?.click(); setMenuOpen(false); }}>
                가져오기 (JSON)
              </MenuItem>
              <div className="my-1 border-t border-zinc-100" />
              <MenuItem onClick={() => { resetOverrides(); setMenuOpen(false); }}>
                자동 분배로 초기화
              </MenuItem>
            </div>
          )}
        </div>

        <input
          ref={fileRef}
          type="file"
          accept="application/json,.json"
          className="hidden"
          onChange={(e) => {
            const file = e.target.files?.[0];
            if (file) importJson(file);
            e.target.value = ""; // 같은 파일 다시 선택 가능하도록 초기화
          }}
        />
      </div>

      <div className="mt-5 flex flex-col gap-5 lg:flex-row">
        {/* 달력 */}
        <div className="flex-1">
          <div className="grid grid-cols-5 overflow-hidden rounded-lg border border-zinc-200">
            {WORK_WEEKDAYS.map((wd) => (
              <div
                key={wd}
                className="border-b border-zinc-200 bg-zinc-800 py-2 text-center text-xs font-semibold text-white"
              >
                {WEEKDAY_LABEL[wd]}
              </div>
            ))}
            {cells.map((d, i) => (
              <CalendarCell
                key={i}
                day={d}
                holidayName={d ? apiHolidays[d.date] : undefined}
                past={!!d && d.date <= todayIso}
                overridden={!!d && !!overrides[d.date]}
                selected={!!d && d.date === selected}
                hasIssue={!!d && issueDates.has(d.date)}
                bulkMode={bulkMode}
                bulkChecked={!!d && bulkSelected.includes(d.date)}
                onClick={() => {
                  if (!d) return;
                  if (bulkMode) {
                    if (isWorkLike(d.type)) toggleBulkDate(d.date);
                  } else {
                    setSelected(d.date);
                  }
                }}
              />
            ))}
          </div>

          {selectedDay && (
            <DayEditor
              day={selectedDay}
              holidayName={apiHolidays[selectedDay.date]}
              currentType={effectiveType(selectedDay.date)}
              isThirdWeekFri={isThirdWeekFriday(selectedDay.date)}
              onSelectType={(kind) => setType(selectedDay.date, kind)}
              onToggleOff={(off) => setType(selectedDay.date, off ? "off" : "work")}
              onChangeTime={(field, v) => setOverride(selectedDay.date, field, v)}
              onChangeLeaveStart={(v) => setLeaveStart(selectedDay.date, v)}
            />
          )}

          {issues.length > 0 && (
            <div className="mt-4 rounded border border-amber-300 bg-amber-50 p-3 text-sm text-amber-800">
              <p className="font-semibold">확인이 필요한 날 {issues.length}건</p>
              <ul className="mt-1 list-disc pl-5">
                {issues.map((it, i) => (
                  <li key={i}>
                    {it.date.slice(5)}: {it.message}
                  </li>
                ))}
              </ul>
            </div>
          )}
        </div>

        {/* 우측 요약 */}
        <aside className="w-full shrink-0 space-y-4 lg:w-72">
          <div className="rounded-lg bg-zinc-100 p-4">
            <h2 className="text-sm font-bold text-zinc-700">
              {year}년 {month}월 기준
            </h2>
            <dl className="mt-3 space-y-2 text-sm">
              <Row label="기준 근무시간" value={`${baseHours}h`} hint={baseHint} />
              <Row label="최대 근무시간" value={`${maxHours}h`} hint="휴일근무 포함" />
            </dl>
            <div className="mt-3 border-t border-zinc-200 pt-3 text-xs text-zinc-500">
              <div className="font-semibold text-zinc-600">Core-time</div>
              <div>월~목 10:00 ~ 15:00</div>
              <div>금 10:00 ~ 12:00</div>
            </div>
          </div>

          <div className="rounded-lg bg-zinc-100 p-4">
            <div className="flex items-center justify-between">
              <h2 className="text-sm font-bold text-zinc-700">
                {year}년 {month}월 실제
              </h2>
              <span
                className={`rounded px-2 py-0.5 text-xs font-semibold ${
                  met ? "bg-emerald-100 text-emerald-700" : "bg-red-100 text-red-700"
                }`}
              >
                {met ? "충족" : "미달"}
              </span>
            </div>
            <dl className="mt-3 space-y-2 text-sm">
              <Row
                label="필요 근무시간"
                value={formatDuration(requiredMin)}
                hint={leaveMin > 0 ? `휴가 -${formatDuration(leaveMin)}` : undefined}
              />
              <Row label="실제 근무시간" value={formatDuration(actualMin)} strong />
              <Row
                label="근무시간 (회사 근태)"
                value={formatDuration(actualMin + leaveMin)}
                hint={`기준 ${baseHours}h`}
              />
              <Row
                label="연장 근무시간"
                value={formatDuration(overtimeMin)}
                tone={overtimeMin > 0 ? "blue" : undefined}
              />
              <Row
                label="야근식대"
                value={`${nightMeal.count}건`}
                hint={nightMeal.count > 0 ? `${nightMeal.amount.toLocaleString()}원` : undefined}
                tone={nightMeal.count > 0 ? "orange" : undefined}
              />
              <Row
                label="야근 택시비"
                value={`${nightTaxi.count}건`}
                hint={
                  nightTaxi.count > 0
                    ? `최대 ${nightTaxi.maxAmount.toLocaleString()}원 (실비)`
                    : undefined
                }
                tone={nightTaxi.count > 0 ? "blue" : undefined}
              />
            </dl>
          </div>
        </aside>
      </div>

      {/* 범례 — 색/뱃지/계산 방식을 묶어서 */}
      <div className="mt-6 grid gap-x-8 gap-y-4 text-xs text-zinc-500 sm:grid-cols-2">
        <section>
          <h3 className="font-semibold text-zinc-600">시간 색</h3>
          <ul className="mt-1.5 space-y-1">
            <li>
              <Swatch className="bg-emerald-500" /> 초록 — 자동 분배
            </li>
            <li>
              <Swatch className="bg-amber-500" /> 노랑 — 직접 수정
            </li>
            <li>
              <Swatch className="bg-purple-500" /> 보라 — 휴가 (연차·반차·반반차)
            </li>
            <li>
              <Swatch className="bg-red-500" /> 빨강 — 공휴일
            </li>
            <li>
              <Swatch className="bg-zinc-500" /> 회색 — 실제 근무 (지난 날·오늘)
            </li>
          </ul>
        </section>

        <section>
          <h3 className="font-semibold text-zinc-600">뱃지</h3>
          <ul className="mt-1.5 space-y-1">
            <li>
              🍚 근무 {formatDuration(companyPolicy.nightMeal.eligibleHours * 60)} 이상 — 야근식대{" "}
              {companyPolicy.nightMeal.amount.toLocaleString()}원
            </li>
            <li>
              🚕 {companyPolicy.nightTaxi.afterTime} 이후 퇴근 + 근무{" "}
              {formatDuration(companyPolicy.nightTaxi.minWorkHours * 60)} 이상 — 야근 택시비 최대{" "}
              {companyPolicy.nightTaxi.maxAmount.toLocaleString()}원 실비
            </li>
            <li>ⓘ 마우스를 올리면 실근무·휴가 내역이 보입니다 (휴가일)</li>
          </ul>
        </section>

        <section className="sm:col-span-2">
          <h3 className="font-semibold text-zinc-600">계산 방식</h3>
          <ul className="mt-1.5 list-disc space-y-1 pl-4">
            <li>
              칸에 보이는 숫자는 회사 근태의 <b>근로시간</b>과 같은 기준입니다 (실근무 + 휴가).
            </li>
            <li>
              휴가 신청 시간대가 실제 출퇴근과 겹치면 겹친 만큼은 두 번 세지 않습니다 —
              반차/반반차를 고를 때 신청 시간을 넣어 주세요.
            </li>
            <li>휴게는 합집합이 아니라 실제 체류 기준으로 뺍니다.</li>
            <li>셋째 주 금요일은 출근/미출근(자율 휴무)을 선택할 수 있어요.</li>
          </ul>
        </section>
      </div>

      {/* 일괄 변경 패널 */}
      {bulkMode && (
        <div className="mt-4 rounded-lg border border-indigo-200 bg-indigo-50/50 p-4">
          <div className="flex items-center justify-between">
            <span className="text-sm font-semibold text-indigo-700">
              일괄 변경 · {bulkSelected.length}일 선택
            </span>
            {bulkSelected.length > 0 && (
              <button
                onClick={() => setBulkSelected([])}
                className="text-xs text-zinc-500 hover:text-zinc-700"
              >
                선택 해제
              </button>
            )}
          </div>

          {bulkSelected.length === 0 ? (
            <p className="mt-2 text-xs text-zinc-500">
              달력에서 근무일(체크박스)을 클릭해 선택하세요.
            </p>
          ) : (
            <>
              <div className="mt-3 flex flex-wrap gap-1">
                {[...bulkSelected].sort().map((d) => (
                  <button
                    key={d}
                    onClick={() => toggleBulkDate(d)}
                    className="rounded bg-white px-2 py-0.5 text-xs text-zinc-600 ring-1 ring-indigo-200 hover:bg-indigo-100"
                  >
                    {Number(d.slice(5, 7))}/{Number(d.slice(8))} ✕
                  </button>
                ))}
              </div>
              <div className="mt-4 flex flex-wrap items-end gap-3">
                <label className="flex flex-col gap-1 text-xs text-zinc-500">
                  출근
                  <input
                    type="time"
                    step={1800}
                    value={bulkStart}
                    onChange={(e) => setBulkStart(e.target.value)}
                    className="box-border h-9 rounded-lg border border-zinc-300 bg-white px-3 py-0 text-sm leading-none tabular-nums"
                  />
                </label>
                <label className="flex flex-col gap-1 text-xs text-zinc-500">
                  퇴근
                  <input
                    type="time"
                    step={1800}
                    value={bulkEnd}
                    onChange={(e) => setBulkEnd(e.target.value)}
                    className="box-border h-9 rounded-lg border border-zinc-300 bg-white px-3 py-0 text-sm leading-none tabular-nums"
                  />
                </label>
                <button
                  onClick={applyBulk}
                  className="box-border h-9 rounded-lg bg-indigo-600 px-5 text-sm font-medium leading-none text-white hover:bg-indigo-500"
                >
                  {bulkSelected.length}일에 적용
                </button>
                <button
                  onClick={resetBulk}
                  className="box-border h-9 rounded-lg border border-rose-300 bg-rose-50 px-5 text-sm font-medium leading-none text-rose-600 hover:bg-rose-100"
                >
                  {bulkSelected.length}일 초기화
                </button>
              </div>
            </>
          )}
        </div>
      )}
    </div>
  );
}

function MenuItem({ onClick, children }: { onClick: () => void; children: React.ReactNode }) {
  return (
    <button
      onClick={onClick}
      className="block w-full px-4 py-2 text-left text-zinc-700 hover:bg-zinc-50"
    >
      {children}
    </button>
  );
}

/** ISO 시각 → "M/D HH:MM" */
function formatSavedAt(iso: string): string {
  const d = new Date(iso);
  const hh = String(d.getHours()).padStart(2, "0");
  const mi = String(d.getMinutes()).padStart(2, "0");
  return `${d.getMonth() + 1}/${d.getDate()} ${hh}:${mi}`;
}

function CalendarCell({
  day,
  holidayName,
  past,
  overridden,
  selected,
  hasIssue,
  bulkMode,
  bulkChecked,
  onClick,
}: {
  day: DayPlan | null;
  holidayName?: string;
  past: boolean;
  overridden: boolean;
  selected: boolean;
  hasIssue: boolean;
  bulkMode: boolean;
  bulkChecked: boolean;
  onClick: () => void;
}) {
  if (!day) return <div className="min-h-24 border-b border-r border-zinc-100 bg-zinc-50/40" />;

  const workLike = isWorkLike(day.type);
  const leaveKind = isLeave(day.type) ? day.type : null;
  const net =
    workLike && day.startTime && day.endTime
      ? netForDay(day.startTime, day.endTime, companyPolicy)
      : 0;
  const credit = workCreditMinutes(day, companyPolicy); // 회사 근태의 "근로시간" 과 같은 값
  // 휴가일이면 뱃지에 마우스를 올렸을 때 보여줄 내역. 겹친 날은 왜 명목 시간보다 적은지까지 적는다.
  const creditBreakdown = leaveKind ? leaveBreakdownText(day, leaveKind, net, credit) : null;
  const mealEligible = nightMealStatus(day, companyPolicy) === "eligible";
  const taxiEligible = nightTaxiEligible(day, companyPolicy);
  // 지난 날/오늘 = 실제 근무(진한 회색 라벨), 반차/반반차 = 보라, 시간 수정 = 노랑, 자동 분배 = 초록
  const pill = past
    ? "bg-zinc-600 text-white"
    : leaveKind
      ? "bg-purple-100 text-purple-700"
      : overridden
        ? "bg-amber-100 text-amber-700"
        : "bg-emerald-100 text-emerald-700";

  return (
    <button
      onClick={onClick}
      className={`relative flex min-h-24 flex-col items-stretch justify-start border-b border-r border-zinc-100 p-2 text-left align-top transition-colors hover:bg-zinc-50 ${
        past
          ? "bg-zinc-100"
          : day.type === "holiday"
            ? "bg-red-50"
            : isLeave(day.type)
              ? "bg-purple-50"
              : day.type === "off"
                ? "bg-zinc-100"
                : "bg-white"
      } ${
        bulkChecked
          ? "ring-2 ring-inset ring-indigo-500"
          : selected
            ? "ring-2 ring-inset ring-zinc-800"
            : ""
      }`}
    >
      <div className="flex items-start justify-between gap-1">
        <span className="min-w-0 text-xs font-semibold leading-tight text-zinc-700">
          {Number(day.date.slice(8))}
          {leaveKind && (
            <span className="ml-1 font-medium text-purple-600">{TYPE_LABEL[leaveKind]}</span>
          )}
          {day.type === "holiday" && (
            <span className="ml-1 font-medium text-red-600">{holidayName ?? "공휴일"}</span>
          )}
          {day.type === "off" && <span className="ml-1 font-medium text-zinc-500">미출근</span>}
          {mealEligible && <span title="야근식대 청구 가능 (실근무+휴가 10h30m 이상)"> 🍚</span>}
          {taxiEligible && (
            <span title="야근 택시비 지원 대상 (23시 이후 퇴근 · 근무 8h 이상)"> 🚕</span>
          )}
        </span>
        {bulkMode && workLike ? (
          <span
            className={`flex h-3.5 w-3.5 items-center justify-center rounded border text-[9px] ${
              bulkChecked
                ? "border-indigo-600 bg-indigo-600 text-white"
                : "border-zinc-300 bg-white"
            }`}
          >
            {bulkChecked ? "✓" : ""}
          </span>
        ) : (
          hasIssue && <span className="h-1.5 w-1.5 rounded-full bg-amber-500" />
        )}
      </div>

      {workLike && day.startTime && day.endTime ? (
        <div className="mt-1.5">
          <div className="text-[11px] tabular-nums text-zinc-500">
            {day.startTime}~{day.endTime}
          </div>
          <div
            title={creditBreakdown ?? undefined}
            className={`mt-1 flex items-center justify-center gap-1 rounded px-1.5 py-0.5 text-center text-xs font-semibold ${pill}`}
          >
            {formatDuration(credit)}
            {creditBreakdown && <InfoIcon />}
          </div>
        </div>
      ) : null}
    </button>
  );
}

/** 범례의 색 견본 점 */
function Swatch({ className }: { className: string }) {
  return (
    <span
      className={`mr-1 inline-block h-2 w-2 translate-y-[-1px] rounded-full align-middle ${className}`}
      aria-hidden="true"
    />
  );
}

/** 뱃지에 정보가 더 있다는 표시 (마우스 오버 시 내역이 뜬다) */
function InfoIcon() {
  return (
    <svg viewBox="0 0 16 16" className="h-3 w-3 shrink-0 opacity-75" aria-hidden="true">
      <circle cx="8" cy="8" r="6.6" fill="none" stroke="currentColor" strokeWidth="1.4" />
      <circle cx="8" cy="4.9" r="0.95" fill="currentColor" />
      <path d="M8 7.2v4" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />
    </svg>
  );
}

/**
 * 휴가일 근무시간의 내역 문구.
 * 휴가 시간대가 실제 출퇴근과 겹치면 명목 시간보다 적게 인정되므로 그 이유까지 적는다.
 */
function leaveBreakdownText(
  day: DayPlan,
  leaveKind: LeaveKind,
  net: number,
  credit: number,
): string {
  const label = TYPE_LABEL[leaveKind];
  const leaveMin = credit - net;
  const nominal = LEAVE_HOURS[leaveKind] * 60;
  const overlap = nominal - leaveMin;
  const base = `실근무 ${formatDuration(net)} + ${label} ${formatDuration(leaveMin)} = ${formatDuration(credit)}`;
  if (overlap <= 0) return base;
  return `${base}
(${label} ${formatDuration(nominal)} 중 ${formatDuration(overlap)} 은 실제 근무와 겹쳐 제외)`;
}

function DayEditor({
  day,
  holidayName,
  currentType,
  isThirdWeekFri,
  onSelectType,
  onToggleOff,
  onChangeTime,
  onChangeLeaveStart,
}: {
  day: DayPlan;
  holidayName?: string;
  currentType: Manual;
  isThirdWeekFri: boolean;
  onSelectType: (kind: Manual) => void;
  onToggleOff: (off: boolean) => void;
  onChangeTime: (field: "start" | "end", value: string) => void;
  onChangeLeaveStart: (value: string) => void;
}) {
  const workLike = isWorkLike(day.type);
  const leaveKind = isLeave(day.type) ? day.type : null;
  const net =
    workLike && day.startTime && day.endTime
      ? netForDay(day.startTime, day.endTime, companyPolicy)
      : 0;
  const gross =
    workLike && day.startTime && day.endTime
      ? toMinutes(day.endTime) - toMinutes(day.startTime)
      : 0;
  const meal = nightMealStatus(day, companyPolicy);
  const taxiEligible = nightTaxiEligible(day, companyPolicy);
  const mealBase = workCreditMinutes(day, companyPolicy); // 회사 기준 근무시간(실근무 + 휴가, 겹침 제거)
  const mealNeed = nightMealGrossNeed(day, companyPolicy); // 기준까지 더 있어야 하는 체류(분)
  const leaveCredit = leaveKind ? leaveCreditForDay(day, companyPolicy) : 0;
  // 휴가 시간대를 넣었는데 실제 출퇴근과 겹치면 그 만큼은 두 번 세지 않는다
  const leaveOverlap = leaveKind ? LEAVE_HOURS[leaveKind] * 60 - leaveCredit : 0;
  const leaveEnd =
    leaveKind && day.leaveStart
      ? toTime(toMinutes(day.leaveStart) + LEAVE_HOURS[leaveKind] * 60)
      : null;
  const core = workLike ? companyPolicy.coreTime[day.weekday] : undefined;
  // 셋째 주 금요일이면서 공휴일/휴가가 아닐 때만 자율 휴무(출근/미출근) 선택 노출
  const showOffToggle = isThirdWeekFri && (currentType === "work" || currentType === "off");

  return (
    <div className="mt-4 rounded-xl border border-zinc-200 bg-white p-5">
      {/* 헤더: 날짜 · 코어타임 / 구분 버튼 */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-baseline gap-2">
          <span className="text-base font-bold">
            {day.date.slice(5).replace("-", "월 ")}일 ({WEEKDAY_LABEL[day.weekday]})
          </span>
          {core && (
            <span className="text-xs text-zinc-400">
              코어타임 {core.start}~{core.end}
            </span>
          )}
          {holidayName && <span className="text-sm font-medium text-red-600">{holidayName}</span>}
        </div>
        <div className="flex gap-1.5">
          {TYPE_OPTIONS.map((opt) => (
            <button
              key={opt.kind}
              onClick={() => onSelectType(opt.kind)}
              className={`rounded-md px-3 py-1 text-xs font-medium transition-colors ${
                currentType === opt.kind
                  ? "bg-zinc-800 text-white"
                  : "bg-zinc-50 text-zinc-600 ring-1 ring-zinc-200 hover:bg-zinc-100"
              }`}
            >
              {opt.label}
            </button>
          ))}
        </div>
      </div>

      {/* 셋째 주 금요일: 출근 / 미출근(자율 휴무) 선택 */}
      {showOffToggle && (
        <div className="mt-4 flex flex-wrap items-center gap-3 rounded-lg bg-indigo-50 p-3">
          <span className="text-xs font-semibold text-indigo-700">
            셋째 주 금요일 · 자율 휴무 선택
          </span>
          <span className="text-[11px] text-indigo-400">미출근 시 그 시간만큼 다른 평일로 재분배</span>
          <div className="ml-auto flex gap-1.5">
            <button
              onClick={() => onToggleOff(false)}
              className={`rounded-md px-3 py-1 text-xs font-medium transition-colors ${
                currentType !== "off"
                  ? "bg-indigo-600 text-white"
                  : "bg-white text-indigo-600 ring-1 ring-indigo-200 hover:bg-indigo-100"
              }`}
            >
              출근
            </button>
            <button
              onClick={() => onToggleOff(true)}
              className={`rounded-md px-3 py-1 text-xs font-medium transition-colors ${
                currentType === "off"
                  ? "bg-indigo-600 text-white"
                  : "bg-white text-indigo-600 ring-1 ring-indigo-200 hover:bg-indigo-100"
              }`}
            >
              미출근
            </button>
          </div>
        </div>
      )}

      {/* 반차·반반차 신청 시간대 — 실제 출퇴근과 겹치면 겹친 만큼은 근무시간에 두 번 세지 않는다 */}
      {leaveKind && leaveKind !== "annual" && (
        <div className="mt-4 rounded-lg bg-purple-50 p-3">
          <div className="flex flex-wrap items-end gap-4">
            <label className="flex flex-col gap-1.5">
              <span className="text-xs font-semibold text-purple-700">
                {TYPE_LABEL[leaveKind]} 신청 시간
              </span>
              <input
                type="time"
                step={600}
                value={day.leaveStart ?? ""}
                onChange={(e) => onChangeLeaveStart(e.target.value)}
                className="rounded-lg border border-purple-300 bg-white px-3 py-2 text-sm tabular-nums shadow-sm focus:border-purple-500 focus:outline-none"
              />
            </label>
            <div className="flex flex-col gap-1.5">
              <span className="text-xs text-purple-700">~ 종료</span>
              <span className="py-2 text-sm font-semibold tabular-nums text-purple-800">
                {leaveEnd ?? "—"}
                <span className="ml-1 font-normal opacity-70">
                  ({LEAVE_HOURS[leaveKind]}h)
                </span>
              </span>
            </div>
            {!day.leaveStart && (
              <button
                onClick={() => onChangeLeaveStart(companyPolicy.defaultLeaveStart[leaveKind] ?? "")}
                className="rounded-md bg-white px-3 py-2 text-xs font-medium text-purple-700 ring-1 ring-purple-200 hover:bg-purple-100"
              >
                기본값 {companyPolicy.defaultLeaveStart[leaveKind]} 넣기
              </button>
            )}
          </div>
          <p className="mt-2 text-[11px] text-purple-600">
            {day.leaveStart
              ? leaveOverlap > 0
                ? `실제 출퇴근과 ${formatDuration(leaveOverlap)} 겹칩니다 — 회사 근태처럼 겹친 만큼은 빼고 ${formatDuration(leaveCredit)} 만 인정합니다.`
                : "실제 출퇴근과 겹치지 않아 휴가 전체가 인정됩니다."
              : "비워 두면 겹침을 알 수 없어 명목 시간을 그대로 더합니다. 회사 근태와 분 단위로 맞추려면 신청한 시간을 넣어 주세요."}
          </p>
        </div>
      )}

      {/* 야근식대 알림 — 근무(실근무+휴가) 10h 넘으면 안내, 10h30m 넘으면 청구 가능 */}
      {meal !== "none" && (
        <div
          className={`mt-4 flex flex-wrap items-center gap-2 rounded-lg p-3 text-sm ${
            meal === "eligible"
              ? "bg-orange-50 text-orange-800"
              : "bg-zinc-50 text-zinc-600"
          }`}
        >
          <span className="text-base">🍚</span>
          {meal === "eligible" ? (
            <span className="font-semibold">
              야근식대 {companyPolicy.nightMeal.amount.toLocaleString()}원 청구 가능
            </span>
          ) : (
            <span className="font-semibold">{formatDuration(mealNeed)}만 더 있으면 야근식대</span>
          )}
          <span className="text-xs opacity-70">
            근무 {formatDuration(mealBase)}
            {leaveKind && ` (실근무 ${formatDuration(net)} + 휴가 ${formatDuration(mealBase - net)})`} · 기준{" "}
            {formatDuration(companyPolicy.nightMeal.eligibleHours * 60)}
          </span>
        </div>
      )}

      {/* 야근 택시비 — 23시 이후 퇴근 + 근무인정시간 8h 이상 */}
      {taxiEligible && (
        <div className="mt-2 flex flex-wrap items-center gap-2 rounded-lg bg-blue-50 p-3 text-sm text-blue-800">
          <span className="text-base">🚕</span>
          <span className="font-semibold">
            야근 택시비 최대 {companyPolicy.nightTaxi.maxAmount.toLocaleString()}원 한도 내 실비 지원
          </span>
          <span className="text-xs opacity-70">
            {companyPolicy.nightTaxi.afterTime} 이후 퇴근 · 근무 {formatDuration(mealBase)} (기준{" "}
            {formatDuration(companyPolicy.nightTaxi.minWorkHours * 60)} 이상) · 부서 예산 내 사용
          </span>
        </div>
      )}

      {/* 본문: 출근 · 퇴근 · 실근무 */}
      {workLike ? (
        <div className="mt-4 flex flex-wrap items-end gap-6">
          <label className="flex flex-col gap-1.5">
            <span className="text-xs text-zinc-500">출근</span>
            <input
              type="time"
              step={1800}
              value={day.startTime ?? ""}
              onChange={(e) => onChangeTime("start", e.target.value)}
              className="rounded-lg border border-zinc-300 bg-white px-3 py-2 text-sm tabular-nums shadow-sm focus:border-zinc-500 focus:outline-none"
            />
          </label>
          <label className="flex flex-col gap-1.5">
            <span className="text-xs text-zinc-500">퇴근</span>
            <input
              type="time"
              step={1800}
              value={day.endTime ?? ""}
              onChange={(e) => onChangeTime("end", e.target.value)}
              className="rounded-lg border border-zinc-300 bg-white px-3 py-2 text-sm tabular-nums shadow-sm focus:border-zinc-500 focus:outline-none"
            />
          </label>
          <div className="flex flex-col gap-1.5">
            <span className="text-xs text-zinc-500">실근무</span>
            <span className="py-2 text-base font-bold text-emerald-600">
              {formatDuration(net)}
            </span>
          </div>
          <div className="flex flex-col gap-1.5">
            <span className="text-xs text-zinc-500">체류</span>
            <span className="py-2 text-base font-semibold text-zinc-600">
              {formatDuration(gross)}
            </span>
          </div>
          <div className="flex flex-col gap-1.5">
            <span className="text-xs text-zinc-500">근무시간 (회사 근태)</span>
            <span className="py-2 text-base font-bold text-zinc-900">
              {formatDuration(mealBase)}
              {leaveKind && (
                <span className="ml-1.5 text-sm font-medium text-purple-600">
                  (실근무 + {TYPE_LABEL[leaveKind]} {formatDuration(leaveCredit)})
                </span>
              )}
            </span>
          </div>
        </div>
      ) : (
        <p className="mt-4 text-sm text-zinc-500">
          {TYPE_LABEL[day.type]}
          {day.type === "annual" && " — 종일 휴가 (기준 −8h)"}
          {day.type === "holiday" && " — 근무 없음"}
          {day.type === "off" && " — 근무 미편성 (기준 차감 없음 · 다른 평일로 재분배)"}
        </p>
      )}
    </div>
  );
}

function Row({
  label,
  value,
  hint,
  strong,
  tone,
}: {
  label: string;
  value: string;
  hint?: string;
  strong?: boolean;
  tone?: "blue" | "orange";
}) {
  return (
    <div className="flex items-baseline justify-between gap-3">
      <dt className="leading-snug text-zinc-500">{label}</dt>
      <dd className="shrink-0 text-right">
        <span
          className={`tabular-nums ${strong ? "text-base font-bold" : "font-semibold"} ${
            tone === "blue"
              ? "text-blue-600"
              : tone === "orange"
                ? "text-orange-600"
                : "text-zinc-800"
          }`}
        >
          {value}
        </span>
        {hint && (
          <span className="mt-0.5 block text-[10px] font-normal leading-tight text-zinc-400">
            {hint}
          </span>
        )}
      </dd>
    </div>
  );
}
