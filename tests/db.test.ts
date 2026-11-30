import { beforeAll, describe, expect, it } from "vitest";
import { createPgliteDb, type Db } from "@/lib/db";
import { DEMO_KNEE, DEMO_MEQ_ASTHMA } from "@/lib/demo/content";
import { DEMO_USERS, ensureDemoData } from "@/lib/demo/seed";
import { gradeAttempt } from "@/lib/grading/run";
import { attachAudio, getAttemptState, lockPart, openNextPart, saveDraft, startAttempt, submitMeq, syncOwnAttempt } from "@/lib/repo/attempts";
import { createExamFromDraft, createNewVersion, getExamAsDraft } from "@/lib/repo/exams";
import { confirmOccurrence, listFrequency } from "@/lib/repo/frequency";
import { analyzeChunk, planChunks, registerFile, upsertPages, createJob, listDrafts } from "@/lib/repo/imports";
import { acceptInvitation, createInvitation, hashToken } from "@/lib/repo/invitations";
import type { ExamDraft } from "@/lib/schemas";

let db: Db;
let pg: Awaited<ReturnType<typeof createPgliteDb>>["pg"];
let groupId: string;
const [OWNER, A, B, , , F5, F6] = DEMO_USERS.map((u) => u.id);

const examId = async (key: string) =>
  (await db.query<{ id: string }>("select e.id from exams e join topics t on t.id = e.topic_id where t.key = $1 and e.status = 'approved'", [key]))[0].id;

/** รัน query ในบทบาท authenticated ของผู้ใช้คนหนึ่ง เพื่อทดสอบ RLS เหมือน PostgREST */
async function asUser<T>(uid: string, sql: string, params: unknown[] = []) {
  return pg.transaction(async (tx) => {
    await tx.query("select set_config('request.jwt.claim.sub', $1, true)", [uid]);
    await tx.query("set local role authenticated");
    return (await tx.query<T>(sql, params)).rows;
  });
}

beforeAll(async () => {
  const r = await createPgliteDb();
  db = r.db;
  pg = r.pg;
  await ensureDemoData(db);
  groupId = (await db.query<{ id: string }>("select id from groups"))[0].id;
});

describe("สมาชิกและคำเชิญ", () => {
  it("เพื่อนคนที่ 5 เข้าได้ แต่คนที่ 6 เข้าไม่ได้ แม้มีคำเชิญที่สร้างตรงในฐานข้อมูล", async () => {
    const t5 = await createInvitation(db, groupId, OWNER, null);
    // เต็มโควตา (4 สมาชิก + 1 คำเชิญค้าง) → สร้างคำเชิญเพิ่มไม่ได้
    await expect(createInvitation(db, groupId, OWNER, null)).rejects.toThrow(/GROUP_FULL/);
    expect((await acceptInvitation(db, t5, F5)).status).toBe("joined");
    // รับซ้ำ = idempotent ไม่เพิ่มสมาชิกซ้ำ
    expect((await acceptInvitation(db, t5, F5)).status).toBe("already_member");

    // ข้ามด่านแอป: ใส่คำเชิญตรงๆ แล้วให้คนที่ 6 รับ → trigger ในฐานข้อมูลต้องปฏิเสธ
    await db.query("insert into invitations (group_id, token_hash, created_by) values ($1, $2, $3)", [groupId, hashToken("bypass"), OWNER]);
    await expect(acceptInvitation(db, "bypass", F6)).rejects.toThrow(/GROUP_FULL/);
    const n = await db.query<{ n: number }>("select count(*)::int as n from group_members where group_id = $1 and role = 'member'", [groupId]);
    expect(n[0].n).toBe(5);
    // คำเชิญที่ล้มเหลวยังเป็น pending (transaction rollback)
    expect((await db.query<{ status: string }>("select status from invitations where token_hash = $1", [hashToken("bypass")]))[0].status).toBe("pending");
  });

  it("รับคำเชิญพร้อมกันหลายคนไม่เกินโควตา", async () => {
    await db.query("delete from group_members where user_id = $1", [F5]);
    await db.query("insert into invitations (group_id, token_hash, created_by) values ($1, $2, $3), ($1, $4, $3)", [groupId, hashToken("race1"), OWNER, hashToken("race2")]);
    const res = await Promise.allSettled([acceptInvitation(db, "race1", F5), acceptInvitation(db, "race2", F6)]);
    expect(res.filter((r) => r.status === "fulfilled").length).toBe(1);
    const n = await db.query<{ n: number }>("select count(*)::int as n from group_members where group_id = $1 and role = 'member'", [groupId]);
    expect(n[0].n).toBe(5);
  });
});

