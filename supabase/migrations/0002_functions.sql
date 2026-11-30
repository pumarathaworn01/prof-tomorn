-- Prof.Tomorn — trigger และฟังก์ชันที่ต้องทำแบบ atomic ในฐานข้อมูล
-- ฟังก์ชัน app_* ถูกเรียกจาก Route Handler ฝั่งเซิร์ฟเวอร์เท่านั้น (revoke จาก anon/authenticated ใน 0003)

-- ระยะผ่อนผันหลัง deadline สำหรับข้อความที่ส่งออกจากหน้าเว็บตอนหมดเวลาพอดี (ชดเชย network latency)
create or replace function app_grace() returns interval language sql immutable as $$ select interval '5 seconds' $$;

-- ================= โควตาสมาชิก =================
-- ล็อกแถว groups ด้วย FOR UPDATE ก่อนนับ ทำให้การรับคำเชิญพร้อมกันหลายคนต้องเข้าคิวทีละราย
-- จึงไม่มีทางที่สมาชิกเกิน max_members แม้กดรับพร้อมกัน
create or replace function trg_group_member_quota() returns trigger language plpgsql as $$
declare v_max int; v_count int;
begin
  if new.role <> 'member' then return new; end if;
  select max_members into v_max from groups where id = new.group_id for update;
  select count(*) into v_count from group_members where group_id = new.group_id and role = 'member';
  if v_count >= v_max then
    raise exception 'GROUP_FULL' using errcode = 'P0001';
  end if;
  return new;
end $$;
create trigger group_member_quota before insert on group_members
  for each row execute function trg_group_member_quota();

-- รับคำเชิญ: idempotent — รับซ้ำได้ผลเดิม ไม่เพิ่มสมาชิกซ้ำ
create or replace function app_accept_invitation(p_token_hash text, p_user uuid) returns jsonb language plpgsql as $$
declare v_inv invitations; v_existing group_members;
begin
  select * into v_inv from invitations where token_hash = p_token_hash for update;
  if not found then raise exception 'INVITE_NOT_FOUND' using errcode = 'P0001'; end if;

  select * into v_existing from group_members where user_id = p_user;
  if found then
    if v_existing.group_id = v_inv.group_id then
      return jsonb_build_object('status', 'already_member', 'group_id', v_inv.group_id);
    end if;
    raise exception 'ALREADY_IN_OTHER_GROUP' using errcode = 'P0001';
  end if;

  if v_inv.status = 'revoked' then raise exception 'INVITE_REVOKED' using errcode = 'P0001'; end if;
  if v_inv.status = 'accepted' then raise exception 'INVITE_USED' using errcode = 'P0001'; end if;
  if v_inv.expires_at < now() then raise exception 'INVITE_EXPIRED' using errcode = 'P0001'; end if;

  -- trigger quota จะ raise GROUP_FULL ถ้าเต็ม ทั้ง transaction จะ rollback คำเชิญยังเป็น pending
  insert into group_members (group_id, user_id, role) values (v_inv.group_id, p_user, 'member');
  update invitations set status = 'accepted', accepted_by = p_user, accepted_at = now() where id = v_inv.id;
  return jsonb_build_object('status', 'joined', 'group_id', v_inv.group_id);
end $$;

-- ================= ความถูกต้องของหลักฐานความถี่ =================
create or replace function trg_occurrence_requires_confirmed() returns trigger language plpgsql as $$
declare v_status text; v_gid uuid;
begin
  select status, group_id into v_status, v_gid from exam_sittings where id = new.sitting_id;
  if v_status <> 'confirmed' then raise exception 'SITTING_NOT_CONFIRMED' using errcode = 'P0001'; end if;
  if v_gid <> new.group_id then raise exception 'GROUP_MISMATCH' using errcode = 'P0001'; end if;
  return new;
end $$;
create trigger occurrence_requires_confirmed before insert or update on topic_occurrences
  for each row execute function trg_occurrence_requires_confirmed();

