# Prof.Tomorn — ซ้อมสอบ NL3 (OSCE + MEQ)

เว็บแอปส่วนตัวแบบเชิญเท่านั้น (เจ้าของ 1 + เพื่อนสูงสุด 5) สำหรับนักศึกษาแพทย์ปี 6 ซ้อม OSCE ด้วยการอัดเสียงและ MEQ แบบเปิดทีละพาร์ท
มีคลังโจทย์ร่วม ตัวนำเข้า PDF (รวม PDF สแกน + OCR ไทย/อังกฤษ) หน้า «ออกบ่อย» ที่นับจากรอบ NL3 ที่ยืนยันแล้วเท่านั้น และการตรวจด้วย Whisper + GPT-4o ที่ฝั่งเซิร์ฟเวอร์ตรวจหลักฐานซ้ำทุกข้อ

- Next.js 16 (App Router, Route Handlers) · TypeScript · Tailwind CSS v4 · คอมโพเนนต์แบบ shadcn/ui (Radix Slot + cva) · Lucide
- Supabase Postgres / Auth / Storage — โหมดสาธิตใช้ **PGlite** (Postgres ใน Node) รัน migrations ชุดเดียวกับ Supabase จริง
- OpenAI `whisper-1` (verbose_json + segment timestamps) และ `gpt-4o` (Structured Outputs) — ตั้งชื่อโมเดลผ่าน env ได้
- ฟอนต์ LINE Seed Sans TH (OFL 1.1) โหลดด้วย `next/font/local` — Regular เนื้อหา / Bold หัวข้อ ปุ่ม ตัวจับเวลา

---

## 1. เริ่มเร็ว: โหมดสาธิต (ไม่ต้องมี credentials)

```bash
npm install
```

```bash
npm run dev
```

เปิด http://localhost:3000 → เลือกผู้ใช้สาธิต

| ผู้ใช้สาธิต | บทบาท | ใช้ทดสอบ |
|---|---|---|
| อ.โทมร | เจ้าของกลุ่ม | นำเข้า อนุมัติ ยืนยันรอบสอบ เชิญเพื่อน |
| แพรว ต้น มิ้นท์ บอส | สมาชิก (4 คน) | ฝึก OSCE/MEQ ดูผลของตัวเอง |
| เพื่อนคนที่ 5, เพื่อนคนที่ 6 | ยังไม่อยู่ในกลุ่ม | รับคำเชิญ — คนที่ 5 เข้าได้ คนที่ 6 ถูกปฏิเสธ |

- ฐานข้อมูลสาธิตเก็บที่ `.data/pglite` ไฟล์เสียงที่ `.data/audio` ล้างด้วย `npm run demo:reset`
- ไม่มี `OPENAI_API_KEY` → ใช้ **ตัวจำลอง** (จับคำสำคัญ + transcript ตัวอย่าง) ทุกหน้าผลติดป้าย «ข้อมูลจำลอง» ชัดเจน
- มี `OPENAI_API_KEY` แต่ไม่มี Supabase → ใช้ Whisper/GPT-4o จริงกับฐานข้อมูลสาธิตได้
- ชุดสาธิตมี OSCE Knee arthrocentesis (Rubric 5/2/0 + เงื่อนไขลำดับ), MEQ โรคหืด 4 พาร์ท, MEQ ตกเลือดหลังคลอด 3 พาร์ท และ OSCE Chest pain ที่ Rubric เป็นร่างจาก AI รอผู้ดูแลรับรอง ทั้งหมดเขียนขึ้นใหม่ ติดป้าย «โจทย์ฝึกสาธิต» (`is_demo`) และ**นับเป็นข้อสอบจริงไม่ได้** (ฐานข้อมูลปฏิเสธ `DEMO_NOT_COUNTABLE`)

คำสั่งอื่น

```bash
npm test
```

```bash
npm run typecheck
```

```bash
npm run build
```

---

## 2. สถาปัตยกรรมและ data flow

