import { getSessionUser } from "@/lib/auth";
import { ensureDefaultAccounts } from "@/lib/db/seed";
import { getAccountsWithCycles } from "@/lib/ledger/queries";
import { AccountsManager } from "@/components/accounts-manager";

export const dynamic = "force-dynamic";

export default async function AccountsPage() {
  const user = await getSessionUser();
  if (!user) return null;

  await ensureDefaultAccounts();
  const initialAccounts = await getAccountsWithCycles();
  return <AccountsManager initialAccounts={initialAccounts} />;
}
