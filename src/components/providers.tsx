"use client";

import { createContext, useCallback, useContext, useMemo, useState, useSyncExternalStore } from "react";
import { dicts, type Dict, type Lang } from "@/lib/i18n/dict";

type Theme = "light" | "dark";
type Prefs = { lang: Lang; setLang: (l: Lang) => void; theme: Theme; setTheme: (t: Theme) => void; t: Dict; isDemo: boolean };

const Ctx = createContext<Prefs | null>(null);

const readTheme = (): Theme => (document.documentElement.classList.contains("dark") ? "dark" : "light");
function subscribeTheme(cb: () => void) {
  const mo = new MutationObserver(cb);
  mo.observe(document.documentElement, { attributes: true, attributeFilter: ["class"] });
  return () => mo.disconnect();
}
const YEAR = 60 * 60 * 24 * 365;

/**
 * สลับภาษา/ธีมฝั่ง client ทันทีโดยไม่โหลดหน้าใหม่
 * จึงไม่รีเซ็ตตัวจับเวลา MediaRecorder ร่างคำตอบ หรือสถานะพาร์ทที่อยู่ใน state ของหน้าฝึก
 * ค่าที่เลือกเก็บใน cookie เพื่อให้เซิร์ฟเวอร์เรนเดอร์ภาษา/ธีมถูกตั้งแต่ HTML แรก
 */
export function PrefsProvider({ initialLang, initialTheme, isDemo, children }: { initialLang: Lang; initialTheme: Theme; isDemo: boolean; children: React.ReactNode }) {
  const [lang, setLangState] = useState<Lang>(initialLang);
  // ธีมจริงอ่านจาก class ของ <html> (สคริปต์ใน <head> ตั้งตามอุปกรณ์ครั้งแรกก่อนแสดงผล)
  // ใช้ useSyncExternalStore: เซิร์ฟเวอร์ใช้ค่า cookie, เบราว์เซอร์ใช้ class จริง ไม่เกิด hydration mismatch
  const theme = useSyncExternalStore(subscribeTheme, readTheme, () => initialTheme);

  const setLang = useCallback((l: Lang) => {
    setLangState(l);
    document.documentElement.lang = l;
    document.cookie = `pt_lang=${l}; path=/; max-age=${YEAR}; samesite=lax`;
  }, []);

  const setTheme = useCallback((t: Theme) => {
    document.documentElement.classList.toggle("dark", t === "dark");
    document.documentElement.style.colorScheme = t;
    document.cookie = `pt_theme=${t}; path=/; max-age=${YEAR}; samesite=lax`;
  }, []);

  const value = useMemo(() => ({ lang, setLang, theme, setTheme, t: dicts[lang], isDemo }), [lang, setLang, theme, setTheme, isDemo]);
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export function usePrefs() {
  const v = useContext(Ctx);
  if (!v) throw new Error("PrefsProvider missing");
  return v;
}
export const useT = () => usePrefs().t;

/** เลือกข้อความแปลที่ผู้ดูแลรับรองแล้วเมื่ออยู่โหมด EN มิฉะนั้นใช้ต้นฉบับ */
export function usePick() {
  const { lang } = usePrefs();
  return (orig: string | null | undefined, en: string | null | undefined) => (lang === "en" && en ? en : (orig ?? ""));
}