```
เบราว์เซอร์ (React client components)
  │  fetch JSON / multipart  ─ ไม่มี key ใดๆ ฝั่ง client นอกจาก Supabase anon key สำหรับล็อกอิน
  ▼
Next.js Route Handlers  (src/app/api/**)
  │  1) requireMember / requireOwner  ← session (Supabase Auth cookie หรือ cookie ผู้ใช้สาธิต)
  │  2) repo functions (src/lib/repo/*) ตรวจ group_id / user_id ทุกคำสั่ง
  │  3) ฟังก์ชัน SQL app_* ทำงานแบบ atomic (ล็อกพาร์ท ส่งสอบ รับคำเชิญ ยืนยันรอบ)
  ├──► Postgres  (Supabase ผ่าน DATABASE_URL  |  PGlite ในโหมดสาธิต)
  ├──► Storage   (bucket attempt-audio ส่วนตัว  |  .data/audio)
  └──► OpenAI    (เฉพาะฝั่งเซิร์ฟเวอร์)
         ├─ whisper-1  → segments {segmentId,start,end,text,lowConfidence}
         └─ gpt-4o     → JSON ตาม schema → zod → ตรวจหลักฐาน → คะแนนรวมคำนวณที่เซิร์ฟเวอร์
```

**ทำไมใช้ SQL ตรงแทน supabase-js สำหรับข้อมูล:** ตรรกะสำคัญ (โควตา การล็อกพาร์ท deadline ส่งครั้งเดียว ความถี่) อยู่ในฐานข้อมูลเป็น trigger/ฟังก์ชัน จึงทดสอบได้จริงด้วย PGlite และ Supabase ใช้โค้ดชุดเดียวกัน
เซิร์ฟเวอร์เชื่อมด้วยบทบาทที่ข้าม RLS จึง**ตรวจสมาชิก/เจ้าของทรัพยากรในโค้ดทุกครั้ง** ส่วน RLS ปิดทางเข้าตรงจากเบราว์เซอร์ (PostgREST + anon key) อีกชั้นหนึ่ง

### ตารางหลัก (`supabase/migrations/0001_schema.sql`)

| กลุ่ม | ตาราง |
|---|---|
| บัญชี | `profiles`, `groups` (max_members ≤ 5), `group_members`, `invitations` (เก็บเฉพาะ hash ของ token) |
| คลัง/ความถี่ | `topics` (คีย์หัวข้อมาตรฐาน + คำพ้อง), `exams`, `exam_sources`, `exam_sittings`, `topic_occurrences` (unique topic+sitting), `occurrence_evidence` |
| เกณฑ์ | `rubric_versions` (เก็บ stem + เกณฑ์ผ่านของเวอร์ชันด้วย), `rubric_items` (allowed_scores เช่น {5,2,0}, origin source/admin/ai_draft), `procedure_steps` (เงื่อนไขก่อน-หลัง), `meq_parts` |
| นำเข้า | `import_jobs`, `import_files` (unique group+sha256), `import_pages` (unique file+page), `import_chunks`, `import_drafts` (unique chunk+index) |
| ฝึก | `user_attempts` (rubric_version_id, exam_version, started_at, deadline_at, submitted_at, time_spent_seconds, is_overtime, status, mode), `attempt_parts`, `attempt_results` |

`0002_functions.sql` — trigger/ฟังก์ชัน · `0003_rls.sql` — RLS · `0004_storage.sql` — bucket + policy เสียง · `supabase/pglite/00_supabase_shim.sql` ใช้เฉพาะโหมดสาธิต (จำลอง `auth.uid()`, `storage.*`)

### ความถูกต้องที่ฐานข้อมูลบังคับ