-- หลักฐานที่ผูกกับรอบสอบต้องเป็นข้อสอบจริง/recall และปี-รอบตรงกัน
-- Camp, Mock, ชีทติว ผูกไม่ได้ จึงไม่มีทางเพิ่มยอดออกบ่อย
create or replace function trg_evidence_source_kind() returns trigger language plpgsql as $$
declare v_src exam_sources; v_sit exam_sittings;
begin
  select * into v_src from exam_sources where id = new.source_id;
  select s.* into v_sit from exam_sittings s join topic_occurrences o on o.sitting_id = s.id where o.id = new.occurrence_id;
  if v_src.source_type not in ('nl3_real', 'nl3_recall') then
    raise exception 'SOURCE_NOT_REAL_EXAM' using errcode = 'P0001';
  end if;
  if v_src.year_be is distinct from v_sit.year_be or v_src.round_no is distinct from v_sit.round_no then
    raise exception 'SOURCE_SITTING_MISMATCH' using errcode = 'P0001';
  end if;
  if v_src.group_id <> v_sit.group_id then raise exception 'GROUP_MISMATCH' using errcode = 'P0001'; end if;
  return new;
end $$;
create trigger evidence_source_kind before insert or update on occurrence_evidence
  for each row execute function trg_evidence_source_kind();

-- ยืนยันว่าแหล่งข้อมูลนี้คือข้อสอบ NL3 ปี/รอบที่ระบุ แล้วผูกหัวข้อเข้ากับรอบนั้น
-- เรียกซ้ำได้: sitting / occurrence ใช้ upsert และ evidence มี primary key กันซ้ำ
create or replace function app_confirm_occurrence(
  p_source uuid, p_owner uuid, p_year int, p_round int, p_source_type text, p_note text
) returns jsonb language plpgsql as $$
declare v_src exam_sources; v_topic uuid; v_sitting uuid; v_occ uuid;
begin
  select * into v_src from exam_sources where id = p_source for update;
  if not found then raise exception 'SOURCE_NOT_FOUND' using errcode = 'P0001'; end if;
  if not exists (select 1 from groups where id = v_src.group_id and owner_id = p_owner) then
    raise exception 'FORBIDDEN' using errcode = 'P0001';
  end if;
  if p_source_type not in ('nl3_real', 'nl3_recall') then raise exception 'SOURCE_NOT_REAL_EXAM' using errcode = 'P0001'; end if;
  select e.topic_id into v_topic from exams e where e.id = v_src.exam_id;
  if v_topic is null then raise exception 'EXAM_HAS_NO_TOPIC' using errcode = 'P0001'; end if;
  if exists (select 1 from exams where id = v_src.exam_id and is_demo) then
    raise exception 'DEMO_NOT_COUNTABLE' using errcode = 'P0001';
  end if;

  update exam_sources set source_type = p_source_type, year_be = p_year, round_no = p_round,
    evidence_note = coalesce(p_note, evidence_note) where id = p_source;

  insert into exam_sittings (group_id, year_be, round_no, status, confirmed_by, confirmed_at, evidence_note)
  values (v_src.group_id, p_year, p_round, 'confirmed', p_owner, now(), p_note)
  on conflict (group_id, exam_kind, year_be, round_no)
    do update set status = 'confirmed',
                  confirmed_by = coalesce(exam_sittings.confirmed_by, excluded.confirmed_by),
                  confirmed_at = coalesce(exam_sittings.confirmed_at, excluded.confirmed_at)
  returning id into v_sitting;

  insert into topic_occurrences (group_id, topic_id, sitting_id) values (v_src.group_id, v_topic, v_sitting)
  on conflict (topic_id, sitting_id) do update set topic_id = excluded.topic_id
  returning id into v_occ;

  insert into occurrence_evidence (occurrence_id, source_id, linked_by) values (v_occ, p_source, p_owner)
  on conflict do nothing;

  return jsonb_build_object('sitting_id', v_sitting, 'occurrence_id', v_occ);
end $$;

-- ความถี่คำนวณจากฐานข้อมูลเท่านั้น: นับรอบสอบที่ยืนยันแล้วแบบ distinct
create view topic_frequency with (security_invoker = true) as
select
  t.id as topic_id, t.group_id, t.key, t.name_th, t.name_en, t.ward,
  count(distinct s.id)::int as sitting_count,
  array_agg(distinct (s.year_be::text || '/' || s.round_no::text)) as sittings,
  min(s.year_be) as first_year, max(s.year_be) as last_year
