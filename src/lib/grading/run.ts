import { chatJson, transcribe } from "../ai/openai";
import { MEQ_EVAL_SCHEMA, OSCE_EVAL_SCHEMA } from "../ai/json-schemas";
import { MEQ_EVALUATOR_PROMPT, OSCE_EVALUATOR_PROMPT } from "../ai/prompts";
import { simulateMeq, simulateOsce } from "../ai/simulate";
import { aiEnabled, config } from "../config";
import type { Db } from "../db";
import { DEMO_TRANSCRIPTS } from "../demo/content";
import { AppError, toAppError } from "../errors";
import { listMeqParts, syncOwnAttempt } from "../repo/attempts";
import { getVersionDetail } from "../repo/exams";
import type { GradedItem, Segment } from "../schemas";
import { getAudio } from "../storage";
import { checkSequences, computeTotals, validateActivityWindows } from "./evidence";
import { meqAiSchema, osceAiSchema, partAnswerState, validateMeq, validateOsce } from "./validate";

type StoredTranscript = { segments: (Segment & { afterLimit?: boolean })[]; duration: number | null; simulated: boolean };

async function loadTranscript(db: Db, attempt: Awaited<ReturnType<typeof syncOwnAttempt>>): Promise<StoredTranscript> {
  // ใช้ transcript เดิมถ้าเคยถอดเสียงแล้ว (retry หลังขั้นตรวจล้มเหลวไม่ต้องเสียค่าถอดเสียงซ้ำ)
  const prev = await db.query<{ transcript: StoredTranscript | null }>("select transcript from attempt_results where attempt_id = $1", [attempt.id]);
  if (prev[0]?.transcript?.segments?.length) return prev[0].transcript;

  let t: StoredTranscript;
  if (aiEnabled()) {
    if (!attempt.audio_path) throw new AppError("NO_AUDIO", 409);
    const bytes = await getAudio(attempt.audio_path);
    const ext = attempt.audio_path.split(".").pop() ?? "webm";
    const mime = { m4a: "audio/mp4", mp3: "audio/mpeg", wav: "audio/wav", ogg: "audio/ogg" }[ext] ?? "audio/webm";
    const r = await transcribe(bytes, `audio.${ext}`, mime);
    t = { segments: r.segments, duration: r.duration, simulated: false };
  } else {
    const key = (await db.query<{ key: string | null }>("select t.key from exams e left join topics t on t.id = e.topic_id where e.id = $1", [attempt.exam_id]))[0]?.key ?? "";
    t = { segments: DEMO_TRANSCRIPTS[key] ?? DEMO_TRANSCRIPTS["knee-arthrocentesis"], duration: null, simulated: true };
  }
  // โหมดสนามสอบ: คำพูดหลังหมดเวลาไม่นับคะแนน (เสียงเริ่มอัดตอนเริ่มช่วงสอบ offset จึงตรงกับเวลาสอบ)
  if (attempt.mode === "field") {
    t.segments = t.segments.map((s) => (s.start >= attempt.duration_seconds ? { ...s, afterLimit: true } : s));
  }
  await db.query("update attempt_results set transcript = $2::jsonb, updated_at = now() where attempt_id = $1", [attempt.id, JSON.stringify(t)]);
  return t;
}

