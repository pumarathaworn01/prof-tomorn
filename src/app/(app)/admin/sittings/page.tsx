import { SittingsView } from "@/components/admin/sittings-view";
import { pageOwner } from "@/lib/auth";
import { getDb } from "@/lib/db";
import { listSittings, listSourcesForConfirmation } from "@/lib/repo/frequency";

export default async function SittingsPage() {
  const me = await pageOwner();
  const db = await getDb();
  const [sources, sittings] = await Promise.all([listSourcesForConfirmation(db, me.groupId), listSittings(db, me.groupId)]);
  return <SittingsView sources={JSON.parse(JSON.stringify(sources))} sittings={sittings} />;
}
