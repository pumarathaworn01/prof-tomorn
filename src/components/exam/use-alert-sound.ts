"use client";

import { useCallback, useRef, useState } from "react";

export type SoundState = "locked" | "ready" | "blocked";

/**
 * เสียงเตือนด้วย Web Audio (ไม่ต้องโหลดไฟล์)
 * iPad/iOS อนุญาตให้เล่นเสียงเฉพาะหลังผู้ใช้แตะ — ต้องเรียก unlock() จาก onClick เสมอ
 */
export function useAlertSound() {
  const ctxRef = useRef<AudioContext | null>(null);
  const [state, setState] = useState<SoundState>("locked");

  const unlock = useCallback(async () => {
    try {
      const AC = window.AudioContext ?? (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      if (!AC) return setState("blocked");
      ctxRef.current ??= new AC();
      if (ctxRef.current.state !== "running") await ctxRef.current.resume();
      // เล่นเสียงเงียบสั้นๆ เพื่อปลดล็อก iOS
      const o = ctxRef.current.createOscillator();
      const g = ctxRef.current.createGain();
      g.gain.value = 0;
      o.connect(g).connect(ctxRef.current.destination);
      o.start();
      o.stop(ctxRef.current.currentTime + 0.01);
      setState(ctxRef.current.state === "running" ? "ready" : "blocked");
    } catch {
      setState("blocked");
    }
  }, []);

  /** pattern: รายการ [ความถี่ Hz, ระยะเวลา ms] */
  const play = useCallback((pattern: [number, number][]) => {
    const ctx = ctxRef.current;
    if (!ctx || ctx.state !== "running") {
      setState(ctx ? "blocked" : "locked");
      return false;
    }
    let t = ctx.currentTime + 0.02;
    for (const [freq, ms] of pattern) {
      const o = ctx.createOscillator();
      const g = ctx.createGain();
      o.type = "sine";
      o.frequency.value = freq;
      g.gain.setValueAtTime(0.0001, t);
      g.gain.exponentialRampToValueAtTime(0.35, t + 0.02);
      g.gain.exponentialRampToValueAtTime(0.0001, t + ms / 1000);
      o.connect(g).connect(ctx.destination);
      o.start(t);
      o.stop(t + ms / 1000 + 0.02);
      t += ms / 1000 + 0.08;
    }
    return true;
  }, []);

  return { state, unlock, play };
}

export const SOUNDS = {
  start: [[880, 180], [1175, 260]] as [number, number][],
  warn2: [[740, 220], [740, 220]] as [number, number][],
  warn1: [[880, 200], [880, 200], [880, 200]] as [number, number][],
  timeUp: [[660, 300], [520, 300], [440, 700]] as [number, number][],
};
