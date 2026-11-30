import { BankView } from "@/components/views/bank-view";
import { pageMember } from "@/lib/auth";
import { getDb } from "@/lib/db";
import { listBank } from "@/lib/repo/exams";

export default async function BankPage({ searchParams }: { searchParams: Promise<{ format?: string; ward?: string }> }) {
  const me = await pageMember();
  const sp = await searchParams;
  const db = await getDb();
  const exams = await listBank(db, me.groupId, me.role === "owner");
  const synonyms = await db.query<{ key: string; synonyms: string[] }>("select key, synonyms from topics where group_id = $1", [me.groupId]);
  return (
    <BankView
      exams={JSON.parse(JSON.stringify(exams))}
      synonyms={Object.fromEntries(synonyms.map((s) => [s.key, s.synonyms]))}
      isOwner={me.role === "owner"}
      initialFormat={sp.format === "OSCE" || sp.format === "MEQ" ? sp.format : "all"}
      initialWard={sp.ward ?? "all"}
    />
  );
}
