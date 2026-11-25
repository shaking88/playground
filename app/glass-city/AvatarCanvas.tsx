"use client";

import { useEffect, useRef, useState } from "react";
import styles from "./glass-city.module.css";
import type { CatalogItem } from "./lib/game-data";
import { accessoryHeadSlot, partCoords, renderAvatar } from "./lib/avatar";
import type { BodyPart, RenderAccessory } from "./lib/avatar";

interface Props {
  head: CatalogItem | null;
  body: CatalogItem | null;
  accessories: CatalogItem[];
  held: CatalogItem | null;
  hairSpray: number[] | null;
  bodySprays: Partial<Record<BodyPart, number[]>> | null;
}

/** 고른 머리·몸·장식·손 아이템을 실제 게임 스프라이트로 겹쳐 정면 아바타로 그린다. */
export default function AvatarCanvas({ head, body, accessories, held, hairSpray, bodySprays }: Props) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [status, setStatus] = useState<"idle" | "loading" | "done" | "error">("idle");

  const headCoords = head ? partCoords(head) : null;
  const bodyCoords = body ? partCoords(body) : null;
  const heldCoords = held ? partCoords(held) : null;

  const accParts: RenderAccessory[] = accessories
    .map((item) => {
      const c = partCoords(item);
      return c ? { ...c, headSlot: accessoryHeadSlot(c.style, item.name) } : null;
    })
    .filter((a): a is RenderAccessory => a !== null);

  const headKey = headCoords ? `h${headCoords.classNumber}:${headCoords.style}` : "";
  const bodyKey = bodyCoords ? `b${bodyCoords.classNumber}:${bodyCoords.style}` : "";
  const heldKey = heldCoords ? `x${heldCoords.style}` : "";
  const sprayKey = hairSpray ? hairSpray.join(".") : "";
  const bodySprayKey = bodySprays
    ? (["skin", "top", "bottom"] as BodyPart[])
        .map((p) => `${p}:${bodySprays[p]?.join(".") ?? ""}`)
        .join("|")
    : "";
  const accKey = accParts.map((a) => `${a.classNumber}:${a.style}:${a.headSlot}`).join(",");

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    if (!headCoords && !bodyCoords) {
      setStatus("idle");
      const ctx = canvas.getContext("2d");
      ctx?.clearRect(0, 0, canvas.width, canvas.height);
      return;
    }

    let cancelled = false;
    setStatus("loading");
    renderAvatar(canvas, {
      head: headCoords,
      body: bodyCoords,
      accessories: accParts,
      held: heldCoords,
      hairSpray,
      bodySprays,
      scale: 1,
    })
      .then((r) => {
        if (!cancelled) setStatus(r.ok ? "done" : "error");
      })
      .catch(() => {
        if (!cancelled) setStatus("error");
      });
    return () => {
      cancelled = true;
    };
    // 좌표 문자열이 바뀔 때만 다시 그린다.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [headKey, bodyKey, accKey, heldKey, sprayKey, bodySprayKey]);

  const empty = !headCoords && !bodyCoords;

  return (
    <div className={styles.avatarStage}>
      <canvas ref={canvasRef} className={styles.avatarCanvas} hidden={empty || status === "error"} />
      {empty && <p className={styles.avatarHint}>머리와 몸을 고르면 아바타로 보여줘요.</p>}
      {status === "loading" && <span className={styles.avatarLoading}>그리는 중…</span>}
      {status === "error" && !empty && (
        <p className={styles.avatarHint}>이 조합은 아바타로 그릴 수 없어요.</p>
      )}
    </div>
  );
}
