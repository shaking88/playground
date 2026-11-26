"use client";

import { useEffect, useRef } from "react";
import styles from "./glass-city.module.css";
import { drawAvatarFrame, loadAvatar } from "./lib/avatar";
import type { RenderOptions } from "./lib/avatar";

interface Props {
  opts: RenderOptions;
}

/** 저장한 코디를 정면 정지 아바타 썸네일로 그린다. */
export default function AvatarThumb({ opts }: Props) {
  const ref = useRef<HTMLCanvasElement>(null);
  const depKey = JSON.stringify(opts);

  useEffect(() => {
    const canvas = ref.current;
    if (!canvas) return;
    let cancelled = false;
    loadAvatar(opts)
      .then((la) => {
        if (cancelled || !la.ok) return;
        drawAvatarFrame(canvas, la, { facing: 0, mood: 0 }, 1);
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [depKey]);

  return <canvas ref={ref} className={styles.thumbCanvas} />;
}
