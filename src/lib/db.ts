import fs from "node:fs";
import path from "node:path";
import type { PGlite } from "@electric-sql/pglite";
import { config } from "./config";

/** ตัวกลางฐานข้อมูลที่ใช้ร่วมกันทั้งโหมดสาธิต (PGlite) และ Supabase (postgres driver) */
export interface Db {
  query<T = Record<string, unknown>>(text: string, params?: unknown[]): Promise<T[]>;
  tx<T>(fn: (q: Db) => Promise<T>): Promise<T>;
}

type PgliteLike = Pick<PGlite, "query" | "exec" | "transaction">;

export function pgliteDb(pg: PgliteLike): Db {
  const wrap = (q: { query: PGlite["query"] }, inTx: boolean): Db => ({
    async query<T>(text: string, params: unknown[] = []) {
      const r = await q.query<T>(text, params as unknown[]);
      return r.rows;
    },
    async tx<T>(fn: (q: Db) => Promise<T>) {
      if (inTx) return fn(wrap(q, true));
      return pg.transaction(async (t) => fn(wrap(t, true))) as Promise<T>;
    },
  });
  return wrap(pg, false);
}

const MIGRATIONS_DIR = path.join(process.cwd(), "supabase", "migrations");
const SHIM = path.join(process.cwd(), "supabase", "pglite", "00_supabase_shim.sql");

/** รัน migrations ตามลำดับชื่อไฟล์ และจดไว้ใน app_migrations เพื่อไม่รันซ้ำ */
export async function applyMigrations(exec: (sql: string) => Promise<unknown>, db: Db, opts: { shim: boolean }) {
  if (opts.shim) await exec(fs.readFileSync(SHIM, "utf8"));
  await exec("create table if not exists app_migrations (name text primary key, applied_at timestamptz not null default now())");
  const done = new Set((await db.query<{ name: string }>("select name from app_migrations")).map((r) => r.name));
  const files = fs.readdirSync(MIGRATIONS_DIR).filter((f) => f.endsWith(".sql")).sort();
  for (const f of files) {
    if (done.has(f)) continue;
    await exec(fs.readFileSync(path.join(MIGRATIONS_DIR, f), "utf8"));
    await db.query("insert into app_migrations (name) values ($1)", [f]);
  }
}

/** สร้างฐานข้อมูล PGlite ใหม่ (ใช้ในโหมดสาธิตและในการทดสอบ) */
export async function createPgliteDb(dataDir?: string) {
  const { PGlite } = await import("@electric-sql/pglite");
  if (dataDir) fs.mkdirSync(dataDir, { recursive: true });
  const pg = new PGlite(dataDir);
  const db = pgliteDb(pg);
  await applyMigrations((s) => pg.exec(s), db, { shim: true });
  return { pg, db };
}

/** serializer ของ json/jsonb: ข้อความถือว่าเป็น JSON แล้ว, ค่าอื่นแปลงด้วย JSON.stringify */
export const JSON_PASSTHROUGH = {
  to: 114,
  from: [114, 3802],
  serialize: (x: unknown) => (typeof x === "string" ? x : JSON.stringify(x)),
  parse: (x: string) => JSON.parse(x),
};

const g = globalThis as unknown as { __ptDb?: Promise<Db> };

async function init(): Promise<Db> {
  if (config.mode === "supabase") {
    const postgres = (await import("postgres")).default;
    // prepare:false รองรับ Supabase pooler แบบ transaction mode
    // โค้ดส่งค่า json/jsonb เป็นข้อความที่ JSON.stringify แล้ว (แบบเดียวกับ PGlite)
    // ค่าเริ่มต้นของ postgres.js จะ stringify ซ้ำจนกลายเป็น jsonb ชนิด string — จึงให้ส่งข้อความผ่านไปตรงๆ
    const sql = postgres(config.databaseUrl, { prepare: false, max: 5, types: { json: JSON_PASSTHROUGH } });
    type Runner = { unsafe: (text: string, params?: never[]) => PromiseLike<unknown> };
    const wrap = (s: Runner, inTx: boolean): Db => ({
      async query<T>(text: string, params: unknown[] = []) {
        return (await s.unsafe(text, params as never[])) as unknown as T[];
      },
      async tx<T>(fn: (q: Db) => Promise<T>) {
        if (inTx) return fn(wrap(s, true));
        return (await sql.begin((t) => fn(wrap(t as unknown as Runner, true)))) as T;
      },
    });
    return wrap(sql, false);
  }
  const { db } = await createPgliteDb(path.resolve(config.demoDbDir));
  const { ensureDemoData } = await import("./demo/seed");
  await ensureDemoData(db);
  return db;
}

export function getDb(): Promise<Db> {
  if (!g.__ptDb) g.__ptDb = init().catch((e) => { g.__ptDb = undefined; throw e; });
  return g.__ptDb;
}
