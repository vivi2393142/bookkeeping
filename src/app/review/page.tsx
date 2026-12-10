import { getSessionUser } from "@/lib/auth";
import { ensureDefaultAccounts } from "@/lib/db/seed";
import { getReviewItemsData } from "@/lib/ledger/queries";
import { ReviewView } from "@/components/review-view";

export const dynamic = "force-dynamic";

export default async function ReviewPage() {
  const user = await getSessionUser();
  if (!user) return null;

  await ensureDefaultAccounts();
  const { items, accounts } = await getReviewItemsData();
  return <ReviewView initialItems={items} initialAccounts={accounts} />;
}
