"use client";

import { AlertTriangle, CheckCircle2, FileAudio, Loader2, Mic, MicOff, Square, Upload } from "lucide-react";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useRef, useState } from "react";
import { ApiError, apiFetch, errText, fmtClock, uuid } from "@/lib/client";
import { fmt } from "@/lib/i18n/dict";
import { usePick, usePrefs } from "../providers";
import { Alert, Badge, Button, Card, Input, Label, Segmented, cn } from "../ui";
import { ExamTimer, type TimerPhase } from "./exam-timer";
import { offsetFrom, readingEndsAt, type AttemptState, type PracticeExam } from "./types";
import { useAlertSound } from "./use-alert-sound";
import { audioFileDuration, useRecorder } from "./use-recorder";

type Stage = "setup" | "reading" | "exam" | "uploading" | "grading" | "error";
type Source = "mic" | "upload";

export function OscePractice({ exam, resume }: { exam: PracticeExam; resume: AttemptState | null }) {
  const { t } = usePrefs();
  const pick = usePick();
  const router = useRouter();
  const sound = useAlertSound();
  const recorder = useRecorder();

  const [minutes, setMinutes] = useState<string>(String(exam.default_minutes === 5 || exam.default_minutes === 10 ? exam.default_minutes : "custom"));
  const [customMin, setCustomMin] = useState(exam.default_minutes);
  const [reading, setReading] = useState<"0" | "60" | "120">("60");
  const [mode, setMode] = useState<"field" | "overtime">("field");
  const [source, setSource] = useState<Source>("mic");
  const [file, setFile] = useState<{ f: File; duration: number | null } | null>(null);
  const [state, setState] = useState<AttemptState | null>(resume);
  const [offset, setOffset] = useState(resume ? offsetFrom(resume.serverNow) : 0);
  const [stage, setStage] = useState<Stage>(() => (resume ? (resume.attempt.status === "reading" ? "reading" : "exam") : "setup"));
  const [error, setError] = useState<string | null>(null);
  const [timeUpOvertime, setTimeUpOvertime] = useState(false);
  // กลับมาหน้าเดิมหลังรีเฟรชระหว่างอัด: MediaRecorder เดิมหายไปแล้ว ต้องอัปโหลดไฟล์แทน
  const [recorderLost, setRecorderLost] = useState(Boolean(resume && resume.attempt.status === "in_progress"));
  const submitting = useRef(false);

  const durationSeconds = (minutes === "custom" ? Math.max(1, Math.min(120, customMin)) : Number(minutes)) * 60;
  const applyState = useCallback((s: AttemptState) => {
    setState(s);
    setOffset(offsetFrom(s.serverNow));
  }, []);

  // ปล่อยไมค์เมื่อออกจากหน้าเท่านั้น (release เป็น callback คงที่ ไม่ทำงานซ้ำทุก render)
  const { release } = recorder;
  useEffect(() => release, [release]);

  async function grade(attemptId: string) {
    setStage("grading");
    try {
      await apiFetch(`/api/attempts/${attemptId}/grade`, { method: "POST" });
    } catch {
      /* หน้าผลมีปุ่มลองตรวจใหม่ */
    }
    router.push(`/results/${attemptId}`);
  }

  /** ส่งไฟล์เสียง — ป้องกันส่งซ้อน (ปุ่มส่ง + หมดเวลาพร้อมกัน) ด้วย ref และฝั่งเซิร์ฟเวอร์รับครั้งแรกครั้งเดียว */
  async function upload(attemptId: string, blob: Blob, duration: number | null, reason: "user" | "timeout", name = "recording") {
    if (submitting.current) return;
    submitting.current = true;
    setStage("uploading");
    setError(null);
    try {
      const ext = blob.type.includes("mp4") ? "m4a" : blob.type.includes("ogg") ? "ogg" : blob.type.includes("wav") ? "wav" : blob.type.includes("mpeg") ? "mp3" : "webm";
      const fileName = name.includes(".") ? name : `${name}.${ext}`;
      const mime = (blob.type || ({ m4a: "audio/mp4", ogg: "audio/ogg", wav: "audio/wav", mp3: "audio/mpeg", webm: "audio/webm" } as Record<string, string>)[fileName.split(".").pop()!.toLowerCase()] || "audio/webm").split(";")[0];
      const up = await apiFetch<{ direct: boolean; path?: string; url?: string }>(`/api/attempts/${attemptId}/audio/upload-url`, { method: "POST", json: { mime } });
      let s: AttemptState;
      if (up.direct && up.url) {
        // อัปโหลดตรงเข้า Storage (ไฟล์ใหญ่ได้ถึง 25 MB) แล้วแจ้ง path ให้เซิร์ฟเวอร์ตรวจและส่ง attempt
        const put = await fetch(up.url, { method: "PUT", body: blob, headers: { "content-type": mime, "x-upsert": "true" } }).catch(() => null);
        if (!put?.ok) throw new ApiError(put ? "STORAGE_FAILED" : "NETWORK", put?.status ?? 0);
        s = await apiFetch<AttemptState>(`/api/attempts/${attemptId}/audio`, { method: "POST", json: { path: up.path, duration, reason } });
      } else {
        const fd = new FormData();
        fd.append("file", blob, fileName);
        if (duration) fd.append("duration", String(duration));
        fd.append("reason", reason);
        s = await apiFetch<AttemptState>(`/api/attempts/${attemptId}/audio`, { method: "POST", body: fd });
      }
      applyState(s);
      await grade(attemptId);
    } catch (e) {
      submitting.current = false;
      setError(errText(t, e));
      setStage("error");
      // เก็บไฟล์ไว้ให้กดลองใหม่ได้ด้วย attempt เดิม
      lastBlob.current = { blob, duration, reason, name };
    }
  }
  const lastBlob = useRef<{ blob: Blob; duration: number | null; reason: "user" | "timeout"; name: string } | null>(null);

  async function start() {
    setError(null);
    await sound.unlock(); // ต้องเรียกจากการแตะของผู้ใช้ (iPad autoplay)
    if (source === "mic" && recorder.mic !== "ready") {
      const ok = await recorder.requestMic();
      if (!ok) return;
    }
    if (source === "upload" && !file) return;
    try {
      const s = await apiFetch<{ attempt: AttemptState["attempt"] }>("/api/attempts", {
        method: "POST",
        json: { examId: exam.id, mode: source === "upload" ? "upload" : mode, durationSeconds, readingSeconds: source === "upload" ? 0 : Number(reading), clientRequestId: uuid() },
      });
      const full = await apiFetch<AttemptState>(`/api/attempts/${s.attempt.id}`);
      applyState(full);
      if (source === "upload") {
        await upload(full.attempt.id, file!.f, file!.duration, "user", file!.f.name);
        return;
      }
      if (full.attempt.status === "reading") setStage("reading");
      else await beginRecording(full);
    } catch (e) {
      setError(errText(t, e));
    }
  }

  async function beginRecording(s: AttemptState) {
    applyState(s);
    setStage("exam");
    // กลับมาทำต่อในช่วงอ่านโจทย์หลังรีเฟรช: ยังไม่มี stream ต้องขอไมค์ใหม่
    if (recorder.mic !== "ready" && !(await recorder.requestMic())) {
      setRecorderLost(true);
      return;
    }
    setRecorderLost(false);
    // เริ่มเก็บเสียงเมื่อเข้าสู่ช่วงสอบจริงเท่านั้น (ไม่รวมช่วงอ่านโจทย์)
    recorder.start();
  }

  const beginning = useRef(false);
  async function beginExam() {
    // ปุ่ม «เริ่มสอบเลย» กับการหมดช่วงอ่านโจทย์อาจเกิดพร้อมกัน — เริ่มได้ครั้งเดียว
    if (!state || beginning.current) return;
    beginning.current = true;
    try {
      const s = await apiFetch<AttemptState>(`/api/attempts/${state.attempt.id}/begin`, { method: "POST" });
      if (s.attempt.status === "in_progress" && stage !== "exam") await beginRecording(s);
    } catch (e) {
      setError(errText(t, e));
    }
  }

  async function stopAndSubmit(reason: "user" | "timeout") {
    if (!state) return;
    const r = await recorder.stop();
    if (r) await upload(state.attempt.id, r.blob, r.duration, reason);
  }

  function onTimeUp() {
    if (!state || stage !== "exam" || recorderLost) return;
    if (state.attempt.mode === "overtime") setTimeUpOvertime(true);
    else void stopAndSubmit("timeout"); // โหมดสนามสอบ: หยุดอัดและส่งตรวจทันที
  }

  const a = state?.attempt;
  const phase: TimerPhase = stage === "setup" ? "prep" : stage === "reading" ? "reading" : stage === "exam" ? "exam" : "done";
  const isProcedure = exam.station_kind === "procedure" || exam.station_kind === "mixed";
  const stem = pick(state?.exam.stem ?? exam.stem, state?.exam.stem_en ?? exam.stem_en);

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center gap-2">
        <Badge tone="primary">OSCE</Badge>
        <Badge>{t.wardShort[exam.ward]} · {t.wards[exam.ward]}</Badge>
        {exam.station_kind && <Badge tone="info">{t.stationKinds[exam.station_kind as keyof typeof t.stationKinds]}</Badge>}
        {exam.is_demo && <Badge tone="warning">{t.common.demoBadge}</Badge>}
        <Badge>{fmt(t.results.rubricVersion, { v: exam.version_no })}</Badge>
      </div>
      <h1 className="text-2xl font-bold">{pick(exam.title, exam.title_en)}</h1>

      {stage !== "setup" && a && (
        <div className="sticky top-16 z-20 lg:top-2">
          <ExamTimer
            phase={phase}
            readingEndsAt={a.status === "reading" ? readingEndsAt(a) : null}
            deadlineAt={a.deadline_at ? String(a.deadline_at) : null}
            durationSeconds={a.duration_seconds}
            readingSeconds={a.reading_seconds}
            clockOffsetMs={offset}
            allowOvertime={a.mode === "overtime"}
            sound={sound}
            onReadingEnd={beginExam}
            onTimeUp={onTimeUp}
          />
        </div>
      )}

      {error && <Alert tone="danger"><AlertTriangle aria-hidden />{error}</Alert>}

      {isProcedure && (stage === "setup" || stage === "reading") && (
        <Alert tone="info"><Mic aria-hidden />{t.osce.procedureHint}</Alert>
      )}

      {stage === "setup" && (
        <Card className="space-y-5">
          <h2 className="text-lg font-bold">{t.osce.setup}</h2>
          <div className="space-y-2">
            <Label>{t.osce.source}</Label>
            <Segmented label={t.osce.source} value={source} onChange={setSource} options={[{ value: "mic", label: t.osce.sourceMic }, { value: "upload", label: t.osce.sourceUpload }]} />
          </div>
          <div className="space-y-2">
            <Label>{t.osce.duration}</Label>
            <div className="flex flex-wrap items-center gap-3">
              <Segmented label={t.osce.duration} value={minutes} onChange={setMinutes} options={[{ value: "5", label: `5 ${t.common.min}` }, { value: "10", label: `10 ${t.common.min}` }, { value: "custom", label: t.osce.custom }]} />
              {minutes === "custom" && (
                <div className="flex items-center gap-2">
                  <Input aria-label={t.osce.custom} type="number" min={1} max={120} value={customMin} onChange={(e) => setCustomMin(Number(e.target.value))} className="w-24 tabular" />
                  <span className="text-sm text-muted">{t.common.minutes}</span>
                </div>
              )}
            </div>
          </div>
          {source === "mic" ? (
            <>
              <div className="space-y-2">
                <Label>{t.osce.reading}</Label>
                <Segmented label={t.osce.reading} value={reading} onChange={setReading} options={[{ value: "0", label: t.osce.readingOff }, { value: "60", label: `1 ${t.common.min}` }, { value: "120", label: `2 ${t.common.min}` }]} />
              </div>
              <div className="space-y-2">
                <Label>{t.osce.mode}</Label>
                <Segmented label={t.osce.mode} value={mode} onChange={setMode} options={[{ value: "field", label: t.osce.modeField }, { value: "overtime", label: t.osce.modeOvertime }]} />
              </div>
              <div className="flex flex-wrap items-center gap-3">
                <Button variant="secondary" onClick={() => recorder.requestMic()} disabled={recorder.mic === "requesting" || recorder.mic === "ready"}>
                  {recorder.mic === "ready" ? <CheckCircle2 aria-hidden /> : <Mic aria-hidden />}
                  {recorder.mic === "ready" ? t.osce.micReady : t.osce.micPermission}
                </Button>
                {recorder.mic === "ready" && <MicMeter level={recorder.level} />}
              </div>
              {recorder.mic === "denied" && <Alert tone="danger"><MicOff aria-hidden />{t.osce.micDenied}</Alert>}
              {recorder.mic === "unsupported" && <Alert tone="warning"><MicOff aria-hidden />{t.osce.micUnsupported}</Alert>}
            </>
          ) : (
            <FilePicker file={file} onPick={setFile} />
          )}
          <Button size="lg" onClick={start} disabled={(source === "upload" && !file) || recorder.mic === "requesting"}>
            {source === "upload" ? <Upload aria-hidden /> : <Mic aria-hidden />}
            {source === "upload" ? t.osce.submitFile : t.osce.start}
          </Button>
        </Card>
      )}

      {stage !== "setup" && (
        <Card glass={false} className="space-y-2">
          <h2 className="text-sm font-bold text-muted">{t.meq.stem}</h2>
          <p className="whitespace-pre-wrap text-[17px] leading-relaxed">{stem}</p>
        </Card>
      )}

      {stage === "reading" && (
        <Button size="lg" onClick={beginExam}><Mic aria-hidden />{t.osce.startExam}</Button>
      )}

      {stage === "exam" && a && !recorderLost && (
        <Card className="space-y-4">
          <RecStatus recording={recorder.state === "recording"} level={recorder.level} />
          {timeUpOvertime && <Alert tone="warning"><AlertTriangle aria-hidden />{t.osce.overtimeWarn}</Alert>}
          <Button size="lg" variant="danger" onClick={() => stopAndSubmit("user")}><Square aria-hidden />{t.osce.stopSubmit}</Button>
        </Card>
      )}

      {stage === "exam" && a && recorderLost && (
        <Card className="space-y-4">
          <Alert tone="warning"><AlertTriangle aria-hidden />{t.osce.recorderLost}</Alert>
          <p className="text-sm text-muted">{t.osce.resumeNote}</p>
          <FilePicker file={file} onPick={setFile} />
          <Button disabled={!file} onClick={() => file && upload(a.id, file.f, file.duration, "user", file.f.name)}><Upload aria-hidden />{t.osce.submitFile}</Button>
        </Card>
      )}

      {(stage === "uploading" || stage === "grading") && (
        <Card className="flex items-center gap-3" role="status">
          <Loader2 className="size-5 animate-spin text-primary" aria-hidden />
          <span className="font-bold">{stage === "uploading" ? t.osce.uploading : t.osce.transcribing}</span>
        </Card>
      )}

      {stage === "error" && a && lastBlob.current && (
        <Button onClick={() => { const b = lastBlob.current!; void upload(a.id, b.blob, b.duration, b.reason, b.name); }}>{t.common.retry}</Button>
      )}
    </div>
  );
}