from topics t
join topic_occurrences o on o.topic_id = t.id
join exam_sittings s on s.id = o.sitting_id and s.status = 'confirmed'
where exists (
  select 1 from occurrence_evidence ev join exam_sources src on src.id = ev.source_id
  where ev.occurrence_id = o.id and src.source_type in ('nl3_real', 'nl3_recall')
)
group by t.id;

-- ================= ความคงที่ของเวอร์ชัน Rubric =================
-- เวอร์ชันที่ไม่ใช่ ai_draft แก้เนื้อหาไม่ได้ ต้องสร้างเวอร์ชันใหม่ เพื่อให้ประวัติอ้าง Rubric เดิมได้เสมอ
create or replace function trg_rubric_child_immutable() returns trigger language plpgsql as $$
declare v_status text; v_vid uuid;
begin
  v_vid := coalesce(new.version_id, old.version_id);
  select status into v_status from rubric_versions where id = v_vid;
  -- v_status เป็น null เมื่อเวอร์ชันแม่กำลังถูกลบแบบ cascade (ซึ่ง trigger ของเวอร์ชันอนุญาตเฉพาะ ai_draft)
  if v_status is not null and v_status <> 'ai_draft' then
    -- อนุญาตเฉพาะการแก้/รับรองคำแปลภาษาอังกฤษ ซึ่งไม่กระทบการให้คะแนน
    if tg_op = 'UPDATE' and tg_table_name = 'rubric_items'
       and (to_jsonb(new) - 'text_en' - 'text_en_approved') = (to_jsonb(old) - 'text_en' - 'text_en_approved') then
      return new;
    end if;
    if tg_op = 'UPDATE' and tg_table_name = 'meq_parts'
       and (to_jsonb(new) - 'reveal_text_en' - 'question_en' - 'en_approved')
         = (to_jsonb(old) - 'reveal_text_en' - 'question_en' - 'en_approved') then
      return new;
    end if;
    raise exception 'RUBRIC_VERSION_LOCKED' using errcode = 'P0001';
  end if;
  if tg_op = 'DELETE' then return old; end if;
  return new;
end $$;
create trigger rubric_items_immutable before insert or update or delete on rubric_items
  for each row execute function trg_rubric_child_immutable();
create trigger meq_parts_immutable before insert or update or delete on meq_parts
  for each row execute function trg_rubric_child_immutable();
create trigger procedure_steps_immutable before insert or update or delete on procedure_steps
  for each row execute function trg_rubric_child_immutable();

create or replace function trg_rubric_version_immutable() returns trigger language plpgsql as $$
begin
  if tg_op = 'DELETE' then
    if old.status <> 'ai_draft' or exists (select 1 from user_attempts where rubric_version_id = old.id) then
      raise exception 'RUBRIC_VERSION_LOCKED' using errcode = 'P0001';
    end if;
    return old;
  end if;
  if old.status <> 'ai_draft' then
    if new.stem is distinct from old.stem or new.pass_score is distinct from old.pass_score
       or new.version_no <> old.version_no or new.exam_id <> old.exam_id then
      raise exception 'RUBRIC_VERSION_LOCKED' using errcode = 'P0001';
    end if;
    if old.status = 'retired' and new.status <> 'retired' then
      raise exception 'RUBRIC_VERSION_LOCKED' using errcode = 'P0001';
    end if;
    if old.status = 'approved' and new.status = 'ai_draft' then
      raise exception 'RUBRIC_VERSION_LOCKED' using errcode = 'P0001';
    end if;
  end if;
  return new;
end $$;
create trigger rubric_versions_immutable before update or delete on rubric_versions
  for each row execute function trg_rubric_version_immutable();

