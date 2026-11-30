import { DashboardView } from "@/components/views/dashboard-view";
import { pageMember } from "@/lib/auth";
import { getDb } from "@/lib/db";
import { listHistory } from "@/lib/repo/attempts";
import { listBank } from "@/lib/repo/exams";
import { listFrequency } from "@/lib/repo/frequency";
import { listDrafts } from "@/lib/repo/imports";

export default async function Dashboard() {
  const me = await pageMember();
  const db = await getDb();
  const isOwner = me.role === "owner";
  const [history, bank, freq, drafts] = await Promise.all([
    listHistory(db, me.id),
    listBank(db, me.groupId, isOwner),
    listFrequency(db, me.groupId),
    isOwner ? listDrafts(db, me.groupId) : Promise.resolve([]),
  ]);
  const graded = history.filter((h) => h.max_score);
  const avg = graded.length ? Math.round((graded.reduce((s, h) => s + (h.total_score ?? 0) / (h.max_score ?? 1), 0) / graded.length) * 100) : null;
  const data = {
    name: me.displayName,
    isOwner,
    stats: { attempts: history.length, avg, review: history.filter((h) => h.status === "needs_review").length, bank: bank.filter((b) => b.status === "approved").length },
    recent: history.slice(0, 5),
    frequent: freq.slice(0, 5),
    firstOsce: bank.find((b) => b.format === "OSCE" && b.status === "approved")?.id ?? null,
    firstMeq: bank.find((b) => b.format === "MEQ" && b.status === "approved")?.id ?? null,
    pendingDrafts: drafts.length,
    draftExams: bank.filter((b) => b.status === "draft").length,
  };
  return <DashboardView data={JSON.parse(JSON.stringify(data))} />;
}
