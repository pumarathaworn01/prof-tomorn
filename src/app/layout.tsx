import type { Metadata, Viewport } from "next";
import localFont from "next/font/local";
import { cookies } from "next/headers";
import { PrefsProvider } from "@/components/providers";
import { config } from "@/lib/config";
import "./globals.css";

// LINE Seed Sans TH (SIL OFL 1.1) จากชุดฟอนต์ทางการ seed.line.me — Regular เนื้อหา, Bold หัวข้อ/ปุ่ม/ตัวจับเวลา
const lineSeed = localFont({
  src: [
    { path: "./fonts/LINESeedSansTH_W_Rg.woff2", weight: "400", style: "normal" },
    { path: "./fonts/LINESeedSansTH_W_Bd.woff2", weight: "700", style: "normal" },
  ],
  variable: "--font-line-seed",
  display: "swap",
  fallback: ["Noto Sans Thai", "Sukhumvit Set", "Thonburi", "Leelawadee UI", "system-ui", "sans-serif"],
});

export const metadata: Metadata = {
  title: "Prof.Tomorn — NL3 OSCE & MEQ",
  description: "แพลตฟอร์มซ้อมสอบ NL3 สำหรับนักศึกษาแพทย์ปี 6",
};

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  // ให้ layout หดตามคีย์บอร์ดบนจอ iPad/iOS แทนการเลื่อนทั้งหน้า
  interactiveWidget: "resizes-content",
  themeColor: [
    { media: "(prefers-color-scheme: light)", color: "#f4f7f8" },
    { media: "(prefers-color-scheme: dark)", color: "#0f1719" },
  ],
};

// ถ้ายังไม่เคยเลือกธีม: ใช้ค่าตามอุปกรณ์ก่อนแสดงผล (กันหน้ากะพริบ)
const THEME_SCRIPT = `(function(){try{var m=document.cookie.match(/(?:^|; )pt_theme=(light|dark)/);var t=m?m[1]:(matchMedia('(prefers-color-scheme: dark)').matches?'dark':'light');var d=document.documentElement;d.classList.toggle('dark',t==='dark');d.style.colorScheme=t;}catch(e){}})();`;

export default async function RootLayout({ children }: { children: React.ReactNode }) {
  const store = await cookies();
  const lang = store.get("pt_lang")?.value === "en" ? "en" : "th";
  const themeCookie = store.get("pt_theme")?.value;
  const theme = themeCookie === "dark" ? "dark" : "light";
  return (
    <html lang={lang} className={`${lineSeed.variable} ${themeCookie === "dark" ? "dark" : ""}`} style={{ colorScheme: theme }} suppressHydrationWarning>
      <head>
        <script dangerouslySetInnerHTML={{ __html: THEME_SCRIPT }} />
      </head>
      <body className="min-h-dvh antialiased">
        <PrefsProvider initialLang={lang} initialTheme={theme} isDemo={config.mode === "demo"}>
          {children}
        </PrefsProvider>
      </body>
    </html>
  );
}