-- รับรองเวอร์ชัน: เวอร์ชันเดิมเป็น retired และชี้ exam ไปเวอร์ชันใหม่ใน transaction เดียว
create or replace function app_approve_version(p_version uuid, p_owner uuid) returns void language plpgsql as $$
declare v_exam uuid; v_gid uuid;
begin
  select rv.exam_id, e.group_id into v_exam, v_gid from rubric_versions rv join exams e on e.id = rv.exam_id where rv.id = p_version for update of rv;
  if not exists (select 1 from groups where id = v_gid and owner_id = p_owner) then
    raise exception 'FORBIDDEN' using errcode = 'P0001';
  end if;
  if not exists (select 1 from rubric_items where version_id = p_version) then
    raise exception 'RUBRIC_EMPTY' using errcode = 'P0001';
  end if;
  update rubric_versions set status = 'retired' where exam_id = v_exam and status = 'approved' and id <> p_version;
  update rubric_versions set status = 'approved', approved_by = p_owner, approved_at = now()
    where id = p_version and status = 'ai_draft';
  update exams set current_version_id = p_version, status = 'approved', updated_at = now() where id = v_exam;
end $$;

-- ================= Attempt: เริ่ม / ซิงก์สถานะ / ร่าง / ล็อกพาร์ท / ส่ง =================

-- ซิงก์สถานะตามเวลาเซิร์ฟเวอร์ (เรียกทุกครั้งก่อนอ่านหรือเขียน attempt)
-- 1) ช่วงอ่านโจทย์หมดแล้วแต่ client ไม่ได้แจ้ง → เริ่มช่วงสอบ ณ เวลาที่ช่วงอ่านควรจบ
-- 2) MEQ เลย deadline + grace → ส่งอัตโนมัติด้วยร่างล่าสุดที่เซิร์ฟเวอร์ได้รับ
create or replace function app_sync_attempt(p_attempt uuid) returns user_attempts language plpgsql as $$
declare a user_attempts; v_begin timestamptz;
begin
  select * into a from user_attempts where id = p_attempt for update;
  if not found then return null; end if;

  if a.status = 'reading' and now() >= a.created_at + make_interval(secs => a.reading_seconds) then
    v_begin := a.created_at + make_interval(secs => a.reading_seconds);
    update user_attempts set status = 'in_progress', started_at = v_begin,
      deadline_at = v_begin + make_interval(secs => duration_seconds),
      current_part = case when format = 'MEQ' then 1 else null end
    where id = a.id returning * into a;
    if a.format = 'MEQ' then
      insert into attempt_parts (attempt_id, part_no, opened_at) values (a.id, 1, v_begin) on conflict do nothing;
    end if;
  end if;

  if a.format = 'MEQ' and a.status = 'in_progress' and now() > a.deadline_at + app_grace() then
    -- ล็อกพาร์ทที่ค้างอยู่ด้วยร่างล่าสุดที่บันทึกก่อนหมดเวลา
    update attempt_parts set final_answer = draft, locked_at = a.deadline_at, lock_reason = 'server_timeout',
      time_spent_seconds = greatest(0, extract(epoch from (a.deadline_at - opened_at))::int)
    where attempt_id = a.id and locked_at is null;
    update user_attempts set status = 'submitted', submitted_at = a.deadline_at, submit_reason = 'server_timeout',
      time_spent_seconds = duration_seconds, timing_source = 'app_timer'
    where id = a.id returning * into a;
  end if;
  return a;
end $$;

