import { HistoryView } from "@/components/views/history-view";
import { pageMember } from "@/lib/auth";
import { getDb } from "@/lib/db";
import { listHistory } from "@/lib/repo/attempts";

export default async function HistoryPage() {
  const me = await pageMember();
  // listHistory กรองด้วย user_id ของผู้ใช้ที่ล็อกอินเท่านั้น
  const rows = await listHistory(await getDb(), me.id);
  return <HistoryView rows={JSON.parse(JSON.stringify(rows))} />;
}
