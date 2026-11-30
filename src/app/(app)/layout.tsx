import { redirect } from "next/navigation";
import { AppShell } from "@/components/app-shell";
import { NoGroup } from "@/components/no-group";
import { getSessionUser } from "@/lib/auth";
import { config } from "@/lib/config";

export const dynamic = "force-dynamic";

export default async function AppLayout({ children }: { children: React.ReactNode }) {
  const user = await getSessionUser();
  if (!user) redirect(config.mode === "supabase" && config.openAccess ? "/enter" : "/login");
  if (!user.groupId || !user.role) return <NoGroup />;
  return <AppShell user={{ displayName: user.displayName, role: user.role }}>{children}</AppShell>;
}
