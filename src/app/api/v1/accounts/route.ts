import crypto from "node:crypto";
import { NextResponse } from "next/server";
import { asc, eq, sql } from "drizzle-orm";
import { z } from "zod";
import { getSessionUser } from "@/lib/auth";
import { db } from "@/lib/db";
import { ensureDefaultAccounts } from "@/lib/db/seed";
import {
  ACCOUNT_SUBTYPES,
  ACCOUNT_TYPES,
  accounts,
  journalEntries,
  transactions,
} from "@/lib/db/schema";

const CreateAccountSchema = z.object({
  name: z.string().min(1),
  type: z.enum(ACCOUNT_TYPES),
  subtype: z.enum(ACCOUNT_SUBTYPES).nullable().optional(),
  currency: z.string().length(3).default("TWD"),
  parentId: z.string().nullable().optional(),
  includeInTotal: z.boolean().default(true),
});

export async function GET() {
  const user = await getSessionUser();
  if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  await ensureDefaultAccounts();

  const rows = await db
    .select({
      id: accounts.id,
      parentId: accounts.parentId,
      name: accounts.name,
      type: accounts.type,
      subtype: accounts.subtype,
      currency: accounts.currency,
      includeInTotal: accounts.includeInTotal,
      isArchived: accounts.isArchived,
      sortOrder: accounts.sortOrder,
      balanceTwd: sql<number>`COALESCE(SUM(CASE WHEN ${transactions.status} = 'POSTED' THEN ${journalEntries.baseAmountMinor} ELSE 0 END), 0)`,
    })
    .from(accounts)
    .leftJoin(journalEntries, eq(accounts.id, journalEntries.accountId))
    .leftJoin(transactions, eq(journalEntries.transactionId, transactions.id))
    .groupBy(accounts.id)
    .orderBy(asc(accounts.sortOrder), asc(accounts.name));

  return NextResponse.json({ accounts: rows });
}

export async function POST(req: Request) {
  const user = await getSessionUser();
  if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const body = await req.json();
  const parsed = CreateAccountSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: "Invalid account payload", issues: parsed.error.issues },
      { status: 400 }
    );
  }

  const id = crypto.randomUUID();
  await db.insert(accounts).values({
    id,
    name: parsed.data.name.trim(),
    type: parsed.data.type,
    subtype: parsed.data.subtype ?? null,
    currency: parsed.data.currency.toUpperCase(),
    parentId: parsed.data.parentId ?? null,
    includeInTotal: parsed.data.includeInTotal,
  });

  return NextResponse.json({ id }, { status: 201 });
}
