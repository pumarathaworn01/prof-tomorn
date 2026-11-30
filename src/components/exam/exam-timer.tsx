"use client";

import { AlarmClock, BellOff, BellRing, Hourglass } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { fmtClock } from "@/lib/client";
import { usePrefs } from "../providers";
import { Progress, cn } from "../ui";
import { SOUNDS, type useAlertSound } from "./use-alert-sound";

export type TimerPhase = "prep" | "reading" | "exam" | "done";

export type ExamTimerProps = {
  /** ช่วงที่ parent กำหนดจากสถานะ attempt ของเซิร์ฟเวอร์ */
  phase: TimerPhase;
  /** เวลาสิ้นสุดช่วงอ่านโจทย์ (ISO) */
  readingEndsAt?: string | null;
  /** deadline ของช่วงสอบจากเซิร์ฟเวอร์ (ISO) */
  deadlineAt?: string | null;
  startedAt?: string | null;
  durationSeconds: number;
  readingSeconds?: number;
  /** ส่วนต่างนาฬิกา server - client (ms) วัดตอนดึงสถานะ */
  clockOffsetMs: number;
  /** โหมด Overtime: หมดเวลาแล้วนับต่อเป็นเวลาเกิน */
  allowOvertime?: boolean;
  sound: ReturnType<typeof useAlertSound>;
  onReadingEnd?: () => void;
  onTimeUp?: () => void;
  className?: string;
};

/**
 * ExamTimerComponent — ตัวจับเวลาที่นำกลับมาใช้ได้ทั้ง OSCE และ MEQ
 *
 * หลักการสำคัญ:
 * - ไม่นับถอยหลังด้วยการลบทีละวินาที (setInterval คลาดเคลื่อนเมื่อสลับแท็บ/จอดับ)
 *   แต่คำนวณ "deadline - เวลาปัจจุบันของเซิร์ฟเวอร์" ทุก tick โดยชดเชย clockOffsetMs
 * - เซิร์ฟเวอร์เป็นผู้ตัดสิน deadline และการรับคำตอบ คอมโพเนนต์นี้แค่แสดงผลและแจ้งเหตุการณ์
 * - เหตุการณ์ (เตือน 2 นาที/1 นาที/หมดเวลา) ยิงเมื่อ "ข้าม" เกณฑ์ขณะเปิดหน้าอยู่เท่านั้น
 *   และยิงครั้งเดียวต่อ deadline — เปิดหน้าใหม่หลังเลยเกณฑ์จะไม่ส่งเสียงย้อนหลัง
 */
