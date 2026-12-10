import { getSessionUser } from "@/lib/auth";
import { ensureDefaultAccounts } from "@/lib/db/seed";
import { getStatsData } from "@/lib/ledger/queries";
import { StatsView } from "@/components/stats-view";

export const dynamic = "force-dynamic";

export default async function StatsPage() {
  const user = await getSessionUser();
  if (!user) return null;

  await ensureDefaultAccounts();
  const refDate = new Date().toISOString().slice(0, 10);
  const initialData = await getStatsData("month", refDate, "EXPENSE");
  return <StatsView initialData={initialData} initialRefDate={refDate} />;
}