create or replace function app_start_attempt(
  p_user uuid, p_exam uuid, p_mode text, p_duration int, p_reading int, p_client_request_id text
) returns user_attempts language plpgsql as $$
declare a user_attempts; v_exam exams; v_ver rubric_versions; v_gid uuid; v_status text;
begin
  -- กดเริ่มซ้ำด้วย request id เดิม (เช่น retry หลังเน็ตหลุด) ได้ attempt เดิม
  select * into a from user_attempts where user_id = p_user and client_request_id = p_client_request_id;
  if found then return app_sync_attempt(a.id); end if;

  select group_id into v_gid from group_members where user_id = p_user;
  if v_gid is null then raise exception 'NOT_A_MEMBER' using errcode = 'P0001'; end if;
  select * into v_exam from exams where id = p_exam and group_id = v_gid and status = 'approved';
  if not found then raise exception 'EXAM_NOT_AVAILABLE' using errcode = 'P0001'; end if;
  select * into v_ver from rubric_versions where id = v_exam.current_version_id and status = 'approved';
  if not found then raise exception 'RUBRIC_NOT_APPROVED' using errcode = 'P0001'; end if;
  if v_exam.format = 'MEQ' and p_mode <> 'field' then raise exception 'MODE_NOT_ALLOWED' using errcode = 'P0001'; end if;

  -- attempt ที่ยังเปิดอยู่: กลับไปทำต่อด้วย deadline เดิม
  -- ยกเว้น OSCE ที่หมดเวลาเกิน 10 นาทีโดยไม่มีไฟล์เสียง → ปิดเป็น abandoned แล้วเริ่มใหม่
  select * into a from user_attempts where user_id = p_user and exam_id = p_exam and status in ('reading', 'in_progress') for update;
  if found then
    a := app_sync_attempt(a.id);
    if a.format = 'OSCE' and a.audio_path is null and a.deadline_at is not null
       and now() > a.deadline_at + interval '10 minutes' then
      update user_attempts set status = 'abandoned' where id = a.id;
    elsif a.status in ('reading', 'in_progress') then
      return a;
    end if;
  end if;

  v_status := case when p_mode = 'upload' or p_reading = 0 then 'in_progress' else 'reading' end;
  insert into user_attempts (
    user_id, group_id, exam_id, rubric_version_id, exam_version, format, mode, status,
    reading_seconds, duration_seconds, started_at, deadline_at, current_part, timing_source, client_request_id
  ) values (
    p_user, v_gid, p_exam, v_ver.id, v_ver.version_no, v_exam.format, p_mode, v_status,
    case when p_mode = 'upload' then 0 else p_reading end, p_duration,
    case when v_status = 'in_progress' then now() end,
    case when v_status = 'in_progress' and p_mode <> 'upload' then now() + make_interval(secs => p_duration) end,
    case when v_exam.format = 'MEQ' and v_status = 'in_progress' then 1 end,
    case when p_mode = 'upload' then 'uploaded_file' else 'app_timer' end,
    p_client_request_id
  ) on conflict do nothing returning * into a;

  if a.id is null then
    -- แพ้ race กับอีกแท็บที่เริ่มพร้อมกัน → คืน attempt ที่อีกแท็บสร้าง
    select * into a from user_attempts where user_id = p_user and exam_id = p_exam and status in ('reading', 'in_progress');
    return a;
  end if;
  if a.format = 'MEQ' and a.status = 'in_progress' then
    insert into attempt_parts (attempt_id, part_no, opened_at) values (a.id, 1, a.started_at) on conflict do nothing;
  end if;
  return a;
end $$;

-- ผู้ใช้กด "เริ่มสอบ" ก่อนช่วงอ่านโจทย์จบ
create or replace function app_begin_exam(p_attempt uuid, p_user uuid) returns user_attempts language plpgsql as $$
declare a user_attempts;
begin
  a := app_sync_attempt(p_attempt);
  if a.id is null or a.user_id <> p_user then raise exception 'NOT_FOUND' using errcode = 'P0001'; end if;
  if a.status <> 'reading' then return a; end if;  -- เริ่มไปแล้ว: idempotent
  update user_attempts set status = 'in_progress', started_at = now(),
    deadline_at = now() + make_interval(secs => duration_seconds),
    current_part = case when format = 'MEQ' then 1 else null end
  where id = a.id and status = 'reading' returning * into a;
  if a.format = 'MEQ' then
    insert into attempt_parts (attempt_id, part_no, opened_at) values (a.id, 1, a.started_at) on conflict do nothing;
  end if;
  return a;
end $$;

-- บันทึกร่าง MEQ: รับเฉพาะพาร์ทปัจจุบันที่ยังไม่ล็อก, ก่อน deadline + grace, และ seq ใหม่กว่าที่มี
-- (seq กันร่างเก่าที่มาถึงช้ากว่าเขียนทับร่างใหม่)
create or replace function app_save_draft(p_attempt uuid, p_user uuid, p_part int, p_text text, p_seq bigint)
returns text language plpgsql as $$
declare a user_attempts; v_rows int;
begin
  a := app_sync_attempt(p_attempt);
  if a.id is null or a.user_id <> p_user then raise exception 'NOT_FOUND' using errcode = 'P0001'; end if;
  if a.status <> 'in_progress' then return 'closed'; end if;
  if a.current_part is distinct from p_part then return 'locked'; end if;
  if now() > a.deadline_at + app_grace() then return 'expired'; end if;
  update attempt_parts set draft = p_text, draft_seq = p_seq, draft_saved_at = now()
    where attempt_id = a.id and part_no = p_part and locked_at is null and draft_seq < p_seq;
  get diagnostics v_rows = row_count;
  return case when v_rows = 1 then 'saved' else 'stale' end;
