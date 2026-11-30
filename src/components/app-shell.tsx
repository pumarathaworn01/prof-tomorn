"use client";

import { BookOpen, ClipboardCheck, FileUp, Flame, History, KeyRound, LayoutDashboard, LogOut, Menu, Moon, ShieldCheck, Sun, Users, X } from "lucide-react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useState } from "react";
import { usePrefs } from "./providers";
import { Badge, cn } from "./ui";

export function ThemeToggle({ className }: { className?: string }) {
  const { theme, setTheme, t } = usePrefs();
  const next = theme === "dark" ? "light" : "dark";
  return (
    <button
      type="button"
      onClick={() => setTheme(next)}
      aria-label={next === "dark" ? t.toggles.toDark : t.toggles.toLight}
      title={next === "dark" ? t.toggles.toDark : t.toggles.toLight}
      className={cn("inline-flex h-10 w-10 items-center justify-center rounded-xl border border-border bg-solid text-fg hover:bg-primary-soft", className)}
    >
      {theme === "dark" ? <Moon className="size-5" aria-hidden /> : <Sun className="size-5" aria-hidden />}
    </button>
  );
}

export function LangToggle({ className }: { className?: string }) {
  const { lang, setLang, t } = usePrefs();
  return (
    <div role="group" aria-label={t.toggles.lang} className={cn("inline-flex h-10 items-center rounded-xl border border-border bg-solid p-1", className)}>
      {(["th", "en"] as const).map((l) => (
        <button
          key={l}
          type="button"
          lang={l}
          aria-pressed={lang === l}
          aria-label={l === "th" ? "ภาษาไทย" : "English"}
          onClick={() => setLang(l)}
          className={cn("h-8 rounded-lg px-2.5 text-sm font-bold", lang === l ? "bg-primary text-primary-fg" : "text-muted hover:text-fg")}
        >
          {l.toUpperCase()}
        </button>
      ))}
    </div>
  );
}

type User = { displayName: string; role: "owner" | "member" };

export function AppShell({ user, children }: { user: User; children: React.ReactNode }) {
  const { t, isDemo } = usePrefs();
  const path = usePathname();
  const [open, setOpen] = useState(false);
  const main = [
    { href: "/", label: t.nav.dashboard, icon: LayoutDashboard },
    { href: "/bank", label: t.nav.bank, icon: BookOpen },
    { href: "/frequent", label: t.nav.frequent, icon: Flame },
    { href: "/history", label: t.nav.history, icon: History },
    ...(isDemo ? [] : [{ href: "/account", label: t.nav.account, icon: KeyRound }]),
  ];
  const admin = [
    { href: "/admin/import", label: t.nav.import, icon: FileUp },
    { href: "/admin/review", label: t.nav.review, icon: ClipboardCheck },
    { href: "/admin/sittings", label: t.nav.sittings, icon: ShieldCheck },
    { href: "/admin/members", label: t.nav.members, icon: Users },
  ];
  const isActive = (href: string) => (href === "/" ? path === "/" : path.startsWith(href));
  // JSX ธรรมดา (ไม่ใช่คอมโพเนนต์ที่สร้างใหม่ทุก render) จึงไม่ remount เมนูเมื่อ state เปลี่ยน
  const navLinks = (onNav?: () => void) => (
    <nav aria-label={t.nav.menu} className="flex flex-col gap-1">
      {main.map((n) => (
        <Link key={n.href} href={n.href} onClick={onNav} aria-current={isActive(n.href) ? "page" : undefined}
          className={cn("flex items-center gap-3 rounded-xl px-3 py-2.5 text-[15px] font-bold", isActive(n.href) ? "bg-primary text-primary-fg shadow-sm" : "text-muted hover:bg-primary-soft hover:text-fg")}>
          <n.icon className="size-5" aria-hidden /> {n.label}
        </Link>
      ))}
      {user.role === "owner" && (
        <>
          <div className="mt-4 mb-1 px-3 text-xs font-bold uppercase tracking-wide text-subtle">{t.nav.admin}</div>
          {admin.map((n) => (
            <Link key={n.href} href={n.href} onClick={onNav} aria-current={isActive(n.href) ? "page" : undefined}
              className={cn("flex items-center gap-3 rounded-xl px-3 py-2.5 text-[15px] font-bold", isActive(n.href) ? "bg-primary text-primary-fg shadow-sm" : "text-muted hover:bg-primary-soft hover:text-fg")}>
              <n.icon className="size-5" aria-hidden /> {n.label}
            </Link>
          ))}
        </>
      )}
    </nav>
  );
  const brand = (
    <Link href="/" className="flex items-center gap-2.5">
      <span className="flex size-9 items-center justify-center rounded-xl bg-primary text-primary-fg font-bold">T</span>
      <span className="leading-tight">
        <span className="block text-base font-bold">{t.app.name}</span>
        <span className="block text-xs text-muted">{t.app.tagline}</span>
      </span>
    </Link>
  );
  const userBox = (
    <div className="flex items-center justify-between gap-2 rounded-xl border border-border bg-solid/60 px-3 py-2">
      <div className="min-w-0">
        <div className="truncate text-sm font-bold">{user.displayName}</div>
        <div className="text-xs text-muted">{user.role === "owner" ? t.login.owner : t.login.member}</div>
      </div>
      <form action="/api/auth/logout" method="post">
        <button type="submit" aria-label={t.nav.logout} title={t.nav.logout} className="inline-flex size-9 items-center justify-center rounded-lg text-muted hover:bg-primary-soft hover:text-fg">
          <LogOut className="size-4" aria-hidden />
        </button>
      </form>
    </div>
  );

  return (
    <div className="min-h-dvh lg:flex">
      {/* Desktop / iPad แนวนอน: แถบข้างกระจกฝ้า */}
      <aside className="glass sticky top-0 hidden h-dvh w-64 shrink-0 flex-col gap-6 rounded-none border-y-0 border-l-0 p-4 lg:flex">
        {brand}
        <div className="flex gap-2">
          <ThemeToggle />
          <LangToggle />
        </div>
        <div className="flex-1 overflow-y-auto">{navLinks()}</div>
        {isDemo && <Badge tone="warning" className="justify-center whitespace-normal text-center">{t.common.demoMode}</Badge>}
        {userBox}
      </aside>

      {/* iPad แนวตั้ง / จอเล็ก: แถบบน */}
      <header className="glass sticky top-0 z-30 flex items-center justify-between gap-2 rounded-none border-x-0 border-t-0 px-4 py-2.5 lg:hidden">
        {brand}
        <div className="flex items-center gap-2">
          <ThemeToggle />
          <LangToggle />
          <button type="button" onClick={() => setOpen((o) => !o)} aria-expanded={open} aria-controls="mobile-nav" aria-label={t.nav.menu}
            className="inline-flex size-10 items-center justify-center rounded-xl border border-border bg-solid">
            {open ? <X className="size-5" aria-hidden /> : <Menu className="size-5" aria-hidden />}
          </button>
        </div>
      </header>
      {open && (
        <div id="mobile-nav" className="glass fixed inset-x-3 top-16 z-40 flex flex-col gap-4 p-4 lg:hidden">
          {navLinks(() => setOpen(false))}
          {isDemo && <Badge tone="warning" className="justify-center whitespace-normal text-center">{t.common.demoMode}</Badge>}
          {userBox}
        </div>
      )}

      <main className="mx-auto w-full max-w-6xl flex-1 px-4 py-6 sm:px-6 lg:px-8 lg:py-8">{children}</main>
    </div>
  );
}
