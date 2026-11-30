import { FrequentView } from "@/components/views/frequent-view";
import { pageMember } from "@/lib/auth";
import { getDb } from "@/lib/db";
import { HIGH_YIELD_MIN, MUST_KNOW_MIN, listDocFrequency, listFrequency } from "@/lib/repo/frequency";

export default async function FrequentPage() {
  const me = await pageMember();
  const db = await getDb();
  const [rows, docRows] = await Promise.all([listFrequency(db, me.groupId), listDocFrequency(db, me.groupId)]);
  return <FrequentView rows={JSON.parse(JSON.stringify(rows))} docRows={JSON.parse(JSON.stringify(docRows))} must={MUST_KNOW_MIN} high={HIGH_YIELD_MIN} />;
}
