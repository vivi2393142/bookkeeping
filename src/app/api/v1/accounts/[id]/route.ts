import { NextResponse } from "next/server";
import { and, eq, sql } from "drizzle-orm";
import { z } from "zod";
import { getSessionUser } from "@/lib/auth";
import { db } from "@/lib/db";
import {
  ACCOUNT_SUBTYPES,
  accounts,
  creditCardConfigs,
  journalEntries,
} from "@/lib/db/schema";

const UpdateAccountSchema = z.object({
  name: z.string().min(1).optional(),
  subtype: z.enum(ACCOUNT_SUBTYPES).nullable().optional(),
  currency: z.string().length(3).optional(),
  includeInTotal: z.boolean().optional(),
  isArchived: z.boolean().optional(),
  creditCardConfig: z
    .object({
      creditLimit: z.number().int().min(0).default(0),
      statementClosingDay: z.number().int().min(1).max(31),
      paymentDueDay: z.number().int().min(1).max(31),
      autoDebitAccountId: z.string().nullable().optional(),
      autoDebitEnabled: z.boolean().default(false),
    })
    .optional(),
});

export async function PATCH(
  req: Request,
  context: { params: Promise<{ id: string }> }
) {
  const user = await getSessionUser();
  if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const { id } = await context.params;

  const targetRows = await db
    .select()
    .from(accounts)
    .where(eq(accounts.id, id))
    .limit(1);
  const target = targetRows[0];

  if (target?.subtype === "RECEIVABLE") {
    const arCountRows = await db
      .select({ count: sql<number>`COUNT(*)` })
      .from(accounts)
      .where(
        and(eq(accounts.subtype, "RECEIVABLE"), eq(accounts.isArchived, false))
      );
    if (Number(arCountRows[0]?.count ?? 0) <= 1) {
      return NextResponse.json(
        { error: "系統至少需保留一個「應收應付款」帳戶，不可刪除或封存" },
        { status: 400 }
      );
    }
  }
  const body = await req.json();
  const parsed = UpdateAccountSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: "Invalid account update payload", issues: parsed.error.issues },
      { status: 400 }
    );
  }

  const d = parsed.data;
  await db
    .update(accounts)
    .set({
      ...(d.name !== undefined ? { name: d.name.trim() } : {}),
      ...(d.subtype !== undefined ? { subtype: d.subtype } : {}),
      ...(d.currency !== undefined ? { currency: d.currency.toUpperCase() } : {}),
      ...(d.includeInTotal !== undefined ? { includeInTotal: d.includeInTotal } : {}),
      ...(d.isArchived !== undefined ? { isArchived: d.isArchived } : {}),
      updatedAt: new Date().toISOString(),
    })
    .where(eq(accounts.id, id));

  if (d.creditCardConfig) {
    await db
      .insert(creditCardConfigs)
      .values({
        accountId: id,
        creditLimit: d.creditCardConfig.creditLimit,
        statementClosingDay: d.creditCardConfig.statementClosingDay,
        paymentDueDay: d.creditCardConfig.paymentDueDay,
        autoDebitAccountId: d.creditCardConfig.autoDebitAccountId ?? null,
        autoDebitEnabled: d.creditCardConfig.autoDebitEnabled,
      })
      .onConflictDoUpdate({
        target: creditCardConfigs.accountId,
        set: {
          creditLimit: d.creditCardConfig.creditLimit,
          statementClosingDay: d.creditCardConfig.statementClosingDay,
          paymentDueDay: d.creditCardConfig.paymentDueDay,
          autoDebitAccountId: d.creditCardConfig.autoDebitAccountId ?? null,
          autoDebitEnabled: d.creditCardConfig.autoDebitEnabled,
        },
      });
  }

  return NextResponse.json({ ok: true });
}

export async function DELETE(
  _req: Request,
  context: { params: Promise<{ id: string }> }
) {
  const user = await getSessionUser();
  if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const { id } = await context.params;

  const targetRows = await db
    .select()
    .from(accounts)
    .where(eq(accounts.id, id))
    .limit(1);
  const target = targetRows[0];

  if (target?.subtype === "RECEIVABLE") {
    const arCountRows = await db
      .select({ count: sql<number>`COUNT(*)` })
      .from(accounts)
      .where(
        and(eq(accounts.subtype, "RECEIVABLE"), eq(accounts.isArchived, false))
      );
    if (Number(arCountRows[0]?.count ?? 0) <= 1) {
      return NextResponse.json(
        { error: "系統至少需保留一個「應收應付款」帳戶，不可刪除或封存" },
        { status: 400 }
      );
    }
  }

  const usage = await db
    .select({ count: sql<number>`COUNT(*)` })
    .from(journalEntries)
    .where(eq(journalEntries.accountId, id));

  const usedCount = Number(usage[0]?.count ?? 0);

  if (usedCount === 0) {
    await db.delete(accounts).where(eq(accounts.id, id));
    return NextResponse.json({ deleted: true, archived: false });
  }

  await db
    .update(accounts)
    .set({ isArchived: true, updatedAt: new Date().toISOString() })
    .where(eq(accounts.id, id));

  return NextResponse.json({
    deleted: false,
    archived: true,
    message: `此帳戶已有 ${usedCount} 筆歷史分錄，已為您安全封存隱藏`,
  });
}
