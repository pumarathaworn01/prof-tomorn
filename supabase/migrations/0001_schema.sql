-- Prof.Tomorn — โครงสร้างหลัก
-- ทุกตารางผูกกับ group_id เพื่อแยกกลุ่ม และใช้ text + check constraint แทน enum เพื่อให้แก้ไขง่าย

-- ---------- บัญชีและกลุ่ม ----------
create table profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  display_name text not null,
  email text,
  created_at timestamptz not null default now()
);

create table groups (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  owner_id uuid not null references auth.users(id),
  -- จำนวนเพื่อนสูงสุด (ไม่นับเจ้าของ) ล็อกเพดานไว้ที่ 5 ตามข้อกำหนด
  max_members int not null default 5 check (max_members between 1 and 5),
  created_at timestamptz not null default now(),
  unique (owner_id)
);

create table group_members (
  group_id uuid not null references groups(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  role text not null check (role in ('owner', 'member')),
  joined_at timestamptz not null default now(),
  primary key (group_id, user_id),
  -- หนึ่งคนอยู่ได้หนึ่งกลุ่ม เพื่อให้ "กลุ่มปัจจุบัน" ชัดเจน
  unique (user_id)
);
create unique index group_members_one_owner on group_members(group_id) where role = 'owner';

create table invitations (
  id uuid primary key default gen_random_uuid(),
  group_id uuid not null references groups(id) on delete cascade,
  email text,
  -- เก็บเฉพาะ hash ของ token ไม่เก็บ token จริง
  token_hash text not null unique,
  status text not null default 'pending' check (status in ('pending', 'accepted', 'revoked')),
  created_by uuid not null references auth.users(id),
  created_at timestamptz not null default now(),
  expires_at timestamptz not null default (now() + interval '7 days'),
  accepted_by uuid references auth.users(id),
  accepted_at timestamptz
);
create index invitations_group_idx on invitations(group_id, status);

-- ---------- หัวข้อ ข้อสอบ แหล่งที่มา ----------
create table topics (
  id uuid primary key default gen_random_uuid(),
  group_id uuid not null references groups(id) on delete cascade,
  -- คีย์หัวข้อมาตรฐาน เช่น 'asthma', 'knee-arthrocentesis' ใช้นับความถี่ร่วมกับรหัสรอบสอบ
  key text not null check (key ~ '^[a-z0-9][a-z0-9-]*$'),
  name_th text not null,
  name_en text,
  ward text not null check (ward in ('med', 'sx', 'obgyn', 'ped', 'ortho', 'psych', 'er', 'eye_ent')),
  synonyms text[] not null default '{}',
  created_at timestamptz not null default now(),
  unique (group_id, key)
);

create table exams (
  id uuid primary key default gen_random_uuid(),
  group_id uuid not null references groups(id) on delete cascade,
  topic_id uuid references topics(id) on delete set null,
  format text not null check (format in ('OSCE', 'MEQ')),
  ward text not null check (ward in ('med', 'sx', 'obgyn', 'ped', 'ortho', 'psych', 'er', 'eye_ent')),
  title text not null,
  title_en text,
  station_kind text check (station_kind in ('history', 'procedure', 'counselling', 'mixed')),
  default_minutes int not null default 10 check (default_minutes between 1 and 120),
  status text not null default 'draft' check (status in ('draft', 'approved', 'archived')),
  -- เวอร์ชันโจทย์+Rubric ที่เปิดใช้ปัจจุบัน (null = ยังไม่มีเวอร์ชันที่รับรอง)
  current_version_id uuid,
  -- ชุดสาธิต: เป็นโจทย์ฝึก ห้ามนับเป็นข้อสอบจริง
  is_demo boolean not null default false,
  created_by uuid references auth.users(id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index exams_group_idx on exams(group_id, format, ward, status);

create table exam_sittings (
  id uuid primary key default gen_random_uuid(),
  group_id uuid not null references groups(id) on delete cascade,
  exam_kind text not null default 'NL3' check (exam_kind = 'NL3'),
  year_be int not null check (year_be between 2540 and 2700),
  round_no int not null check (round_no between 1 and 4),
  sitting_date date,
  status text not null default 'unconfirmed' check (status in ('unconfirmed', 'confirmed')),
  evidence_note text,
  confirmed_by uuid references auth.users(id),
  confirmed_at timestamptz,
  unique (group_id, exam_kind, year_be, round_no)
);

create table exam_sources (
  id uuid primary key default gen_random_uuid(),
  group_id uuid not null references groups(id) on delete cascade,
  exam_id uuid references exams(id) on delete cascade,
  import_file_id uuid,
  file_name text not null,
  source_url text,
  drive_file_id text,
  -- nl3_real = ข้อสอบจริง, nl3_recall = รวบรวมจากผู้เข้าสอบ, camp/mock/tutor_sheet ไม่ถูกนับความถี่
  source_type text not null default 'unknown'
    check (source_type in ('nl3_real', 'nl3_recall', 'camp', 'mock', 'tutor_sheet', 'textbook', 'other', 'unknown')),
  -- ปี/รอบตามหลักฐานในเอกสาร (null = ระบุไม่ได้) ห้ามเดาจากชื่อไฟล์
  year_be int check (year_be between 2540 and 2700),
  round_no int check (round_no between 1 and 4),
  page_from int,
  page_to int,
  quote text,
  evidence_note text,
  created_at timestamptz not null default now()
);
create index exam_sources_exam_idx on exam_sources(exam_id);

create table topic_occurrences (
  id uuid primary key default gen_random_uuid(),
  group_id uuid not null references groups(id) on delete cascade,
  topic_id uuid not null references topics(id) on delete cascade,
  sitting_id uuid not null references exam_sittings(id) on delete cascade,
  created_at timestamptz not null default now(),
  -- หัวใจของการนับความถี่: หนึ่งหัวข้อ = หนึ่งครั้งต่อรอบสอบ ไม่ว่าจะมีกี่ไฟล์อ้างถึง
  unique (topic_id, sitting_id)
);

create table occurrence_evidence (
  occurrence_id uuid not null references topic_occurrences(id) on delete cascade,
  source_id uuid not null references exam_sources(id) on delete cascade,
  linked_by uuid references auth.users(id),
  linked_at timestamptz not null default now(),
  primary key (occurrence_id, source_id)
);

-- ---------- เวอร์ชันโจทย์/Rubric ----------
create table rubric_versions (
  id uuid primary key default gen_random_uuid(),
  exam_id uuid not null references exams(id) on delete cascade,
  version_no int not null,
  -- ai_draft = ร่างจาก AI ยังใช้ตรวจไม่ได้, approved = ผู้ดูแลรับรอง, retired = เลิกใช้ (ประวัติยังอ้างถึงได้)
  status text not null default 'ai_draft' check (status in ('ai_draft', 'approved', 'retired')),
  stem text not null,
  stem_en text,
  stem_en_approved boolean not null default false,
  pass_score numeric,
  pass_score_origin text check (pass_score_origin in ('source', 'admin')),
  notes text,
  created_by uuid references auth.users(id),
  created_at timestamptz not null default now(),
  approved_by uuid references auth.users(id),
  approved_at timestamptz,
  unique (exam_id, version_no)
);
alter table exams add constraint exams_current_version_fk
  foreign key (current_version_id) references rubric_versions(id) deferrable initially deferred;

create table rubric_items (
  id uuid primary key default gen_random_uuid(),
  version_id uuid not null references rubric_versions(id) on delete cascade,
  part_no int,                       -- MEQ: พาร์ทที่เกณฑ์นี้สังกัด, OSCE: null
  item_no int not null,
  code text not null,                -- รหัสเกณฑ์ที่ AI ต้องอ้างกลับ เช่น 'K3'
  text text not null,
  text_en text,
  text_en_approved boolean not null default false,
  -- ระดับคะแนนที่อนุญาต เช่น {5,2,0} หรือ {2,1,0}
  allowed_scores numeric[] not null check (array_length(allowed_scores, 1) >= 1),
  key_points text[] not null default '{}',
  -- ที่มาของเกณฑ์: source = ต้นฉบับ, admin = ผู้ดูแลเขียน, ai_draft = AI ร่าง
  origin text not null default 'source' check (origin in ('source', 'admin', 'ai_draft')),
  source_ref text,
  unique (version_id, code)
);
create index rubric_items_version_idx on rubric_items(version_id, part_no, item_no);

create table procedure_steps (
  id uuid primary key default gen_random_uuid(),
  version_id uuid not null references rubric_versions(id) on delete cascade,
  -- เงื่อนไขลำดับ: เกณฑ์ before_code ต้องเกิดก่อน after_code (เช่น ขอความยินยอมก่อนแทงเข็ม)
  before_code text not null,
  after_code text not null,
  rule_text text not null,
  rule_text_en text,
  unique (version_id, before_code, after_code),
  check (before_code <> after_code)
);

create table meq_parts (
  id uuid primary key default gen_random_uuid(),
  version_id uuid not null references rubric_versions(id) on delete cascade,
  part_no int not null check (part_no >= 1),
  reveal_text text,           -- ข้อมูลใหม่ที่เปิดเมื่อถึงพาร์ทนี้
  reveal_text_en text,
  question text not null,
  question_en text,
  en_approved boolean not null default false,
  unique (version_id, part_no)
);

-- ---------- การนำเข้า ----------
create table import_jobs (
  id uuid primary key default gen_random_uuid(),
  group_id uuid not null references groups(id) on delete cascade,
  created_by uuid not null references auth.users(id),
  label text,
  status text not null default 'extracting' check (status in ('extracting', 'analyzing', 'review', 'done', 'failed')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table import_files (
  id uuid primary key default gen_random_uuid(),
  job_id uuid not null references import_jobs(id) on delete cascade,
  group_id uuid not null references groups(id) on delete cascade,
  file_name text not null,
  sha256 text not null,
  page_count int not null default 0,
  source_url text,
  drive_file_id text,
  declared_source_type text not null default 'unknown'
    check (declared_source_type in ('nl3_real', 'nl3_recall', 'camp', 'mock', 'tutor_sheet', 'textbook', 'other', 'unknown')),
  status text not null default 'pending' check (status in ('pending', 'extracted', 'needs_review', 'analyzed', 'failed')),
  created_at timestamptz not null default now(),
  -- ไฟล์เดียวกัน (hash เดิม) ในกลุ่มเดียวกันนำเข้าซ้ำไม่ได้ ป้องกันรายการซ้ำเมื่อลองใหม่
  unique (group_id, sha256)
);

create table import_pages (
  file_id uuid not null references import_files(id) on delete cascade,
  page_no int not null,
  text text not null default '',
  method text not null check (method in ('text_layer', 'ocr', 'paste', 'manual')),
  quality text not null check (quality in ('ok', 'garbled', 'empty', 'ocr_failed', 'fixed')),
  quality_score numeric,
  updated_at timestamptz not null default now(),
  primary key (file_id, page_no)
);

create table import_chunks (
  id uuid primary key default gen_random_uuid(),
  file_id uuid not null references import_files(id) on delete cascade,
  page_from int not null,
  page_to int not null,
  status text not null default 'pending' check (status in ('pending', 'running', 'done', 'failed')),
  tries int not null default 0,
  error text,
  updated_at timestamptz not null default now(),
  unique (file_id, page_from, page_to)
);

create table import_drafts (
  id uuid primary key default gen_random_uuid(),
  job_id uuid not null references import_jobs(id) on delete cascade,
  chunk_id uuid not null references import_chunks(id) on delete cascade,
  draft_index int not null,
  payload jsonb not null,
  status text not null default 'pending' check (status in ('pending', 'approved', 'rejected')),
  ai_model text,
  is_simulated boolean not null default false,
  exam_id uuid references exams(id) on delete set null,
  reviewed_by uuid references auth.users(id),
  reviewed_at timestamptz,
  created_at timestamptz not null default now(),
  -- ลองวิเคราะห์ chunk เดิมซ้ำจะเขียนทับตำแหน่งเดิม ไม่สร้างร่างซ้ำ
  unique (chunk_id, draft_index)
);
alter table exam_sources add constraint exam_sources_import_file_fk
  foreign key (import_file_id) references import_files(id) on delete set null;

-- ---------- การฝึก ----------
create table user_attempts (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  group_id uuid not null references groups(id) on delete cascade,
  exam_id uuid not null references exams(id) on delete cascade,
  -- ผูกกับเวอร์ชันโจทย์+Rubric ตอนเริ่มฝึก แก้เกณฑ์ภายหลังไม่กระทบประวัติ
  rubric_version_id uuid not null references rubric_versions(id),
  exam_version int not null,
  format text not null check (format in ('OSCE', 'MEQ')),
  -- field = หยุดเมื่อหมดเวลา, overtime = อัดต่อจนผู้ใช้กดส่ง, upload = อัปโหลดไฟล์เสียงภายหลัง
  mode text not null default 'field' check (mode in ('field', 'overtime', 'upload')),
  status text not null default 'reading'
    check (status in ('reading', 'in_progress', 'submitted', 'grading', 'graded', 'needs_review', 'error', 'abandoned')),
  reading_seconds int not null default 0 check (reading_seconds between 0 and 600),
  duration_seconds int not null check (duration_seconds between 60 and 7200),
  created_at timestamptz not null default now(),
  started_at timestamptz,
  deadline_at timestamptz,
  submitted_at timestamptz,
  time_spent_seconds int,
  is_overtime boolean not null default false,
  submit_reason text check (submit_reason in ('user', 'timeout', 'server_timeout')),
  current_part int,
  audio_path text,
  audio_duration_seconds numeric,
  timing_source text check (timing_source in ('app_timer', 'uploaded_file')),
  client_request_id text,
  unique (user_id, client_request_id)
);
-- ห้ามมี attempt ที่ยังไม่ส่งซ้อนกันสำหรับข้อสอบเดียวกัน (กดเริ่มซ้ำ = กลับไป attempt เดิม)
create unique index user_attempts_one_active on user_attempts(user_id, exam_id) where status in ('reading', 'in_progress');
create index user_attempts_user_idx on user_attempts(user_id, created_at desc);

create table attempt_parts (
  attempt_id uuid not null references user_attempts(id) on delete cascade,
  part_no int not null,
  opened_at timestamptz not null default now(),
  locked_at timestamptz,
  time_spent_seconds int,
  draft text not null default '',
  draft_seq bigint not null default 0,
  draft_saved_at timestamptz,
  final_answer text,
  lock_reason text check (lock_reason in ('user', 'timeout', 'server_timeout')),
  primary key (attempt_id, part_no)
);

create table attempt_results (
  id uuid primary key default gen_random_uuid(),
  attempt_id uuid not null unique references user_attempts(id) on delete cascade,
  status text not null default 'running' check (status in ('running', 'graded', 'needs_review', 'error')),
  total_score numeric,
  max_score numeric,
  pass_score numeric,
  passed boolean,
  -- true เมื่อ transcript หรือคะแนนมาจากโหมดจำลอง (ไม่มี OpenAI key)
  is_simulated boolean not null default false,
  transcript jsonb,
  items jsonb not null default '[]',
  sequence_checks jsonb not null default '[]',
  activity_windows jsonb not null default '[]',
  summary text,
  model text,
  error text,
  lease_until timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
