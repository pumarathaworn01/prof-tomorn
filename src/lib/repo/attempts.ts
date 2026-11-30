import type { Db } from "../db";
import { AppError } from "../errors";

export type AttemptRow = {
  id: string;
  user_id: string;
  group_id: string;
  exam_id: string;
  rubric_version_id: string;
  exam_version: number;
  format: "OSCE" | "MEQ";
  mode: "field" | "overtime" | "upload";
  status: "reading" | "in_progress" | "submitted" | "grading" | "graded" | "needs_review" | "error" | "abandoned";
  reading_seconds: number;
  duration_seconds: number;
  created_at: string;
  started_at: string | null;
  deadline_at: string | null;
  submitted_at: string | null;
  time_spent_seconds: number | null;
  is_overtime: boolean;
  submit_reason: string | null;
  current_part: number | null;
  audio_path: string | null;
  audio_duration_seconds: number | null;
  timing_source: string | null;
};

const COLS = `id, user_id, group_id, exam_id, rubric_version_id, exam_version, format, mode, status, reading_seconds, duration_seconds,
  created_at, started_at, deadline_at, submitted_at, time_spent_seconds, is_overtime, submit_reason, current_part, audio_path,
  audio_duration_seconds::float8 as audio_duration_seconds, timing_source`;

function one(rows: AttemptRow[]): AttemptRow {
  const a = rows[0];
  if (!a || !a.id) throw new AppError("NOT_FOUND", 404);
  return a;
}

/** ทุกการอ่าน attempt ผ่านฟังก์ชันนี้: ซิงก์สถานะตามเวลาเซิร์ฟเวอร์ก่อน แล้วตรวจว่าเป็นของผู้ใช้คนนี้ */
export async function syncOwnAttempt(db: Db, userId: string, attemptId: string) {
  const a = one(await db.query<AttemptRow>(`select ${COLS} from app_sync_attempt($1)`, [attemptId]));
  // ไม่บอกว่ามี attempt นี้อยู่ ถ้าไม่ใช่ของผู้ใช้ (กันเดา id ผ่าน URL/API)
  if (a.user_id !== userId) throw new AppError("NOT_FOUND", 404);
  return a;
}

export async function startAttempt(
  db: Db,
  userId: string,
  p: { examId: string; mode: AttemptRow["mode"]; durationSeconds: number; readingSeconds: number; clientRequestId: string },
) {
  return one(
    await db.query<AttemptRow>(`select ${COLS} from app_start_attempt($1, $2, $3, $4, $5, $6)`, [
      userId, p.examId, p.mode, p.durationSeconds, p.readingSeconds, p.clientRequestId,
    ]),
  );
}

export async function beginExam(db: Db, userId: string, attemptId: string) {
  return one(await db.query<AttemptRow>(`select ${COLS} from app_begin_exam($1, $2)`, [attemptId, userId]));
}

export async function saveDraft(db: Db, userId: string, attemptId: string, part: number, text: string, seq: number) {
  const r = await db.query<{ r: string }>("select app_save_draft($1, $2, $3, $4, $5) as r", [attemptId, userId, part, text, seq]);
  return r[0].r as "saved" | "stale" | "locked" | "expired" | "closed";
}

/** เปิดพาร์ทถัดไปของ MEQ โดยไม่ล็อกพาร์ทก่อนหน้า (ย้อนกลับไปแก้ได้จนกว่าจะส่งทั้งข้อ) */
export async function openNextPart(db: Db, userId: string, attemptId: string) {
  await db.query("select app_open_next_part($1, $2)", [attemptId, userId]);
}

export async function lockPart(db: Db, userId: string, attemptId: string, part: number, answer: string | null, reason: "user" | "timeout") {
  return one(await db.query<AttemptRow>(`select ${COLS} from app_lock_part($1, $2, $3, $4, $5)`, [attemptId, userId, part, answer, reason]));
}

export async function submitMeq(db: Db, userId: string, attemptId: string, part: number | null, answer: string | null, reason: "user" | "timeout") {
  return one(await db.query<AttemptRow>(`select ${COLS} from app_submit_meq($1, $2, $3, $4, $5)`, [attemptId, userId, part, answer, reason]));
}

export async function attachAudio(db: Db, userId: string, attemptId: string, path: string, durationSeconds: number | null, reason: "user" | "timeout") {
  return one(await db.query<AttemptRow>(`select ${COLS} from app_attach_audio($1, $2, $3, $4, $5)`, [attemptId, userId, path, durationSeconds, reason]));
}

export type PartView = {
  part_no: number;
  reveal_text: string | null;
  reveal_text_en: string | null;
  question: string;
  question_en: string | null;
  opened_at: string;
  locked_at: string | null;
  draft: string;
  draft_seq: number;
  final_answer: string | null;
  time_spent_seconds: number | null;
  lock_reason: string | null;
};

/**
 * สถานะสำหรับหน้าฝึก: ส่งเฉพาะพาร์ทที่เปิดแล้วเท่านั้น พาร์ทอนาคตไม่ออกจากเซิร์ฟเวอร์
 * server_now มาจากนาฬิกาฐานข้อมูลเดียวกับที่ใช้คำนวณ deadline
 */