end $$;

-- ปิดงาน MEQ (ภายใน): ล็อกพาร์ทที่เปิดอยู่และเปลี่ยนสถานะเป็น submitted ครั้งเดียว
create or replace function app_finalize_meq(a user_attempts, p_reason text) returns user_attempts language plpgsql as $$
declare v_end timestamptz;
begin
  v_end := least(now(), a.deadline_at);
  update attempt_parts set final_answer = coalesce(final_answer, draft), locked_at = v_end,
    lock_reason = case when p_reason = 'user' then 'user' else p_reason end,
    time_spent_seconds = greatest(0, extract(epoch from (v_end - opened_at))::int)
  where attempt_id = a.id and locked_at is null;
  update user_attempts set status = 'submitted', submitted_at = now(), submit_reason = p_reason,
    time_spent_seconds = least(duration_seconds, greatest(0, extract(epoch from (v_end - started_at))::int))
  where id = a.id and status = 'in_progress' returning * into a;
  return a;
end $$;

-- ส่งพาร์ท MEQ: บันทึกคำตอบ ล็อกพาร์ทเดิม แล้วจึงเปิดพาร์ทถัดไป (ทั้งหมดใน transaction เดียว)
-- เรียกซ้ำ (double click / retry) จะไม่ล็อกซ้ำหรือข้ามพาร์ท เพราะเช็ก current_part = p_part
create or replace function app_lock_part(p_attempt uuid, p_user uuid, p_part int, p_answer text, p_reason text)
returns user_attempts language plpgsql as $$
declare a user_attempts; v_part attempt_parts; v_in_time boolean; v_has_next boolean;
begin
  a := app_sync_attempt(p_attempt);
  if a.id is null or a.user_id <> p_user then raise exception 'NOT_FOUND' using errcode = 'P0001'; end if;
  if a.format <> 'MEQ' then raise exception 'NOT_MEQ' using errcode = 'P0001'; end if;
  if a.status <> 'in_progress' or a.current_part is distinct from p_part then return a; end if;

  select * into v_part from attempt_parts where attempt_id = a.id and part_no = p_part for update;
  if v_part.locked_at is not null then return a; end if;

  v_in_time := now() <= a.deadline_at + app_grace();
  -- ข้อความที่มากับคำขอส่งพาร์ทรับเฉพาะเมื่อยังไม่เลยเวลา มิฉะนั้นใช้ร่างล่าสุดที่บันทึกไว้
  update attempt_parts set
    final_answer = case when v_in_time and p_answer is not null then p_answer else draft end,
    draft = case when v_in_time and p_answer is not null then p_answer else draft end,
    locked_at = least(now(), a.deadline_at),
    lock_reason = case when v_in_time then p_reason else 'server_timeout' end,
    time_spent_seconds = greatest(0, extract(epoch from (least(now(), a.deadline_at) - opened_at))::int)
  where attempt_id = a.id and part_no = p_part;

  v_has_next := exists (select 1 from meq_parts where version_id = a.rubric_version_id and part_no = p_part + 1);
  if v_has_next and now() < a.deadline_at and p_reason = 'user' then
    insert into attempt_parts (attempt_id, part_no, opened_at) values (a.id, p_part + 1, now()) on conflict do nothing;
    update user_attempts set current_part = p_part + 1 where id = a.id returning * into a;
  else
    a := app_finalize_meq(a, case when v_in_time and p_reason = 'user' then 'user' else 'timeout' end);
  end if;
  return a;
end $$;

