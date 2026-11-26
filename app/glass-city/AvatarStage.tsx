"use client";

import { useEffect, useRef, useState } from "react";
import styles from "./glass-city.module.css";
import type { CatalogItem } from "./lib/game-data";
import {
  accessoryHeadSlot,
  drawAvatarFrame,
  loadAvatar,
  partCoords,
} from "./lib/avatar";
import type { BodyPart, HeadPart, LoadedAvatar, RenderAccessory, RenderOptions } from "./lib/avatar";

interface Props {
  head: CatalogItem | null;
  body: CatalogItem | null;
  accessories: CatalogItem[];
  held: CatalogItem | null;
  headSprays: Partial<Record<HeadPart, number[]>> | null;
  bodySprays: Partial<Record<BodyPart, number[]>> | null;
  accessorySprays: (number[] | null)[];
  heldSpray: number[] | null;
}

const FACING_LABELS = ["앞", "오른쪽", "뒤", "왼쪽"];

/** 고른 아바타를 움직이게(걷기·제스처) 보여주고, 4방향·4표정 미리보기도 함께 그린다. */
export default function AvatarStage({
  head,
  body,
  accessories,
  held,
  headSprays,
  bodySprays,
  accessorySprays,
  heldSpray,
}: Props) {
  const mainRef = useRef<HTMLCanvasElement>(null);
  const gridRef = useRef<Record<string, HTMLCanvasElement | null>>({});
  const [loaded, setLoaded] = useState<LoadedAvatar | null>(null);
  const [status, setStatus] = useState<"idle" | "loading" | "done" | "error">("idle");
  const [facing, setFacing] = useState(0);
  const [moodSel, setMoodSel] = useState(0);
  const [actionIdx, setActionIdx] = useState(0);
  const [playing, setPlaying] = useState(true);

  const headCoords = head ? partCoords(head) : null;
  const bodyCoords = body ? partCoords(body) : null;
  const heldCoords = held ? partCoords(held) : null;

  const accParts: RenderAccessory[] = accessories.flatMap((item, i) => {
    const c = partCoords(item);
    if (!c) return [];
    return [{ ...c, headSlot: accessoryHeadSlot(c.style, item.name), spray: accessorySprays[i] ?? null }];
  });

  // 좌표·색이 바뀌면 다시 로드.
  const depKey = JSON.stringify({
    h: headCoords,
    b: bodyCoords,
    x: heldCoords,
    a: accParts.map((a) => [a.classNumber, a.style, a.headSlot, a.spray]),
    hs: headSprays,
    bs: bodySprays,
    xs: heldSpray,
  });

  const empty = !headCoords && !bodyCoords;

  // 아바타 로드.
  useEffect(() => {
    if (empty) {
      setLoaded(null);
      setStatus("idle");
      return;
    }
    let cancelled = false;
    setStatus("loading");
    const opts: RenderOptions = {
      head: headCoords,
      body: bodyCoords,
      accessories: accParts,
      held: heldCoords,
      headSprays,
      bodySprays,
      heldSpray,
    };
    loadAvatar(opts)
      .then((la) => {
        if (cancelled) return;
        setLoaded(la.ok ? la : null);
        setActionIdx(0);
        setMoodSel((m) => (m < la.moods.length ? m : 0));
        setStatus(la.ok ? "done" : "error");
      })
      .catch(() => !cancelled && setStatus("error"));
    return () => {
      cancelled = true;
    };
    // depKey 로 묶어 좌표/색이 바뀔 때만 다시 로드.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [depKey]);

  const mood = loaded?.moods[moodSel]?.idx ?? 0;
  const action = loaded?.actions[actionIdx] ?? loaded?.actions[0];

  // 메인 아바타 애니메이션 루프.
  useEffect(() => {
    const canvas = mainRef.current;
    if (!canvas || !loaded || !action) return;
    const frames = action.framesByFacing[facing] ?? [0];
    drawAvatarFrame(canvas, loaded, { facing, mood, bodyPose: frames[0] }, 1);
    if (!playing || frames.length <= 1) return;
    let i = 0;
    const id = window.setInterval(() => {
      i = (i + 1) % frames.length;
      drawAvatarFrame(canvas, loaded, { facing, mood, bodyPose: frames[i] }, 1);
    }, loaded.frameDurationMs);
    return () => window.clearInterval(id);
  }, [loaded, action, facing, mood, playing]);

  // 4방향 · 4표정 정적 미리보기 그리드.
  useEffect(() => {
    if (!loaded) return;
    for (let f = 0; f < 4; f += 1) {
      const cv = gridRef.current[`dir${f}`];
      if (cv) drawAvatarFrame(cv, loaded, { facing: f, mood }, 1);
    }
    loaded.moods.forEach((m, mi) => {
      const cv = gridRef.current[`mood${mi}`];
      if (cv) drawAvatarFrame(cv, loaded, { facing: 0, mood: m.idx }, 1);
    });
  }, [loaded, mood]);

  if (empty) {
    return (
      <div className={styles.avatarStage}>
        <p className={styles.avatarHint}>머리와 몸을 고르면 아바타로 보여줘요.</p>
      </div>
    );
  }

  return (
    <div className={styles.stageWrap}>
      <div className={styles.stageMain}>
        <canvas
          ref={mainRef}
          className={styles.avatarCanvas}
          hidden={status === "error"}
        />
        {status === "loading" && <span className={styles.avatarLoading}>그리는 중…</span>}
        {status === "error" && (
          <p className={styles.avatarHint}>이 조합은 아바타로 그릴 수 없어요.</p>
        )}
      </div>

      {loaded && status === "done" && (
        <div className={styles.stageControls}>
          {/* 동작 */}
          <div className={styles.ctrlRow}>
            <span className={styles.ctrlLabel}>동작</span>
            <div className={styles.ctrlBtns}>
              {loaded.actions.map((a, i) => (
                <button
                  type="button"
                  key={a.id}
                  className={i === actionIdx ? styles.ctrlBtnOn : styles.ctrlBtn}
                  onClick={() => setActionIdx(i)}
                >
                  {a.label}
                </button>
              ))}
              <button
                type="button"
                className={styles.ctrlBtn}
                onClick={() => setPlaying((p) => !p)}
                title={playing ? "정지" : "재생"}
              >
                {playing ? "⏸ 정지" : "▶ 재생"}
              </button>
            </div>
          </div>

          {/* 방향 */}
          <div className={styles.ctrlRow}>
            <span className={styles.ctrlLabel}>방향</span>
            <div className={styles.ctrlBtns}>
              {FACING_LABELS.map((lab, f) => (
                <button
                  type="button"
                  key={lab}
                  className={f === facing ? styles.ctrlBtnOn : styles.ctrlBtn}
                  onClick={() => setFacing(f)}
                >
                  {lab}
                </button>
              ))}
            </div>
          </div>

          {/* 표정 */}
          {loaded.moods.length > 1 && (
            <div className={styles.ctrlRow}>
              <span className={styles.ctrlLabel}>표정</span>
              <div className={styles.ctrlBtns}>
                {loaded.moods.map((m, mi) => (
                  <button
                    type="button"
                    key={m.label}
                    className={mi === moodSel ? styles.ctrlBtnOn : styles.ctrlBtn}
                    onClick={() => setMoodSel(mi)}
                  >
                    {m.label}
                  </button>
                ))}
              </div>
            </div>
          )}

          {/* 4방향 미리보기 */}
          <div className={styles.previewGroup}>
            <span className={styles.previewTitle}>4방향</span>
            <div className={styles.previewThumbs}>
              {FACING_LABELS.map((lab, f) => (
                <figure key={lab} className={styles.previewThumb}>
                  <canvas
                    ref={(el) => {
                      gridRef.current[`dir${f}`] = el;
                    }}
                  />
                  <figcaption>{lab}</figcaption>
                </figure>
              ))}
            </div>
          </div>

          {/* 4표정 미리보기 */}
          {loaded.moods.length > 1 && (
            <div className={styles.previewGroup}>
              <span className={styles.previewTitle}>표정</span>
              <div className={styles.previewThumbs}>
                {loaded.moods.map((m, mi) => (
                  <figure key={m.label} className={styles.previewThumb}>
                    <canvas
                      ref={(el) => {
                        gridRef.current[`mood${mi}`] = el;
                      }}
                    />
                    <figcaption>{m.label}</figcaption>
                  </figure>
                ))}
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
