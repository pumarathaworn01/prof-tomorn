import { MembersView } from "@/components/admin/members-view";
import { pageOwner } from "@/lib/auth";

export default async function MembersPage() {
  await pageOwner();
  return <MembersView />;
}
