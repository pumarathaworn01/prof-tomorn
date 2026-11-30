import { ImportView } from "@/components/admin/import-view";
import { pageOwner } from "@/lib/auth";
import { aiEnabled } from "@/lib/config";

export default async function ImportPage() {
  await pageOwner();
  return <ImportView aiEnabled={aiEnabled()} />;
}
