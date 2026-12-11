import { getSessionUser } from "@/lib/auth";
import { AccountDetailView } from "@/components/account-detail-view";

export const dynamic = "force-dynamic";

export default async function AccountDetailPage(context: {
  params: Promise<{ id: string }>;
}) {
  const user = await getSessionUser();
  if (!user) return null;

  const { id } = await context.params;
  return <AccountDetailView accountId={id} />;
}
