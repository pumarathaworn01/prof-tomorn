import type { Db } from "../db";
import { AppError } from "../errors";

/**
 * เกณฑ์ป้าย (ตรวจสอบได้ ระบุใน README):
 * - Must Know  : ออกในรอบ NL3 ที่ยืนยันแล้ว ≥ 3 รอบ
 * - High Yield : ออก 2 รอบ
 * นับจาก topic_frequency (count distinct sitting ที่ status = confirmed) เท่านั้น
 */
export const MUST_KNOW_MIN = 3;
export const HIGH_YIELD_MIN = 2;

export function badgeFor(count: number): "must_know" | "high_yield" | null {
  if (count >= MUST_KNOW_MIN) return "must_know";
  if (count >= HIGH_YIELD_MIN) return "high_yield";
  return null;
}

export type FrequencyRow = {
  topic_id: string;
  key: string;
  name_th: string;
  name_en: string | null;
  ward: string;
  sitting_count: number;
  sittings: string[];
  evidence: { year_be: number; round_no: number; file_name: string; page_from: number | null; quote: string | null; source_url: string | null; source_type: string }[];
};

export async function listFrequency(db: Db, groupId: string): Promise<FrequencyRow[]> {
  return db.query<FrequencyRow>(
    `select f.topic_id, f.key, f.name_th, f.name_en, f.ward, f.sitting_count, f.sittings,
            coalesce((select json_agg(json_build_object('year_be', s.year_be, 'round_no', s.round_no, 'file_name', src.file_name,
                       'page_from', src.page_from, 'quote', src.quote, 'source_url', src.source_url, 'source_type', src.source_type)
                       order by s.year_be desc, s.round_no desc)
                      from topic_occurrences o join exam_sittings s on s.id = o.sitting_id and s.status = 'confirmed'
                      join occurrence_evidence ev on ev.occurrence_id = o.id join exam_sources src on src.id = ev.source_id
                     where o.topic_id = f.topic_id), '[]'::json) as evidence
       from topic_frequency f where f.group_id = $1
      order by f.sitting_count desc, f.last_year desc nulls last, f.name_th`,
    [groupId],
  );
}

/** แหล่งข้อมูลสำหรับหน้ายืนยันรอบสอบของผู้ดูแล (ไม่รวมชุดสาธิต) */
export async function listSourcesForConfirmation(db: Db, groupId: string) {
  return db.query<{ id: string; exam_id: string; exam_title: string; format: string; topic_name: string | null; file_name: string; source_url: string | null; source_type: string; year_be: number | null; round_no: number | null; page_from: number | null; quote: string | null; evidence_note: string | null; confirmed: boolean }>(
    `select s.id, s.exam_id, e.title as exam_title, e.format, t.name_th as topic_name, s.file_name, s.source_url, s.source_type, s.year_be, s.round_no,
            s.page_from, s.quote, s.evidence_note,
            exists (select 1 from occurrence_evidence ev where ev.source_id = s.id) as confirmed
       from exam_sources s join exams e on e.id = s.exam_id left join topics t on t.id = e.topic_id
      where s.group_id = $1 and not e.is_demo
      order by confirmed, s.year_be desc nulls last, s.created_at desc`,
    [groupId],
  );
}

export async function listSittings(db: Db, groupId: string) {
  return db.query<{ id: string; year_be: number; round_no: number; status: string; topics: number }>(
    `select s.id, s.year_be, s.round_no, s.status, (select count(*)::int from topic_occurrences o where o.sitting_id = s.id) as topics
       from exam_sittings s where s.group_id = $1 order by s.year_be desc, s.round_no desc`,
    [groupId],
  );
}

export async function confirmOccurrence(db: Db, ownerId: string, p: { sourceId: string; year: number; round: number; sourceType: "nl3_real" | "nl3_recall"; note: string | null }) {
  const r = await db.query<{ r: { sitting_id: string; occurrence_id: string } }>("select app_confirm_occurrence($1, $2, $3, $4, $5, $6) as r", [
    p.sourceId, ownerId, p.year, p.round, p.sourceType, p.note,
  ]);
  return r[0].r;
}

