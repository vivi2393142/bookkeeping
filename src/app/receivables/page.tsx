import { getSessionUser } from "@/lib/auth";
import { ensureDefaultAccounts } from "@/lib/db/seed";
import { getOpenArByCounterparty } from "@/lib/ledger/ar-service";
import { getAccountsWithCycles } from "@/lib/ledger/queries";
import { db } from "@/lib/db";
import { ReceivablesView } from "@/components/receivables-view";

export const dynamic = "force-dynamic";

export default async function ReceivablesPage() {
  const user = await getSessionUser();
  if (!user) return null;

  await ensureDefaultAccounts();
  const [groups, payableGroups, accs] = await Promise.all([
    getOpenArByCounterparty(db, "RECEIVABLE"),
    getOpenArByCounterparty(db, "PAYABLE"),
    getAccountsWithCycles(),
  ]);

  return (
    <ReceivablesView
      initialGroups={groups}
      initialPayableGroups={payableGroups}
      initialAccounts={accs}
    />
  );
}