| เรื่อง | กลไก |
|---|---|
| เพื่อนคนที่ 6 เข้าไม่ได้ | trigger `group_member_quota` ล็อกแถว `groups` (FOR UPDATE) ก่อนนับ — รับคำเชิญพร้อมกันก็ไม่เกิน; การสร้างคำเชิญนับ สมาชิก+คำเชิญค้าง อีกชั้น |
| ร่างโจทย์ AI ใช้ตรวจไม่ได้ | `app_start_attempt` ต้องมีเวอร์ชันสถานะ `approved` |
| ประวัติอ้าง Rubric เดิม | attempt เก็บ `rubric_version_id`; trigger ห้ามแก้ items/parts/steps ของเวอร์ชันที่ไม่ใช่ `ai_draft` — แก้ = เวอร์ชันใหม่ |
| ล็อกพาร์ท MEQ | `app_lock_part` ตรวจ `current_part` + `locked_at is null` ใน transaction เดียว แล้วจึงเปิดพาร์ทถัดไป |
| ร่างเก่าไม่ทับร่างใหม่ | `app_save_draft` รับเฉพาะ `seq` ที่ใหม่กว่า พาร์ทปัจจุบัน และก่อน deadline + 5 วินาที |
| หมดเวลาแม้ปิดหน้า | `app_sync_attempt` (เรียกก่อนอ่าน/เขียนทุกครั้ง) ส่ง MEQ ที่เลย deadline ด้วยร่างล่าสุดที่เซิร์ฟเวอร์ได้รับ |
| ส่งครั้งเดียว | `app_submit_meq` / `app_attach_audio` อัปเดตแบบมีเงื่อนไข `status = 'in_progress'` — ส่งซ้ำได้ผลเดิม |
| เริ่มซ้ำ / แท็บที่สอง | partial unique index หนึ่ง attempt ที่เปิดอยู่ต่อผู้ใช้ต่อข้อสอบ + `client_request_id` |
| ตรวจซ้ำไม่เกิดผลซ้ำ | `app_claim_grading` ให้สิทธิ์ตรวจ request เดียว (ลองใหม่ได้เมื่อ error หรือ lease หมด) |
| Camp/Mock ไม่เพิ่มยอด | trigger `evidence_source_kind` รับเฉพาะ `nl3_real`/`nl3_recall` ที่ปี/รอบตรงกับ sitting |

---

## 3. ตั้งค่า Supabase

1. สร้างโปรเจกต์ที่ https://supabase.com
2. คัดลอก `.env.example` เป็น `.env.local` แล้วใส่ค่า
   - `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_ANON_KEY` — Project Settings → API
   - `SUPABASE_SERVICE_ROLE_KEY` — Project Settings → API (เก็บเป็นความลับ)
   - `DATABASE_URL` — Project Settings → Database → Connection string (Transaction pooler)
   - `OWNER_EMAIL` — อีเมลของเจ้าของกลุ่ม
3. รัน migrations (สร้างตาราง ฟังก์ชัน RLS และ bucket `attempt-audio` แบบ private)

```bash
npm run db:migrate
```

   ทางเลือก: วางไฟล์ `supabase/migrations/0001…0004` ตามลำดับใน SQL Editor หรือใช้ `supabase db push`
4. Authentication → URL Configuration: ตั้ง Site URL เป็นโดเมนแอป และเพิ่ม `https://<โดเมน>/auth/callback` ใน Redirect URLs
5. Authentication → Providers → Email: เปิด Email (magic link) และเปิด «Allow new users to sign up» ไว้ เพราะผู้ถูกเชิญต้องสร้างบัญชีผ่านลิงก์อีเมลได้ — การเข้ากลุ่มยังถูกคุมด้วยคำเชิญ บัญชีที่ไม่มีคำเชิญเห็นแค่หน้า «ยังไม่อยู่ในกลุ่ม»

## 4. ตั้งค่า OpenAI

ใส่ `OPENAI_API_KEY` ใน `.env.local` (ฝั่งเซิร์ฟเวอร์เท่านั้น) — ปรับโมเดลได้ด้วย `OPENAI_TRANSCRIBE_MODEL`, `OPENAI_EVAL_MODEL`, `OPENAI_IMPORT_MODEL`
Route ที่เรียก OpenAI (`/api/attempts/[id]/grade`, `/api/admin/import/chunks/[id]/analyze`) ตรวจสิทธิ์ก่อนเสมอ และกันการเรียกซ้ำด้วย lease ในฐานข้อมูล

## 5. รัน local กับ Supabase จริง

```bash
npm run dev
```

## 6. สร้างเจ้าของกลุ่มและเชิญเพื่อน

