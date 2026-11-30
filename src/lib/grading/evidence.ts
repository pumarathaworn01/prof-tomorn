import type { ActivityWindow, GradedItem, Segment, SequenceCheck } from "../schemas";

/** ปรับข้อความให้เทียบกันได้: ตัดช่องว่าง เครื่องหมาย zero-width และตัวพิมพ์ใหญ่ */
export function normalize(s: string) {
  return s
    .normalize("NFC")
    .toLowerCase()
    .replace(/[​-‍﻿]/g, "")
    .replace(/[\s"'“”‘’.,!?;:()\[\]{}…\-–—_/\\]+/g, "");
}

/**
 * ตรวจว่าคำพูดอ้างอิงมีอยู่จริงใน segment ที่ AI อ้าง (หรือคาบสอง segment ที่ติดกัน)
 * คืน segment ที่พบ หรือ null — AI แต่งคำพูดขึ้นเองจะไม่ผ่านด่านนี้
 */
export function locateQuote(quote: string, segments: Segment[], claimedIds: string[] = []): Segment[] | null {
  const q = normalize(quote);
  if (q.length < 2) return null;
  const byId = new Map(segments.map((s, i) => [s.segmentId, i]));
  const claimed = claimedIds.map((id) => byId.get(id)).filter((i): i is number => i !== undefined).sort((a, b) => a - b);
  const tryRange = (from: number, to: number) => {
    const slice = segments.slice(from, to + 1);
    return normalize(slice.map((s) => s.text).join("")).includes(q) ? slice : null;
  };
  // อ้าง segment มา: ต้องพบในช่วงที่อ้าง (ยอมให้เลยไป 1 segment ข้างเคียง)
  // ไล่จากหน้าต่างเล็กสุดก่อน เพื่อให้ได้ segment ที่มีคำพูดจริง (สำคัญต่อ timestamp และสถานะฟังไม่ชัด)
  const lo = claimed.length ? Math.max(0, claimed[0] - 1) : 0;
  const hi = claimed.length ? Math.min(segments.length - 1, claimed[claimed.length - 1] + 1) : segments.length - 1;
  for (let len = 0; len <= 2; len++) {
    // ถ้าอ้าง segment มา ให้ลองตัวที่อ้างก่อนตัวข้างเคียง
    const starts = Array.from({ length: Math.max(0, hi - lo - len + 1) }, (_, k) => lo + k).sort(
      (a, b) => Number(!claimed.includes(a)) - Number(!claimed.includes(b)),
    );
    for (const i of starts) {
      const hit = tryRange(i, i + len);
      if (hit) return hit;
    }
  }
  return null;
}

/** ตรวจว่าคำพูดอ้างอิงมีอยู่ในคำตอบ MEQ จริง */
export function quoteInText(quote: string, text: string) {
  const q = normalize(quote);
  return q.length >= 2 && normalize(text).includes(q);
}

export const maxOf = (allowed: number[]) => Math.max(...allowed);
export const minOf = (allowed: number[]) => Math.min(...allowed);

/**
 * คะแนนรวมคำนวณที่เซิร์ฟเวอร์จากผลรายเกณฑ์ที่ผ่านการตรวจแล้วเท่านั้น
 * passed: สรุปได้ก็ต่อเมื่อคะแนนที่ยืนยันแล้วถึงเกณฑ์ หรือแม้ได้เต็มทุกข้อที่รอตรวจก็ยังไม่ถึง
 */
export function computeTotals(items: GradedItem[], passScore: number | null) {
  const max = items.reduce((s, i) => s + i.max, 0);
  const confirmed = items.reduce((s, i) => s + (i.score ?? 0), 0);
  const pending = items.filter((i) => i.score === null);
  const pendingMax = pending.reduce((s, i) => s + i.max, 0);
  let passed: boolean | null = null;
  if (passScore != null) {
    if (confirmed >= passScore) passed = true;
    else if (confirmed + pendingMax < passScore) passed = false;
  }
  return { total: confirmed, max, pendingCount: pending.length, pendingMax, passed };
}

/**
 * ตรวจลำดับขั้นตอนจาก timestamp ของหลักฐานที่ผ่านการตรวจ
 * - missing: ขั้นใดขั้นหนึ่งไม่ได้กล่าวถึง
 * - indeterminate: หลักฐานฟังไม่ชัด หรือทั้งสองขั้นอยู่ใน segment เดียวกันจนแยกลำดับไม่ได้
 */
export function checkSequences(
  rules: { before_code: string; after_code: string; rule_text: string }[],
  items: (GradedItem & { firstSegmentId?: string | null })[],
): SequenceCheck[] {
  const by = new Map(items.map((i) => [i.code, i]));
  return rules.map((r) => {
    const b = by.get(r.before_code);
    const a = by.get(r.after_code);
    const base = { before_code: r.before_code, after_code: r.after_code, rule_text: r.rule_text };
    const has = (i?: GradedItem) => i && (i.status === "met" || i.status === "partial") && i.firstAt != null;
    if (!b || !a) return { ...base, result: "missing" as const, beforeAt: null, afterAt: null };
    if (b.status === "unclear" || a.status === "unclear")
      return { ...base, result: "indeterminate" as const, beforeAt: b.firstAt ?? null, afterAt: a.firstAt ?? null };
    if (!has(b) || !has(a)) return { ...base, result: "missing" as const, beforeAt: b.firstAt ?? null, afterAt: a.firstAt ?? null };
    if (b.firstSegmentId && b.firstSegmentId === a.firstSegmentId)
      return { ...base, result: "indeterminate" as const, beforeAt: b.firstAt!, afterAt: a.firstAt! };
    return { ...base, result: b.firstAt! < a.firstAt! ? ("ok" as const) : ("violated" as const), beforeAt: b.firstAt!, afterAt: a.firstAt! };
  });
}

/** ช่วงกิจกรรมที่ AI เสนอ: เก็บเฉพาะที่อ้าง segment จริง และคำนวณเวลาจาก segment เอง */
export function validateActivityWindows(
  raw: { activity: string; segmentIds: string[] }[],
  segments: Segment[],
): ActivityWindow[] {
  const by = new Map(segments.map((s) => [s.segmentId, s]));
  const allowed = new Set(["history", "explain_procedure", "procedure", "counselling", "other"]);
  const out: ActivityWindow[] = [];
  for (const w of raw ?? []) {
    if (!allowed.has(w.activity)) continue;
    const segs = (w.segmentIds ?? []).map((id) => by.get(id)).filter((s): s is Segment => Boolean(s));
    if (!segs.length) continue;
    out.push({
      activity: w.activity as ActivityWindow["activity"],
      start: Math.min(...segs.map((s) => s.start)),
      end: Math.max(...segs.map((s) => s.end)),
      segmentIds: segs.map((s) => s.segmentId),
    });
  }
  return out.sort((a, b) => a.start - b.start);
}
