import { ReviewView } from "@/components/admin/review-view";
import { pageOwner } from "@/lib/auth";
import { config } from "@/lib/config";
import { getDb } from "@/lib/db";
import { listBank, listExamsWithoutRubric } from "@/lib/repo/exams";
import { countPendingDrafts, listDrafts } from "@/lib/repo/imports";

export default async function ReviewPage() {
  const me = await pageOwner();
  const db = await getDb();
  const [drafts, bank, pendingCount, noRubric] = await Promise.all([listDrafts(db, me.groupId), listBank(db, me.groupId, true), countPendingDrafts(db, me.groupId), listExamsWithoutRubric(db, me.groupId)]);
  return <ReviewView drafts={JSON.parse(JSON.stringify(drafts))} pendingExams={JSON.parse(JSON.stringify(bank.filter((b) => b.status === "draft")))} isDemoMode={config.mode === "demo"} pendingCount={pendingCount} noRubricIds={noRubric.map((r) => r.id)} />;
}