describe("MEQ: เปิดทีละพาร์ท ล็อก และหมดเวลา", () => {
  it("ล็อกพาร์ทฝั่งฐานข้อมูล เปิดพาร์ทถัดไป และกันแก้พาร์ทเดิม", async () => {
    const ex = await examId("asthma");
    const a = await startAttempt(db, A, { examId: ex, mode: "field", durationSeconds: 1200, readingSeconds: 0, clientRequestId: "meq-1" });
    expect(a.status).toBe("in_progress");
    // กดเริ่มซ้ำ (retry / อีกแท็บ) ได้ attempt เดิม
    expect((await startAttempt(db, A, { examId: ex, mode: "field", durationSeconds: 1200, readingSeconds: 0, clientRequestId: "meq-1b" })).id).toBe(a.id);

    let st = await getAttemptState(db, A, a.id);
    expect(st.parts.map((p) => p.part_no)).toEqual([1]); // พาร์ทอนาคตไม่ถูกส่งออกไป
    expect(await saveDraft(db, A, a.id, 1, "asthma, GERD", 1)).toBe("saved");
    expect(await saveDraft(db, A, a.id, 1, "เก่ากว่า", 1)).toBe("stale");
    await lockPart(db, A, a.id, 1, "asthma, GERD, post-nasal drip; ถาม wheeze ภูมิแพ้ ครอบครัว", "user");
    await lockPart(db, A, a.id, 1, "ส่งซ้ำ", "user"); // double click ไม่มีผล
    st = await getAttemptState(db, A, a.id);
    expect(st.parts.map((p) => [p.part_no, Boolean(p.locked_at)])).toEqual([[1, true], [2, false]]);
    expect(st.parts[0].final_answer).toContain("post-nasal drip");
    expect(await saveDraft(db, A, a.id, 1, "แก้หลังล็อก", 99)).toBe("locked");
    // ผู้ใช้อื่นเรียก API ของ attempt นี้ไม่ได้
    await expect(getAttemptState(db, B, a.id)).rejects.toThrow(/NOT_FOUND/);
    await expect(saveDraft(db, B, a.id, 2, "x", 1)).rejects.toThrow(/NOT_FOUND/);

    // หมดเวลาระหว่างพิมพ์พาร์ท 2: ร่างล่าสุดที่เซิร์ฟเวอร์ได้รับถูกใช้ และไม่สร้าง attempt ใหม่
    await saveDraft(db, A, a.id, 2, "spirometry with bronchodilator", 5);
    await db.query("update user_attempts set deadline_at = now() - interval '1 minute' where id = $1", [a.id]);
    const done = await syncOwnAttempt(db, A, a.id);
    expect(done.status).toBe("submitted");
    expect(done.submit_reason).toBe("server_timeout");
    const again = await submitMeq(db, A, a.id, 2, "ส่งหลังหมดเวลา", "user");
    expect(again.submitted_at).toEqual(done.submitted_at);
    st = await getAttemptState(db, A, a.id);
    expect(st.parts[1].final_answer).toBe("spirometry with bronchodilator");
    const count = await db.query<{ n: number }>("select count(*)::int as n from user_attempts where user_id = $1 and exam_id = $2", [A, ex]);
    expect(count[0].n).toBe(1);

    // ตรวจ (โหมดจำลอง): พาร์ท 3–4 ยังไม่เปิด
    await gradeAttempt(db, A, a.id);
    const res = (await db.query<{ items: { code: string; status: string }[]; is_simulated: boolean }>("select items, is_simulated from attempt_results where attempt_id = $1", [a.id]))[0];
    expect(res.is_simulated).toBe(true);
    expect(res.items.find((i) => i.code === "A3.1")?.status).toBe("not_opened");
    expect(["met", "partial"]).toContain(res.items.find((i) => i.code === "A1.1")?.status);
  });

  it("MEQ เดินหน้า/ย้อนกลับได้: เปิดพาร์ทถัดไปไม่ล็อก แก้พาร์ทเดิมได้ แต่พาร์ทที่ยังไม่เปิดยังไม่ออกมา", async () => {
    const ex = await examId("asthma");
    const a = await startAttempt(db, B, { examId: ex, mode: "field", durationSeconds: 1200, readingSeconds: 0, clientRequestId: "nav-1" });
    expect(await saveDraft(db, B, a.id, 1, "asthma", Date.now())).toBe("saved");
    expect(await saveDraft(db, B, a.id, 2, "ยังไม่เปิด", Date.now())).toBe("locked");
    await openNextPart(db, B, a.id);
    let st = await getAttemptState(db, B, a.id);
    expect(st.parts.map((p) => [p.part_no, Boolean(p.locked_at)])).toEqual([[1, false], [2, false]]);
    expect(st.attempt.current_part).toBe(2);
    // ย้อนกลับไปแก้พาร์ท 1 ได้ และพิมพ์พาร์ท 2 ได้
    expect(await saveDraft(db, B, a.id, 1, "asthma, GERD", Date.now() + 1)).toBe("saved");
    expect(await saveDraft(db, B, a.id, 2, "spirometry", Date.now() + 2)).toBe("saved");
    // เพื่อนคนอื่นเปิดพาร์ทของ attempt นี้ไม่ได้
    await expect(openNextPart(db, A, a.id)).rejects.toThrow(/NOT_FOUND/);
    const done = await submitMeq(db, B, a.id, 1, "asthma, GERD, post-nasal drip", "user");
    expect(done.status).toBe("submitted");
    st = await getAttemptState(db, B, a.id);
    expect(st.parts.map((p) => p.final_answer)).toEqual(["asthma, GERD, post-nasal drip", "spirometry"]);
    expect(st.parts.length).toBe(2); // พาร์ท 3–4 ไม่เคยเปิด
    // ส่งแล้วแก้ไม่ได้
    expect(await saveDraft(db, B, a.id, 1, "แก้หลังส่ง", Date.now() + 3)).toBe("closed");
  });

  it("ส่งเองพร้อมข้อความสุดท้ายที่กำลังพิมพ์ ครั้งเดียว", async () => {
    const ex = await examId("postpartum-hemorrhage");
    const a = await startAttempt(db, B, { examId: ex, mode: "field", durationSeconds: 900, readingSeconds: 0, clientRequestId: "pph-1" });
    // seq จริงจากเบราว์เซอร์คือ Date.now() (เกินช่วง int32) — ต้องอ่านสถานะได้
    await saveDraft(db, B, a.id, 1, "เรียกคนช่วย", Date.now());
    expect((await getAttemptState(db, B, a.id)).parts[0].draft_seq).toBeGreaterThan(2 ** 31);
    const [s1, s2] = await Promise.all([
      submitMeq(db, B, a.id, 1, "เรียกคนช่วย เปิด IV ให้ oxytocin คลึงมดลูก", "timeout"),
      submitMeq(db, B, a.id, 1, "เรียกคนช่วย เปิด IV ให้ oxytocin คลึงมดลูก", "timeout"),
    ]);
    expect(s1.id).toBe(s2.id);
    expect(s1.submitted_at).toEqual(s2.submitted_at);
    const st = await getAttemptState(db, B, a.id);
    expect(st.parts[0].final_answer).toContain("oxytocin");
  });
});

