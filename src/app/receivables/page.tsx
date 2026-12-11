import { getSessionUser } from "@/lib/auth";
import { ReceivablesView } from "@/components/receivables-view";

export const dynamic = "force-dynamic";

export default async function ReceivablesPage() {
  const user = await getSessionUser();
  if (!user) return null;

  return <ReceivablesView />;
}
