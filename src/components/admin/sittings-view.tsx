"use client";

import { CheckCircle2, ShieldCheck } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { apiFetch, errText } from "@/lib/client";
import type { listSourcesForConfirmation } from "@/lib/repo/frequency";
import { SOURCE_TYPES, type SourceType } from "@/lib/schemas";
import { usePrefs } from "../providers";
import { Alert, Badge, Button, Card, Input, Label, Select } from "../ui";

type Source = Awaited<ReturnType<typeof listSourcesForConfirmation>>[number];

export function SittingsView({ sources, sittings }: { sources: Source[]; sittings: { id: string; year_be: number; round_no: number; status: string; topics: number }[] }) {
  const { t } = usePrefs();
  return (
    <div className="space-y-5">
      <div>
        <h1 className="text-2xl font-bold">{t.admin.sittings.title}</h1>
        <p className="text-muted">{t.admin.sittings.intro}</p>
      </div>
      {sittings.length > 0 && (
        <Card>
          <h2 className="mb-2 font-bold">{t.admin.sittings.sittings}</h2>
          <div className="flex flex-wrap gap-2">
            {sittings.map((s) => <Badge key={s.id} tone={s.status === "confirmed" ? "success" : "neutral"} className="tabular">NL3 {s.year_be}/{s.round_no} · {s.topics}</Badge>)}
          </div>
        </Card>
      )}
      {sources.length === 0 ? <Card><p className="text-muted">{t.admin.sittings.noSources}</p></Card> : sources.map((s) => <SourceRow key={s.id} s={s} />)}
    </div>
  );
}

function SourceRow({ s }: { s: Source }) {
  const { t } = usePrefs();
  const router = useRouter();
  const [type, setType] = useState<SourceType>(s.source_type as SourceType);
  const [year, setYear] = useState(s.year_be ? String(s.year_be) : "");
  const [round, setRound] = useState(s.round_no ? String(s.round_no) : "");
  const [note, setNote] = useState(s.evidence_note ?? "");
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const countable = type === "nl3_real" || type === "nl3_recall";

  async function confirm() {
    setBusy(true);
    setErr(null);
    try {
      await apiFetch(`/api/admin/sources/${s.id}`, { method: "POST", json: { year: Number(year), round: Number(round), sourceType: type, note: note || null } });
      router.refresh();
    } catch (e) {
      setErr(errText(t, e));
    } finally {
      setBusy(false);
    }
  }
  async function saveMeta() {
    setBusy(true);
    try {
      await apiFetch(`/api/admin/sources/${s.id}`, { method: "PATCH", json: { sourceType: type, year: year ? Number(year) : null, round: round ? Number(round) : null } });
      router.refresh();
    } catch (e) {
      setErr(errText(t, e));
    } finally {
      setBusy(false);
    }
  }

  return (
    <Card glass={false} className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <div className="flex flex-wrap items-center gap-2 font-bold">{s.exam_title} <Badge tone="primary">{s.format}</Badge>{s.confirmed && <Badge tone="success"><CheckCircle2 aria-hidden />{t.admin.sittings.confirmed}</Badge>}</div>
          <div className="text-sm text-muted">{s.topic_name} · {s.file_name}{s.page_from ? ` · ${t.frequent.page} ${s.page_from}` : ""}</div>
        </div>
      </div>
      {s.quote && <blockquote className="rounded-xl bg-solid-2 px-3 py-2 text-sm">“{s.quote}”</blockquote>}
      <div className="grid gap-2 sm:grid-cols-4">
        <div className="space-y-1"><Label>{t.admin.import.sourceType}</Label>
          <Select aria-label={t.admin.import.sourceType} value={type} onChange={(e) => setType(e.target.value as SourceType)}>{SOURCE_TYPES.map((x) => <option key={x} value={x}>{t.sourceTypes[x]}</option>)}</Select>
        </div>
        <div className="space-y-1"><Label>{t.admin.sittings.year}</Label><Input aria-label={t.admin.sittings.year} type="number" min={2540} max={2700} value={year} onChange={(e) => setYear(e.target.value)} className="tabular" /></div>
        <div className="space-y-1"><Label>{t.admin.sittings.round}</Label><Input aria-label={t.admin.sittings.round} type="number" min={1} max={4} value={round} onChange={(e) => setRound(e.target.value)} className="tabular" /></div>
        <div className="space-y-1"><Label>{t.results.evidence}</Label><Input aria-label={t.results.evidence} value={note} onChange={(e) => setNote(e.target.value)} /></div>
      </div>
      {!countable && <Alert tone="info">{t.admin.sittings.notCountable}</Alert>}
      {err && <Alert tone="danger">{err}</Alert>}
      <div className="flex flex-wrap gap-2">
        <Button onClick={confirm} disabled={busy || !countable || !year || !round}><ShieldCheck aria-hidden />{t.admin.sittings.confirm}</Button>
        <Button variant="secondary" onClick={saveMeta} disabled={busy}>{t.common.save}</Button>
      </div>
    </Card>
  );
}