describe("OSCE: เสียง เวลา การตรวจ และ RLS", () => {
  it("แนบเสียงครั้งเดียว ตรวจ 5/2/0 ตามหลักฐาน และตรวจลำดับ", async () => {
    const ex = await examId("knee-arthrocentesis");
    const a = await startAttempt(db, A, { examId: ex, mode: "field", durationSeconds: 300, readingSeconds: 60, clientRequestId: "knee-1" });
    expect(a.status).toBe("reading");
    await db.query("update user_attempts set created_at = now() - interval '2 minutes' where id = $1", [a.id]);
    const synced = await syncOwnAttempt(db, A, a.id);
    expect(synced.status).toBe("in_progress"); // ช่วงอ่านจบแล้ว เซิร์ฟเวอร์เริ่มช่วงสอบให้เอง

    const s1 = await attachAudio(db, A, a.id, `${A}/${a.id}.webm`, 290, "timeout");
    const s2 = await attachAudio(db, A, a.id, `${A}/${a.id}-dup.webm`, 999, "user");
    expect(s2.audio_path).toBe(s1.audio_path);
    expect(s1.time_spent_seconds).toBeLessThanOrEqual(300);

    await gradeAttempt(db, A, a.id);
    expect((await gradeAttempt(db, A, a.id)).started).toBe(false); // ตรวจซ้ำไม่เกิดผลซ้ำ
    const r = (await db.query<{ items: { code: string; status: string; score: number | null }[]; sequence_checks: { before_code: string; after_code: string; result: string }[]; status: string }>(
      "select items, sequence_checks, status from attempt_results where attempt_id = $1",
      [a.id],
    ))[0];
    const by = Object.fromEntries(r.items.map((i) => [i.code, [i.status, i.score]]));
    expect(by.K1).toEqual(["met", 5]);
    expect(by.K12).toEqual(["partial", 2]);
    expect(by.K9).toEqual(["not_mentioned", 0]);
    expect(by.K5).toEqual(["unclear", null]); // segment ฟังไม่ชัด
    expect(r.status).toBe("needs_review");
    const seq = Object.fromEntries(r.sequence_checks.map((s) => [`${s.before_code}>${s.after_code}`, s.result]));
    expect(seq["K3>K10"]).toBe("ok");
    expect(seq["K7>K8"]).toBe("violated");
  });

  it("RLS: สมาชิกอ่าน attempt/ผล/Rubric/เสียงของคนอื่นไม่ได้", async () => {
    await db.query("insert into storage.objects (bucket_id, name, owner) values ('attempt-audio', $1, $2)", [`${A}/x.webm`, A]);
    expect((await asUser(A, "select id from user_attempts")).length).toBeGreaterThan(0);
    expect((await asUser(B, "select id from user_attempts where user_id = $1", [A])).length).toBe(0);
    expect((await asUser(B, "select r.id from attempt_results r join user_attempts a on a.id = r.attempt_id where a.user_id = $1", [A])).length).toBe(0);
    expect((await asUser(B, "select id from rubric_items")).length).toBe(0);
    expect((await asUser(B, "select id from meq_parts")).length).toBe(0);
    expect((await asUser(OWNER, "select id from rubric_items")).length).toBeGreaterThan(0);
    expect((await asUser(OWNER, "select id from user_attempts where user_id = $1", [A])).length).toBe(0);
    expect((await asUser(B, "select name from storage.objects where name like $1", [`${A}/%`])).length).toBe(0);
    expect((await asUser(A, "select name from storage.objects where name like $1", [`${A}/%`])).length).toBe(1);
    expect((await asUser(B, "select id from exams where status = 'approved'")).length).toBe(3);
    await expect(asUser(B, "select app_save_draft(gen_random_uuid(), $1, 1, 'x', 1)", [B])).rejects.toThrow(/permission denied/);
  });
});

