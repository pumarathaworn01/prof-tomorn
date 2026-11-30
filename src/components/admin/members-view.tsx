"use client";

import { Copy, Link2, UserMinus, UserPlus } from "lucide-react";
import { useCallback, useEffect, useState } from "react";
import { apiFetch, errText } from "@/lib/client";
import { fmt } from "@/lib/i18n/dict";
import { usePrefs } from "../providers";
import { Alert, Badge, Button, Card, Input, Label, Progress } from "../ui";

type Data = {
  group: { name: string; max_members: number; members: number };
  members: { user_id: string; display_name: string; email: string | null; role: string; joined_at: string }[];
  invitations: { id: string; email: string | null; status: string; created_at: string; expires_at: string; accepted_name: string | null; expired: boolean }[];
};

export function MembersView() {
  const { t, lang } = usePrefs();
  const [data, setData] = useState<Data | null>(null);
  const [email, setEmail] = useState("");
  const [link, setLink] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const load = useCallback(() => apiFetch<Data>("/api/invitations").then(setData).catch((e) => setErr(errText(t, e))), [t]);
  useEffect(() => void load(), [load]);

  async function invite() {
    setErr(null);
    setLink(null);
    try {
      const r = await apiFetch<{ url: string }>("/api/invitations", { method: "POST", json: { email: email.trim() || null } });
      setLink(r.url);
      setEmail("");
      void load();
    } catch (e) {
      setErr(errText(t, e));
    }
  }
  const full = data ? data.group.members >= data.group.max_members : false;
  const date = (s: string) => new Date(s).toLocaleDateString(lang === "th" ? "th-TH" : "en-GB");

  return (
    <div className="space-y-5">
      <h1 className="text-2xl font-bold">{t.admin.members.title}</h1>
      {err && <Alert tone="danger">{err}</Alert>}
      {data && (
        <Card className="space-y-2">
          <div className="flex items-center justify-between font-bold"><span>{data.group.name}</span><span className="tabular">{fmt(t.admin.members.quota, { n: data.group.members, max: data.group.max_members })}</span></div>
          <Progress value={(data.group.members / data.group.max_members) * 100} tone={full ? "warning" : "primary"} label={t.admin.members.members} />
        </Card>
      )}
      <Card className="space-y-3">
        <h2 className="flex items-center gap-2 font-bold"><UserPlus className="size-5 text-primary" aria-hidden />{t.admin.members.invite}</h2>
        <div className="flex flex-col gap-2 sm:flex-row sm:items-end">
          <div className="flex-1 space-y-1"><Label htmlFor="inv-email">{t.admin.members.emailOpt}</Label><Input id="inv-email" type="email" value={email} onChange={(e) => setEmail(e.target.value)} /></div>
          <Button onClick={invite} disabled={full}><Link2 aria-hidden />{t.admin.members.invite}</Button>
        </div>
        {full && <Alert tone="warning">{t.errors.GROUP_FULL}</Alert>}
        {link && (
          <div className="space-y-1">
            <Label>{t.admin.members.link}</Label>
            <div className="flex gap-2">
              <Input readOnly value={link} onFocus={(e) => e.target.select()} className="font-mono text-sm" />
              <Button variant="secondary" onClick={() => { void navigator.clipboard.writeText(link); setCopied(true); }}><Copy aria-hidden />{copied ? t.common.copied : t.common.copy}</Button>
            </div>
          </div>
        )}
      </Card>
      {data && (
        <div className="grid gap-4 lg:grid-cols-2">
          <Card>
            <h2 className="mb-2 font-bold">{t.admin.members.members}</h2>
            <ul className="divide-y divide-border">
              {data.members.map((m) => (
                <li key={m.user_id} className="flex items-center justify-between gap-2 py-2">
                  <span><span className="font-bold">{m.display_name}</span> <span className="text-sm text-muted">{m.email}</span></span>
                  {m.role === "owner" ? <Badge tone="primary">{t.login.owner}</Badge> : (
                    <Button size="sm" variant="ghost" onClick={async () => { await apiFetch(`/api/members/${m.user_id}`, { method: "DELETE" }); void load(); }}><UserMinus aria-hidden />{t.admin.members.remove}</Button>
                  )}
                </li>
              ))}
            </ul>
          </Card>
          <Card>
            <h2 className="mb-2 font-bold">{t.admin.members.invitations}</h2>
            <ul className="divide-y divide-border text-sm">
              {data.invitations.map((i) => {
                const st = i.expired ? "expired" : (i.status as "pending" | "accepted" | "revoked");
                return (
                  <li key={i.id} className="flex flex-wrap items-center justify-between gap-2 py-2">
                    <span>{i.email ?? "—"} · {date(i.created_at)}{i.accepted_name ? ` · ${i.accepted_name}` : ""}</span>
                    <span className="flex items-center gap-2">
                      <Badge tone={st === "accepted" ? "success" : st === "pending" ? "info" : "neutral"}>{t.admin.members[st]}</Badge>
                      {st === "pending" && <Button size="sm" variant="ghost" onClick={async () => { await apiFetch(`/api/invitations/${i.id}`, { method: "DELETE" }); void load(); }}>{t.admin.members.revoke}</Button>}
                    </span>
                  </li>
                );
              })}
            </ul>
          </Card>
        </div>
      )}
    </div>
  );
}
