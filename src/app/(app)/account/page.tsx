import { AccountView } from "@/components/views/account-view";
import { pageMember } from "@/lib/auth";
import { config } from "@/lib/config";

export default async function AccountPage() {
  await pageMember();
  return <AccountView mode={config.mode} supabaseUrl={config.supabaseUrl} supabaseAnonKey={config.supabaseAnonKey} />;
}
