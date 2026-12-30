"use client";

import { useEffect, useId, useMemo, useRef, useState } from "react";
import styles from "./glass-city.module.css";

/**
 * 콤보박스가 실제로 쓰는 것만 담은 최소 모양.
 *
 * 전에는 CatalogItem 을 그대로 받았는데, 그러면 카탈로그 아이템이 아닌 것(스프레이
 * 목록 등)은 가짜 CatalogItem 을 지어내야 넘길 수 있다. 쓰는 칸만 요구하면
 * CatalogItem 도 그대로 들어맞는다.
 */
export interface ComboOption {
  key: string;
  name: string;
  /** 색이 본체인 항목의 대표 색(CSS). */
  swatch?: string | null;
  image?: string | null;
  price?: number | null;
  notSold?: boolean;
}

interface Props {
  options: ComboOption[];
  value: string;
  onChange: (key: string) => void;
  placeholder?: string;
}

/**
 * 타이핑으로 걸러 고르는 선택 상자.
 *
 * 머리처럼 후보가 수백 개라 기본 select 로는 못 찾는다. 이름을 입력하면 맞는 것만
 * 추려 보여주고, 클릭이나 엔터로 고른다.
 */
export default function ItemCombobox({ options, value, onChange, placeholder }: Props) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [active, setActive] = useState(0);
  const boxRef = useRef<HTMLDivElement>(null);
  const listId = useId();

  const selected = useMemo(() => options.find((o) => o.key === value) ?? null, [options, value]);

  // 편집 중(열림)이면 입력한 글자를, 아니면 고른 이름을 보여준다. 상태 동기화가
  // 필요 없도록 파생값으로 둔다.
  const text = open ? query : (selected?.name ?? "");

  // 바깥을 누르면 닫는다.
  useEffect(() => {
    if (!open) return;
    function onDown(e: MouseEvent) {
      if (boxRef.current && !boxRef.current.contains(e.target as Node)) setOpen(false);
    }
    document.addEventListener("mousedown", onDown);
    return () => document.removeEventListener("mousedown", onDown);
  }, [open]);

  // 목록은 열려 있을 때만 그려지니 다 보여줘도 괜찮다(최대 500여 개).
  const matches = useMemo(() => {
    const q = query.trim();
    return q ? options.filter((o) => o.name.includes(q)) : options;
  }, [options, query]);

  function choose(item: ComboOption) {
    onChange(item.key);
    setOpen(false);
  }

  function onKeyDown(e: React.KeyboardEvent) {
    if (e.key === "ArrowDown") {
      e.preventDefault();
      setOpen(true);
      setActive((i) => Math.min(i + 1, matches.length - 1));
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      setActive((i) => Math.max(i - 1, 0));
    } else if (e.key === "Enter") {
      e.preventDefault();
      if (open && matches[active]) choose(matches[active]);
    } else if (e.key === "Escape") {
      setOpen(false);
    }
  }

  return (
    <div className={styles.combo} ref={boxRef}>
      <input
        className={styles.comboInput}
        type="text"
        value={text}
        placeholder={placeholder ?? "이름 검색…"}
        role="combobox"
        aria-expanded={open}
        aria-controls={listId}
        aria-autocomplete="list"
        onFocus={() => {
          setQuery("");
          setOpen(true);
          setActive(0);
        }}
        onChange={(e) => {
          setQuery(e.target.value);
          setOpen(true);
          setActive(0);
        }}
        onKeyDown={onKeyDown}
      />
      {value && (
        <button
          type="button"
          className={styles.comboClear}
          aria-label="지우기"
          onClick={() => {
            onChange("");
            setQuery("");
          }}
        >
          ✕
        </button>
      )}
      {open && matches.length > 0 && (
        <ul className={styles.comboList} id={listId} role="listbox">
          {matches.map((o, i) => (
            <li key={o.key} role="option" aria-selected={o.key === value}>
              <button
                type="button"
                className={
                  i === active
                    ? styles.comboOptActive
                    : o.key === value
                      ? styles.comboOptOn
                      : styles.comboOpt
                }
                // blur 로 닫히기 전에 선택되도록 mousedown 으로 잡는다.
                onMouseDown={(e) => {
                  e.preventDefault();
                  choose(o);
                }}
                onMouseEnter={() => setActive(i)}
              >
                {o.swatch ? (
                  <span className={styles.comboSwatch} style={{ background: o.swatch }} />
                ) : o.image ? (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img className={styles.comboThumb} src={o.image} alt="" loading="lazy" />
                ) : (
                  <span className={styles.comboThumb} />
                )}
                <span className={styles.comboName}>{o.name}</span>
                {o.notSold && <span className={styles.comboNotSold}>미판매</span>}
                {o.price != null && (
                  <span className={styles.comboPrice}>{o.price.toLocaleString()}T</span>
                )}
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
