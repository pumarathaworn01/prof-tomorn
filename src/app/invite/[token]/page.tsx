import { InviteClient } from "@/components/invite-client";
import { getSessionUser } from "@/lib/auth";
import { config } from "@/lib/config";

export const dynamic = "force-dynamic";

export default async function InvitePage({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  const user = await getSessionUser();
  return <InviteClient token={token} signedIn={Boolean(user)} name={user?.displayName ?? null} alreadyMember={Boolean(user?.groupId)} mode={config.mode} supabaseUrl={config.supabaseUrl} supabaseAnonKey={config.supabaseAnonKey} />;
}
