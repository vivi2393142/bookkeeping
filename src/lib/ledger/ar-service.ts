import crypto from "node:crypto";
import { and, desc, eq, inArray } from "drizzle-orm";
import { db as defaultDb, type Database } from "@/lib/db";
import {
  arRecords,
  counterparties,
  journalEntries,
  transactions,
} from "@/lib/db/schema";
import { validateTransactionBalance } from "./balance";
import { DomainNotFoundError, InvalidArOperationError } from "./errors";
import { FX_RATE_SCALE } from "./money";

export interface OpenArItem {
  arRecordId: string;
  journalEntryId: string;
  transactionId: string;
  description: string;
  postedAt: string;
  originalAmount: number;
}

export interface CounterpartyArGroup {
  counterpartyId: string;
  counterpartyName: string;
  totalOpenAmount: number;
  items: OpenArItem[];
}

/**
 * Query all OPEN AR/AP records grouped by counterparty.
 */
export async function getOpenArByCounterparty(
  database: Database = defaultDb,
  direction: "RECEIVABLE" | "PAYABLE" = "RECEIVABLE"
): Promise<CounterpartyArGroup[]> {
  const rows = await database
    .select({
      arRecordId: arRecords.id,
      journalEntryId: arRecords.journalEntryId,
      originalAmount: arRecords.originalAmount,
      counterpartyId: counterparties.id,
      counterpartyName: counterparties.name,
      transactionId: transactions.id,
      description: transactions.description,
      postedAt: transactions.postedAt,
    })
    .from(arRecords)
    .innerJoin(counterparties, eq(arRecords.counterpartyId, counterparties.id))
    .innerJoin(journalEntries, eq(arRecords.journalEntryId, journalEntries.id))
    .innerJoin(transactions, eq(journalEntries.transactionId, transactions.id))
    .where(
      and(eq(arRecords.status, "OPEN"), eq(arRecords.direction, direction))
    )
    .orderBy(desc(transactions.postedAt));

  const groups = new Map<string, CounterpartyArGroup>();

  for (const row of rows) {
    let group = groups.get(row.counterpartyId);
    if (!group) {
      group = {
        counterpartyId: row.counterpartyId,
        counterpartyName: row.counterpartyName.replace(/\s*\(待整理\)$/, ""),
        totalOpenAmount: 0,
        items: [],
      };
      groups.set(row.counterpartyId, group);
    }
    group.totalOpenAmount += row.originalAmount;
    group.items.push({
      arRecordId: row.arRecordId,
      journalEntryId: row.journalEntryId,
      transactionId: row.transactionId,
      description: row.description,
      postedAt: row.postedAt,
      originalAmount: row.originalAmount,
    });
  }

  return Array.from(groups.values()).sort(
    (a, b) => b.totalOpenAmount - a.totalOpenAmount
  );
}

export interface SettleArInput {
  arIds: string[];
  targetAccountId: string;
  arAccountId: string;
  direction?: "RECEIVABLE" | "PAYABLE";
  selfShareAmount?: number;
  selfExpenseAccountId?: string;
  postedAt?: string;
  description?: string;
}

export interface SettleArResult {
  settlementTransactionId: string;
  settledCount: number;
  totalAmount: number;
}

/**
 * Batch settle selected OPEN AR records into a single balanced transfer:
 *   Dr Target Account (+total)
 *   Cr AR Account (-total)
 * and mark all selected `ar_records` as SETTLED.
 */
export async function settleArRecords(
  input: SettleArInput,
  database: Database = defaultDb
): Promise<SettleArResult> {
  if (input.arIds.length === 0) {
    throw new InvalidArOperationError("At least one AR record ID is required");
  }

  const nowIso = input.postedAt ?? new Date().toISOString();
  const txId = crypto.randomUUID();

  let totalAmount = 0;

  await database.transaction(async (tx) => {
    const records = await tx
      .select()
      .from(arRecords)
      .where(
        and(inArray(arRecords.id, input.arIds), eq(arRecords.status, "OPEN"))
      );

    if (records.length !== input.arIds.length) {
      throw new InvalidArOperationError(
        `Expected ${input.arIds.length} OPEN AR records, found ${records.length}`
      );
    }

    for (const r of records) {
      totalAmount += r.originalAmount;
    }

    const isPayable = input.direction === "PAYABLE";
    const selfShare = !isPayable ? Math.max(0, Math.round(input.selfShareAmount ?? 0)) : 0;
    if (selfShare > 0) {
      if (selfShare > totalAmount) {
        throw new InvalidArOperationError(
          `自己分攤金額 (${selfShare}) 不可超過待收總額 (${totalAmount})`
        );
      }
      if (!input.selfExpenseAccountId) {
        throw new InvalidArOperationError("請選擇自己分攤費用的支出類別");
      }
    }

    const receivedAmount = totalAmount - selfShare;
    const entries = isPayable
      ? [
          {
            accountId: input.arAccountId,
            amount: totalAmount,
            baseAmountMinor: totalAmount,
          },
          {
            accountId: input.targetAccountId,
            amount: -totalAmount,
            baseAmountMinor: -totalAmount,
          },
        ]
      : [
          ...(receivedAmount > 0
            ? [
                {
                  accountId: input.targetAccountId,
                  amount: receivedAmount,
                  baseAmountMinor: receivedAmount,
                },
              ]
            : []),
          ...(selfShare > 0 && input.selfExpenseAccountId
            ? [
                {
                  accountId: input.selfExpenseAccountId,
                  amount: selfShare,
                  baseAmountMinor: selfShare,
                },
              ]
            : []),
          {
            accountId: input.arAccountId,
            amount: -totalAmount,
            baseAmountMinor: -totalAmount,
          },
        ];

    validateTransactionBalance(entries);

    await tx.insert(transactions).values({
      id: txId,
      postedAt: nowIso,
      description:
        input.description ?? (isPayable ? "AP 應付款還款結清" : "AR 代墊款收款沖銷"),
      status: "POSTED",
      source: "MANUAL",
    });

    for (const line of entries) {
      await tx.insert(journalEntries).values({
        id: crypto.randomUUID(),
        transactionId: txId,
        accountId: line.accountId,
        amount: line.amount,
        currency: "TWD",
        exchangeRateScaled: FX_RATE_SCALE,
        baseAmountMinor: line.baseAmountMinor,
      });
    }

    await tx
      .update(arRecords)
      .set({
        status: "SETTLED",
        settledTransactionId: txId,
        settledAt: nowIso,
      })
      .where(inArray(arRecords.id, input.arIds));
  });

  return {
    settlementTransactionId: txId,
    settledCount: input.arIds.length,
    totalAmount,
  };
}

