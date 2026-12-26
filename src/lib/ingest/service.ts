import crypto from "node:crypto";
import { and, asc, eq, gte, lte, ne } from "drizzle-orm";
import { db as defaultDb, type Database } from "@/lib/db";
import {
  accounts,
  ingestDedupLog,
  ingestRules,
  journalEntries,
  transactions,
} from "@/lib/db/schema";
import { FX_RATE_SCALE } from "@/lib/ledger/money";
import { recordTransaction } from "@/lib/ledger/service";
import {
  classifyTransactionCategory,
  type ExpenseCategoryOption,
} from "./classifier";
import {
  parseNotificationDeterministic,
  type IngestRequest,
} from "./regex-parser";
import { resolveShortTitle } from "./title-resolver";

const WALLET_SOURCES = new Set([
  "apple_pay",
  "apple_wallet",
  "wallet",
  "line_pay",
  "jkopay",
  "line_pay_money",
]);

export interface IngestResult {
  status: "POSTED" | "NEEDS_REVIEW" | "DUPLICATE" | "MERGED_DUPLICATE" | "IGNORED_ZERO_AMOUNT";
  transaction_id: string | null;
  merged_with_id: string | null;
  possible_duplicate_of: string[] | null;
  parsed_data: {
    merchant: string;
    amount_minor: number;
    currency: string;
    category: string | null;
    debit_account_id: string;
    credit_account_id: string;
    confidence_score: number;
    reasoning: string;
  } | null;
  reasoning: string;
}

function computeExactDedupHash(
  source: string,
  normalizedText: string,
  amountMinor: number,
  timestampIso: string
): string {
  const epochSeconds = Math.floor(new Date(timestampIso).getTime() / 1000);
  const bucket10m = Math.floor(epochSeconds / 600);
  return crypto
    .createHash("sha256")
    .update(`${source}|${normalizedText}|${amountMinor}|${bucket10m}`)
    .digest("hex");
}

/**
 * Full ingestion pipeline:
 * 1. Deterministic Regex extraction (amount, merchant, account hint)
 * 2. Layer 1 exact idempotency (SHA-256)
 * 3. Layer 2 cross-channel ±3m same-amount enrichment/merge
 * 4. Rule-first, Gemini-second category classification
 * 5. Atomic double-entry write (POSTED or NEEDS_REVIEW)
 */
