"use client";

import { AlertTriangle, CheckCheck, CheckCircle2, ChevronDown, ChevronUp, Database, Loader2, Pencil, Save, Sparkles, XCircle } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { apiFetch, errText } from "@/lib/client";
import type { BankExam } from "@/lib/repo/exams";
import { WARDS, type ExamDraft } from "@/lib/schemas";
import { fmt } from "@/lib/i18n/dict";
import { usePrefs } from "../providers";
import { Alert, Badge, Button, Card, Label, Select } from "../ui";
import { DraftEditor } from "./draft-editor";

type Draft = { id: string; payload: { draft: ExamDraft; errors: string[] }; is_simulated: boolean; ai_model: string | null; file_name: string; page_from: number; page_to: number };

export function ReviewView({ drafts, pendingExams, isDemoMode, pendingCount, noRubricIds }: { drafts: Draft[]; pendingExams: BankExam[]; isDemoMode: boolean; pendingCount: number; noRubricIds: string[] }) {
  const { t } = usePrefs();
  const router = useRouter();
  const [msg, setMsg] = useState<string | null>(null);
  async function seed() {
    await apiFetch("/api/admin/demo-seed", { method: "POST" });
    setMsg(t.admin.review.demoSeeded);
    router.refresh();
  }
  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h1 className="text-2xl font-bold">{t.admin.review.title}</h1>
          <p className="text-sm text-muted">{t.admin.review.note}</p>
        </div>
        {!isDemoMode && <Button variant="secondary" onClick={seed}><Database aria-hidden />{t.admin.review.demoSeed}</Button>}
      </div>
      {msg && <Alert tone="success">{msg}</Alert>}

      {pendingExams.length > 0 && <RubricTools pendingExams={pendingExams} noRubricIds={noRubricIds} />}

      <BulkApprove pendingCount={pendingCount} />

      <h2 className="text-lg font-bold">{t.admin.review.drafts}</h2>
      {drafts.length === 0 ? <Card><p className="text-muted">{t.admin.review.noDrafts}</p></Card> : drafts.map((d) => <DraftCard key={d.id} d={d} />)}
    </div>
  );
}

function DraftCard({ d }: { d: Draft }) {
  const { t } = usePrefs();
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [draft, setDraft] = useState<ExamDraft>(d.payload.draft);
  const [errors, setErrors] = useState<string[]>(d.payload.errors);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const aiItems = draft.items.filter((i) => i.origin === "ai_draft").length;

  async function save() {
    const r = await apiFetch<{ errors: string[] }>(`/api/admin/drafts/${d.id}`, { method: "PATCH", json: { draft } });
    setErrors(r.errors);
    return r.errors;
  }
  async function approve(approveRubric: boolean) {
    setBusy(true);
    setErr(null);
    try {
      const errs = await save();
      if (errs.length) return;
      await apiFetch(`/api/admin/drafts/${d.id}`, { method: "POST", json: { approveRubric } });
      router.refresh();
    } catch (e) {
      setErr(errText(t, e));
    } finally {
      setBusy(false);
    }
  }
  async function reject() {
    setBusy(true);
    await apiFetch(`/api/admin/drafts/${d.id}`, { method: "DELETE" }).catch(() => {});
    router.refresh();
  }

  return (
    <Card className="space-y-3">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <div className="flex flex-wrap items-center gap-1.5">
            <Badge tone="primary">{draft.format}</Badge>
            <Badge>{t.wardShort[draft.ward]}</Badge>
            {d.is_simulated && <Badge tone="warning">{t.common.simulated}</Badge>}
            {aiItems > 0 && <Badge tone="warning">{t.admin.review.origin.ai_draft}: {aiItems}</Badge>}
            {draft.sources.map((s, i) => <Badge key={i} tone="info">{t.sourceTypes[s.source_type]}{s.year_be ? ` ${s.year_be}` : ""}{s.round_no ? `/${s.round_no}` : ""}</Badge>)}
          </div>
          <h3 className="mt-1 font-bold">{draft.title}</h3>
          <div className="text-xs text-muted">{d.file_name} · p.{d.page_from}–{d.page_to} · {d.ai_model}</div>
        </div>
        <Button size="sm" variant="secondary" onClick={() => setOpen((o) => !o)} aria-expanded={open}>{open ? <ChevronUp aria-hidden /> : <ChevronDown aria-hidden />}{t.admin.review.editJson}</Button>
      </div>
      {errors.length > 0 && (
        <Alert tone="warning"><AlertTriangle aria-hidden />{t.admin.review.validation}: <ul className="mt-1 list-disc pl-5 font-normal">{errors.map((e, i) => <li key={i}>{e}</li>)}</ul></Alert>
      )}
      {err && <Alert tone="danger">{err}</Alert>}
      {open && <DraftEditor value={draft} onChange={setDraft} />}
      <div className="flex flex-wrap gap-2">
        <Button onClick={() => approve(true)} disabled={busy}><CheckCircle2 aria-hidden />{t.admin.review.approveAll}</Button>
        <Button variant="secondary" onClick={() => approve(false)} disabled={busy}><Save aria-hidden />{t.admin.review.saveAsDraft}</Button>
        <Button variant="ghost" onClick={reject} disabled={busy}><XCircle aria-hidden />{t.admin.review.reject}</Button>
      </div>
    </Card>
  );
}