describe("Rubric versioning", () => {
  it("ประวัติยังอ้าง Rubric เวอร์ชันเดิมหลังแก้เกณฑ์", async () => {
    const ex = await examId("knee-arthrocentesis");
    const before = (await db.query<{ id: string; rubric_version_id: string }>("select id, rubric_version_id from user_attempts where exam_id = $1 limit 1", [ex]))[0];
    const { draft } = await getExamAsDraft(db, groupId, ex);
    const edited: ExamDraft = { ...draft, items: draft.items.map((i) => (i.code === "K9" ? { ...i, text: "ฉีด 1% lidocaine (แก้ไข)" } : i)) };
    const v2 = await createNewVersion(db, groupId, OWNER, ex, edited, true);
    expect(v2.versionNo).toBe(2);
    const after = (await db.query<{ rubric_version_id: string }>("select rubric_version_id from user_attempts where id = $1", [before.id]))[0];
    expect(after.rubric_version_id).toBe(before.rubric_version_id);
    const oldText = (await db.query<{ text: string }>("select text from rubric_items where version_id = $1 and code = 'K9'", [before.rubric_version_id]))[0].text;
    expect(oldText).not.toContain("แก้ไข");
    await expect(db.query("update rubric_items set text = 'x' where version_id = $1", [before.rubric_version_id])).rejects.toThrow(/RUBRIC_VERSION_LOCKED/);
  });
});

