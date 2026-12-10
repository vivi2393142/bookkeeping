import { getSessionUser } from "@/lib/auth";
import { ensureDefaultAccounts } from "@/lib/db/seed";
import { getOpenArByCounterparty } from "@/lib/ledger/ar-service";
import { getAccountsWithCycles } from "@/lib/ledger/queries";
import { ReceivablesView } from "@/components/receivables-view";

export const dynamic = "force-dynamic";

export default async function ReceivablesPage() {
  const user = await getSessionUser();
  if (!user) return null;

  await ensureDefaultAccounts();
  const [groups, accs] = await Promise.all([
    getOpenArByCounterparty(),
    getAccountsWithCycles(),
  ]);

  return <ReceivablesView initialGroups={groups} initialAccounts={accs} />;
}