/** ตรวจ attempt หนึ่งครั้ง: ได้สิทธิ์ตรวจเฉพาะ request แรก (app_claim_grading) request ที่ซ้อนกันได้ผลเดิม */
export async function gradeAttempt(db: Db, userId: string, attemptId: string) {
  const attempt = await syncOwnAttempt(db, userId, attemptId);
  const claimed = (await db.query<{ ok: boolean }>("select app_claim_grading($1, $2) as ok", [attemptId, userId]))[0].ok;
  if (!claimed) return { started: false };

  try {
    const ver = await getVersionDetail(db, attempt.rubric_version_id);
    const rubric = ver.items.map((i) => ({ code: i.code, part_no: i.part_no, text: i.text, allowed_scores: i.allowed_scores, key_points: i.key_points }));
    let items: GradedItem[];
    let extra: { sequence_checks: unknown[]; activity_windows: unknown[]; summary: string; simulated: boolean; model: string };

    if (attempt.format === "OSCE") {
      const t = await loadTranscript(db, attempt);
      const gradable = t.segments.filter((s) => !s.afterLimit);
      const payload = {
        station: { stem: ver.version.stem },
        rubric: rubric.map(({ code, text, allowed_scores, key_points }) => ({ code, text, allowed_scores, key_points })),
        order_rules: ver.rules,
        transcript: gradable.map(({ segmentId, start, end, text, lowConfidence }) => ({ segmentId, start, end, text, lowConfidence: Boolean(lowConfidence) })),
      };
      const simulated = t.simulated || !aiEnabled();
      const ai = simulated
        ? simulateOsce(rubric, gradable)
        : await chatJson({ model: config.evalModel, system: OSCE_EVALUATOR_PROMPT, payload, name: "osce_evaluation", schema: OSCE_EVAL_SCHEMA, zod: osceAiSchema });
      const validated = validateOsce(ai, rubric, gradable);
      items = validated;
      extra = {
        sequence_checks: checkSequences(ver.rules, validated),
        activity_windows: validateActivityWindows(ai.activity_windows, gradable),
        summary: ai.summary,
        simulated,
        model: simulated ? "simulated" : config.evalModel,
      };
    } else {
      const parts = await listMeqParts(db, attempt.id);
      const byNo = new Map(parts.map((p) => [p.part_no, p]));
      const answers = ver.parts.map((p) => {
        const row = byNo.get(p.part_no);
        return { part_no: p.part_no, opened: Boolean(row), answer: row ? (row.final_answer ?? row.draft ?? "") : "" };
      });
      const answered = answers.filter((a) => partAnswerState(a) === "answered");
      const simulated = !aiEnabled();
      let ai = null;
      if (answered.length) {
        const payload = {
          stem: ver.version.stem,
          parts: ver.parts.map((p) => {
            const a = answers.find((x) => x.part_no === p.part_no)!;
            const state = partAnswerState(a);
            return { part_no: p.part_no, revealed: p.reveal_text, question: p.question, answer_state: state, answer: state === "answered" ? a.answer : null };
          }),
          rubric: rubric.filter((r) => answered.some((a) => a.part_no === r.part_no)),
        };
        ai = simulated
          ? simulateMeq(rubric, new Map(answered.map((a) => [a.part_no, a.answer])))
          : await chatJson({ model: config.evalModel, system: MEQ_EVALUATOR_PROMPT, payload, name: "meq_evaluation", schema: MEQ_EVAL_SCHEMA, zod: meqAiSchema });
      }
      items = validateMeq(ai, rubric, answers);
      extra = {
        sequence_checks: [],
        activity_windows: ai?.common_pitfalls?.length ? [{ pitfalls: ai.common_pitfalls }] : [],
        summary: ai?.summary ?? "ไม่มีคำตอบให้ตรวจ",
        simulated,
        model: simulated ? "simulated" : config.evalModel,
      };
    }

    const totals = computeTotals(items, ver.version.pass_score);
    const status = totals.pendingCount > 0 ? "needs_review" : "graded";
    await db.tx(async (q) => {
      await q.query(
        `update attempt_results set status = $2, total_score = $3, max_score = $4, pass_score = $5, passed = $6, is_simulated = $7,
                items = $8::jsonb, sequence_checks = $9::jsonb, activity_windows = $10::jsonb, summary = $11, model = $12, error = null,
                lease_until = null, updated_at = now()
          where attempt_id = $1`,
        [attempt.id, status, totals.total, totals.max, ver.version.pass_score, totals.passed, extra.simulated, JSON.stringify(items), JSON.stringify(extra.sequence_checks), JSON.stringify(extra.activity_windows), extra.summary, extra.model],
      );
      await q.query("update user_attempts set status = $2 where id = $1", [attempt.id, status]);
    });
    return { started: true, status };
  } catch (e) {
    const err = toAppError(e);
    await db.query("update attempt_results set status = 'error', error = $2, lease_until = null, updated_at = now() where attempt_id = $1", [attempt.id, err.code]);
    await db.query("update user_attempts set status = 'error' where id = $1", [attempt.id]);
    throw err;
  }
}