describe("ความถี่ออกสอบ", () => {
  const recall = (file: string, year: number | null, round: number | null, type: ExamDraft["sources"][number]["source_type"] = "nl3_recall"): ExamDraft => ({
    ...DEMO_MEQ_ASTHMA,
    title: `Asthma จาก ${file}`,
    sources: [{ file_name: file, source_type: type, year_be: year, round_no: round, page_from: 1, page_to: 1, quote: "ข้อสอบ MEQ ศรว รอบที่ 1 วันที่ 15 มกราคม 2566", evidence_note: null }],
  });

  it("หลายไฟล์หัวข้อเดียวกันรอบเดียวกันนับหนึ่ง และ Camp/Mock ไม่เปลี่ยนยอด", async () => {
    const e1 = await createExamFromDraft(db, groupId, OWNER, recall("03_2566_MEQ.pdf", 2566, 1), { approve: true });
    const e2 = await createExamFromDraft(db, groupId, OWNER, recall("TK_Collection.pdf", 2566, 1), { approve: true });
    const src = async (examId: string) => (await db.query<{ id: string }>("select id from exam_sources where exam_id = $1", [examId]))[0].id;
    await confirmOccurrence(db, OWNER, { sourceId: await src(e1.examId), year: 2566, round: 1, sourceType: "nl3_recall", note: null });
    await confirmOccurrence(db, OWNER, { sourceId: await src(e2.examId), year: 2566, round: 1, sourceType: "nl3_recall", note: null });
    await confirmOccurrence(db, OWNER, { sourceId: await src(e2.examId), year: 2566, round: 1, sourceType: "nl3_recall", note: null }); // ซ้ำ
    let f = (await listFrequency(db, groupId)).find((x) => x.key === "asthma")!;
    expect(f.sitting_count).toBe(1);
    expect(f.evidence.length).toBe(2); // หลักฐานสองไฟล์ผูกกับรายการเดียว

    const camp = await createExamFromDraft(db, groupId, OWNER, recall("Camp_มช_2568.pdf", null, null, "camp"), { approve: true });
    await expect(confirmOccurrence(db, OWNER, { sourceId: await src(camp.examId), year: 2566, round: 2, sourceType: "camp" as never, note: null })).rejects.toThrow(/SOURCE_NOT_REAL_EXAM/);
    // ใส่หลักฐาน camp ตรงๆ ในฐานข้อมูลก็ถูก trigger ปฏิเสธ
    const occ = (await db.query<{ id: string }>("select id from topic_occurrences limit 1"))[0].id;
    await expect(db.query("insert into occurrence_evidence (occurrence_id, source_id) values ($1, $2)", [occ, await src(camp.examId)])).rejects.toThrow(/SOURCE_NOT_REAL_EXAM/);
    f = (await listFrequency(db, groupId)).find((x) => x.key === "asthma")!;
    expect(f.sitting_count).toBe(1);

    // ชุดสาธิตนับไม่ได้
    const demoSrc = (await db.query<{ id: string }>("select s.id from exam_sources s join exams e on e.id = s.exam_id where e.is_demo limit 1"))[0].id;
    await expect(confirmOccurrence(db, OWNER, { sourceId: demoSrc, year: 2567, round: 1, sourceType: "nl3_real", note: null })).rejects.toThrow(/DEMO_NOT_COUNTABLE/);

    const e3 = await createExamFromDraft(db, groupId, OWNER, recall("2567.pdf", 2567, 1), { approve: true });
    await confirmOccurrence(db, OWNER, { sourceId: await src(e3.examId), year: 2567, round: 1, sourceType: "nl3_recall", note: null });
    f = (await listFrequency(db, groupId)).find((x) => x.key === "asthma")!;
    expect(f.sitting_count).toBe(2);
  });
});