1. ล็อกอินด้วยอีเมลที่ตรงกับ `OWNER_EMAIL` → ระบบสร้างกลุ่มและตั้งเป็นเจ้าของอัตโนมัติ
2. (ไม่บังคับ) หน้า «ตรวจและอนุมัติ» → «เพิ่มชุดสาธิต»
3. หน้า «สมาชิกและคำเชิญ» → «สร้างคำเชิญ» → คัดลอกลิงก์ (แสดงครั้งเดียว อายุ 7 วัน) ส่งให้เพื่อน
4. เพื่อนเปิดลิงก์ → ล็อกอินด้วยอีเมล → «รับคำเชิญ» — เมื่อครบ 5 คนจะสร้างคำเชิญหรือรับคำเชิญเพิ่มไม่ได้

## 7. ทดลองนำเข้า

หน้า «นำเข้าข้อสอบ» (เจ้าของเท่านั้น)
1. เลือก PDF หลายไฟล์พร้อมกัน (ไม่ต้อง ZIP) ระบุประเภทแหล่งข้อมูลและลิงก์ Drive รายไฟล์ได้ หรือวางข้อความ
2. เบราว์เซอร์ดึงข้อความรายหน้าด้วย pdf.js → ตรวจคุณภาพภาษาไทย (`src/lib/import/text-quality.ts`) → หน้าที่ว่าง/เพี้ยนเข้า OCR ไทย+อังกฤษ (tesseract.js) → OCR ไม่ผ่านจะติดสถานะ «หน้าที่ต้องตรวจ» ให้แก้ข้อความเอง
3. ส่งหน้าเป็นชุดละ 5 หน้า (upsert ตามเลขหน้า) → แบ่งงานย่อยละ 6 หน้า → Import analyst วิเคราะห์ทีละงานย่อย แสดงความคืบหน้ารายไฟล์/รายช่วงหน้า
4. ลองใหม่: ไฟล์เดิม (sha256 เดิม) ได้ record เดิมและทำต่อเฉพาะหน้าที่ขาด งานย่อยเดิมเขียนทับร่างเดิม — ไม่เกิดรายการซ้ำ
5. หน้า «ตรวจและอนุมัติ» แก้โจทย์/พาร์ท/Rubric/ระดับคะแนน/เงื่อนไขลำดับ แล้ว «อนุมัติโจทย์และรับรอง Rubric» หรือ «เข้าคลังเป็นร่าง»
6. หน้า «ยืนยันรอบสอบ» (การตัดสินใจแยกจากการอนุมัติ) — เลือก `ข้อสอบ NL3 จริง` หรือ `รวบรวมจากผู้สอบ` + ปี + รอบ แล้วยืนยัน

ไฟล์ตัวอย่างใน Drive ที่ใช้ออกแบบตัวตรวจคุณภาพข้อความ: `03_2566_MEQ_NL3_2023.pdf` (ไทยสระหาย + «รอบที่ 1 วันที่ 15 มกราคม 2566»), `Knee_Arthrocentesis.pdf` (5/2/0, เกณฑ์ผ่าน 70), `08_MED_ChestPain_เฉลย_อ.กอสิน.pdf` (Camp มช. 2568, 10 นาที) — ระบบ**ไม่เดาปี/รอบจากชื่อไฟล์** ใช้เฉพาะข้อความในเอกสาร

## 8. หน้า «ออกบ่อย» และเกณฑ์ป้าย

- นับจาก view `topic_frequency` = `count(distinct sitting)` ของรอบ NL3 ที่ `status = confirmed` และมีหลักฐานจาก `nl3_real`/`nl3_recall`
- หนึ่งหัวข้อ (คีย์มาตรฐาน) นับหนึ่งครั้งต่อรอบ — หลายไฟล์ในรอบเดียวกันเป็นหลักฐานหลายแถวของรายการเดียว
- ทราบแค่ปี → แสดงในคลังเป็น «ปี 2566 (ยังไม่ยืนยันรอบ)» แต่ไม่นับ
- **Must Know** = ออกในรอบที่ยืนยันแล้ว **≥ 3 รอบ** · **High Yield** = **2 รอบ** (`MUST_KNOW_MIN`, `HIGH_YIELD_MIN` ใน `src/lib/repo/frequency.ts`)
- เรียงตามจำนวนรอบ แล้วปีล่าสุด ดูได้ทั้งภาพรวมและแยกวอร์ด พร้อมไฟล์/หน้า/ข้อความอ้างอิง

## 9. การจับเวลา ล็อกคำตอบ และการส่ง

