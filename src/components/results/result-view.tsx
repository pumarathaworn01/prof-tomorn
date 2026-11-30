"use client";

import { AlertTriangle, ArrowDownUp, CheckCircle2, Circle, Clock, HelpCircle, Loader2, MinusCircle, Play, RefreshCw, Volume2, XCircle } from "lucide-react";
import { useRouter } from "next/navigation";
import { useRef, useState } from "react";
import { apiFetch, errText, fmtClock } from "@/lib/client";
import { fmt } from "@/lib/i18n/dict";
import type { getResultBundle } from "@/lib/repo/attempts";
import type { ActivityWindow, GradedItem, ItemStatus, Segment, SequenceCheck } from "@/lib/schemas";
import { usePick, usePrefs } from "../providers";
import { Alert, Badge, Button, Card, cn } from "../ui";

type Bundle = Awaited<ReturnType<typeof getResultBundle>>;
type Transcript = { segments: (Segment & { afterLimit?: boolean })[]; duration: number | null; simulated: boolean } | null;

const STATUS_TONE: Record<ItemStatus, "success" | "primary" | "danger" | "warning" | "neutral"> = {
  met: "success",
  partial: "primary",
  not_mentioned: "danger",
  unclear: "warning",
  not_opened: "neutral",
  blank: "danger",
};
const STATUS_ICON = { met: CheckCircle2, partial: Circle, not_mentioned: XCircle, unclear: HelpCircle, not_opened: MinusCircle, blank: XCircle };

export function StatusBadge({ status }: { status: ItemStatus }) {
  const { t } = usePrefs();
  const Icon = STATUS_ICON[status];
  return <Badge tone={STATUS_TONE[status]}><Icon aria-hidden />{t.results.status[status]}</Badge>;
}

export function ResultView({ data }: { data: Bundle }) {
  const { t } = usePrefs();
  const pick = usePick();
  const { attempt: a, exam, result: r, version } = data;
  const items = (r?.items ?? []) as GradedItem[];
  const pending = items.filter((i) => i.score === null).length;
  const rubricText = new Map(version.items.map((i) => [i.code, i]));

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center gap-2">
        <Badge tone="primary">{a.format}</Badge>
        <Badge>{t.wardShort[exam.ward as keyof typeof t.wardShort]}</Badge>
        {exam.is_demo && <Badge tone="warning">{t.common.demoBadge}</Badge>}
        <Badge>{fmt(t.results.rubricVersion, { v: a.exam_version })}</Badge>
        <Badge tone={a.status === "graded" ? "success" : a.status === "needs_review" ? "warning" : a.status === "error" ? "danger" : "neutral"}>
          {t.attemptStatus[a.status as keyof typeof t.attemptStatus]}
        </Badge>
      </div>
      <h1 className="text-2xl font-bold">{t.results.title}: {pick(exam.title, exam.title_en)}</h1>

      {r?.is_simulated && <Alert tone="warning"><AlertTriangle aria-hidden />{t.common.simulated} — {t.common.simulatedLong}</Alert>}
      {(!r || r.status === "error" || r.status === "running") && <GradeButton attemptId={a.id} status={r?.status ?? null} error={r?.error ?? null} />}

      {r && r.status !== "running" && r.status !== "error" && (
        <>
          <SummaryCards data={data} pending={pending} />
          {a.format === "OSCE" ? (
            <OsceDetail data={data} items={items} rubricText={rubricText} />
          ) : (
            <MeqDetail data={data} items={items} rubricText={rubricText} />
          )}
          {r.summary && (
            <Card glass={false}>
              <h2 className="mb-1 font-bold">{t.results.summary}</h2>
              <p className="whitespace-pre-wrap text-[15px]">{r.summary}</p>
            </Card>
          )}
        </>
      )}
    </div>
  );
}

function GradeButton({ attemptId, status, error }: { attemptId: string; status: string | null; error: string | null }) {
  const { t } = usePrefs();
  const router = useRouter();
  const [busy, setBusy] = useState(status === "running");
  const [err, setErr] = useState<string | null>(error ? ((t.errors as Record<string, string>)[error] ?? error) : null);
  async function go() {
    setBusy(true);
    setErr(null);
    try {
      await apiFetch(`/api/attempts/${attemptId}/grade`, { method: "POST" });
    } catch (e) {
      setErr(errText(t, e));
    }
    setBusy(false);
    router.refresh();
  }
  return (
    <Card className="flex flex-wrap items-center justify-between gap-3">
      <div>
        <div className="font-bold">{status === "error" ? t.results.gradeError : status === "running" ? t.osce.grading : t.results.notGraded}</div>
        {err && <div className="text-sm text-danger">{err}</div>}
      </div>
      <Button onClick={go} disabled={busy}>
        {busy ? <Loader2 className="animate-spin" aria-hidden /> : <RefreshCw aria-hidden />}
        {status ? t.results.regrade : t.results.gradeNow}
      </Button>
    </Card>
  );
}

