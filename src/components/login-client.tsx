"use client";

import { LogIn, Mail, UserPlus, UserRound } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { apiFetch, errText } from "@/lib/client";
import { LangToggle, ThemeToggle } from "./app-shell";
import { useT } from "./providers";
import { Alert, Badge, Button, Card, Input, Label } from "./ui";

type Props =
  | { mode: "demo"; next: string; demoUsers: { id: string; name: string; role: "owner" | "member" | null }[] }
  | { mode: "supabase"; next: string; supabaseUrl: string; supabaseAnonKey: string };

export function LoginClient(props: Props) {
  const t = useT();
  const router = useRouter();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [msg, setMsg] = useState<{ tone: "success" | "danger"; text: string } | null>(null);
  const [busy, setBusy] = useState(false);

  async function demoLogin(id: string) {
    setBusy(true);
    try {
      await apiFetch("/api/auth/demo-login", { method: "POST", json: { userId: id } });
      router.replace(props.next);
      router.refresh();
    } catch (e) {
      setMsg({ tone: "danger", text: errText(t, e) });
      setBusy(false);
    }
  }

  async function client() {
    if (props.mode !== "supabase") throw new Error("not supabase");
    const { createBrowserClient } = await import("@supabase/ssr");
    return createBrowserClient(props.supabaseUrl, props.supabaseAnonKey);
  }

  /** แปลงข้อความผิดพลาดของ Supabase Auth เป็นข้อความที่ผู้ใช้เข้าใจ */
  function authError(e: { message: string; code?: string }) {
    const m = `${e.code ?? ""} ${e.message}`.toLowerCase();
    if (m.includes("rate limit")) return t.login.rateLimit;
    if (m.includes("invalid login") || m.includes("invalid_credentials")) return t.login.badLogin;
    if (m.includes("already") && m.includes("registered")) return t.login.exists;
    if (m.includes("password") && (m.includes("short") || m.includes("weak") || m.includes("at least"))) return t.login.weak;
    if (m.includes("not confirmed")) return t.login.needConfirm;
    return e.message;
  }

  // หลังล็อกอินโหลดหน้าใหม่ทั้งหน้า ให้ cookie session ไปถึงเซิร์ฟเวอร์
  const go = () => window.location.assign(props.next);

  async function signIn(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setMsg(null);
    const { error } = await (await client()).auth.signInWithPassword({ email: email.trim(), password });
    if (error) {
      setMsg({ tone: "danger", text: authError(error) });
      setBusy(false);
      return;
    }
    go();
  }

  async function signUp() {
    if (!email.trim() || !password) return;
    if (password.length < 8) {
      setMsg({ tone: "danger", text: t.login.weak });
      return;
    }
    setBusy(true);
    setMsg(null);
    const { data, error } = await (await client()).auth.signUp({ email: email.trim(), password });
    // Supabase ตอบ user ที่ไม่มี identities เมื่ออีเมลนี้มีบัญชีอยู่แล้ว
    if (error || !data.user?.identities?.length) {
      setMsg({ tone: "danger", text: error ? authError(error) : t.login.exists });
      setBusy(false);
      return;
    }
    if (!data.session) {
      setMsg({ tone: "danger", text: t.login.needConfirm });
      setBusy(false);
      return;
    }
    go();
  }

  async function sendLink() {
    if (!email.trim()) return;
    setBusy(true);
    setMsg(null);
    const { error } = await (await client()).auth.signInWithOtp({
      email: email.trim(),
      options: { emailRedirectTo: `${location.origin}/auth/callback?next=${encodeURIComponent(props.next)}`, shouldCreateUser: true },
    });
    setBusy(false);
    setMsg(error ? { tone: "danger", text: authError(error) } : { tone: "success", text: t.login.sent });
  }

  return (
    <div className="mx-auto flex min-h-dvh max-w-lg flex-col justify-center gap-4 px-4 py-10">
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-2xl font-bold">{t.app.name}</h1>
          <p className="text-muted">{t.app.tagline}</p>
        </div>
        <div className="flex gap-2"><ThemeToggle /><LangToggle /></div>
      </div>
      <Card className="space-y-4">
        <div>
          <h2 className="text-lg font-bold">{t.login.title}</h2>
          <p className="text-sm text-muted">{t.login.subtitle}</p>
        </div>
        {msg && <Alert tone={msg.tone}>{msg.text}</Alert>}
        {props.mode === "demo" ? (
          <div className="space-y-3">
            <Alert tone="warning">{t.common.demoMode}</Alert>
            <p className="text-sm text-muted">{t.login.demoHint}</p>
            <div className="grid gap-2" role="list" aria-label={t.login.demoPick}>
              {props.demoUsers.map((u) => (
                <button key={u.id} type="button" role="listitem" disabled={busy} onClick={() => demoLogin(u.id)}
                  className="flex items-center justify-between gap-3 rounded-xl border border-border bg-solid px-4 py-3 text-left hover:border-primary disabled:opacity-60">
                  <span className="flex items-center gap-3 font-bold"><UserRound className="size-5 text-primary" aria-hidden />{u.name}</span>
                  <Badge tone={u.role === "owner" ? "primary" : u.role ? "neutral" : "warning"}>{u.role === "owner" ? t.login.owner : u.role ? t.login.member : t.login.outsider}</Badge>
                </button>
              ))}
            </div>
          </div>
        ) : (
          <form onSubmit={signIn} className="space-y-3">
            <div className="space-y-1.5">
              <Label htmlFor="email">{t.login.email}</Label>
              <Input id="email" type="email" autoComplete="email" required value={email} onChange={(e) => setEmail(e.target.value)} />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="password">{t.login.password}</Label>
              <Input id="password" type="password" autoComplete="current-password" required minLength={6} value={password} onChange={(e) => setPassword(e.target.value)} />
            </div>
            <div className="grid gap-2 sm:grid-cols-2">
              <Button type="submit" disabled={busy}><LogIn aria-hidden />{t.login.signIn}</Button>
              <Button type="button" variant="secondary" disabled={busy} onClick={signUp}><UserPlus aria-hidden />{t.login.signUp}</Button>
            </div>
            <p className="text-xs text-muted">{t.login.signUpHint}</p>
            <button type="button" disabled={busy} onClick={sendLink} className="inline-flex items-center gap-1.5 text-sm font-bold text-primary hover:underline disabled:opacity-60">
              <Mail className="size-4" aria-hidden />{t.login.orLink}
            </button>
          </form>
        )}
      </Card>
    </div>
  );
}