- `ExamTimerComponent` (`src/components/exam/exam-timer.tsx`) คำนวณ `deadline − (Date.now() + clockOffset)` ทุก 250 ms และทันทีเมื่อกลับมาที่แท็บ — ไม่คลาดเมื่อสลับแท็บ/จอดับ
- สถานะ: เตรียมตัว · อ่านโจทย์ · สอบ · หมดเวลา · เกินเวลา (Overtime) เสียงเตือนตอนเริ่ม / เหลือ 2 นาที / 1 นาที / หมดเวลา พร้อมข้อความและสี (เขียวอมฟ้า → อำพัน → แดง)
- ระบบเสียงเริ่มจากการแตะปุ่ม «เริ่ม» (รองรับข้อจำกัด autoplay ของ iPad) ถ้าเล่นไม่ได้จะแสดง «แตะเพื่อเปิด»
- OSCE: ขอสิทธิ์ไมค์ก่อนเริ่ม เริ่มอัดเมื่อเข้าช่วงสอบจริง โหมดสนามสอบหยุดและส่งทันที โหมด Overtime เตือนแล้วอัดต่อ
  ในโหมดสนามสอบ เซิร์ฟเวอร์ไม่นับ segment ที่เริ่มหลังเวลาที่กำหนด (แสดงเป็น «หลังหมดเวลา (ไม่นับคะแนน)»)
- ไฟล์เสียงที่อัปโหลดภายหลัง: `timing_source = uploaded_file` เวลาที่ใช้ = ความยาวไฟล์ แสดงแยกจากเวลาที่แอปจับ
- สลับภาษา/ธีมเป็น state ฝั่ง client + cookie — ไม่โหลดหน้าใหม่ จึงไม่รีเซ็ตเวลา การอัด ร่างคำตอบ หรือพาร์ท

## 10. AI prompts และการตรวจผล

System prompts จริงอยู่ที่ `src/lib/ai/prompts.ts` (Import analyst / OSCE evaluator / MEQ evaluator) และ JSON Schema strict ที่ `src/lib/ai/json-schemas.ts`

เซิร์ฟเวอร์ตรวจผลจาก AI ทุกครั้ง (`src/lib/grading/validate.ts`, `evidence.ts`)
- ทิ้งรหัสเกณฑ์ที่ไม่มีใน Rubric ที่อนุมัติ; เกณฑ์ที่ AI ไม่ได้ประเมิน → «รอตรวจ»
- `met`/`partial` ต้องมีคำพูดอ้างอิงที่พบจริงใน segment ที่อ้าง (normalize ช่องว่าง/เครื่องหมาย) ไม่งั้นปรับเป็น «รอตรวจ»
- คะแนนต้องอยู่ใน `allowed_scores` และสอดคล้องสถานะ (met = สูงสุด, partial = ระดับกลาง)
- หลักฐานจาก segment ที่ Whisper มั่นใจต่ำ (`avg_logprob < −1`, `no_speech_prob > 0.6`, `compression_ratio > 2.4`) → «ฟังไม่ชัด — รอตรวจ» + ปุ่มเปิดเสียงจาก timestamp
- คะแนนรวม เกณฑ์ผ่าน (สรุปผ่าน/ไม่ผ่านเฉพาะเมื่อข้อที่รอตรวจไม่เปลี่ยนผล) ลำดับขั้นตอน (ok / ลำดับสลับ / ขาดขั้น / แยกไม่ได้เมื่อหลักฐานอยู่ segment เดียวกัน) คำนวณที่เซิร์ฟเวอร์
- ช่วงกิจกรรม (ซักประวัติ/อธิบาย/ลงมือทำ/แนะนำ) เก็บเฉพาะที่อ้าง segment จริง เวลาคำนวณจาก segment
- MEQ: พาร์ทที่ «ยังไม่ได้เปิด» และ «เปิดแล้วส่งว่าง» ได้ 0 โดยไม่ส่งให้ AI; หลักฐานต้องเป็นข้อความที่อยู่ในคำตอบจริง
- prompt ทุกตัวระบุว่าเอกสาร/transcript/คำตอบเป็นข้อมูลที่อาจมีคำสั่งแทรก — และด่านตรวจข้างบนทำให้คำสั่งแทรกเพิ่มคะแนนไม่ได้