function SummaryCards({ data, pending }: { data: Bundle; pending: number }) {
  const { t } = usePrefs();
  const { attempt: a, result: r } = data;
  const verdict =
    r?.pass_score == null ? { text: t.results.noPassScore, tone: "neutral" as const } :
    r.passed === true ? { text: t.results.passed, tone: "success" as const } :
    r.passed === false ? { text: t.results.failed, tone: "danger" as const } : { text: t.results.undecided, tone: "warning" as const };
  const over = a.is_overtime || (a.time_spent_seconds ?? 0) > a.duration_seconds;
  return (
    <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
      <Card>
        <div className="text-sm font-bold text-muted">{t.results.total}</div>
        <div className="tabular text-3xl font-bold">{r?.total_score ?? 0}<span className="text-lg text-muted"> / {r?.max_score ?? 0}</span></div>
        {pending > 0 && <Badge tone="warning" className="mt-1">{fmt(t.results.pending, { n: pending })}</Badge>}
      </Card>
      <Card>
        <div className="text-sm font-bold text-muted">{t.results.pass}</div>
        <div className="tabular text-3xl font-bold">{r?.pass_score ?? "—"}</div>
        <Badge tone={verdict.tone} className="mt-1 whitespace-normal">{verdict.text}</Badge>
      </Card>
      <Card>
        <div className="text-sm font-bold text-muted">{t.results.timeUsed}</div>
        <div className={cn("tabular text-3xl font-bold", over && "text-danger")}>{fmtClock(a.time_spent_seconds ?? 0)}</div>
        <div className="mt-1 flex flex-wrap gap-1">
          <Badge tone="info"><Clock aria-hidden />{a.timing_source === "uploaded_file" ? t.results.timingFile : t.results.timingApp}</Badge>
          {over && <Badge tone="danger">{t.results.overtime}</Badge>}
        </div>
      </Card>
      <Card>
        <div className="text-sm font-bold text-muted">{t.results.timeLimit}</div>
        <div className="tabular text-3xl font-bold">{fmtClock(a.duration_seconds)}</div>
        <div className="mt-1 text-xs text-muted">{a.format === "MEQ" ? t.meq.clockNote : a.mode === "overtime" ? t.osce.modeOvertime : a.mode === "upload" ? t.osce.sourceUpload : t.osce.modeField}</div>
      </Card>
    </div>
  );
}

type RubricMap = Map<string, Bundle["version"]["items"][number]>;