-- ส่งทั้งชุด (ปุ่มส่ง หรือหมดเวลาขณะหน้าเปิดอยู่) — idempotent: ส่งซ้ำได้ผลเดิม
create or replace function app_submit_meq(p_attempt uuid, p_user uuid, p_part int, p_answer text, p_reason text)
returns user_attempts language plpgsql as $$
declare a user_attempts; v_in_time boolean;
begin
  a := app_sync_attempt(p_attempt);
  if a.id is null or a.user_id <> p_user then raise exception 'NOT_FOUND' using errcode = 'P0001'; end if;
  if a.status <> 'in_progress' then return a; end if;
  v_in_time := now() <= a.deadline_at + app_grace();
  if v_in_time and p_answer is not null and p_part = a.current_part then
    update attempt_parts set draft = p_answer where attempt_id = a.id and part_no = p_part and locked_at is null;
  end if;
  return app_finalize_meq(a, case when p_reason = 'user' and now() <= a.deadline_at then 'user' else 'timeout' end);
end $$;

-- แนบเสียง OSCE และส่ง attempt: ครั้งแรกเท่านั้นที่มีผล ส่งซ้ำได้ attempt เดิม
create or replace function app_attach_audio(p_attempt uuid, p_user uuid, p_path text, p_duration numeric, p_reason text)
returns user_attempts language plpgsql as $$
declare a user_attempts; v_elapsed int; v_spent int;
begin
  a := app_sync_attempt(p_attempt);
  if a.id is null or a.user_id <> p_user then raise exception 'NOT_FOUND' using errcode = 'P0001'; end if;
  if a.format <> 'OSCE' then raise exception 'NOT_OSCE' using errcode = 'P0001'; end if;
  if a.status <> 'in_progress' or a.audio_path is not null then return a; end if;

  if a.mode = 'upload' then
    -- ไฟล์ที่อัปโหลดภายหลัง: เวลาที่ใช้ = ความยาวไฟล์ (ระบุ timing_source แยกจากตัวจับเวลา)
    v_spent := ceil(coalesce(p_duration, 0))::int;
  else
    -- เวลาที่ใช้จริงไม่เกินเวลาที่ผ่านไปบนเซิร์ฟเวอร์ (กัน client รายงานเกินจริง)
    v_elapsed := greatest(0, extract(epoch from (now() - a.started_at))::int);
    v_spent := least(v_elapsed, ceil(coalesce(p_duration, v_elapsed))::int);
    if a.mode = 'field' then v_spent := least(v_spent, a.duration_seconds); end if;
  end if;

  update user_attempts set audio_path = p_path, audio_duration_seconds = p_duration,
    status = 'submitted', submitted_at = now(), submit_reason = p_reason,
    time_spent_seconds = v_spent,
    is_overtime = (a.mode in ('overtime', 'upload') and v_spent > a.duration_seconds)
  where id = a.id and status = 'in_progress' and audio_path is null returning * into a;
  if a.id is null then select * into a from user_attempts where id = p_attempt; end if;
  return a;
end $$;

-- จองงานตรวจ: ได้สิทธิ์ตรวจเพียง request เดียว (กันกดตรวจซ้ำแล้วได้ผลซ้ำ/เสียค่า API ซ้ำ)
-- ลองใหม่ได้เมื่อผลเดิมเป็น error หรือ lease หมดอายุ
create or replace function app_claim_grading(p_attempt uuid, p_user uuid) returns boolean language plpgsql as $$
declare a user_attempts; v_id uuid;
begin
  select * into a from user_attempts where id = p_attempt for update;
  if not found or a.user_id <> p_user then raise exception 'NOT_FOUND' using errcode = 'P0001'; end if;
  if a.status not in ('submitted', 'grading', 'error', 'needs_review', 'graded') then
    raise exception 'NOT_SUBMITTED' using errcode = 'P0001';
  end if;
  insert into attempt_results (attempt_id, status, lease_until) values (a.id, 'running', now() + interval '4 minutes')
  on conflict (attempt_id) do update set status = 'running', lease_until = now() + interval '4 minutes', error = null, updated_at = now()
    where attempt_results.status = 'error'
       or (attempt_results.status = 'running' and attempt_results.lease_until < now())
  returning id into v_id;
  if v_id is not null then
    update user_attempts set status = 'grading' where id = a.id;
    return true;
  end if;
  return false;
end $$;