/** เปลี่ยนประเภทแหล่งข้อมูล (เช่นเป็น camp/mock) โดยไม่ยืนยันรอบ — ไม่กระทบยอดความถี่ */
export async function setSourceMeta(db: Db, groupId: string, sourceId: string, p: { sourceType: string; year: number | null; round: number | null }) {
  // แหล่งที่ผูกกับรอบที่ยืนยันแล้ว แก้ประเภทเป็น camp/mock ไม่ได้ (trigger evidence จะไม่ตรวจซ้ำ) จึงปลดหลักฐานก่อน
  await db.tx(async (q) => {
    const own = await q.query("select 1 from exam_sources where id = $1 and group_id = $2 for update", [sourceId, groupId]);
    if (!own.length) throw new AppError("NOT_FOUND", 404);
    if (!["nl3_real", "nl3_recall"].includes(p.sourceType)) {
      await q.query("delete from occurrence_evidence where source_id = $1", [sourceId]);
      await q.query("delete from topic_occurrences o where not exists (select 1 from occurrence_evidence ev where ev.occurrence_id = o.id) and o.group_id = $1", [groupId]);
    }
    await q.query("update exam_sources set source_type = $3, year_be = $4, round_no = $5 where id = $1 and group_id = $2", [sourceId, groupId, p.sourceType, p.year, p.round]);
  });
}

export type DocFrequencyRow = {
  topic_id: string;
  name_th: string;
  name_en: string | null;
  ward: string;
  /** ครั้งที่เจอ = รอบสอบ (ปี/รอบ) ที่ไม่ซ้ำ + ไฟล์ที่ไม่ระบุรอบ นับไฟล์ละครั้ง */
  hit_count: number;
  undated_count: number;
  file_count: number;
  exam_count: number;
  years: number[];
  types: string[];
  practice_exam_id: string | null;
  files: { file_name: string; source_type: string; year_be: number | null; round_no: number | null; source_url: string | null }[];
};

/**
 * "เจอบ่อยในเอกสาร" — นับจากทุกแหล่งรวมชีทติว / Mock / Camp (ไม่ต้องยืนยันรอบสอบ)
 * นับ 1 ครั้งต่อไฟล์ ต่อหัวข้อ (ไฟล์เดียวมีโจทย์หัวข้อเดิมหลายข้อนับครั้งเดียว) แสดงเฉพาะหัวข้อที่เจอ ≥ 2 ไฟล์
 */
export async function listDocFrequency(db: Db, groupId: string, minFiles = 2): Promise<DocFrequencyRow[]> {
  return db.query<DocFrequencyRow>(
    `with src as (
       select e.topic_id, e.id as exam_id, e.ward, e.current_version_id, s.file_name, s.source_type, s.year_be, s.round_no, s.source_url
         from exams e join exam_sources s on s.exam_id = e.id
        where e.group_id = $1 and not e.is_demo and e.topic_id is not null
     )
     select t.id as topic_id, t.name_th, t.name_en,
            mode() within group (order by src.ward) as ward,
            count(distinct case when src.year_be is not null and src.round_no is not null then 'S:' || src.year_be || '/' || src.round_no else 'F:' || src.file_name end)::int as hit_count,
            count(distinct src.file_name) filter (where src.year_be is null or src.round_no is null)::int as undated_count,
            count(distinct src.file_name)::int as file_count,
            count(distinct src.exam_id)::int as exam_count,
            coalesce(array_agg(distinct src.year_be) filter (where src.year_be is not null), '{}') as years,
            array_agg(distinct src.source_type) as types,
            (select e2.id from exams e2 where e2.topic_id = t.id and e2.status = 'approved' and e2.current_version_id is not null and not e2.is_demo order by e2.created_at limit 1) as practice_exam_id,
            (select json_agg(f order by f.year_be desc nulls last, f.file_name) from (
               select distinct on (s2.file_name) s2.file_name, s2.source_type, s2.year_be, s2.round_no, s2.source_url
                 from src s2 where s2.topic_id = t.id order by s2.file_name, s2.year_be desc nulls last) f) as files
       from src join topics t on t.id = src.topic_id
      group by t.id, t.name_th, t.name_en
     having count(distinct case when src.year_be is not null and src.round_no is not null then 'S:' || src.year_be || '/' || src.round_no else 'F:' || src.file_name end) >= $2
      order by hit_count desc, exam_count desc, t.name_th`,
    [groupId, minFiles],
  );
}
