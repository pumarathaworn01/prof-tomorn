-- Prof.Tomorn — Storage สำหรับไฟล์เสียง OSCE
-- path: {user_id}/{attempt_id}.{ext} ทำให้ policy ตรวจเจ้าของจากโฟลเดอร์แรกได้
insert into storage.buckets (id, name, public) values ('attempt-audio', 'attempt-audio', false)
on conflict (id) do nothing;

create policy audio_read_own on storage.objects for select to authenticated using (
  bucket_id = 'attempt-audio' and (storage.foldername(name))[1] = auth.uid()::text
);
create policy audio_insert_own on storage.objects for insert to authenticated with check (
  bucket_id = 'attempt-audio' and (storage.foldername(name))[1] = auth.uid()::text
);
