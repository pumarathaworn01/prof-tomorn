-- Prof.Tomorn — MEQ แบบเดินหน้า/ย้อนกลับได้ (ตามที่เจ้าของกลุ่มขอ)
-- เดิม: ต้องกด «ส่งพาร์ท» ซึ่งล็อกพาร์ทนั้นถาวรก่อนเปิดพาร์ทถัดไป
-- ใหม่: กด «ถัดไป» เปิดพาร์ทถัดไปโดยไม่ล็อก, แก้คำตอบพาร์ทที่เปิดแล้วได้จนกว่าจะส่งทั้งข้อหรือหมดเวลา
-- พาร์ทที่ยังไม่เปิดยังไม่ออกจากเซิร์ฟเวอร์เหมือนเดิม (current_part = พาร์ทล่าสุดที่เปิด)

-- บันทึกร่างได้ทุกพาร์ทที่เปิดแล้วและยังไม่ล็อก
create or replace function app_save_draft(p_attempt uuid, p_user uuid, p_part int, p_text text, p_seq bigint)
returns text language plpgsql as $$
declare a user_attempts; v_rows int;
begin
  a := app_sync_attempt(p_attempt);
  if a.id is null or a.user_id <> p_user then raise exception 'NOT_FOUND' using errcode = 'P0001'; end if;
  if a.status <> 'in_progress' then return 'closed'; end if;
  if not exists (select 1 from attempt_parts where attempt_id = a.id and part_no = p_part and locked_at is null) then return 'locked'; end if;
  if now() > a.deadline_at + app_grace() then return 'expired'; end if;
  update attempt_parts set draft = p_text, draft_seq = p_seq, draft_saved_at = now()
    where attempt_id = a.id and part_no = p_part and locked_at is null and draft_seq < p_seq;
  get diagnostics v_rows = row_count;
  return case when v_rows = 1 then 'saved' else 'stale' end;
end $$;

-- เปิดพาร์ทถัดไปโดยไม่ล็อกพาร์ทปัจจุบัน (เปิดได้ทีละพาร์ทตามลำดับ และต้องยังไม่หมดเวลา)
create or replace function app_open_next_part(p_attempt uuid, p_user uuid)
returns user_attempts language plpgsql as $$
declare a user_attempts;
begin
  a := app_sync_attempt(p_attempt);
  if a.id is null or a.user_id <> p_user then raise exception 'NOT_FOUND' using errcode = 'P0001'; end if;
  if a.format <> 'MEQ' then raise exception 'NOT_MEQ' using errcode = 'P0001'; end if;
  if a.status <> 'in_progress' or now() >= a.deadline_at then return a; end if;
  if exists (select 1 from meq_parts where version_id = a.rubric_version_id and part_no = a.current_part + 1) then
    insert into attempt_parts (attempt_id, part_no, opened_at) values (a.id, a.current_part + 1, now()) on conflict do nothing;
    update user_attempts set current_part = a.current_part + 1 where id = a.id returning * into a;
  end if;
  return a;
end $$;

-- ส่งทั้งข้อ: ข้อความที่มากับคำขอใช้กับพาร์ทที่ระบุ (พาร์ทใดก็ได้ที่เปิดแล้ว) ถ้ายังไม่เลยเวลา
create or replace function app_submit_meq(p_attempt uuid, p_user uuid, p_part int, p_answer text, p_reason text)
returns user_attempts language plpgsql as $$
declare a user_attempts; v_in_time boolean;
begin
  a := app_sync_attempt(p_attempt);
  if a.id is null or a.user_id <> p_user then raise exception 'NOT_FOUND' using errcode = 'P0001'; end if;
  if a.status <> 'in_progress' then return a; end if;
  v_in_time := now() <= a.deadline_at + app_grace();
  if v_in_time and p_answer is not null and p_part is not null then
    update attempt_parts set draft = p_answer where attempt_id = a.id and part_no = p_part and locked_at is null;
  end if;
  return app_finalize_meq(a, case when p_reason = 'user' and now() <= a.deadline_at then 'user' else 'timeout' end);
end $$;

-- เรียกได้จากเซิร์ฟเวอร์ (service role) เท่านั้น เหมือนฟังก์ชัน app_* อื่น — กันผู้ใช้เรียกตรงผ่าน PostgREST โดยปลอม p_user
revoke execute on function app_open_next_part(uuid, uuid) from public;
