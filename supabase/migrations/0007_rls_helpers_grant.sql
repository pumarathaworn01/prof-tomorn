-- ตัวช่วยของ RLS policy (อ่าน auth.uid() ของผู้เรียกเอง ไม่รับ user จากภายนอก) ต้องเรียกได้โดย authenticated
-- คืนสิทธิ์ที่ 0006 เวอร์ชันแรกเพิกถอนไป
do $$
begin
  if exists (select 1 from pg_roles where rolname = 'authenticated') then
    execute 'grant execute on function app_is_member(uuid) to authenticated';
    execute 'grant execute on function app_is_owner(uuid) to authenticated';
  end if;
end $$;
