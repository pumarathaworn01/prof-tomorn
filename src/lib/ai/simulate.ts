/**
 * ตัวจำลอง AI สำหรับโหมดที่ไม่มี OPENAI_API_KEY
 * ใช้การจับคำสำคัญ (key_points) แบบตรงไปตรงมา ผลทุกชิ้นถูกติดป้าย is_simulated = true บนหน้าผล
 * ผลลัพธ์ผ่านด่านตรวจหลักฐานชุดเดียวกับ AI จริง
 */
import { normalize } from "../grading/evidence";
import type { MeqAiOutput, OsceAiOutput, RubricItemLite } from "../grading/validate";
import type { Segment, Ward } from "../schemas";

type Item = RubricItemLite & { key_points: string[] };

function levelFor(allowed: number[], matched: number, total: number) {
  const sorted = [...allowed].sort((a, b) => b - a);
  const max = sorted[0];
  const min = sorted[sorted.length - 1];
  if (matched === 0) return { status: "not_mentioned" as const, score: min };
  // Rubric หลายระดับ (เช่น 3/2/1/0 = 1 คะแนนต่อข้อ): ให้ตามจำนวนประเด็นที่พบ
  if (sorted.length > 3) {
    const s = sorted.find((v) => v <= matched) ?? min;
    return { status: s === max ? ("met" as const) : s === min ? ("not_mentioned" as const) : ("partial" as const), score: s };
  }
  if (matched / Math.max(1, total) >= 0.5) return { status: "met" as const, score: max };
  const mid = sorted.find((v) => v < max && v > min);
  return mid !== undefined ? { status: "partial" as const, score: mid } : { status: "not_mentioned" as const, score: min };
}

export function simulateOsce(rubric: Item[], segments: Segment[]): OsceAiOutput {
  const items = rubric.map((r) => {
    let best: { seg: Segment; hits: string[] } | null = null;
    for (const seg of segments) {
      const t = normalize(seg.text);
      const hits = r.key_points.filter((k) => t.includes(normalize(k)));
      if (hits.length && (!best || hits.length > best.hits.length)) best = { seg, hits };
    }
    if (!best) return { code: r.code, status: "not_mentioned" as const, score: Math.min(...r.allowed_scores), reason: "ไม่พบการกล่าวถึงใน transcript (ตัวจำลอง)", quotes: [], missing: r.key_points.slice(0, 4) };
    const lv = levelFor(r.allowed_scores, best.hits.length, r.key_points.length);
    if (best.seg.lowConfidence)
      return { code: r.code, status: "unclear" as const, score: null, reason: "พบคำที่เกี่ยวข้องในช่วงเสียงที่ฟังไม่ชัด (ตัวจำลอง)", quotes: [{ text: best.seg.text, segmentIds: [best.seg.segmentId] }], missing: [] };
    return {
      code: r.code,
      status: lv.status,
      score: lv.score,
      reason: `พบประเด็น: ${best.hits.join(", ")} (ตัวจำลอง)`,
      quotes: lv.status === "not_mentioned" ? [] : [{ text: best.seg.text, segmentIds: [best.seg.segmentId] }],
      missing: r.key_points.filter((k) => !best!.hits.includes(k)).slice(0, 4),
    };
  });
  return { items, activity_windows: [], summary: "ผลจากตัวจำลองการให้คะแนน (ไม่ได้ใช้ AI จริง)" };
}

export function simulateMeq(rubric: Item[], answers: Map<number, string>): MeqAiOutput {
  const items = rubric
    .filter((r) => (answers.get(r.part_no ?? -1) ?? "").trim())
    .map((r) => {
      const ans = answers.get(r.part_no ?? -1) ?? "";
      const t = normalize(ans);
      const hits = r.key_points.filter((k) => t.includes(normalize(k)));
      const lv = levelFor(r.allowed_scores, hits.length, r.key_points.length);
      return {
        code: r.code,
        status: lv.status,
        score: lv.score,
        reason: hits.length ? `พบประเด็น: ${hits.join(", ")} (ตัวจำลอง)` : "ไม่พบประเด็นตามเกณฑ์ (ตัวจำลอง)",
        evidence: lv.status === "not_mentioned" ? [] : hits,
        errors: [],
        missing: r.key_points.filter((k) => !hits.includes(k)).slice(0, 4),
      };
    });
  return { items, common_pitfalls: ["ตัวจำลองตรวจได้เฉพาะคำสำคัญ — ตั้งค่า OPENAI_API_KEY เพื่อการตรวจจริง"], summary: "ผลจากตัวจำลองการให้คะแนน (ไม่ได้ใช้ AI จริง)" };
}

