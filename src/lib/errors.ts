/** ข้อผิดพลาดที่มีรหัส ให้ client แปลเป็นข้อความตามภาษาที่เลือก (errors.<code> ใน i18n) */
export class AppError extends Error {
  constructor(public code: string, public status = 400, public detail?: unknown) {
    super(code);
  }
}

const DB_CODES: Record<string, number> = {
  GROUP_FULL: 409,
  INVITE_NOT_FOUND: 404,
  INVITE_REVOKED: 410,
  INVITE_USED: 410,
  INVITE_EXPIRED: 410,
  ALREADY_IN_OTHER_GROUP: 409,
  NOT_A_MEMBER: 403,
  EXAM_NOT_AVAILABLE: 404,
  RUBRIC_NOT_APPROVED: 409,
  MODE_NOT_ALLOWED: 400,
  NOT_FOUND: 404,
  FORBIDDEN: 403,
  NOT_MEQ: 400,
  NOT_OSCE: 400,
  NOT_SUBMITTED: 409,
  RUBRIC_VERSION_LOCKED: 409,
  RUBRIC_EMPTY: 400,
  SITTING_NOT_CONFIRMED: 409,
  SOURCE_NOT_REAL_EXAM: 400,
  SOURCE_SITTING_MISMATCH: 400,
  SOURCE_NOT_FOUND: 404,
  EXAM_HAS_NO_TOPIC: 400,
  DEMO_NOT_COUNTABLE: 400,
  GROUP_MISMATCH: 400,
};

/** แปลง exception จาก Postgres (raise exception 'CODE') เป็น AppError */
export function toAppError(e: unknown): AppError {
  if (e instanceof AppError) return e;
  const msg = e instanceof Error ? e.message : String(e);
  const code = Object.keys(DB_CODES).find((c) => msg === c || msg.endsWith(c));
  if (code) return new AppError(code, DB_CODES[code]);
  if (/duplicate key value/.test(msg)) return new AppError("DUPLICATE", 409);
  return new AppError("INTERNAL", 500, msg);
}