/** อนุมัติทีละหลายข้อ: เรียก API ซ้ำจนไม่มีค้าง (เซิร์ฟเวอร์ทำได้รอบละ ~1 นาที) */
function BulkApprove({ pendingCount }: { pendingCount: number }) {
  const { t } = usePrefs();
  const b = t.admin.review.bulk;
  const router = useRouter();
  const [format, setFormat] = useState<"" | "OSCE" | "MEQ">("");
  const [ward, setWard] = useState("");
  const [mode, setMode] = useState<"approve" | "draft">("approve");
  const [busy, setBusy] = useState(false);
  const [progress, setProgress] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);

  async function run() {
    if (busy || !window.confirm(b.confirm)) return;
    setBusy(true);
    setErr(null);
    const total = { approved: 0, merged: 0, noRubric: 0, left: 0 };
    try {
      for (let round = 0; round < 50; round++) {
        const r = await apiFetch<{ approved: number; merged: number; noRubric: number; invalid: number; failed: number; remaining: number }>("/api/admin/drafts/bulk", {
          method: "POST",
          json: { approveRubric: mode === "approve", ...(format ? { format } : {}), ...(ward ? { ward } : {}) },
        });
        total.approved += r.approved;
        total.merged += r.merged;
        total.noRubric += r.noRubric;
        total.left = r.invalid + r.failed + r.remaining;
        setProgress(fmt(b.running, { done: total.approved + total.merged + total.noRubric }));
        // หยุดเมื่อไม่เหลือ หรือรอบนี้ไม่มีความคืบหน้า (เหลือแต่ข้อที่ต้องแก้เอง)
        if (r.remaining === 0 || r.approved + r.merged + r.noRubric === 0) break;
      }
      setProgress(fmt(b.done, total));
      router.refresh();
    } catch (e) {
      setErr(errText(t, e));
      router.refresh();
    } finally {
      setBusy(false);
    }
  }

  if (pendingCount === 0 && !progress && !err) return null;
  return (
    <Card className="space-y-3">
      <div>
        <h2 className="font-bold">{b.title}</h2>
        <p className="text-sm text-muted">{fmt(b.pending, { n: pendingCount })}</p>
      </div>
      <div className="grid gap-3 sm:grid-cols-3">
        <div className="space-y-1">
          <Label htmlFor="bulk-format">{b.format}</Label>
          <Select id="bulk-format" value={format} onChange={(e) => setFormat(e.target.value as "" | "OSCE" | "MEQ")} disabled={busy}>
            <option value="">{b.all}</option>
            <option value="OSCE">OSCE</option>
            <option value="MEQ">MEQ</option>
          </Select>
        </div>
        <div className="space-y-1">
          <Label htmlFor="bulk-ward">{b.ward}</Label>
          <Select id="bulk-ward" value={ward} onChange={(e) => setWard(e.target.value)} disabled={busy}>
            <option value="">{b.all}</option>
            {WARDS.map((w) => <option key={w} value={w}>{t.wards[w]}</option>)}
          </Select>
        </div>
        <div className="space-y-1">
          <Label htmlFor="bulk-mode">{b.mode}</Label>
          <Select id="bulk-mode" value={mode} onChange={(e) => setMode(e.target.value as "approve" | "draft")} disabled={busy}>
            <option value="approve">{b.modeApprove}</option>
            <option value="draft">{b.modeDraft}</option>
          </Select>
        </div>
      </div>
      <p className="text-xs text-muted">{b.note}</p>
      <Button onClick={run} disabled={busy || pendingCount === 0}>
        {busy ? <Loader2 className="animate-spin" aria-hidden /> : <CheckCheck aria-hidden />}
        {b.run}
      </Button>
      {progress && <Alert tone={busy ? "info" : "success"}>{progress}</Alert>}
      {err && <Alert tone="danger">{err}</Alert>}
    </Card>
  );
}

