import type { AttemptRow, PartView } from "@/lib/repo/attempts";
import type { PracticeExam } from "@/lib/repo/exams";

export type AttemptState = {
  attempt: AttemptRow;
  serverNow: string;
  exam: { title: string; title_en: string | null; ward: string; station_kind: string | null; is_demo: boolean; stem: string; stem_en: string | null; total_parts: number };
  parts: PartView[];
};

export type { PracticeExam };

/** ส่วนต่างนาฬิกา: บวกกับ Date.now() เพื่อได้เวลาเซิร์ฟเวอร์ */
export const offsetFrom = (serverNow: string) => Date.parse(serverNow) - Date.now();

export const readingEndsAt = (a: AttemptRow) => new Date(Date.parse(String(a.created_at)) + a.reading_seconds * 1000).toISOString();