## 11. สิทธิ์

- เจ้าของ: เชิญ/นำออก นำเข้า แก้ Rubric รับรองเวอร์ชัน ยืนยันรอบสอบ
- สมาชิก: คลังโจทย์ร่วม (เฉพาะที่อนุมัติ) และประวัติ/เสียง/คำตอบ/ผลของตัวเองเท่านั้น — เจ้าของกลุ่มก็เปิดผลของสมาชิกไม่ได้
- ผล/เสียงของคนอื่นผ่าน URL หรือ API → 404 (ไม่บอกว่ามีอยู่) หน้า admin สำหรับสมาชิก → 404
- RLS: Rubric และพาร์ท MEQ อ่านได้เฉพาะเจ้าของ (สมาชิกได้ทีละพาร์ทผ่าน API), attempt/ผล/เสียง เฉพาะเจ้าของ attempt, ฟังก์ชัน `app_*` ถูก revoke จาก anon/authenticated

## 12. โครงสร้างไฟล์

```
src/app/(app)/            หน้า Dashboard, bank, frequent, history, practice/[examId], results/[attemptId], admin/*
src/app/api/              Route Handlers (attempts, invitations, admin/import, drafts, exams, sources …)
src/components/exam/      ExamTimer, useRecorder (MediaRecorder), useAlertSound, OSCE/MEQ practice
src/components/results/   หน้าผล OSCE/MEQ (Checklist, ลำดับ, การใช้เวลา, transcript, เล่นเสียงจาก timestamp)
src/components/admin/     Import, Review/Editor, Sittings, Members
src/lib/repo/             คำสั่ง SQL ตามโดเมน · src/lib/grading/  ตรวจหลักฐาน/คะแนน · src/lib/ai/  OpenAI + prompts + ตัวจำลอง
src/lib/i18n/dict.ts      ข้อความ UI ไทย/อังกฤษ (type บังคับให้ครบทั้งสองภาษา)
supabase/migrations/      SQL migrations · tests/  vitest (unit + integration บน PGlite)
```

---

## 13. สรุปผลการตรวจสอบ (29 พ.ย. 2569)

### ผ่านการทดสอบจริง

| สิ่งที่ทดสอบ | วิธี |
|---|---|
| `tsc --noEmit`, `eslint`, `next build` (production) | ผ่าน |
| 18 tests (vitest) | unit: ตัวตรวจคุณภาพข้อความไทย (ใช้ข้อความจริงจากไฟล์ Drive), ตรวจ quote/คะแนน/รหัสแปลกปลอม, คะแนนรวมและผ่าน/ไม่ผ่าน, ลำดับขั้นตอน, MEQ ยังไม่เปิด vs ว่าง · integration บน migrations จริง (PGlite): โควตา (คนที่ 6 + รับพร้อมกัน), RLS ข้ามผู้ใช้ (attempt/ผล/Rubric/พาร์ท/เสียง), ล็อกพาร์ท/ร่างเก่า/หมดเวลา/ส่งซ้ำ, ตรวจ 5/2/0 + ลำดับ, Rubric versioning, ความถี่ (หลายไฟล์รอบเดียว = 1, Camp/สาธิตไม่นับ), นำเข้าซ้ำไม่ซ้ำ |
| API จริงบน production server | อัปโหลด WAV → ส่งครั้งเดียว → ตรวจครั้งเดียว; สมาชิกอื่นเปิดผล/เสียง/สถานะ → 404; ไม่ล็อกอิน → 401; เพื่อนคนที่ 5 เข้าได้, ลิงก์ซ้ำ → INVITE_USED, คำเชิญที่ 6 → GROUP_FULL; สมาชิกเรียก admin → 403/404 |
| เบราว์เซอร์ (production build) | OSCE อัดเสียงด้วย MediaRecorder จริง (ใช้ stream สังเคราะห์แทนไมค์เพราะ pane บล็อกไมค์) ทั้งโหมดสนามสอบ (หมดเวลา → หยุดอัด อัปโหลด ตรวจเองที่ 01:00 และ segment หลังเวลาไม่ถูกนับ), โหมดอ่านโจทย์ → «เริ่มสอบเลย», Overtime (+00:04 → ส่ง → เวลา 01:10 ติดป้ายเกินเวลา); MEQ ล็อกพาร์ท 1 → พาร์ท 2 → หมดเวลาขณะพิมพ์ → ส่งอัตโนมัติพร้อมข้อความล่าสุด → ผล «ยังไม่ได้เปิด» พาร์ท 3, attempt เดียว; รีเฟรชระหว่าง MEQ → deadline และร่างเดิม; เปิดหน้าใหม่หลังหมดเวลา → เซิร์ฟเวอร์ส่งให้แล้ว; สลับ TH/EN และ Light/Night ระหว่างอัดเสียงและระหว่างพิมพ์ → เวลา/การอัด/ร่าง/พาร์ทต่อเนื่อง; นำเข้า PDF 2 หน้า (text layer + หน้าว่างเข้า OCR → หน้าที่ต้องตรวจ) → นำเข้าซ้ำ «ทำต่อจากเดิม» → อนุมัติ → ยืนยันรอบ 2566/1 → หน้าออกบ่อยนับ 1 |
| Layout | โหลดทุกหน้าสมาชิก 8 หน้า × TH/EN × Light/Night × กว้าง 1280/1024/768 (96 ครั้ง): `lang` และธีมถูกตั้งแต่ HTML แรก ไม่มี scroll แนวนอน; ภาพหน้าผล iPad แนวตั้ง EN/Light และ MEQ iPad แนวนอน TH/Night |