export interface ArSplitItem {
  counterpartyId: string;
  amount: number;
}

export interface ConvertExpenseToArInput {
  transactionId: string;
  arAccountId: string;
  splits: ArSplitItem[];
}

export function isReceivableAccount(acc: {
  type?: string | null;
  subtype?: string | null;
  name?: string | null;
}): boolean {
  if (acc.type !== "ASSET") return false;
  if (acc.subtype === "RECEIVABLE") return true;
  return /^(AR|應收)/i.test((acc.name ?? "").trim());
}

export function isPayableAccount(acc: {
  type?: string | null;
  subtype?: string | null;
  name?: string | null;
}): boolean {
  if (acc.subtype === "RECEIVABLE" && acc.type === "LIABILITY") return true;
  return /^(AP|應付)/i.test((acc.name ?? "").trim());
}

export function extractCounterpartyNameFromDesc(
  rawDesc: string,
  fallback: string
): string {
  const cleaned = rawDesc.replace(/^[xX]\s*/, "").trim();
  return cleaned.split(/\s+/)[0] || fallback;
}

/**
 * Convert an existing simple expense transaction (1 debit Expense, 1 credit Payment)
 * into a full or partial AR split without breaking double-entry conservation.
 */
export async function convertExpenseToAr(
  input: ConvertExpenseToArInput,
  database: Database = defaultDb
): Promise<{ arRecordIds: string[] }> {
  if (input.splits.length === 0) {
    throw new InvalidArOperationError("At least one AR split is required");
  }

  const splitTotal = input.splits.reduce((acc, s) => {
    if (!Number.isSafeInteger(s.amount) || s.amount <= 0) {
      throw new InvalidArOperationError(
        `Split amount must be a positive integer, got ${s.amount}`
      );
    }
    return acc + s.amount;
  }, 0);

  const arRecordIds: string[] = [];

  await database.transaction(async (tx) => {
    const existingTx = await tx
      .select()
      .from(transactions)
      .where(eq(transactions.id, input.transactionId))
      .limit(1);

    if (!existingTx[0]) {
      throw new DomainNotFoundError("Transaction", input.transactionId);
    }

    const existingEntries = await tx
      .select()
      .from(journalEntries)
      .where(eq(journalEntries.transactionId, input.transactionId));

    const debitLegs = existingEntries.filter((e) => e.baseAmountMinor > 0);
    const creditLegs = existingEntries.filter((e) => e.baseAmountMinor < 0);

    if (debitLegs.length !== 1 || creditLegs.length !== 1) {
      throw new InvalidArOperationError(
        "Only simple 2-leg expense transactions can be split via convertExpenseToAr"
      );
    }

    const expenseLeg = debitLegs[0]!;
    const totalExpense = expenseLeg.baseAmountMinor;

    if (splitTotal > totalExpense) {
      throw new InvalidArOperationError(
        `Split total (${splitTotal}) exceeds transaction total (${totalExpense})`
      );
    }

    const personalPortion = totalExpense - splitTotal;

    if (personalPortion === 0) {
      await tx
        .delete(journalEntries)
        .where(eq(journalEntries.id, expenseLeg.id));
    } else {
      await tx
        .update(journalEntries)
        .set({
          amount: personalPortion,
          baseAmountMinor: personalPortion,
        })
        .where(eq(journalEntries.id, expenseLeg.id));
    }

    for (const split of input.splits) {
      const entryId = crypto.randomUUID();
      const arId = crypto.randomUUID();
      arRecordIds.push(arId);

      await tx.insert(journalEntries).values({
        id: entryId,
        transactionId: input.transactionId,
        accountId: input.arAccountId,
        amount: split.amount,
        currency: "TWD",
        exchangeRateScaled: FX_RATE_SCALE,
        baseAmountMinor: split.amount,
      });

      await tx.insert(arRecords).values({
        id: arId,
        journalEntryId: entryId,
        counterpartyId: split.counterpartyId,
        originalAmount: split.amount,
        status: "OPEN",
      });
    }
  });

  return { arRecordIds };
}
