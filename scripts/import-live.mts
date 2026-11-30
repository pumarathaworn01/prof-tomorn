/**
 * นำเข้ารอบใหม่ลงฐานข้อมูลจริง (Supabase) โดยตรง — ข้อความทุกหน้าอยู่ในฐานข้อมูลแล้ว งานนี้คือให้ AI แยกโจทย์ทีละงานย่อย
 *   IMPORT_PRIORITY=<ไฟล์ json รายชื่อไฟล์ตามลำดับ> IMPORT_MAX_CALLS=110 \
 *   npx tsx --env-file=.env.local --env-file=.env.supabase scripts/import-live.mts
 * - หยุดเองเมื่อโควตาหมด หรือครบ IMPORT_MAX_CALLS (เหลือโควตาไว้ให้เพื่อนตรวจข้อสอบ)
 * - รันซ้ำได้: งานย่อยที่เสร็จแล้วข้าม ไฟล์ที่เคยแบ่งงานย่อยไว้ใช้ช่วงเดิม
 */
import fs from "node:fs";
// ติดต่อฐานข้อมูลไม่ได้กลางทาง: จบอย่างเรียบร้อยแทนการล้ม (รอบหน้าทำต่อจากที่ค้างได้)
process.on("uncaughtException", (e) => {
  console.log(`NETWORK_STOP ${(e as Error).message.slice(0, 120)}`);
  process.exit(4);
});
process.env.APP_MODE = "supabase";
const { getDb } = await import("../src/lib/db");
const { planChunks, analyzeChunk, CHUNK_PAGES } = await import("../src/lib/repo/imports");

const maxCalls = Number(process.env.IMPORT_MAX_CALLS) || 110;
const priority: string[] = process.env.IMPORT_PRIORITY && fs.existsSync(process.env.IMPORT_PRIORITY) ? JSON.parse(fs.readFileSync(process.env.IMPORT_PRIORITY, "utf8")) : [];
const rank = new Map(priority.map((n, i) => [n.normalize("NFC"), i]));

const db = await getDb();
const gid = (await db.query<{ id: string }>("select id from groups order by created_at limit 1"))[0].id;
const files = await db.query<{ id: string; file_name: string; page_count: number; done: number; total: number }>(
  `select f.id, f.file_name, f.page_count,
          (select count(*)::int from import_chunks c where c.file_id = f.id and c.status = 'done') done,
          (select count(*)::int from import_chunks c where c.file_id = f.id) total
     from import_files f where f.group_id = $1 and f.status <> 'analyzed'`,
  [gid],
);
// ทำไฟล์ที่ทำค้างไว้ก่อน แล้วตามลำดับความสำคัญ
files.sort((a, b) => Number(b.done > 0) - Number(a.done > 0) || (rank.get(a.file_name.normalize("NFC")) ?? 1e9) - (rank.get(b.file_name.normalize("NFC")) ?? 1e9));
console.log(`START files=${files.length} chunkPages=${CHUNK_PAGES} maxCalls=${maxCalls}`);

let calls = 0, drafts = 0, failed = 0;
outer: for (const [i, f] of files.entries()) {
  const chunks = await planChunks(db, gid, f.id);
  for (const c of chunks) {
    if (c.status === "done") continue;
    if (calls >= maxCalls) { console.log("CAP_STOP reached maxCalls"); break outer; }
    calls++;
    try {
      // เน็ตหลุดชั่วคราว (ฐานข้อมูล/AI ติดต่อไม่ได้): รอแล้วลองใหม่สูงสุด 3 ครั้ง
      let r: unknown;
      for (let attempt = 1; ; attempt++) {
        try {
          r = await analyzeChunk(db, gid, c.id);
          break;
        } catch (e) {
          const code = (e as { code?: string }).code ?? "";
          if (attempt >= 3 || !["INTERNAL", "ENOTFOUND", "ECONNRESET", "ETIMEDOUT", "CONNECT_TIMEOUT", "CHUNK_BUSY"].includes(code)) throw e;
          console.log(`  retry ${attempt} after ${code}`);
          await new Promise((res) => setTimeout(res, 30_000 * attempt));
        }
      }
      void r;
      const n = (await db.query<{ n: number }>("select count(*)::int n from import_drafts where chunk_id = $1", [c.id]))[0].n;
      drafts += n;
      console.log(`[${i + 1}/${files.length}] ${f.file_name.split("/").pop()} p.${c.page_from}-${c.page_to} drafts=${n} total=${drafts}`);
    } catch (e) {
      const code = (e as { code?: string }).code;
      if (code === "AI_QUOTA") { console.log("QUOTA_STOP all free models used up for today"); break outer; }
      failed++;
      console.log(`[${i + 1}/${files.length}] ${f.file_name.split("/").pop()} p.${c.page_from}-${c.page_to} ERR ${code ?? (e as Error).message.slice(0, 100)}`);
    }
  }
}
const left = await db.query<{ files: number; chunks: number }>(
  `select count(*) filter (where status <> 'analyzed')::int files,
          (select count(*)::int from import_chunks c join import_files f2 on f2.id = c.file_id where f2.group_id = $1 and c.status <> 'done') chunks
     from import_files where group_id = $1`, [gid]);
console.log(`FINISHED calls=${calls} newDrafts=${drafts} failed=${failed} filesLeft=${left[0].files} plannedChunksLeft=${left[0].chunks}`);
process.exit(0);
