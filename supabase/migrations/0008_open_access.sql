-- เปิดให้ทุกคนที่มีลิงก์เข้าได้ (OPEN_ACCESS=1): ยกเลิกเพดานสมาชิก 5 คน
alter table groups drop constraint if exists groups_max_members_check;
alter table groups add constraint groups_max_members_check check (max_members >= 1);
update groups set max_members = 100000;
