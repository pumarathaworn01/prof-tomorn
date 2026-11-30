"use client";

import { Loader2 } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { useT } from "./providers";
import { Alert, Button, Card } from "./ui";

/** สร้างบัญชีนิรนามให้อัตโนมัติ แล้วพาไปหน้าแรก (เซิร์ฟเวอร์จะใส่เข้ากลุ่มให้เอง) */
export function EnterClient({ supabaseUrl, supabaseAnonKey }: { supabaseUrl: string; supabaseAnonKey: string }) {
  const t = useT();
  const [err, setErr] = useState<string | null>(null);
  const started = useRef(false);

  async function enter() {
    setErr(null);
    try {
      const { createBrowserClient } = await import("@supabase/ssr");
      const sb = createBrowserClient(supabaseUrl, supabaseAnonKey);
      // ตรวจกับเซิร์ฟเวอร์จริง: session ค้างของบัญชีที่ถูกลบแล้วต้องล้างทิ้ง ไม่งั้นจะวนกลับมาหน้านี้ไม่รู้จบ
      const { data, error: userErr } = await sb.auth.getUser();
      if (userErr || !data.user) {
        await sb.auth.signOut({ scope: "local" }).catch(() => {});
        const nick = `${t.invite.friend} ${Math.floor(1000 + Math.random() * 9000)}`;
        const { error } = await sb.auth.signInAnonymously({ options: { data: { full_name: nick } } });
        if (error) throw new Error(error.message);
      }
      window.location.replace("/");
    } catch (e) {
      setErr(e instanceof Error ? e.message : String(e));
    }
  }

  useEffect(() => {
    if (started.current) return;
    started.current = true;
    void enter();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  return (
    <div className="mx-auto flex min-h-dvh max-w-md flex-col justify-center gap-4 px-4">
      <Card className="space-y-4">
        <h1 className="text-xl font-bold">{t.app.name}</h1>
        {err ? (
          <>
            <Alert tone="danger">{err}</Alert>
            <Button onClick={enter} className="w-full">{t.common.retry}</Button>
          </>
        ) : (
          <p className="flex items-center gap-2 text-muted"><Loader2 className="size-5 animate-spin" aria-hidden />{t.invite.entering}</p>
        )}
      </Card>
    </div>
  );
}