export async function processIngestRequest(
  req: IngestRequest,
  database: Database = defaultDb
): Promise<IngestResult> {
  const customRules = await database
    .select()
    .from(ingestRules)
    .orderBy(asc(ingestRules.priority));
  const parsed = parseNotificationDeterministic(req, customRules, {
    allowMissingAmount: true,
  });
  if (parsed.amountMinor === 0) {
    return {
      status: "IGNORED_ZERO_AMOUNT",
      transaction_id: null,
      merged_with_id: null,
      possible_duplicate_of: null,
      parsed_data: null,
      reasoning: "金額為 0 元（如進站通知），已自動略過不記帳",
    };
  }
  const amountMissing = parsed.amountMinor === null || parsed.amountMinor < 0;
  const effectiveAmount = amountMissing ? 0 : parsed.amountMinor!;

  const titleResolved = await resolveShortTitle(
    {
      merchant: parsed.merchant,
      merchantExtracted: parsed.merchantExtracted,
      rawText: req.raw_text,
    },
    database
  );
  const shortTitle = titleResolved.shortTitle;

  const timestampIso = req.timestamp
    ? new Date(req.timestamp).toISOString()
    : new Date().toISOString();

  // Layer 1: Exact idempotency
  const dedupHash =
    req.idempotency_key?.trim() ||
    computeExactDedupHash(
      req.source,
      parsed.normalizedText,
      effectiveAmount,
      timestampIso
    );

  const existingDedup = await database
    .select()
    .from(ingestDedupLog)
    .where(eq(ingestDedupLog.hash, dedupHash))
    .limit(1);

  if (existingDedup[0]) {
    return {
      status: "DUPLICATE",
      transaction_id: existingDedup[0].transactionId ?? null,
      merged_with_id: null,
      possible_duplicate_of: null,
      parsed_data: null,
      reasoning: "同來源重複推播請求，已冪等略過",
    };
  }

  // Load accounts for category & payment matching
  const allAccounts = await database.select().from(accounts);
  const parentNameMap = new Map(allAccounts.map((a) => [a.id, a.name]));

  const expenseCategories: ExpenseCategoryOption[] = allAccounts
    .filter((a) => a.type === "EXPENSE" && !a.isArchived)
    .map((a) => ({
      id: a.id,
      name: a.name,
      parentName: a.parentId ? (parentNameMap.get(a.parentId) ?? null) : null,
    }));

  const fallbackExpense =
    expenseCategories.find((c) => c.name === "其他" || c.name === "未分類支出") ??
    expenseCategories[0];

  const paymentAccounts = allAccounts.filter(
    (a) =>
      (a.type === "ASSET" || a.type === "LIABILITY") &&
      !a.isArchived &&
      a.subtype !== "RECEIVABLE"
  );

  const matchedPaymentAccount =
    (parsed.accountHint
      ? paymentAccounts.find((a) =>
          a.name.toLowerCase().includes(parsed.accountHint!.toLowerCase())
        )
      : undefined) ??
    (parsed.defaultAccountId
      ? paymentAccounts.find((a) => a.id === parsed.defaultAccountId)
      : undefined);

  const fallbackPaymentAccount =
    matchedPaymentAccount ??
    paymentAccounts.find((a) => a.name === "現金") ??
    paymentAccounts[0];

  if (!fallbackExpense || !fallbackPaymentAccount) {
    throw new Error("系統尚未初始化基本帳戶與費用科目，請先建立或匯入帳本");
  }

  // Layer 2: Cross-channel ±10 minute (±600s) same-amount candidate check
  const centerMs = new Date(timestampIso).getTime();
  const windowStartIso = new Date(centerMs - 600_000).toISOString();
  const windowEndIso = new Date(centerMs + 600_000).toISOString();

  const candidateRows = await database
    .select({
      txId: transactions.id,
      description: transactions.description,
      rawPayload: transactions.rawPayload,
      postedAt: transactions.postedAt,
      entryId: journalEntries.id,
      accountId: journalEntries.accountId,
      baseAmountMinor: journalEntries.baseAmountMinor,
    })
    .from(transactions)
    .innerJoin(journalEntries, eq(transactions.id, journalEntries.transactionId))
    .where(
      and(
        gte(transactions.postedAt, windowStartIso),
        lte(transactions.postedAt, windowEndIso),
        eq(journalEntries.baseAmountMinor, -effectiveAmount),
        ne(transactions.source, "IMPORT_XLSX")
      )
    );

  // Filter candidates that came from a different ingest channel
  const normalizedReqSource = req.source.trim().toLowerCase();
  const crossChannelCandidates = amountMissing
    ? []
    : candidateRows.filter((row) => {
    if (!row.rawPayload) return false;
    try {
      const payload = JSON.parse(row.rawPayload) as { source?: string };
      return (
        payload.source &&
        payload.source.trim().toLowerCase() !== normalizedReqSource
      );
    } catch {
      return false;
    }
  });

  if (crossChannelCandidates.length === 1) {
    const candidate = crossChannelCandidates[0]!;
    const existingPayload = candidate.rawPayload
      ? (JSON.parse(candidate.rawPayload) as Record<string, unknown>)
      : {};
    const incomingIsWallet = WALLET_SOURCES.has(normalizedReqSource);

    await database.transaction(async (tx) => {
      // Wallet gives precise merchant; bank gives precise credit card account
      if (incomingIsWallet) {
        await tx
          .update(transactions)
          .set({
            description: shortTitle,
            rawPayload: JSON.stringify({
              ...existingPayload,
              merged_wallet: { source: req.source, raw_text: req.raw_text },
            }),
          })
          .where(eq(transactions.id, candidate.txId));
      } else {
        if (matchedPaymentAccount) {
          await tx
            .update(journalEntries)
            .set({ accountId: matchedPaymentAccount.id })
            .where(eq(journalEntries.id, candidate.entryId));
        }
        await tx
          .update(transactions)
          .set({
            rawPayload: JSON.stringify({
              ...existingPayload,
              merged_bank: { source: req.source, raw_text: req.raw_text },
            }),
          })
          .where(eq(transactions.id, candidate.txId));
      }

      await tx
        .insert(ingestDedupLog)
        .values({
          hash: dedupHash,
          transactionId: candidate.txId,
          source: req.source,
        })
        .onConflictDoNothing();
    });

    return {
      status: "MERGED_DUPLICATE",
      transaction_id: candidate.txId,
      merged_with_id: candidate.txId,
      possible_duplicate_of: null,
      parsed_data: null,
      reasoning: "跨通路 ±10 分鐘同金額通知已自動資訊互補合併",
    };
  }

  // Classify category (User Learned Rules > Built-in Regex > LLM)
  const classification = await classifyTransactionCategory(
    shortTitle,
    parsed.normalizedText,
    expenseCategories,
    database,
    req.source,
    parsed.merchant
  );

  const finalDescription =
    classification.overrideDescription?.trim() || shortTitle;

  const debitAccountId = classification.expenseAccountId ?? fallbackExpense.id;
  const creditAccountId =
    classification.creditAccountId ?? fallbackPaymentAccount.id;

  const hasMultipleCandidates = crossChannelCandidates.length >= 2;
  const needsReview =
    amountMissing ||
    hasMultipleCandidates ||
    classification.hasConflict ||
    classification.needsReview ||
    (!matchedPaymentAccount && !classification.creditAccountId);

  const status = needsReview ? "NEEDS_REVIEW" : "POSTED";
  const reasoning = amountMissing
    ? "無法從通知抓到金額，請人工補填金額"
    : hasMultipleCandidates
      ? "偵測到多筆同金額交易，請確認是否為重複或獨立消費"
      : classification.hasConflict
        ? classification.reasoning
        : !matchedPaymentAccount && !classification.creditAccountId
          ? `${classification.reasoning}（未明確比對到扣款帳戶，請確認付款帳戶）`
          : classification.reasoning;

  const rawPayloadObj = {
    source: req.source,
    raw_text: req.raw_text,
    parsed_merchant: parsed.merchant || shortTitle,
    account_hint: req.account_hint ?? parsed.accountHint,
    confidence_score: classification.confidenceScore,
    reasoning,
    matched_user_rule_id: classification.matchedUserRuleId,
    title_from_llm_cache: titleResolved.usedCache,
    possible_duplicate_of: hasMultipleCandidates
      ? crossChannelCandidates.map((c) => c.txId)
      : null,
  };

  const created = await recordTransaction(
    {
      postedAt: timestampIso,
      description: finalDescription,
      status,
      source: "IOS_SHORTCUT",
      rawPayload: JSON.stringify(rawPayloadObj),
      entries: [
        {
          accountId: debitAccountId,
          amount: effectiveAmount,
          currency: parsed.currency,
          exchangeRateScaled: FX_RATE_SCALE,
          baseAmountMinor: effectiveAmount,
        },
        {
          accountId: creditAccountId,
          amount: -effectiveAmount,
          currency: parsed.currency,
          exchangeRateScaled: FX_RATE_SCALE,
          baseAmountMinor: -effectiveAmount,
        },
      ],
    },
    database
  );

  await database
    .insert(ingestDedupLog)
    .values({
      hash: dedupHash,
      transactionId: created.transactionId,
      source: req.source,
    })
    .onConflictDoNothing();

  return {
    status,
    transaction_id: created.transactionId,
    merged_with_id: null,
    possible_duplicate_of: hasMultipleCandidates
      ? crossChannelCandidates.map((c) => c.txId)
      : null,
    parsed_data: {
      merchant: finalDescription,
      amount_minor: effectiveAmount,
      currency: parsed.currency,
      category: classification.categoryLabel,
      debit_account_id: debitAccountId,
      credit_account_id: creditAccountId,
      confidence_score: classification.confidenceScore,
      reasoning,
    },
    reasoning,
  };
}
