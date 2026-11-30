"use client";

import { AlertTriangle, CheckCircle2, ChevronLeft, ChevronRight, CloudOff, Loader2, Lock, Send } from "lucide-react";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useRef, useState } from "react";
import { apiFetch, errText, nowMs, uuid } from "@/lib/client";
import { fmt } from "@/lib/i18n/dict";
import { usePick, usePrefs } from "../providers";
import { Alert, Badge, Button, Card, Input, Label, Progress, Segmented, Textarea, cn } from "../ui";
import { ExamTimer } from "./exam-timer";
import { offsetFrom, type AttemptState, type PracticeExam } from "./types";
import { useAlertSound } from "./use-alert-sound";

type Sync = "saved" | "saving" | "dirty" | "offline";

export function MeqPractice({ exam, resume }: { exam: PracticeExam; resume: AttemptState | null }) {
  const { t } = usePrefs();
  const pick = usePick();
  const router = useRouter();
  const sound = useAlertSound();

  const [minutes, setMinutes] = useState<string>(exam.default_minutes === 15 || exam.default_minutes === 20 ? String(exam.default_minutes) : "custom");
  const [customMin, setCustomMin] = useState(exam.default_minutes);
  const [state, setState] = useState<AttemptState | null>(resume);
  const [offset, setOffset] = useState(resume ? offsetFrom(resume.serverNow) : 0);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [finished, setFinished] = useState<null | "user" | "timeout">(null);

  // พาร์ทที่กำลังดูอยู่ (ย้อนกลับไปดู/แก้พาร์ทที่เปิดแล้วได้) — ค่าเริ่มต้นคือพาร์ทล่าสุดที่เปิด
  const [viewPart, setViewPart] = useState<number | null>(resume?.attempt.current_part ?? null);
  const latest = state?.attempt.current_part ?? null;
  const viewing = viewPart ?? latest;
  const current = state?.parts.find((p) => p.part_no === viewing) ?? null;
  // ร่างของทุกพาร์ทในหน่วยความจำ — ไม่ถูกรีเซ็ตเมื่อสลับภาษา/ธีม/พาร์ท
  const [drafts, setDrafts] = useState<Record<number, string>>(() => Object.fromEntries((resume?.parts ?? []).map((p) => [p.part_no, p.draft])));
  const draftsRef = useRef(drafts);
  useEffect(() => {
    draftsRef.current = drafts;
  }, [drafts]);
  const lastSent = useRef<Record<number, string>>(Object.fromEntries((resume?.parts ?? []).map((p) => [p.part_no, p.draft])));
  const text = viewing != null ? drafts[viewing] ?? "" : "";
  const setText = (v: string) => viewing != null && setDrafts((d) => ({ ...d, [viewing]: v }));
  const [sync, setSync] = useState<Sync>("saved");
  // seq ต้องเพิ่มขึ้นเสมอ (ใช้ Date.now() เพื่อให้มากกว่าร่างจากแท็บอื่นที่บันทึกก่อนหน้า)
  const seq = useRef(Math.max(0, ...(resume?.parts ?? []).map((p) => p.draft_seq)));
  const finishing = useRef(false);

  const applyState = useCallback((s: AttemptState) => {
    setState(s);
    setOffset(offsetFrom(s.serverNow));
    // เพิ่มร่างของพาร์ทที่เพิ่งเปิด โดยไม่ทับข้อความที่กำลังพิมพ์ของพาร์ทเดิม
    setDrafts((d) => {
      const next = { ...d };
      for (const p of s.parts) if (!(p.part_no in next)) {
        next[p.part_no] = p.draft;
        lastSent.current[p.part_no] = p.draft;
      }
      return next;
    });
  }, []);

  const durationSeconds = (minutes === "custom" ? Math.max(1, Math.min(120, customMin)) : Number(minutes)) * 60;

  async function start() {
    setError(null);
    await sound.unlock();
    setBusy(true);
    try {
      const r = await apiFetch<{ attempt: AttemptState["attempt"] }>("/api/attempts", {
        method: "POST",
        json: { examId: exam.id, mode: "field", durationSeconds, readingSeconds: 0, clientRequestId: uuid() },
      });
      applyState(await apiFetch<AttemptState>(`/api/attempts/${r.attempt.id}`));
    } catch (e) {
      setError(errText(t, e));
    } finally {
      setBusy(false);
    }
  }

  /** บันทึกร่างทุกพาร์ทที่แก้แล้วยังไม่ส่ง: seq เพิ่มขึ้นเสมอ เซิร์ฟเวอร์ทิ้งร่างที่เก่ากว่า */
  const saveDraft = useCallback(async () => {
    const a = state?.attempt;
    if (!a || a.status !== "in_progress" || finishing.current) return;
    const dirty = Object.entries(draftsRef.current).filter(([n, v]) => v !== lastSent.current[Number(n)]);
    if (!dirty.length) return;
    setSync("saving");
    try {
      for (const [n, value] of dirty) {
        const part = Number(n);
        seq.current = Math.max(seq.current + 1, nowMs());
        const r = await apiFetch<{ result: string }>(`/api/attempts/${a.id}/draft`, { method: "PUT", json: { part, text: value, seq: seq.current } });
        if (r.result === "saved" || r.result === "stale" || r.result === "locked") lastSent.current[part] = value;
        else {
          // หมดเวลา / ส่งแล้วจากแท็บอื่น: ดึงสถานะจริงจากเซิร์ฟเวอร์
          applyState(await apiFetch<AttemptState>(`/api/attempts/${a.id}`));
          return;
        }
      }
      const still = Object.entries(draftsRef.current).some(([n, v]) => v !== lastSent.current[Number(n)]);
      setSync(still ? "dirty" : "saved");
    } catch {
      setSync("offline");
    }
  }, [state?.attempt, applyState]);

  useEffect(() => {
    if (viewing == null || text === lastSent.current[viewing]) return;
    setSync("dirty");
    const id = window.setTimeout(saveDraft, 700);
    return () => window.clearTimeout(id);
  }, [text, viewing, saveDraft]);

  // ลองบันทึกซ้ำเป็นระยะเมื่อออฟไลน์ และเมื่อกลับมาออนไลน์
  useEffect(() => {
    const id = window.setInterval(saveDraft, 5000);
    window.addEventListener("online", saveDraft);
    return () => {
      window.clearInterval(id);
      window.removeEventListener("online", saveDraft);
    };
  }, [saveDraft]);

  async function goToResult(attemptId: string) {
    try {
      await apiFetch(`/api/attempts/${attemptId}/grade`, { method: "POST" });
    } catch {
      /* หน้าผลมีปุ่มลองใหม่ */
    }
    router.push(`/results/${attemptId}`);
  }

  /** «ถัดไป»: ไปพาร์ทถัดไป (เปิดพาร์ทใหม่ถ้ายังไม่เคยเปิด) — ไม่ล็อกพาร์ทเดิม ย้อนกลับมาแก้ได้ */
  async function goNext() {
    const a = state?.attempt;
    if (!a || viewing == null || busy) return;
    if (latest != null && viewing < latest) {
      setViewPart(viewing + 1);
      return;
    }
    setBusy(true);
    setError(null);
    try {
      void saveDraft();
      const s = await apiFetch<AttemptState>(`/api/attempts/${a.id}/next`, { method: "POST" });
      applyState(s);
      setViewPart(s.attempt.current_part);
      window.scrollTo({ top: 0, behavior: "smooth" });
    } catch (e) {
      setError(errText(t, e));
    } finally {
      setBusy(false);
    }
  }

  /** ส่งทั้งข้อ (ยืนยันครั้งเดียว): บันทึกร่างทุกพาร์ทก่อน แล้วส่งพร้อมข้อความของพาร์ทที่ดูอยู่ */
  async function submitAll() {
    const a = state?.attempt;
    if (!a || busy) return;
    if (!window.confirm(t.meq.confirmSubmitAll)) return;
    setBusy(true);
    setError(null);
    try {
      await saveDraft();
      finishing.current = true;
      setFinished("user");
      const s = await apiFetch<AttemptState>(`/api/attempts/${a.id}/submit`, { method: "POST", json: { part: viewing, answer: viewing != null ? draftsRef.current[viewing] ?? null : null, reason: "user" } });
      applyState(s);
      await goToResult(a.id);
    } catch (e) {
      finishing.current = false;
      setFinished(null);
      setError(errText(t, e));
      setBusy(false);
    }
  }

  /** หมดเวลาขณะหน้าเปิด: ส่งข้อความล่าสุดที่กำลังพิมพ์พร้อมพาร์ทที่ล็อกแล้ว (ส่งครั้งเดียว) */
  async function onTimeUp() {
    const a = state?.attempt;
    if (!a || finishing.current) return;
    finishing.current = true;
    setFinished("timeout");
    try {
      const s = await apiFetch<AttemptState>(`/api/attempts/${a.id}/submit`, { method: "POST", json: { part: viewing, answer: viewing != null ? draftsRef.current[viewing] ?? null : null, reason: "timeout" } });
      applyState(s);
    } catch {
      // ออฟไลน์: เซิร์ฟเวอร์จะใช้ร่างล่าสุดที่ได้รับก่อนหมดเวลาเอง
    }
    await goToResult(a.id);
  }

  const a = state?.attempt;
  const total = state?.exam.total_parts ?? exam.part_count;
  const openedCount = state?.parts.length ?? 0;
  const syncView = {
    saved: { icon: CheckCircle2, text: t.meq.saved, cls: "text-success" },
    saving: { icon: Loader2, text: t.meq.saving, cls: "text-muted" },
    dirty: { icon: Loader2, text: t.meq.unsaved, cls: "text-warning" },
    offline: { icon: CloudOff, text: t.meq.offline, cls: "text-danger" },
  }[sync];

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center gap-2">
        <Badge tone="primary">MEQ</Badge>
        <Badge>{t.wardShort[exam.ward]} · {t.wards[exam.ward]}</Badge>
        {exam.is_demo && <Badge tone="warning">{t.common.demoBadge}</Badge>}
        <Badge>{fmt(t.results.rubricVersion, { v: exam.version_no })}</Badge>
      </div>
      <h1 className="text-2xl font-bold">{pick(exam.title, exam.title_en)}</h1>
      {error && <Alert tone="danger"><AlertTriangle aria-hidden />{error}</Alert>}

      {!a && (
        <Card className="space-y-5">
          <h2 className="text-lg font-bold">{t.meq.setup}</h2>
          <p className="text-sm text-muted">{t.meq.clockNote}</p>
          <div className="flex flex-wrap items-center gap-3">
            <Segmented label={t.osce.duration} value={minutes} onChange={setMinutes} options={[{ value: "15", label: `15 ${t.common.min}` }, { value: "20", label: `20 ${t.common.min}` }, { value: "custom", label: t.osce.custom }]} />
            {minutes === "custom" && (
              <div className="flex items-center gap-2">
                <Input aria-label={t.osce.custom} type="number" min={1} max={120} value={customMin} onChange={(e) => setCustomMin(Number(e.target.value))} className="w-24 tabular" />
                <span className="text-sm text-muted">{t.common.minutes}</span>
              </div>
            )}
          </div>
          <p className="text-sm text-muted">{fmt(t.meq.partOf, { n: 1, total: exam.part_count })}</p>
          <Button size="lg" onClick={start} disabled={busy}>{t.osce.start}</Button>
        </Card>
      )}

      {a && (
        <>
          <div className="sticky top-16 z-20 space-y-2 lg:top-2">
            <ExamTimer
              phase={a.status === "in_progress" && !finished ? "exam" : "done"}
              deadlineAt={a.deadline_at ? String(a.deadline_at) : null}
              durationSeconds={a.duration_seconds}
              clockOffsetMs={offset}
              sound={sound}
              onTimeUp={onTimeUp}
            />
            <div className="glass flex items-center gap-3 rounded-xl !bg-[var(--glass-strong)] px-4 py-2">
              <span className="text-sm font-bold whitespace-nowrap">{t.meq.progress}</span>
              <Progress value={(openedCount / Math.max(1, total)) * 100} label={t.meq.progress} />
              <span className="tabular text-sm font-bold whitespace-nowrap">{openedCount}/{total}</span>
            </div>
          </div>

          {finished && (
            <Alert tone={finished === "timeout" ? "warning" : "success"} className="flex items-center gap-2">
              <Loader2 className="animate-spin" aria-hidden />{finished === "timeout" ? t.meq.autoSubmitted : t.osce.grading}
            </Alert>
          )}

          <Card glass={false}>
            <h2 className="mb-2 text-sm font-bold text-muted">{t.meq.stem}</h2>
            <p className="whitespace-pre-wrap text-[17px] leading-relaxed">{pick(state.exam.stem, state.exam.stem_en)}</p>
          </Card>

          {a.status === "in_progress" && !finished && state.parts.length > 1 && (
            <div className="flex flex-wrap gap-2" role="tablist" aria-label={t.meq.part}>
              {state.parts.map((p) => (
                <Button key={p.part_no} size="sm" role="tab" aria-selected={p.part_no === viewing} variant={p.part_no === viewing ? "primary" : "secondary"} onClick={() => setViewPart(p.part_no)}>
                  {t.meq.part} {p.part_no}
                  {(drafts[p.part_no] ?? "").trim() ? <CheckCircle2 className="size-4" aria-hidden /> : null}
                </Button>
              ))}
            </div>
          )}

          {current && a.status === "in_progress" && !finished && (
            <Card glass={false} className="space-y-3 border-primary/40">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h3 className="text-lg font-bold">{fmt(t.meq.partOf, { n: current.part_no, total })}</h3>
                <span className={cn("inline-flex items-center gap-1.5 text-sm font-bold", syncView.cls)} role="status" aria-live="polite">
                  <syncView.icon className={cn("size-4", sync === "saving" && "animate-spin")} aria-hidden />{syncView.text}
                </span>
              </div>
              {pick(current.reveal_text, current.reveal_text_en) && (
                <div className="rounded-xl bg-info-soft px-4 py-3">
                  <div className="text-xs font-bold text-info">{t.meq.newInfo}</div>
                  <p className="whitespace-pre-wrap text-[16px]">{pick(current.reveal_text, current.reveal_text_en)}</p>
                </div>
              )}
              <p className="text-[17px] font-bold">{pick(current.question, current.question_en)}</p>
              <Label htmlFor="meq-answer" className="sr-only">{t.meq.answer}</Label>
              {current.locked_at ? (
                <p className="whitespace-pre-wrap rounded-xl bg-solid-2 px-3 py-2 text-[15px]"><Lock className="mr-1 inline size-4" aria-hidden />{current.final_answer?.trim() ? current.final_answer : <span className="text-muted">{t.meq.blank}</span>}</p>
              ) : (
                <Textarea
                  id="meq-answer"
                  value={text}
                  onChange={(e) => setText(e.target.value)}
                  placeholder={t.meq.answerPh}
                  // ความสูงพอดีเมื่อคีย์บอร์ดบนจอ iPad เปิด (interactive-widget=resizes-content)
                  className="min-h-[38dvh] scroll-mt-40 text-[17px]"
                  autoCorrect="off"
                  spellCheck={false}
                />
              )}
              <div className="flex flex-wrap items-center justify-between gap-3">
                <Button variant="secondary" onClick={() => viewing != null && setViewPart(viewing - 1)} disabled={busy || current.part_no <= 1}>
                  <ChevronLeft aria-hidden />{t.meq.prev}
                </Button>
                <div className="flex flex-wrap gap-2">
                  {current.part_no < total && (
                    <Button size="lg" onClick={goNext} disabled={busy}>{t.meq.next}<ChevronRight aria-hidden /></Button>
                  )}
                  {(current.part_no === total || latest === total) && (
                    <Button size="lg" variant={current.part_no === total ? "primary" : "secondary"} onClick={submitAll} disabled={busy}><Send aria-hidden />{t.meq.submitAll}</Button>
                  )}
                </div>
              </div>
            </Card>
          )}

          {/* พาร์ทที่ยังไปไม่ถึง: แสดงเฉพาะหมายเลข ไม่มีเนื้อหา (เนื้อหาอยู่ฝั่งเซิร์ฟเวอร์) */}
          <div className="flex flex-wrap gap-2">
            {Array.from({ length: Math.max(0, total - state.parts.length) }, (_, i) => state.parts.length + i + 1).map((n) => (
              <Badge key={n}>{t.meq.part} {n} · {t.meq.notOpened}</Badge>
            ))}
          </div>
        </>
      )}
    </div>
  );
}
