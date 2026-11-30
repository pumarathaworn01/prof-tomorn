"use client";

import { CheckCircle2, Save } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { apiFetch, errText } from "@/lib/client";
import { fmt } from "@/lib/i18n/dict";
import type { ExamDraft } from "@/lib/schemas";
import { usePrefs } from "../providers";
import { Alert, Badge, Button, Card } from "../ui";
import { DraftEditor } from "./draft-editor";

type Data = {
  exam: { id: string; title: string; status: string; is_demo: boolean };
  draft: ExamDraft;
  versionStatus: string;
  latestVersionId: string;
  versions: { id: string; version_no: number; status: string; approved_at: string | null; attempts: number }[];
};

/** แก้ข้อสอบเดิม: บันทึกเป็นเวอร์ชันใหม่เสมอ — attempt เดิมยังชี้ Rubric เวอร์ชันเก่า */
export function ExamEditView({ data }: { data: Data }) {
  const { t, lang } = usePrefs();
  const router = useRouter();
  const [draft, setDraft] = useState(data.draft);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ tone: "success" | "danger"; text: string } | null>(null);

  async function saveVersion(approve: boolean) {
    setBusy(true);
    setMsg(null);
    try {
      const r = await apiFetch<{ versionNo: number }>(`/api/admin/exams/${data.exam.id}`, { method: "PUT", json: { draft, approve } });
      setMsg({ tone: "success", text: `${t.common.version} ${r.versionNo}` });
      router.refresh();
    } catch (e) {
      setMsg({ tone: "danger", text: errText(t, e) });
    } finally {
      setBusy(false);
    }
  }
  async function approveLatest() {
    setBusy(true);
    try {
      await apiFetch(`/api/admin/versions/${data.latestVersionId}/approve`, { method: "POST" });
      router.refresh();
    } catch (e) {
      setMsg({ tone: "danger", text: errText(t, e) });
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center gap-2">
        <h1 className="text-2xl font-bold">{data.exam.title}</h1>
        {data.exam.is_demo && <Badge tone="warning">{t.common.demoBadge}</Badge>}
        <Badge tone={data.versionStatus === "approved" ? "success" : "warning"}>{data.versionStatus === "approved" ? t.admin.sittings.confirmed : t.bank.rubricPending}</Badge>
      </div>
      {msg && <Alert tone={msg.tone}>{msg.text}</Alert>}
      {data.versionStatus === "ai_draft" && (
        <Card className="flex flex-wrap items-center justify-between gap-3">
          <span className="font-bold">{t.bank.rubricPending}</span>
          <Button onClick={approveLatest} disabled={busy}><CheckCircle2 aria-hidden />{t.admin.review.approveRubric}</Button>
        </Card>
      )}
      <Card glass={false}><DraftEditor value={draft} onChange={setDraft} lockSources /></Card>
      <div className="flex flex-wrap gap-2">
        <Button onClick={() => saveVersion(true)} disabled={busy}><CheckCircle2 aria-hidden />{t.admin.review.newVersion} + {t.admin.review.approveRubric}</Button>
        <Button variant="secondary" onClick={() => saveVersion(false)} disabled={busy}><Save aria-hidden />{t.admin.review.newVersion}</Button>
      </div>
      <Card>
        <h2 className="mb-2 font-bold">{t.admin.review.versions}</h2>
        <ul className="space-y-1 text-sm">
          {data.versions.map((v) => (
            <li key={v.id} className="flex flex-wrap items-center gap-2">
              <span className="tabular font-bold">v{v.version_no}</span>
              <Badge tone={v.status === "approved" ? "success" : v.status === "ai_draft" ? "warning" : "neutral"}>{v.status}</Badge>
              {v.approved_at && <span className="text-muted">{new Date(v.approved_at).toLocaleString(lang === "th" ? "th-TH" : "en-GB")}</span>}
              <span className="text-muted">{fmt(t.admin.review.attemptsUsing, { n: v.attempts })}</span>
            </li>
          ))}
        </ul>
      </Card>
    </div>
  );
}
