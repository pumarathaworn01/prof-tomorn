"use client";

import { KeyRound, Loader2 } from "lucide-react";
import { useState } from "react";
import { usePrefs } from "../providers";
import { Alert, Button, Card, Input, Label } from "../ui";

/** ตั้ง/เปลี่ยนรหัสผ่านของบัญชีที่ล็อกอินอยู่ (Supabase Auth updateUser) */
export function AccountView({ mode, supabaseUrl, supabaseAnonKey }: { mode: "demo" | "supabase"; supabaseUrl: string; supabaseAnonKey: string }) {
  const { t } = usePrefs();
  const [pw, setPw] = useState("");
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ tone: "success" | "danger"; text: string } | null>(null);

  async function save(e: React.FormEvent) {
    e.preventDefault();
    if (pw.length < 8) return setMsg({ tone: "danger", text: t.login.weak });
    setBusy(true);
    const { createBrowserClient } = await import("@supabase/ssr");
    const { error } = await createBrowserClient(supabaseUrl, supabaseAnonKey).auth.updateUser({ password: pw });
    setBusy(false);
    setMsg(error ? { tone: "danger", text: error.message } : { tone: "success", text: t.account.saved });
    if (!error) setPw("");
  }

  return (
    <div className="mx-auto max-w-lg space-y-4">
      <div>
        <h1 className="text-2xl font-bold">{t.account.title}</h1>
        <p className="text-sm text-muted">{t.account.intro}</p>
      </div>
      <Card>
        {mode === "demo" ? (
          <Alert tone="warning">{t.account.demo}</Alert>
        ) : (
          <form onSubmit={save} className="space-y-3">
            <div className="space-y-1.5">
              <Label htmlFor="new-password">{t.account.newPassword}</Label>
              <Input id="new-password" type="password" autoComplete="new-password" minLength={8} required value={pw} onChange={(e) => setPw(e.target.value)} />
            </div>
            <Button type="submit" disabled={busy}>{busy ? <Loader2 className="animate-spin" aria-hidden /> : <KeyRound aria-hidden />}{t.account.save}</Button>
            {msg && <Alert tone={msg.tone}>{msg.text}</Alert>}
          </form>
        )}
      </Card>
    </div>
  );
}
