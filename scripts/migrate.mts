/**
 * รัน SQL migrations บน Supabase Postgres (ใช้ DATABASE_URL)
 *   npm run db:migrate
 * จดไฟล์ที่รันแล้วในตาราง app_migrations จึงรันซ้ำได้อย่างปลอดภัย
 * (ทางเลือก: วางไฟล์ใน supabase/migrations ทีละไฟล์ใน Supabase SQL Editor หรือใช้ `supabase db push`)
 */
import fs from "node:fs";
import path from "node:path";
import postgres from "postgres";

const url = process.env.DATABASE_URL;
if (!url) {
  console.error("DATABASE_URL is required");
  process.exit(1);
}
const sql = postgres(url, { prepare: false, max: 1 });
const dir = path.join(process.cwd(), "supabase", "migrations");

await sql.unsafe("create table if not exists app_migrations (name text primary key, applied_at timestamptz not null default now())");
const done = new Set((await sql<{ name: string }[]>`select name from app_migrations`).map((r) => r.name));
for (const f of fs.readdirSync(dir).filter((x) => x.endsWith(".sql")).sort()) {
  if (done.has(f)) {
    console.log(`skip  ${f}`);
    continue;
  }
  await sql.begin(async (tx) => {
    await tx.unsafe(fs.readFileSync(path.join(dir, f), "utf8"));
    await tx.unsafe("insert into app_migrations (name) values ($1)", [f]);
  });
  console.log(`apply ${f}`);
}
await sql.end();
