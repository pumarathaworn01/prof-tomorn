/**
 * ย้ายคลังโจทย์และงานนำเข้าจากโหมดสาธิต (PGlite ในเครื่อง) ขึ้น Supabase
 *   npx tsx --env-file=.env.supabase scripts/copy-to-supabase.mts
 *
 * ก่อนรัน:
 *  1. ปิดเซิร์ฟเวอร์โหมดสาธิตก่อน (PGlite เปิดได้ทีละโปรเซส)
 *  2. รัน migrations บน Supabase แล้ว และเจ้าของ (OWNER_EMAIL) ล็อกอินเว็บจริงแล้ว 1 ครั้ง เพื่อให้มีกลุ่มปลายทาง
 *
 * คัดลอก: หัวข้อ, โจทย์, Rubric ทุกเวอร์ชัน, รอบสอบ/ความถี่, ไฟล์นำเข้า/ข้อความ/ร่าง AI
 * ไม่คัดลอก: ผู้ใช้สาธิต, ผลฝึก, คำเชิญ, ชุดโจทย์สาธิต (is_demo)
 * id เดิมถูกเก็บไว้ทั้งหมด; group_id และผู้ใช้ทุกคอลัมน์ถูกแทนด้วยกลุ่ม/เจ้าของจริง
 * รันซ้ำได้: แถวที่มีอยู่แล้วจะข้าม (on conflict do nothing)
 */
import path from "node:path";
import postgres from "postgres";
import { PGlite } from "@electric-sql/pglite";

const url = process.env.DATABASE_URL;
const ownerEmail = (process.env.OWNER_EMAIL ?? "").trim().toLowerCase();
if (!url || !ownerEmail) {
  console.error("ต้องมี DATABASE_URL และ OWNER_EMAIL ในไฟล์ env");
  process.exit(1);
}
const dst = postgres(url, { prepare: false, max: 1 });
const src = new PGlite(path.resolve(process.env.DEMO_DB_DIR ?? ".data/pglite"));

const target = (
  await dst<{ gid: string; uid: string }[]>`
    select g.id as gid, g.owner_id as uid from groups g join auth.users u on u.id = g.owner_id where lower(u.email) = ${ownerEmail}`
)[0];
if (!target) {
  console.error("ยังไม่มีกลุ่มของ OWNER_EMAIL บน Supabase — ล็อกอินเว็บจริงด้วยอีเมลเจ้าของ 1 ครั้งก่อน");
  process.exit(2);
}
const srcGroup = (await src.query<{ id: string }>("select id from groups order by created_at limit 1")).rows[0];
if (!srcGroup) throw new Error("ไม่พบกลุ่มในฐานข้อมูลสาธิต");

const USER_COLS = new Set(["owner_id", "created_by", "approved_by", "confirmed_by", "linked_by", "reviewed_by", "accepted_by"]);
type Row = Record<string, unknown>;

const rows = async (sql: string) => (await src.query<Row>(sql, [srcGroup.id])).rows;
const remap = (r: Row): Row => {
  const o: Row = {};
  for (const [k, v] of Object.entries(r)) o[k] = k === "group_id" ? target.gid : USER_COLS.has(k) && v != null ? target.uid : v;
  return o;
};

/** แทรกแบบกลุ่มละ ~1.5 MB ผ่าน json_populate_recordset ให้ชนิดข้อมูลตรงกับตารางปลายทางเอง */
async function insert(tx: postgres.TransactionSql, table: string, data: Row[]) {
  if (!data.length) return console.log(`${table.padEnd(20)} 0`);
  const cols = Object.keys(data[0]).map((c) => `"${c}"`).join(", ");
  let batch: Row[] = [];
  let size = 0;
  let n = 0;
  const flush = async () => {
    if (!batch.length) return;
    const r = await tx.unsafe(
      `insert into ${table} (${cols}) select ${cols} from json_populate_recordset(null::${table}, ($1::text)::json) on conflict do nothing`,
      [JSON.stringify(batch)] as never[],
    );
    n += r.count;
    batch = [];
    size = 0;
  };
  for (const r of data) {
    const j = JSON.stringify(r).length;
    if (size + j > 1_500_000) await flush();
    batch.push(remap(r));
    size += j;
  }
  await flush();
  console.log(`${table.padEnd(20)} ${n}/${data.length}`);
}

