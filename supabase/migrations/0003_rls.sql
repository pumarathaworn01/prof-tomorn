-- Prof.Tomorn — Row Level Security
-- หลักการ: เบราว์เซอร์ที่ถือ anon key ยิง PostgREST ตรงได้ จึงต้องปิดทุกตารางด้วย RLS
-- - คลังโจทย์ (exams, topics, แหล่งที่มา, ความถี่): สมาชิกในกลุ่มอ่านได้
-- - Rubric / พาร์ท MEQ: เฉพาะเจ้าของกลุ่ม (สมาชิกได้รับผ่าน Route Handler ทีละพาร์ทเท่านั้น)
-- - Attempt / คำตอบ / ผลตรวจ / เสียง: เฉพาะเจ้าของ attempt (แม้แต่เจ้าของกลุ่มก็อ่านไม่ได้)
-- - การเขียนทั้งหมดทำผ่านเซิร์ฟเวอร์ ไม่มี policy insert/update ให้ client

create or replace function app_is_member(p_group uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from group_members where group_id = p_group and user_id = auth.uid())
$$;
create or replace function app_is_owner(p_group uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from groups where id = p_group and owner_id = auth.uid())
$$;

alter table profiles enable row level security;
alter table groups enable row level security;
alter table group_members enable row level security;
alter table invitations enable row level security;
alter table topics enable row level security;
alter table exams enable row level security;
alter table exam_sittings enable row level security;
alter table exam_sources enable row level security;
alter table topic_occurrences enable row level security;
alter table occurrence_evidence enable row level security;
alter table rubric_versions enable row level security;
alter table rubric_items enable row level security;
alter table procedure_steps enable row level security;
alter table meq_parts enable row level security;
alter table import_jobs enable row level security;
alter table import_files enable row level security;
alter table import_pages enable row level security;
alter table import_chunks enable row level security;
alter table import_drafts enable row level security;
alter table user_attempts enable row level security;
alter table attempt_parts enable row level security;
alter table attempt_results enable row level security;

grant select on all tables in schema public to authenticated;
revoke all on all tables in schema public from anon;

-- บัญชี
create policy profiles_read on profiles for select to authenticated using (
  id = auth.uid() or exists (
    select 1 from group_members me join group_members other on other.group_id = me.group_id
    where me.user_id = auth.uid() and other.user_id = profiles.id)
);
create policy groups_read on groups for select to authenticated using (app_is_member(id));
create policy members_read on group_members for select to authenticated using (app_is_member(group_id));
create policy invitations_owner on invitations for select to authenticated using (app_is_owner(group_id));

-- คลังโจทย์ร่วม
create policy topics_read on topics for select to authenticated using (app_is_member(group_id));
create policy exams_read on exams for select to authenticated using (
  app_is_member(group_id) and (status = 'approved' or app_is_owner(group_id))
);
create policy sittings_read on exam_sittings for select to authenticated using (app_is_member(group_id));
create policy sources_read on exam_sources for select to authenticated using (app_is_member(group_id));
create policy occ_read on topic_occurrences for select to authenticated using (app_is_member(group_id));
create policy evidence_read on occurrence_evidence for select to authenticated using (
  exists (select 1 from topic_occurrences o where o.id = occurrence_id and app_is_member(o.group_id))
);

-- เกณฑ์และพาร์ทอนาคต: เจ้าของกลุ่มเท่านั้น
create policy versions_owner on rubric_versions for select to authenticated using (
  exists (select 1 from exams e where e.id = exam_id and app_is_owner(e.group_id))
);
create policy items_owner on rubric_items for select to authenticated using (
  exists (select 1 from rubric_versions v join exams e on e.id = v.exam_id where v.id = version_id and app_is_owner(e.group_id))
);
create policy steps_owner on procedure_steps for select to authenticated using (
  exists (select 1 from rubric_versions v join exams e on e.id = v.exam_id where v.id = version_id and app_is_owner(e.group_id))
);
create policy parts_owner on meq_parts for select to authenticated using (
  exists (select 1 from rubric_versions v join exams e on e.id = v.exam_id where v.id = version_id and app_is_owner(e.group_id))
);

-- การนำเข้า: เจ้าของกลุ่มเท่านั้น
create policy jobs_owner on import_jobs for select to authenticated using (app_is_owner(group_id));
create policy files_owner on import_files for select to authenticated using (app_is_owner(group_id));
create policy pages_owner on import_pages for select to authenticated using (
  exists (select 1 from import_files f where f.id = file_id and app_is_owner(f.group_id))
);
create policy chunks_owner on import_chunks for select to authenticated using (
  exists (select 1 from import_files f where f.id = file_id and app_is_owner(f.group_id))
);
create policy drafts_owner on import_drafts for select to authenticated using (
  exists (select 1 from import_jobs j where j.id = job_id and app_is_owner(j.group_id))
);

-- ข้อมูลส่วนตัว: เจ้าของ attempt เท่านั้น
create policy attempts_self on user_attempts for select to authenticated using (user_id = auth.uid());
create policy parts_self on attempt_parts for select to authenticated using (
  exists (select 1 from user_attempts a where a.id = attempt_id and a.user_id = auth.uid())
);
create policy results_self on attempt_results for select to authenticated using (
  exists (select 1 from user_attempts a where a.id = attempt_id and a.user_id = auth.uid())
);

-- ฟังก์ชันที่เปลี่ยนข้อมูลเรียกได้จากเซิร์ฟเวอร์ (บทบาท postgres/service) เท่านั้น
revoke execute on function app_accept_invitation(text, uuid) from public;
revoke execute on function app_confirm_occurrence(uuid, uuid, int, int, text, text) from public;
revoke execute on function app_approve_version(uuid, uuid) from public;
revoke execute on function app_sync_attempt(uuid) from public;
revoke execute on function app_start_attempt(uuid, uuid, text, int, int, text) from public;
revoke execute on function app_begin_exam(uuid, uuid) from public;
revoke execute on function app_save_draft(uuid, uuid, int, text, bigint) from public;
revoke execute on function app_lock_part(uuid, uuid, int, text, text) from public;
revoke execute on function app_submit_meq(uuid, uuid, int, text, text) from public;
revoke execute on function app_attach_audio(uuid, uuid, text, numeric, text) from public;
revoke execute on function app_claim_grading(uuid, uuid) from public;