function MicMeter({ level }: { level: number }) {
  return (
    <div className="flex h-6 items-end gap-0.5" aria-hidden>
      {Array.from({ length: 10 }).map((_, i) => (
        <span key={i} className={cn("w-1.5 rounded-sm", level * 10 > i ? "bg-primary" : "bg-border")} style={{ height: `${30 + i * 7}%` }} />
      ))}
    </div>
  );
}

function RecStatus({ recording, level }: { recording: boolean; level: number }) {
  const { t } = usePrefs();
  return (
    <div className={cn("flex items-center gap-3 rounded-xl px-4 py-3 font-bold", recording ? "bg-danger-soft text-danger" : "bg-solid-2 text-muted")} role="status">
      <span className={cn("size-3 rounded-full", recording ? "animate-pulse bg-danger" : "bg-subtle")} aria-hidden />
      {recording ? t.osce.recording : t.osce.stopped}
      {recording && <MicMeter level={level} />}
    </div>
  );
}

function FilePicker({ file, onPick }: { file: { f: File; duration: number | null } | null; onPick: (f: { f: File; duration: number | null } | null) => void }) {
  const { t } = usePrefs();
  return (
    <div className="space-y-2">
      <Label htmlFor="audio-file">{t.osce.pickFile}</Label>
      <Input
        id="audio-file"
        type="file"
        accept="audio/mpeg,audio/mp3,audio/wav,audio/x-wav,audio/mp4,audio/x-m4a,audio/m4a,audio/webm,.mp3,.wav,.m4a,.webm"
        className="h-auto py-2"
        onChange={async (e) => {
          const f = e.target.files?.[0];
          onPick(f ? { f, duration: await audioFileDuration(f) } : null);
        }}
      />
      {file && (
        <div className="flex flex-wrap items-center gap-2 text-sm">
          <FileAudio className="size-4 text-primary" aria-hidden />
          <span className="font-bold">{file.f.name}</span>
          <Badge tone="info">{t.osce.fileDuration}: <span className="tabular">{file.duration ? fmtClock(file.duration) : t.common.unknown}</span></Badge>
          <span className="text-muted">{t.osce.fileTimingNote}</span>
        </div>
      )}
    </div>
  );
}