const WARD_HINTS: [Ward, RegExp][] = [
  ["obgyn", /ตั้งครรภ์|คลอด|ANC|GA \d|G\dP\d|postpartum|uterus|ช่องคลอด/i],
  ["ped", /เด็ก|ทารก|infant|child|เดือน แม่พามา|วัคซีน/i],
  ["ortho", /เข่า|knee|fracture|กระดูก|ข้อ|spine|หลัง/i],
  ["psych", /ซึมเศร้า|depress|psych|จิต|นอนไม่หลับ|suicid/i],
  ["er", /อุบัติเหตุ|trauma|CPR|shock|ฉุกเฉิน|ICD|intubation/i],
  ["eye_ent", /ตา |eye|หู |ear|จมูก|ENT|vision/i],
  ["sx", /ผ่าตัด|surg|appendic|breast|mass|ไส้ติ่ง|ก้อน/i],
];

/** สกัดโจทย์จากข้อความแบบง่าย (โหมดจำลอง): หนึ่งร่างต่อหนึ่ง chunk ให้ผู้ดูแลแก้ต่อ */
export function simulateImport(fileName: string, pages: { page_no: number; text: string }[]) {
  const text = pages.map((p) => p.text).join("\n");
  const lines = text.split(/\n+/).map((l) => l.trim()).filter(Boolean);
  const isMeq = /MEQ/i.test(text) && !/OSCE/i.test(text);
  const ward = WARD_HINTS.find(([, re]) => re.test(text))?.[0] ?? "med";
  const title = (lines.find((l) => l.length > 3 && l.length < 90) ?? fileName).slice(0, 90);
  const has520 = /\(5\)[\s\S]{0,80}\(2\)[\s\S]{0,80}\(0\)/.test(text) || /5\s*\/\s*2\s*\/\s*0/.test(text);
  // ปี/รอบ: ใช้เฉพาะเมื่อมีข้อความยืนยันในเอกสาร ห้ามเดาจากชื่อไฟล์
  const round = text.match(/(?:ศรว|NL3)[^\n]{0,40}?รอบท?ี?่?\s*(\d)/i) ?? text.match(/รอบท?ี?่?\s*(\d)[^\n]{0,40}?(?:ศรว|NL3)/i);
  const year = round ? text.slice(Math.max(0, (round.index ?? 0) - 10), (round.index ?? 0) + 120).match(/(25[5-7]\d)/) : null;
  const sourceType = /camp|ค่าย/i.test(text + fileName) ? "camp" : /mock/i.test(text + fileName) ? "mock" : round ? "nl3_recall" : "unknown";
  const numbered = lines.filter((l) => /^\d{1,2}\s*[.)\\]/.test(l)).slice(0, 30);
  const items = numbered.map((l, i) => ({
    code: `${isMeq ? "Q" : "C"}${i + 1}`,
    part_no: isMeq ? i + 1 : null,
    text: l.replace(/^\d{1,2}\s*[.)\\]+\s*/, "").slice(0, 400) || `เกณฑ์ข้อ ${i + 1}`,
    allowed_scores: has520 ? [5, 2, 0] : [2, 1, 0],
    key_points: [],
    origin: (has520 ? "source" : "ai_draft") as "source" | "ai_draft",
    source_ref: `${fileName} p.${pages[0]?.page_no ?? 1}`,
  }));
  const slug = (title.match(/[A-Za-z][A-Za-z ]{2,40}/)?.[0] ?? `topic ${fileName}`).trim().toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 60) || "untitled";
  return {
    drafts: [
      {
        format: (isMeq ? "MEQ" : "OSCE") as "MEQ" | "OSCE",
        ward,
        title,
        title_en: null,
        station_kind: isMeq ? null : has520 ? ("procedure" as const) : ("mixed" as const),
        default_minutes: isMeq ? 20 : /10\s*(?:min|นาที)/i.test(text) ? 10 : 5,
        topic: { key: slug, name_th: title.slice(0, 80), name_en: null, synonyms: [] },
        stem: lines.slice(0, 12).join("\n").slice(0, 4000) || title,
        pass_score: null,
        pass_score_origin: null,
        parts: isMeq ? (items.length ? items : [{ part_no: 1 }]).map((it, i) => ({ part_no: i + 1, reveal_text: null, question: "text" in it ? it.text : "คำถาม" })) : [],
        items: items.length ? items : [{ code: "C1", part_no: isMeq ? 1 : null, text: "ผู้ดูแลต้องเพิ่มเกณฑ์", allowed_scores: [2, 1, 0], key_points: [], origin: "ai_draft" as const, source_ref: null }],
        order_rules: [],
        sources: [
          {
            file_name: fileName,
            source_type: sourceType as "unknown",
            year_be: year ? Number(year[1]) : null,
            round_no: round ? Number(round[1]) : null,
            page_from: pages[0]?.page_no ?? null,
            page_to: pages[pages.length - 1]?.page_no ?? null,
            quote: round ? text.slice(Math.max(0, (round.index ?? 0) - 10), (round.index ?? 0) + 80) : null,
            evidence_note: "สกัดโดยตัวจำลอง — ผู้ดูแลต้องตรวจทาน",
          },
        ],
      },
    ],
    page_issues: [] as { page_no: number; issue: string }[],
  };
}