describe("การนำเข้า: ลองใหม่ไม่สร้างรายการซ้ำ", () => {
  it("ไฟล์ หน้า และร่างไม่ซ้ำเมื่อทำซ้ำ", async () => {
    const job = await createJob(db, groupId, OWNER, "test");
    const meta = { file_name: "Knee_Arthrocentesis.pdf", sha256: "abc123", page_count: 2, source_url: null, drive_file_id: null, declared_source_type: "unknown" };
    const f1 = await registerFile(db, groupId, job, meta);
    const f2 = await registerFile(db, groupId, job, meta);
    expect(f2.fileId).toBe(f1.fileId);
    expect(f2.duplicate).toBe(true);
    const pages = [
      { page_no: 1, text: "แบบประเมนทกษะ Knee arthrocentesis 1. แนะนำตว (5) (2) (0)\n2. ขอความยนยอม", method: "text_layer", quality: "garbled", quality_score: 0.3 },
      { page_no: 2, text: "3. ล้างมือ\n4. ทำความสะอาดผิวหนัง", method: "ocr", quality: "ok", quality_score: 0.9 },
    ];
    await upsertPages(db, groupId, f1.fileId, pages);
    await upsertPages(db, groupId, f1.fileId, pages);
    expect((await registerFile(db, groupId, job, meta)).donePages.length).toBe(2);
    const chunks = await planChunks(db, groupId, f1.fileId);
    expect((await planChunks(db, groupId, f1.fileId)).length).toBe(chunks.length);
    await analyzeChunk(db, groupId, chunks[0].id);
    await analyzeChunk(db, groupId, chunks[0].id);
    const drafts = (await listDrafts(db, groupId)).filter((d) => d.chunk_id === chunks[0].id);
    expect(drafts.length).toBe(1);
    expect(drafts[0].is_simulated).toBe(true);
    expect(drafts[0].payload.draft.items[0].allowed_scores).toEqual([5, 2, 0]);
  });
});

describe("demo knee สามารถสร้างซ้ำในกลุ่มอื่นได้", () => {
  it("createExamFromDraft ตรวจ schema", async () => {
    await expect(createExamFromDraft(db, groupId, OWNER, { ...DEMO_KNEE, items: [] , order_rules: [{ before_code: "X", after_code: "Y", rule_text: "x" }] }, { approve: false })).rejects.toThrow();
  });
});
