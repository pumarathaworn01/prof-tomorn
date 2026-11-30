-- Prof.Tomorn — ปิดการเรียกฟังก์ชัน app_* โดยตรงจากผู้ใช้
-- Supabase ให้สิทธิ์ execute แก่ anon/authenticated แบบระบุตัวตรงๆ (default privileges ของ schema public)
-- การ revoke จาก public ใน 0003 จึงไม่พอ: ฟังก์ชันเหล่านี้รับ p_user จากผู้เรียก ต้องเรียกผ่านเซิร์ฟเวอร์ของแอปเท่านั้น
do $$
declare r record;
begin
  for r in
    select p.oid::regprocedure as sig from pg_proc p join pg_namespace n on n.oid = p.pronamespace
     where n.nspname = 'public' and (p.proname like 'app\_%' or p.proname like 'trg\_%')
       -- ตัวช่วย RLS อ่าน auth.uid() ของผู้เรียกเอง ต้องให้ authenticated เรียกได้
       and p.proname not in ('app_is_member', 'app_is_owner')
  loop
    execute format('revoke execute on function %s from public', r.sig);
    if exists (select 1 from pg_roles where rolname = 'anon') then execute format('revoke execute on function %s from anon', r.sig); end if;
    if exists (select 1 from pg_roles where rolname = 'authenticated') then execute format('revoke execute on function %s from authenticated', r.sig); end if;
  end loop;
end $$;

-- ฟังก์ชันที่สร้างใหม่ในอนาคตใน schema public ไม่ให้ anon/authenticated เรียกได้โดยอัตโนมัติ
do $$
begin
  if exists (select 1 from pg_roles where rolname = 'anon') then
    execute 'alter default privileges in schema public revoke execute on functions from anon, authenticated';
  end if;
end $$;