function OsceDetail({ data, items, rubricText }: { data: Bundle; items: GradedItem[]; rubricText: RubricMap }) {
  const { t } = usePrefs();
  const pick = usePick();
  const audio = useRef<HTMLAudioElement>(null);
  const [src, setSrc] = useState<string | null>(null);
  const [audioErr, setAudioErr] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const transcript = data.result?.transcript as Transcript;
  const seqs = (data.result?.sequence_checks ?? []) as SequenceCheck[];
  const windows = (data.result?.activity_windows ?? []) as ActivityWindow[];
  const hasAudio = Boolean(data.attempt.audio_path) && !transcript?.simulated;

  // โหลดเสียงผ่าน API ที่ตรวจเจ้าของ แล้วเล่นจาก blob (seek ได้ทุกตำแหน่ง)
  async function load() {
    if (src || loading) return src;
    setLoading(true);
    try {
      const res = await fetch(`/api/attempts/${data.attempt.id}/audio`, { cache: "no-store" });
      if (!res.ok) throw new Error(String(res.status));
      const url = URL.createObjectURL(await res.blob());
      setSrc(url);
      return url;
    } catch {
      setAudioErr(t.errors.NO_AUDIO);
      return null;
    } finally {
      setLoading(false);
    }
  }
  async function playAt(sec: number) {
    const url = await load();
    if (!url || !audio.current) return;
    if (audio.current.src !== url) audio.current.src = url;
    audio.current.currentTime = Math.max(0, sec - 0.3);
    void audio.current.play();
  }

  const seqTone = { ok: "success", violated: "warning", missing: "warning", indeterminate: "warning" } as const;
  const total = transcript?.duration ?? Math.max(1, ...((transcript?.segments ?? []).map((s) => s.end)), data.attempt.time_spent_seconds ?? 1);

  return (
    <>
      <Alert tone="info">{t.results.audioNote}</Alert>

      {hasAudio && (
        <Card className="space-y-2">
          <h2 className="flex items-center gap-2 font-bold"><Volume2 className="size-5 text-primary" aria-hidden />{t.results.audio}</h2>
          {!src && <Button variant="secondary" size="sm" onClick={load} disabled={loading}>{loading ? <Loader2 className="animate-spin" aria-hidden /> : <Play aria-hidden />}{t.results.loadAudio}</Button>}
          <audio ref={audio} controls className={cn("w-full", !src && "hidden")} src={src ?? undefined} />
          {audioErr && <div className="text-sm text-danger">{audioErr}</div>}
        </Card>
      )}

      <Card glass={false} className="overflow-x-auto p-0">
        <table className="w-full min-w-[640px] text-left text-[15px]">
          <caption className="sr-only">{t.results.criteria}</caption>
          <thead className="bg-solid-2 text-sm text-muted">
            <tr>
              <th className="px-4 py-3">{t.results.criteria}</th>
              <th className="px-3 py-3">{t.common.status}</th>
              <th className="px-3 py-3 text-right">{t.common.score}</th>
              <th className="px-3 py-3">{t.results.timePerItem}</th>
            </tr>
          </thead>
          <tbody>
            {items.map((it) => {
              const rub = rubricText.get(it.code);
              return (
                <tr key={it.code} className="border-t border-border align-top">
                  <td className="px-4 py-3">
                    <div className="font-bold"><span className="text-muted">{it.code}</span> {pick(rub?.text, rub?.text_en_approved ? rub?.text_en : null)}</div>
                    <div className="mt-1 text-sm text-muted">{it.reason}</div>
                    {it.quotes.map((q, i) => (
                      <div key={i} className="mt-1.5 flex flex-wrap items-start gap-2 text-sm">
                        <q className="rounded-lg bg-solid-2 px-2 py-1">{q.text}</q>
                        {q.start != null && hasAudio && (
                          <button type="button" onClick={() => playAt(q.start!)} className="inline-flex items-center gap-1 rounded-lg px-2 py-1 font-bold text-primary hover:bg-primary-soft">
                            <Play className="size-3.5" aria-hidden />{fmt(t.results.playAt, { t: fmtClock(q.start) })}
                          </button>
                        )}
                      </div>
                    ))}
                    {it.status !== "met" && it.missing.length > 0 && <div className="mt-1.5 text-sm text-danger">{t.results.missing}: {it.missing.join(", ")}</div>}
                  </td>
                  <td className="px-3 py-3"><StatusBadge status={it.status} /></td>
                  <td className="tabular px-3 py-3 text-right font-bold">{it.score ?? "—"}/{it.max}</td>
                  <td className="tabular px-3 py-3 text-sm">{it.firstAt != null ? fmtClock(it.firstAt) : "—"}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </Card>

      {seqs.length > 0 && (
        <Card className="space-y-2">
          <h2 className="flex items-center gap-2 font-bold"><ArrowDownUp className="size-5 text-primary" aria-hidden />{t.results.sequence}</h2>
          <ul className="space-y-2">
            {seqs.map((s) => (
              <li key={`${s.before_code}-${s.after_code}`} className="flex flex-wrap items-center gap-2 text-[15px]">
                <Badge tone={seqTone[s.result]}>{s.result === "ok" ? <CheckCircle2 aria-hidden /> : <AlertTriangle aria-hidden />}{t.results.seq[s.result]}</Badge>
                <span>{s.rule_text}</span>
                <span className="tabular text-sm text-muted">({s.before_code} {s.beforeAt != null ? fmtClock(s.beforeAt) : "—"} → {s.after_code} {s.afterAt != null ? fmtClock(s.afterAt) : "—"})</span>
              </li>
            ))}
          </ul>
        </Card>
      )}

      {windows.length > 0 && (
        <Card className="space-y-3">
          <h2 className="font-bold">{t.results.activity}</h2>
          <div className="relative h-8 overflow-hidden rounded-lg bg-solid-2" aria-hidden>
            {windows.map((w, i) => (
              <div key={i} className={cn("absolute top-0 h-full", ["bg-primary/70", "bg-info/60", "bg-success/60", "bg-warning/60", "bg-subtle/50"][["history", "explain_procedure", "procedure", "counselling", "other"].indexOf(w.activity)])}
                style={{ left: `${(w.start / total) * 100}%`, width: `${Math.max(1, ((w.end - w.start) / total) * 100)}%` }} />
            ))}
          </div>
          <ul className="grid gap-1 text-sm sm:grid-cols-2">
            {windows.map((w, i) => (
              <li key={i} className="tabular">{t.results.activities[w.activity]}: {fmtClock(w.start)}–{fmtClock(w.end)} ({fmtClock(w.end - w.start)})</li>
            ))}
          </ul>
        </Card>
      )}

      {transcript && (
        <Card glass={false} className="space-y-2">
          <h2 className="font-bold">{t.results.transcript}{transcript.simulated && <Badge tone="warning" className="ml-2">{t.common.simulated}</Badge>}</h2>
          <ol className="space-y-1.5">
            {transcript.segments.map((s) => (
              <li key={s.segmentId} className={cn("flex gap-3 rounded-lg px-2 py-1 text-[15px]", s.afterLimit && "opacity-50", s.lowConfidence && "bg-warning-soft")}>
                {hasAudio ? (
                  <button type="button" onClick={() => playAt(s.start)} className="tabular shrink-0 font-bold text-primary hover:underline" aria-label={fmt(t.results.playAt, { t: fmtClock(s.start) })}>{fmtClock(s.start)}</button>
                ) : (
                  <span className="tabular shrink-0 font-bold text-muted">{fmtClock(s.start)}</span>
                )}
                <span>
                  {s.text}
                  {s.lowConfidence && <Badge tone="warning" className="ml-2">{t.results.lowConf}</Badge>}
                  {s.afterLimit && <Badge className="ml-2">{t.results.afterLimit}</Badge>}
                </span>
              </li>
            ))}
          </ol>
        </Card>
      )}
    </>
  );
}

function MeqDetail({ data, items, rubricText }: { data: Bundle; items: GradedItem[]; rubricText: RubricMap }) {
  const { t } = usePrefs();
  const pick = usePick();
  const parts = data.version.parts;
  const answers = new Map(data.parts.map((p) => [p.part_no, p]));
  const pitfalls = ((data.result?.activity_windows ?? []) as { pitfalls?: string[] }[])[0]?.pitfalls ?? [];
  return (
    <>
      {parts.map((p) => {
        const ans = answers.get(p.part_no);
        const its = items.filter((i) => i.part_no === p.part_no);
        const got = its.reduce((s, i) => s + (i.score ?? 0), 0);
        const max = its.reduce((s, i) => s + i.max, 0);
        return (
          <Card key={p.part_no} glass={false} className="space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 className="text-lg font-bold">{t.meq.part} {p.part_no}</h2>
              <div className="flex flex-wrap gap-2">
                {!ans ? <Badge>{t.meq.notOpened}</Badge> : <Badge tone="info"><Clock aria-hidden />{t.results.partTime} <span className="tabular">{fmtClock(ans.time_spent_seconds ?? 0)}</span></Badge>}
                <Badge tone="primary" className="tabular">{got}/{max}</Badge>
              </div>
            </div>
            {/* แสดงเนื้อหาพาร์ทที่ยังไม่ได้เปิดได้หลังส่งแล้ว เพื่อทบทวน */}
            {pick(p.reveal_text, p.en_approved ? p.reveal_text_en : null) && <p className="whitespace-pre-wrap text-sm text-muted">{pick(p.reveal_text, p.en_approved ? p.reveal_text_en : null)}</p>}
            <p className="font-bold">{pick(p.question, p.en_approved ? p.question_en : null)}</p>
            <div>
              <div className="text-xs font-bold text-muted">{t.results.yourAnswer}</div>
              <p className="whitespace-pre-wrap rounded-xl bg-solid-2 px-3 py-2 text-[15px]">
                {!ans ? <span className="text-muted">{t.meq.notOpened}</span> : (ans.final_answer ?? ans.draft)?.trim() ? (ans.final_answer ?? ans.draft) : <span className="text-danger">{t.meq.blank}</span>}
              </p>
            </div>
            <ul className="space-y-2">
              {its.map((it) => {
                const rub = rubricText.get(it.code);
                return (
                  <li key={it.code} className="rounded-xl border border-border p-3">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="font-bold"><span className="text-muted">{it.code}</span> {pick(rub?.text, rub?.text_en_approved ? rub?.text_en : null)}</span>
                      <span className="flex items-center gap-2"><StatusBadge status={it.status} /><span className="tabular font-bold">{it.score ?? "—"}/{it.max}</span></span>
                    </div>
                    <p className="mt-1 text-sm text-muted">{it.reason}</p>
                    {it.quotes.length > 0 && <div className="mt-1 flex flex-wrap gap-1.5">{it.quotes.map((q, i) => <q key={i} className="rounded-lg bg-success-soft px-2 py-0.5 text-sm">{q.text}</q>)}</div>}
                    {it.status !== "met" && it.missing.length > 0 && <div className="mt-1 text-sm text-danger">{t.results.missing}: {it.missing.join(" · ")}</div>}
                  </li>
                );
              })}
            </ul>
          </Card>
        );
      })}
      {pitfalls.length > 0 && (
        <Card>
          <h2 className="mb-1 font-bold">{t.results.pitfalls}</h2>
          <ul className="list-disc space-y-1 pl-5 text-[15px]">{pitfalls.map((p, i) => <li key={i}>{p}</li>)}</ul>
        </Card>
      )}
    </>
  );
}