/** โจทย์ที่ Rubric ยังไม่รับรอง: สรุปจำนวน + ให้ AI ร่างเกณฑ์ + รับรองทั้งหมด; รายการพับไว้ไม่ให้หน้ารก */
function RubricTools({ pendingExams, noRubricIds }: { pendingExams: BankExam[]; noRubricIds: string[] }) {
  const { t } = usePrefs();
  const r = t.admin.review.rubricTools;
  const router = useRouter();
  const none = new Set(noRubricIds);
  const real = pendingExams.filter((e) => !e.is_demo);
  const ready = real.filter((e) => !none.has(e.id)).length;
  const [busy, setBusy] = useState<"ai" | "approve" | null>(null);
  const [msg, setMsg] = useState<{ tone: "info" | "success" | "warning" | "danger"; text: string } | null>(null);

  async function aiDraft() {
    if (busy || !window.confirm(r.aiConfirm)) return;
    setBusy("ai");
    let done = 0;
    try {
      for (let round = 0; round < 100; round++) {
        const res = await apiFetch<{ drafted: number; empty: number; failed: number; remaining: number; quota: boolean }>("/api/admin/exams/ai-rubrics", { method: "POST" });
        done += res.drafted;
        if (res.quota) {
          setMsg({ tone: "warning", text: fmt(r.aiQuota, { done, left: res.remaining }) });
          break;
        }
        setMsg({ tone: "info", text: fmt(r.aiRunning, { done, left: res.remaining }) });
        if (res.remaining === 0 || res.drafted === 0) {
          setMsg({ tone: "success", text: fmt(r.aiDone, { done, left: res.remaining }) });
          break;
        }
      }
    } catch (e) {
      setMsg({ tone: "danger", text: errText(t, e) });
    } finally {
      setBusy(null);
      router.refresh();
    }
  }

  async function approveAll() {
    if (busy || !window.confirm(r.approveConfirm)) return;
    setBusy("approve");
    try {
      const res = await apiFetch<{ approved: number }>("/api/admin/exams/approve-rubrics", { method: "POST" });
      setMsg({ tone: "success", text: fmt(r.approveDone, { n: res.approved }) });
    } catch (e) {
      setMsg({ tone: "danger", text: errText(t, e) });
    } finally {
      setBusy(null);
      router.refresh();
    }
  }

  return (
    <Card className="space-y-3">
      <div>
        <h2 className="font-bold">{t.admin.review.examsNeedRubric}</h2>
        <p className="text-sm text-muted">{fmt(r.summary, { n: pendingExams.length, none: none.size, ready })}</p>
      </div>
      <div className="flex flex-wrap gap-2">
        {none.size > 0 && (
          <Button onClick={aiDraft} disabled={!!busy}>
            {busy === "ai" ? <Loader2 className="animate-spin" aria-hidden /> : <Sparkles aria-hidden />}
            {fmt(r.aiDraft, { n: none.size })}
          </Button>
        )}
        {ready > 0 && (
          <Button variant="secondary" onClick={approveAll} disabled={!!busy}>
            {busy === "approve" ? <Loader2 className="animate-spin" aria-hidden /> : <CheckCheck aria-hidden />}
            {fmt(r.approveAll, { n: ready })}
          </Button>
        )}
      </div>
      {msg && <Alert tone={msg.tone}>{msg.text}</Alert>}
      <details className="group">
        <summary className="cursor-pointer text-sm font-bold text-primary">{r.showList}</summary>
        <ul className="mt-2 space-y-2">
          {pendingExams.map((e) => (
            <li key={e.id} className="flex flex-wrap items-center justify-between gap-2">
              <span className="flex flex-wrap items-center gap-2 font-bold">
                {e.title}
                <Badge tone="warning">{none.has(e.id) ? r.noCriteria : t.bank.rubricPending}</Badge>
                {e.is_demo && <Badge tone="warning">{t.common.demoBadge}</Badge>}
              </span>
              <Button asChild size="sm" variant="soft"><Link href={`/admin/review/${e.id}`}><Pencil aria-hidden />{t.bank.edit}</Link></Button>
            </li>
          ))}
        </ul>
      </details>
    </Card>
  );
}