### ยังต้องตรวจด้วย credentials หรืออุปกรณ์จริง

- **Supabase จริง**: `npm run db:migrate` บนโปรเจกต์จริง (ทดสอบแล้วบน PGlite/Postgres 17 เท่านั้น), magic link + `/auth/callback`, การอัปโหลด/ดาวน์โหลดเสียงผ่าน Storage, RLS ผ่าน PostgREST จริง
- **OpenAI จริง**: ยังไม่ได้เรียก Whisper/GPT-4o (ไม่มี key ในการทดสอบ) — โค้ดผ่าน type check กับ SDK v7 แต่ต้องลองกับเสียงไทยปนศัพท์แพทย์จริงเพื่อดูคุณภาพ transcript, ค่า threshold ความมั่นใจต่ำ และความเข้มงวดของ prompt
- **ไมโครโฟนจริงและ iPad จริง**: เสียงเตือน/autoplay บน Safari iPad, MediaRecorder แบบ `audio/mp4` ของ Safari, คีย์บอร์ดบนจอขณะพิมพ์ MEQ (ใช้ `interactive-widget=resizes-content` + sticky timer แต่ยังไม่ได้ลองบนเครื่อง)
- **OCR ภาษาไทยกับ PDF สแกนจริง**: ทดสอบแล้วว่าเส้นทาง OCR ทำงานและติดสถานะหน้าที่ล้มเหลว แต่ยังไม่ได้วัดความแม่นยำกับไฟล์สแกนจริงใน Drive (tesseract.js โหลดข้อมูลภาษาจาก CDN ครั้งแรก)
- PDF ขนาดใหญ่มาก (เช่น 100+ MB ใน Drive) ประมวลผลในเบราว์เซอร์ — ควรลองบน iPad/คอมพิวเตอร์ของผู้ดูแลว่าหน่วยความจำพอ

## 14. ข้อจำกัดที่ทราบ

- โหมดสาธิตใช้ cookie เลือกผู้ใช้โดยไม่มีรหัสผ่าน — สำหรับทดลองในเครื่องเท่านั้น (โหมด Supabase ปิด route นี้)
- PGlite เป็นการเชื่อมต่อเดียว เหมาะกับการสาธิต ไม่ใช่ production
- ตัวจำลองตรวจได้แค่คำสำคัญ และใช้ transcript ตัวอย่างแทนเสียงจริง (ติดป้ายทุกที่)
- การแปลโจทย์/Rubric เป็นอังกฤษแก้ได้บนเวอร์ชันที่รับรองแล้วโดยไม่สร้างเวอร์ชันใหม่ (ไม่กระทบคะแนน) ส่วนเนื้อหาไทยต้องสร้างเวอร์ชันใหม่
