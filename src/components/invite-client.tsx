"use client";

import { Loader2 } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { apiFetch, errText } from "@/lib/client";
import { LangToggle, ThemeToggle } from "./app-shell";
import { useT } from "./providers";
import { Alert, Button, Card } from "./ui";

type Props = { token: string; signedIn: boolean; name: string | null; alreadyMember: boolean; mode: "demo" | "supabase"; supabaseUrl: string; supabaseAnonKey: string };

/**
 * เปิดลิงก์เชิญแล้วเข้าได้ทันที ไม่ต้องกรอกอะไร:
 * ยังไม่ล็อกอิน → สร้างบัญชีนิรนาม (Supabase anonymous sign-in) → รับคำเชิญ → ไปหน้าแรก
 * เบราว์เซอร์จำ session ไว้ ครั้งต่อไปเปิดเว็บก็เข้าได้เลย; ลิงก์ใช้ได้ครั้งเดียวตามกติกาคำเชิญเดิม
 */
export function InviteClient({ token, signedIn, name, alreadyMember, mode, supabaseUrl, supabaseAnonKey }: Props) {
  const t = useT();
  const router = useRouter();
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const started = useRef(false);

  async function enter() {
    setBusy(true);
    setErr(null);
    try {
      if (!alreadyMember) {
        if (!signedIn) {
          const { createBrowserClient } = await import("@supabase/ssr");
          const sb = createBrowserClient(supabaseUrl, supabaseAnonKey);
          const nick = `${t.invite.friend} ${Math.floor(1000 + Math.random() * 9000)}`;
          const { error } = await sb.auth.signInAnonymously({ options: { data: { full_name: nick } } });
          if (error) throw new Error(error.message);
        }
        await apiFetch("/api/invitations/accept", { method: "POST", json: { token } });
      }
      router.replace("/");
      router.refresh();
    } catch (e) {
      setErr(e instanceof Error && !("code" in e) ? e.message : errText(t, e));
      setBusy(false);
    }
  }

  // เริ่มเองทันทีที่เปิดหน้า (ครั้งเดียว แม้ React เรียก effect ซ้ำในโหมด dev)
  useEffect(() => {
    if (mode !== "supabase" || started.current) return;
    started.current = true;
    void enter();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  return (
    <div className="mx-auto flex min-h-dvh max-w-md flex-col justify-center gap-4 px-4">
      <div className="flex justify-end gap-2"><ThemeToggle /><LangToggle /></div>
      <Card className="space-y-4">
        <h1 className="text-xl font-bold">{t.invite.title} — {t.app.name}</h1>
        {err && <Alert tone="danger">{err}</Alert>}
        {mode === "supabase" ? (
          err ? (
            <div className="space-y-2">
              <Button onClick={enter} disabled={busy} className="w-full">{t.common.retry}</Button>
              <Link className="text-sm font-bold text-primary hover:underline" href={`/login?next=${encodeURIComponent(`/invite/${token}`)}`}>{t.invite.haveAccount}</Link>
            </div>
          ) : (
            <p className="flex items-center gap-2 text-muted"><Loader2 className="size-5 animate-spin" aria-hidden />{t.invite.entering}</p>
          )
        ) : !signedIn ? (
          <>
            <p className="text-muted">{t.invite.needLogin}</p>
            <Button asChild><Link href={`/login?next=${encodeURIComponent(`/invite/${token}`)}`}>{t.login.title}</Link></Button>
          </>
        ) : (
          <>
            <p className="font-bold">{name}</p>
            <Button onClick={enter} disabled={busy}>{t.invite.accept}</Button>
            {alreadyMember && <Button asChild variant="secondary"><Link href="/">{t.nav.dashboard}</Link></Button>}
          </>
        )}
      </Card>
    </div>
  );
}