export async function getAttemptState(db: Db, userId: string, attemptId: string) {
  const a = await syncOwnAttempt(db, userId, attemptId);
  const meta = await db.query<{ server_now: string; title: string; title_en: string | null; ward: string; station_kind: string | null; is_demo: boolean; stem: string; stem_en: string | null; total_parts: number }>(
    `select now() as server_now, e.title, e.title_en, e.ward, e.station_kind, e.is_demo, v.stem,
            case when v.stem_en_approved then v.stem_en end as stem_en,
            (select count(*)::int from meq_parts p where p.version_id = v.id) as total_parts
       from exams e join rubric_versions v on v.id = $2 where e.id = $1`,
    [a.exam_id, a.rubric_version_id],
  );
  let parts: PartView[] = [];
  if (a.format === "MEQ" && a.status !== "reading") {
    parts = await db.query<PartView>(
      `select ap.part_no, mp.reveal_text, case when mp.en_approved then mp.reveal_text_en end as reveal_text_en, mp.question,
              case when mp.en_approved then mp.question_en end as question_en, ap.opened_at, ap.locked_at, ap.draft, ap.draft_seq::float8 as draft_seq,
              ap.final_answer, ap.time_spent_seconds, ap.lock_reason
         from attempt_parts ap join meq_parts mp on mp.version_id = $2 and mp.part_no = ap.part_no
        where ap.attempt_id = $1 order by ap.part_no`,
      [a.id, a.rubric_version_id],
    );
  }
  const m = meta[0];
  return {
    attempt: a,
    serverNow: m.server_now,
    exam: { title: m.title, title_en: m.title_en, ward: m.ward, station_kind: m.station_kind, is_demo: m.is_demo, stem: m.stem, stem_en: m.stem_en, total_parts: m.total_parts },
    parts,
  };
}

/** attempt ที่ยังเปิดอยู่ของผู้ใช้สำหรับข้อสอบนี้ (กลับมาทำต่อด้วย deadline เดิม) */
export async function findActiveAttempt(db: Db, userId: string, examId: string) {
  const r = await db.query<{ id: string }>("select id from user_attempts where user_id = $1 and exam_id = $2 and status in ('reading', 'in_progress')", [userId, examId]);
  if (!r[0]) return null;
  const st = await getAttemptState(db, userId, r[0].id);
  return ["reading", "in_progress"].includes(st.attempt.status) ? st : { finishedId: st.attempt.id };
}

export async function listHistory(db: Db, userId: string) {
  return db.query<{ id: string; exam_id: string; format: string; status: string; mode: string; created_at: string; time_spent_seconds: number | null; duration_seconds: number; is_overtime: boolean; title: string; title_en: string | null; ward: string; exam_version: number; total_score: number | null; max_score: number | null; passed: boolean | null; result_status: string | null; is_simulated: boolean | null; is_demo: boolean }>(
    `select a.id, a.exam_id, a.format, a.status, a.mode, a.created_at, a.time_spent_seconds, a.duration_seconds, a.is_overtime, a.exam_version,
            e.title, e.title_en, e.ward, e.is_demo,
            r.total_score::float8 as total_score, r.max_score::float8 as max_score, r.passed, r.status as result_status, r.is_simulated
       from user_attempts a join exams e on e.id = a.exam_id left join attempt_results r on r.attempt_id = a.id
      where a.user_id = $1 and a.status <> 'abandoned' order by a.created_at desc limit 200`,
    [userId],
  );
}

/**
 * ข้อมูลหน้าผล: ใช้ Rubric ของเวอร์ชันที่ attempt อ้างถึงเสมอ (ไม่ใช่เวอร์ชันปัจจุบันของข้อสอบ)
 * เรียกได้เฉพาะเจ้าของ attempt — คนอื่นได้ NOT_FOUND
 */
export async function getResultBundle(db: Db, userId: string, attemptId: string) {
  const attempt = await syncOwnAttempt(db, userId, attemptId);
  const { getVersionDetail } = await import("./exams");
  const exam = (await db.query<{ title: string; title_en: string | null; ward: string; station_kind: string | null; is_demo: boolean }>(
    "select title, title_en, ward, station_kind, is_demo from exams where id = $1",
    [attempt.exam_id],
  ))[0];
  const result = (await db.query<{ status: string; total_score: number | null; max_score: number | null; pass_score: number | null; passed: boolean | null; is_simulated: boolean; transcript: unknown; items: unknown[]; sequence_checks: unknown[]; activity_windows: unknown[]; summary: string | null; model: string | null; error: string | null }>(
    `select status, total_score::float8 as total_score, max_score::float8 as max_score, pass_score::float8 as pass_score, passed, is_simulated,
            transcript, items, sequence_checks, activity_windows, summary, model, error from attempt_results where attempt_id = $1`,
    [attemptId],
  ))[0] ?? null;
  const version = await getVersionDetail(db, attempt.rubric_version_id);
  const parts = attempt.format === "MEQ" ? await listMeqParts(db, attemptId) : [];
  return { attempt, exam, result, version, parts };
}

export async function listMeqParts(db: Db, attemptId: string) {
  return db.query<{ part_no: number; opened_at: string; locked_at: string | null; final_answer: string | null; draft: string; time_spent_seconds: number | null; lock_reason: string | null }>(
    "select part_no, opened_at, locked_at, final_answer, draft, time_spent_seconds, lock_reason from attempt_parts where attempt_id = $1 order by part_no",
    [attemptId],
  );
}
