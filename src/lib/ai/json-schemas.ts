/** JSON Schemas สำหรับ Structured Outputs (strict) — ฝั่งเซิร์ฟเวอร์ตรวจซ้ำด้วย zod เสมอ */

const str = { type: "string" } as const;
const nstr = { type: ["string", "null"] } as const;
const nint = { type: ["integer", "null"] } as const;
const strArr = { type: "array", items: str } as const;
const obj = (properties: Record<string, unknown>) => ({
  type: "object",
  additionalProperties: false,
  properties,
  required: Object.keys(properties),
});

export const OSCE_EVAL_SCHEMA = obj({
  items: {
    type: "array",
    items: obj({
      code: str,
      status: { type: "string", enum: ["met", "partial", "not_mentioned", "unclear"] },
      score: { type: ["number", "null"] },
      reason: str,
      quotes: { type: "array", items: obj({ text: str, segmentIds: strArr }) },
      missing: strArr,
    }),
  },
  activity_windows: {
    type: "array",
    items: obj({ activity: { type: "string", enum: ["history", "explain_procedure", "procedure", "counselling", "other"] }, segmentIds: strArr }),
  },
  summary: str,
});

export const MEQ_EVAL_SCHEMA = obj({
  items: {
    type: "array",
    items: obj({
      code: str,
      status: { type: "string", enum: ["met", "partial", "not_mentioned", "unclear"] },
      score: { type: ["number", "null"] },
      reason: str,
      evidence: strArr,
      errors: strArr,
      missing: strArr,
    }),
  },
  common_pitfalls: strArr,
  summary: str,
});

const WARD_ENUM = { type: "string", enum: ["med", "sx", "obgyn", "ped", "ortho", "psych", "er", "eye_ent"] };
const SOURCE_ENUM = { type: "string", enum: ["nl3_real", "nl3_recall", "camp", "mock", "tutor_sheet", "textbook", "other", "unknown"] };

export const IMPORT_SCHEMA = obj({
  drafts: {
    type: "array",
    items: obj({
      format: { type: "string", enum: ["OSCE", "MEQ"] },
      ward: WARD_ENUM,
      title: str,
      title_en: nstr,
      station_kind: { type: ["string", "null"], enum: ["history", "procedure", "counselling", "mixed", null] },
      default_minutes: { type: "integer" },
      topic: obj({ key: str, name_th: str, name_en: nstr, synonyms: strArr }),
      stem: str,
      pass_score: { type: ["number", "null"] },
      pass_score_origin: { type: ["string", "null"], enum: ["source", null] },
      parts: { type: "array", items: obj({ part_no: { type: "integer" }, reveal_text: nstr, question: str }) },
      items: {
        type: "array",
        items: obj({
          code: str,
          part_no: nint,
          text: str,
          allowed_scores: { type: "array", items: { type: "number" } },
          key_points: strArr,
          origin: { type: "string", enum: ["source", "ai_draft"] },
          source_ref: nstr,
        }),
      },
      order_rules: { type: "array", items: obj({ before_code: str, after_code: str, rule_text: str }) },
      sources: {
        type: "array",
        items: obj({
          file_name: str,
          source_type: SOURCE_ENUM,
          year_be: nint,
          round_no: nint,
          page_from: nint,
          page_to: nint,
          quote: nstr,
          evidence_note: nstr,
        }),
      },
    }),
  },
  page_issues: { type: "array", items: obj({ page_no: { type: "integer" }, issue: str }) },
});

export const RUBRIC_DRAFT_SCHEMA = obj({
  items: {
    type: "array",
    items: obj({
      code: str,
      part_no: { type: ["integer", "null"] },
      text: str,
      allowed_scores: { type: "array", items: { type: "number" } },
      key_points: strArr,
    }),
  },
});