export function ExamTimer(p: ExamTimerProps) {
  const { t } = usePrefs();
  const [now, setNow] = useState(() => Date.now() + p.clockOffsetMs);
  const [announce, setAnnounce] = useState("");
  const prevRemaining = useRef<number | null>(null);
  const fired = useRef<{ key: string; set: Set<string> }>({ key: "", set: new Set() });
  const cb = useRef(p);
  // เก็บ callback ล่าสุดหลัง render (ไม่แตะ ref ระหว่าง render)
  useEffect(() => {
    cb.current = p;
  });

  useEffect(() => {
    const tick = () => setNow(Date.now() + cb.current.clockOffsetMs);
    tick();
    const id = window.setInterval(tick, 250);
    // กลับมาที่แท็บ: คำนวณใหม่ทันทีแทนรอ tick ถัดไป
    document.addEventListener("visibilitychange", tick);
    return () => {
      window.clearInterval(id);
      document.removeEventListener("visibilitychange", tick);
    };
  }, []);

  const deadline = p.deadlineAt ? Date.parse(p.deadlineAt) : null;
  const readingEnd = p.readingEndsAt ? Date.parse(p.readingEndsAt) : null;
  const inReading = p.phase === "reading" && readingEnd != null;
  const target = inReading ? readingEnd : deadline;
  const remaining = target != null ? (target - now) / 1000 : p.durationSeconds;
  const overtime = p.phase === "exam" && remaining < 0;

  const key = `${p.phase}|${target ?? ""}`;

  useEffect(() => {
    // เหตุการณ์ยิงครั้งเดียวต่อ (ช่วง, deadline) — เปลี่ยน deadline/ช่วงแล้วเริ่มนับใหม่
    if (fired.current.key !== key) fired.current = { key, set: new Set() };
    const once = (name: string, fn: () => void) => {
      if (fired.current.set.has(name)) return;
      fired.current.set.add(name);
      fn();
    };
    const prev = prevRemaining.current;
    prevRemaining.current = remaining;
    if (p.phase === "exam" && target != null) {
      if (prev === null && remaining > p.durationSeconds - 3) {
        once("start", () => p.sound.play(SOUNDS.start));
      }
      if (prev !== null && prev > 120 && remaining <= 120 && remaining > 0) once("w2", () => { p.sound.play(SOUNDS.warn2); setAnnounce(t.timer.warn2); });
      if (prev !== null && prev > 60 && remaining <= 60 && remaining > 0) once("w1", () => { p.sound.play(SOUNDS.warn1); setAnnounce(t.timer.warn1); });
      if (remaining <= 0) {
        once("up", () => {
          if (prev !== null && prev > 0) p.sound.play(SOUNDS.timeUp);
          setAnnounce(t.timer.timeUp);
          cb.current.onTimeUp?.();
        });
      }
    }
    if (inReading && remaining <= 0) once("readEnd", () => cb.current.onReadingEnd?.());
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [Math.ceil(remaining), p.phase, target]);

  const total = inReading ? (p.readingSeconds ?? 0) : p.durationSeconds;
  const pct = target == null ? 0 : Math.min(100, Math.max(0, ((total - Math.max(0, remaining)) / Math.max(1, total)) * 100));
  const tone = overtime || (p.phase === "exam" && remaining <= 60) ? "danger" : p.phase === "exam" && remaining <= 120 ? "warning" : "primary";
  const label =
    p.phase === "prep" ? t.timer.prep : inReading ? t.timer.reading : p.phase === "done" ? t.timer.timeUp : overtime ? (p.allowOvertime ? t.timer.overtime : t.timer.timeUp) : t.timer.exam;
  const shown = p.phase === "prep" ? p.durationSeconds : overtime ? -remaining : Math.max(0, remaining);
  const color = { primary: "text-primary", warning: "text-warning", danger: "text-danger" }[tone];
  const soundLabel = p.sound.state === "ready" ? t.timer.soundOn : p.sound.state === "blocked" ? t.timer.soundBlocked : t.timer.soundOff;

  return (
    <div className={cn("glass rounded-2xl !bg-[var(--glass-strong)] px-4 py-3", p.className)}>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          {inReading ? <Hourglass className={cn("size-6", color)} aria-hidden /> : <AlarmClock className={cn("size-6", color)} aria-hidden />}
          <div>
            <div className={cn("text-sm font-bold", color)}>{label}</div>
            <div className={cn("tabular text-4xl font-bold leading-none tracking-tight sm:text-5xl", color)} aria-label={`${label} ${fmtClock(shown)}`}>
              {overtime ? "+" : ""}
              {fmtClock(shown)}
            </div>
          </div>
        </div>
        <button
          type="button"
          onClick={() => p.sound.unlock()}
          className={cn(
            "inline-flex items-center gap-2 rounded-xl border px-3 py-2 text-sm font-bold",
            p.sound.state === "ready" ? "border-success/40 bg-success-soft text-success" : "border-warning/40 bg-warning-soft text-warning",
          )}
        >
          {p.sound.state === "ready" ? <BellRing className="size-4" aria-hidden /> : <BellOff className="size-4" aria-hidden />}
          {soundLabel}
        </button>
      </div>
      <Progress className="mt-3" value={overtime ? 100 : pct} tone={tone} label={t.timer.remaining} />
      {/* อ่านออกเสียงเฉพาะตอนข้ามเกณฑ์ ไม่ใช่ทุกวินาที */}
      <div aria-live="assertive" className="sr-only">{announce}</div>
      {announce && p.phase === "exam" && remaining > 0 && remaining <= 120 && (
        <div className={cn("mt-2 text-sm font-bold", color)}>{remaining <= 60 ? t.timer.warn1 : t.timer.warn2}</div>
      )}
    </div>
  );
}
