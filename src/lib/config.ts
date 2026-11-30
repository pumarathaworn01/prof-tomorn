// การตั้งค่าทั้งหมดอ่านจาก environment ฝั่งเซิร์ฟเวอร์ (ห้าม import ไฟล์นี้ใน client component)
const hasSupabase = Boolean(
  process.env.NEXT_PUBLIC_SUPABASE_URL &&
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY &&
    process.env.SUPABASE_SERVICE_ROLE_KEY &&
    process.env.DATABASE_URL,
);

export type AppMode = "demo" | "supabase";

export const config = {
  mode: ((process.env.APP_MODE as AppMode | undefined) ?? (hasSupabase ? "supabase" : "demo")) as AppMode,
  supabaseUrl: process.env.NEXT_PUBLIC_SUPABASE_URL ?? "",
  supabaseAnonKey: process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY ?? "",
  supabaseServiceKey: process.env.SUPABASE_SERVICE_ROLE_KEY ?? "",
  databaseUrl: process.env.DATABASE_URL ?? "",
  ownerEmail: (process.env.OWNER_EMAIL ?? "").trim().toLowerCase(),
  groupName: process.env.GROUP_NAME ?? "Prof.Tomorn",
  demoDbDir: process.env.DEMO_DB_DIR ?? ".data/pglite",
  demoAudioDir: process.env.DEMO_AUDIO_DIR ?? ".data/audio",
  openaiKey: process.env.OPENAI_API_KEY ?? "",
  // ใช้ผู้ให้บริการที่รองรับ OpenAI API ได้ เช่น Gemini: https://generativelanguage.googleapis.com/v1beta/openai/
  openaiBaseUrl: process.env.OPENAI_BASE_URL || undefined,
  transcribeModel: process.env.OPENAI_TRANSCRIBE_MODEL ?? "whisper-1",
  evalModel: process.env.OPENAI_EVAL_MODEL ?? "gpt-4o",
  importModel: process.env.OPENAI_IMPORT_MODEL ?? "gpt-4o",
  // บังคับประเภทแหล่งที่มาของไฟล์นำเข้าทุกไฟล์ (ไม่ตั้ง = ใช้ที่ผู้ดูแลระบุ/AI เดา)
  importSourceType: (["nl3_real", "nl3_recall", "camp", "mock", "tutor_sheet", "textbook", "other"].includes(process.env.IMPORT_SOURCE_TYPE ?? "") ? process.env.IMPORT_SOURCE_TYPE : undefined) as
    | "nl3_real" | "nl3_recall" | "camp" | "mock" | "tutor_sheet" | "textbook" | "other" | undefined,
  // OPEN_ACCESS=1: ไม่ต้องล็อกอิน ใครเปิดเว็บก็ได้บัญชีนิรนามและเข้ากลุ่มเดียวของเว็บอัตโนมัติ (ไม่จำกัดจำนวน)
  openAccess: process.env.OPEN_ACCESS === "1",
  maxAudioBytes: 25 * 1024 * 1024, // ขีดจำกัดไฟล์ของ Whisper API
};

export const aiEnabled = () => Boolean(config.openaiKey);
