import { getSessionUser } from "@/lib/auth";
import { StatsView } from "@/components/stats-view";

export const dynamic = "force-dynamic";

export default async function StatsPage() {
  const user = await getSessionUser();
  if (!user) return null;

  return <StatsView />;
}
