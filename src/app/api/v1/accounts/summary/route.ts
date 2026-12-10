import { NextResponse } from "next/server";
import { eq } from "drizzle-orm";
import { getSessionUser, verifyBearerToken } from "@/lib/auth";
import { db } from "@/lib/db";
import { ensureDefaultAccounts } from "@/lib/db/seed";
import { accounts, arRecords, transactions } from "@/lib/db/schema";
import { getNetWorthSummary } from "@/lib/ledger/service";

export async function GET(req: Request) {
  const authorized = verifyBearerToken(req) || Boolean(await getSessionUser());
  if (!authorized) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  await ensureDefaultAccounts();
  const netWorth = await getNetWorthSummary();

  const reviewRows = await db
    .select({ id: transactions.id })
    .from(transactions)
    .where(eq(transactions.status, "NEEDS_REVIEW"));

  const openArRows = await db
    .select({ originalAmount: arRecords.originalAmount })
    .from(arRecords)
    .where(eq(arRecords.status, "OPEN"));

  const allAccounts = await db.select().from(accounts);

  return NextResponse.json({
    ...netWorth,
    needsReviewCount: reviewRows.length,
    openArTotal: openArRows.reduce((s, r) => s + r.originalAmount, 0),
    accountsCount: allAccounts.length,
  });
}
