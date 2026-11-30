"use client";

import { useCallback, useRef, useState } from "react";

export type MicState = "idle" | "requesting" | "ready" | "denied" | "unsupported";
export type RecState = "idle" | "recording" | "stopped";

/** เลือกชนิดไฟล์ที่เบราว์เซอร์รองรับ: Chrome/Edge = webm/opus, Safari/iPad = mp4 (AAC) */
function pickMime() {
  if (typeof MediaRecorder === "undefined") return null;
  for (const m of ["audio/webm;codecs=opus", "audio/webm", "audio/mp4;codecs=mp4a.40.2", "audio/mp4", "audio/ogg;codecs=opus"]) {
    if (MediaRecorder.isTypeSupported?.(m)) return m;
  }
  return "";
}

/**
 * อัดเสียงด้วย MediaRecorder
 * - ขอสิทธิ์ไมค์ก่อน (requestMic) แต่เริ่มเก็บเสียงเมื่อเข้าช่วงสอบจริง (start)
 * - เก็บ stream/recorder ใน ref จึงไม่หายเมื่อสลับภาษา/ธีม (ซึ่งแค่ re-render)
 */
export function useRecorder() {
  const stream = useRef<MediaStream | null>(null);
  const rec = useRef<MediaRecorder | null>(null);
  const chunks = useRef<Blob[]>([]);
  const startedAt = useRef<number>(0);
  const [mic, setMic] = useState<MicState>("idle");
  const [state, setState] = useState<RecState>("idle");
  const [level, setLevel] = useState(0);

  const requestMic = useCallback(async () => {
    if (!navigator.mediaDevices?.getUserMedia || pickMime() === null) {
      setMic("unsupported");
      return false;
    }
    setMic("requesting");
    try {
      stream.current = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true } });
      setMic("ready");
      // วัดระดับเสียงเพื่อแสดงว่าไมค์รับเสียงอยู่
      try {
        const ctx = new AudioContext();
        const src = ctx.createMediaStreamSource(stream.current);
        const an = ctx.createAnalyser();
        an.fftSize = 256;
        src.connect(an);
        const buf = new Uint8Array(an.frequencyBinCount);
        const loop = () => {
          if (!stream.current) return ctx.close();
          an.getByteTimeDomainData(buf);
          let peak = 0;
          for (const v of buf) peak = Math.max(peak, Math.abs(v - 128));
          setLevel(peak / 128);
          requestAnimationFrame(loop);
        };
        loop();
      } catch {
        /* ไม่มี meter ก็อัดได้ */
      }
      return true;
    } catch {
      setMic("denied");
      return false;
    }
  }, []);

  const start = useCallback(() => {
    if (!stream.current || rec.current?.state === "recording") return;
    const mime = pickMime() || undefined;
    const r = new MediaRecorder(stream.current, { ...(mime ? { mimeType: mime } : {}), audioBitsPerSecond: 48_000 }); // 48 kbps พอสำหรับเสียงพูด: 15 นาที ≈ 5.4 MB
    chunks.current = [];
    r.ondataavailable = (e) => e.data.size && chunks.current.push(e.data);
    r.start(1000); // เก็บเป็นช่วงละ 1 วินาที ลดความเสี่ยงข้อมูลหายก้อนใหญ่
    rec.current = r;
    startedAt.current = performance.now();
    setState("recording");
  }, []);

  /** หยุดอัดและคืนไฟล์พร้อมความยาว (วินาที) */
  const stop = useCallback(
    () =>
      new Promise<{ blob: Blob; duration: number } | null>((resolve) => {
        const r = rec.current;
        if (!r || r.state === "inactive") return resolve(null);
        r.onstop = () => {
          const type = r.mimeType || "audio/webm";
          const duration = (performance.now() - startedAt.current) / 1000;
          setState("stopped");
          resolve({ blob: new Blob(chunks.current, { type }), duration });
        };
        r.stop();
      }),
    [],
  );

  const release = useCallback(() => {
    stream.current?.getTracks().forEach((t) => t.stop());
    stream.current = null;
  }, []);

  return { mic, state, level, requestMic, start, stop, release };
}

/** อ่านความยาวไฟล์เสียงที่อัปโหลดด้วย <audio> metadata */
export function audioFileDuration(file: File) {
  return new Promise<number | null>((resolve) => {
    const a = document.createElement("audio");
    const url = URL.createObjectURL(file);
    a.preload = "metadata";
    a.onloadedmetadata = () => {
      const d = Number.isFinite(a.duration) ? a.duration : null;
      URL.revokeObjectURL(url);
      resolve(d);
    };
    a.onerror = () => {
      URL.revokeObjectURL(url);
      resolve(null);
    };
    a.src = url;
  });
}
