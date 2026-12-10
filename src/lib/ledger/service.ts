import crypto from "node:crypto";
import { eq, sql } from "drizzle-orm";
import { db as defaultDb, type Database } from "@/lib/db";
import {
  accounts,
  arRecords,
  journalEntries,
  transactions,
  type TransactionSource,
  type TransactionStatus,
} from "@/lib/db/schema";
import { validateTransactionBalance } from "./balance";
import { FX_RATE_SCALE } from "./money";

export interface JournalLineInput {
  accountId: string;
  amount: number;
  currency?: string;
  exchangeRateScaled?: number;
  baseAmountMinor: number;
  arAttachment?: {
    counterpartyId: string;
    originalAmount: number;
    direction?: "RECEIVABLE" | "PAYABLE";
    status?: "OPEN" | "SETTLED";
  };
}

export interface RecordTransactionInput {
  postedAt: string;
  description: string;
  memo?: string | null;
  tags?: string[];
  status?: TransactionStatus;
  source?: TransactionSource;
  idempotencyKey?: string | null;
  rawPayload?: string | null;
  entries: JournalLineInput[];
}

export interface RecordTransactionResult {
  transactionId: string;
  journalEntryIds: string[];
  arRecordIds: string[];
  deduplicated: boolean;
}

/**
 * Atomically record a double-entry transaction, its journal legs, and optional AR records.
 * Enforces Invariant 1 (SUM(baseAmountMinor) === 0) and Invariant 3 (idempotencyKey).
 */
export async function recordTransaction(
  input: RecordTransactionInput,
  database: Database = defaultDb
): Promise<RecordTransactionResult> {
  validateTransactionBalance(input.entries);

  if (input.idempotencyKey) {
    const existing = await database
      .select({ id: transactions.id })
      .from(transactions)
      .where(eq(transactions.idempotencyKey, input.idempotencyKey))
      .limit(1);

    const match = existing[0];
    if (match) {
      return {
        transactionId: match.id,
        journalEntryIds: [],
        arRecordIds: [],
        deduplicated: true,
      };
    }
  }

  const transactionId = crypto.randomUUID();
  const journalEntryIds: string[] = [];
  const arRecordIds: string[] = [];

  await database.transaction(async (tx) => {
    await tx.insert(transactions).values({
      id: transactionId,
      postedAt: input.postedAt,
      description: input.description,
      memo: input.memo ?? null,
      tags: JSON.stringify(input.tags ?? []),
      status: input.status ?? "POSTED",
      source: input.source ?? "MANUAL",
      idempotencyKey: input.idempotencyKey ?? null,
      rawPayload: input.rawPayload ?? null,
    });

    for (const line of input.entries) {
      const entryId = crypto.randomUUID();
      journalEntryIds.push(entryId);

      await tx.insert(journalEntries).values({
        id: entryId,
        transactionId,
        accountId: line.accountId,
        amount: line.amount,
        currency: line.currency ?? "TWD",
        exchangeRateScaled: line.exchangeRateScaled ?? FX_RATE_SCALE,
        baseAmountMinor: line.baseAmountMinor,
      });

      if (line.arAttachment) {
        const arId = crypto.randomUUID();
        arRecordIds.push(arId);
        await tx.insert(arRecords).values({
          id: arId,
          journalEntryId: entryId,
          counterpartyId: line.arAttachment.counterpartyId,
          originalAmount: line.arAttachment.originalAmount,
          direction: line.arAttachment.direction ?? "RECEIVABLE",
          status: line.arAttachment.status ?? "OPEN",
        });
      }
    }
  });

  return {
    transactionId,
    journalEntryIds,
    arRecordIds,
    deduplicated: false,
  };
}

export interface NetWorthSummary {
  totalAssets: number;
  totalLiabilities: number;
  netTotal: number;
}

/**
 * Derive real-time account balances & Net Worth from POSTED journal_entries.
 * Respects `includeInTotal` on accounts.
 *
 * Sign convention:
 * - Debit is positive (+), Credit is negative (-).
 * - ASSET accounts have positive normal balance; LIABILITY accounts have negative normal balance.
 */
export async function getNetWorthSummary(
  database: Database = defaultDb
): Promise<NetWorthSummary> {
  const rows = await database
    .select({
      type: accounts.type,
      includeInTotal: accounts.includeInTotal,
      balance: sql<number>`COALESCE(SUM(${journalEntries.baseAmountMinor}), 0)`,
    })
    .from(accounts)
    .leftJoin(journalEntries, eq(accounts.id, journalEntries.accountId))
    .leftJoin(transactions, eq(journalEntries.transactionId, transactions.id))
    .where(sql`${transactions.id} IS NULL OR ${transactions.status} = 'POSTED'`)
    .groupBy(accounts.id);

  let totalAssets = 0;
  let totalLiabilities = 0;

  for (const row of rows) {
    if (!row.includeInTotal) continue;
    const bal = Number(row.balance);
    if (row.type === "ASSET") {
      totalAssets += bal;
    } else if (row.type === "LIABILITY") {
      // Liabilities carry negative credit balances; display as positive debt magnitude
      totalLiabilities += -bal;
    }
  }

  return {
    totalAssets,
    totalLiabilities,
    netTotal: totalAssets - totalLiabilities,
  };
}