// ชุดสาธิตไม่ย้าย (กดเพิ่มใหม่ได้จากหน้าแอดมินบนเว็บจริง)
const G = "group_id = $1";
const NON_DEMO = `exam_id in (select id from exams where ${G} and not is_demo)`;
const data = {
  topics: await rows(`select * from topics where ${G} and (
      id in (select topic_id from exams where ${G} and not is_demo) or id not in (select topic_id from exams where ${G} and topic_id is not null))`),
  exams: await rows(`select * from exams where ${G} and not is_demo`),
  rubric_versions: await rows(`select * from rubric_versions where ${NON_DEMO}`),
  rubric_items: await rows(`select * from rubric_items where version_id in (select id from rubric_versions where ${NON_DEMO})`),
  procedure_steps: await rows(`select * from procedure_steps where version_id in (select id from rubric_versions where ${NON_DEMO})`),
  meq_parts: await rows(`select * from meq_parts where version_id in (select id from rubric_versions where ${NON_DEMO})`),
  exam_sittings: await rows(`select * from exam_sittings where ${G}`),
  import_jobs: await rows(`select * from import_jobs where ${G}`),
  import_files: await rows(`select * from import_files where ${G}`),
  import_pages: await rows(`select * from import_pages where file_id in (select id from import_files where ${G})`),
  import_chunks: await rows(`select * from import_chunks where file_id in (select id from import_files where ${G})`),
  import_drafts: await rows(`select * from import_drafts where job_id in (select id from import_jobs where ${G})`),
  exam_sources: await rows(`select * from exam_sources where ${G} and (exam_id is null or ${NON_DEMO})`),
  topic_occurrences: await rows(`select * from topic_occurrences where ${G}`),
  occurrence_evidence: await rows(`select * from occurrence_evidence where occurrence_id in (select id from topic_occurrences where ${G})`),
};
await src.close();

const examIds = new Set(data.exams.map((e) => e.id));
const topicIds = new Set(data.topics.map((t) => t.id));
const sourceIds = new Set(data.exam_sources.map((s) => s.id));
data.import_drafts = data.import_drafts.map((d) => (d.exam_id && !examIds.has(d.exam_id) ? { ...d, exam_id: null } : d));
data.topic_occurrences = data.topic_occurrences.filter((o) => topicIds.has(o.topic_id));
const occIds = new Set(data.topic_occurrences.map((o) => o.id));
data.occurrence_evidence = data.occurrence_evidence.filter((e) => occIds.has(e.occurrence_id) && sourceIds.has(e.source_id));

// เวอร์ชันที่มีบน Supabase แล้วข้ามทั้งชุด (trigger ล็อกเวอร์ชันทำงานก่อน on conflict จึงแทรกลูกซ้ำไม่ได้)
const have = new Set((await dst<{ id: string }[]>`select id from rubric_versions where exam_id in (select id from exams where group_id = ${target.gid})`).map((r) => r.id));
const isNew = (r: Row) => !have.has((r.version_id ?? r.id) as string);
data.rubric_versions = data.rubric_versions.filter(isNew);
data.rubric_items = data.rubric_items.filter(isNew);
data.procedure_steps = data.procedure_steps.filter(isNew);
data.meq_parts = data.meq_parts.filter(isNew);

await dst.begin(async (tx) => {
  await insert(tx, "topics", data.topics);
  // current_version_id ใส่ทีหลัง เมื่อเวอร์ชันถูกแทรกแล้ว
  await insert(tx, "exams", data.exams.map((e) => ({ ...e, current_version_id: null })));
  // trigger ล็อกเวอร์ชันที่รับรองแล้ว: แทรกเป็น ai_draft ก่อน ใส่รายการลูก แล้วจึงตั้งสถานะจริง
  await insert(tx, "rubric_versions", data.rubric_versions.map((v) => ({ ...v, status: "ai_draft" })));
  await insert(tx, "rubric_items", data.rubric_items);
  await insert(tx, "procedure_steps", data.procedure_steps);
  await insert(tx, "meq_parts", data.meq_parts);
  for (const v of data.rubric_versions) {
    if (v.status !== "ai_draft") await tx`update rubric_versions set status = ${v.status as string} where id = ${v.id as string} and status = 'ai_draft'`;
  }
  for (const e of data.exams) {
    if (e.current_version_id) await tx`update exams set current_version_id = ${e.current_version_id as string} where id = ${e.id as string} and current_version_id is null`;
  }
  await insert(tx, "exam_sittings", data.exam_sittings);
  await insert(tx, "import_jobs", data.import_jobs);
  await insert(tx, "import_files", data.import_files);
  await insert(tx, "import_pages", data.import_pages);
  // งานย่อยที่ค้างสถานะ "กำลังรัน" ให้กลับเป็นรอคิว
  await insert(tx, "import_chunks", data.import_chunks.map((c) => (c.status === "running" ? { ...c, status: "pending" } : c)));
  await insert(tx, "import_drafts", data.import_drafts);
  await insert(tx, "exam_sources", data.exam_sources);
  await insert(tx, "topic_occurrences", data.topic_occurrences);
  await insert(tx, "occurrence_evidence", data.occurrence_evidence);
});
await dst.end();
console.log("เสร็จ");
