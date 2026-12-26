import { z } from "zod";
import { parseDecimalToMinor } from "@/lib/ledger/money";

export const IngestRequestSchema = z.object({
  raw_text: z.string().min(1, "raw_text 不得為空字串"),
  source: z.string().trim().min(1, "source 不得為空").max(64),
  currency_hint: z.string().length(3).default("TWD"),
  timestamp: z.string().nullish(),
  idempotency_key: z.string().nullish(),
  account_hint: z.string().nullish(),
  /** Optional pre-extracted fields when iOS Shortcut already ran Regex */
  amount_minor: z.number().int().positive().nullish(),
  merchant_hint: z.string().min(1).nullish(),
});
export type IngestRequest = z.infer<typeof IngestRequestSchema>;

export interface IngestRuleRecord {
  id: string;
  name: string;
  sourcePattern: string;
  regexPattern: string;
  amountGroup: number;
  merchantGroup?: number | null;
  accountGroup?: number | null;
  defaultAccountId?: string | null;
  priority: number;
  isEnabled: boolean;
}

export interface ParsedNotification {
  normalizedText: string;
  merchant: string;
  merchantExtracted: boolean;
  amountMinor: number | null;
  currency: string;
  accountHint: string | null;
  matchedRuleId: string | null;
  matchedRuleName: string | null;
  defaultAccountId: string | null;
}

export function doesSourceMatchRule(source: string, sourcePattern: string): boolean {
  const normalizedSource = source.trim().toLowerCase();
  const tokens = sourcePattern
    .split(",")
    .map((t) => t.trim().toLowerCase())
    .filter(Boolean);
  if (tokens.length === 0) return true;
  return tokens.includes("*") || tokens.includes(normalizedSource);
}

/**
 * Normalize full-width characters (NFKC) and collapse whitespace.
 */
export function normalizeNotificationText(text: string): string {
  return text.normalize("NFKC").replace(/\s+/g, " ").trim();
}

const BANK_PATTERNS: Array<{
  regex: RegExp;
  accountHint?: string;
  merchantGroup: number;
  amountGroup: number;
}> = [
  // e.g. 台新信用卡末4碼(5678)於13:15在 台灣高鐵 消費新台幣1,490元
  {
    regex: /在\s*(.+?)\s*消費(?:新台幣|NT\$?|TWD)?\s*([\d,]+(?:\.\d+)?)\s*元?/i,
    merchantGroup: 1,
    amountGroup: 2,
  },
  // e.g. 台新信用卡於 PX_MART_123 消費新台幣 250 元
  {
    regex: /於\s*([^\s].+?)\s*消費\s*(?:新台幣|NT\$?|TWD)?\s*([\d,]+(?:\.\d+)?)\s*元?/i,
    merchantGroup: 1,
    amountGroup: 2,
  },
  // e.g. [玉山銀行] 您於 10/24 14:32 在 台灣大車隊 消費 NT$ 285
  {
    regex: /在\s*(.+?)\s*消費\s*(?:NT\$?|新台幣|TWD)?\s*([\d,]+(?:\.\d+)?)/i,
    merchantGroup: 1,
    amountGroup: 2,
  },
  // e.g. LINE Pay 付款 NT$ 150 於 路易莎咖啡
  {
    regex: /付款\s*(?:NT\$?|新台幣)?\s*([\d,]+(?:\.\d+)?)\s*元?\s*於\s*(.+)/i,
    merchantGroup: 2,
    amountGroup: 1,
  },
  // e.g. 全家便利商店 NT$ 85 or 路易莎咖啡 100元
  {
    regex: /^(.+?)\s+(?:NT\$?|新台幣|TWD)\s*([\d,]+(?:\.\d+)?)\s*元?$/i,
    merchantGroup: 1,
    amountGroup: 2,
  },
];

/**
 * Deterministic Regex-first parser for bank/wallet notifications.
 * Evaluates user-defined `customRules` first, then falls back to built-in patterns.
 */
export function parseNotificationDeterministic(
  req: IngestRequest,
  customRules?: IngestRuleRecord[],
  options?: { allowMissingAmount?: boolean }
): ParsedNotification {
  const normalizedText = normalizeNotificationText(req.raw_text);
  const currency = (req.currency_hint || "TWD").toUpperCase();

  let amountMinor = req.amount_minor ?? null;
  let merchant = req.merchant_hint?.trim() ?? null;
  let merchantExtracted = Boolean(merchant);
  let accountHint = req.account_hint?.trim() || null;
  let matchedRuleId: string | null = null;
  let matchedRuleName: string | null = null;
  let defaultAccountId: string | null = null;

  if (customRules && customRules.length > 0) {
    const applicableRules = customRules
      .filter((r) => r.isEnabled && doesSourceMatchRule(req.source, r.sourcePattern))
      .sort((a, b) => a.priority - b.priority);

    for (const rule of applicableRules) {
      let regex: RegExp;
      try {
        regex = new RegExp(rule.regexPattern, "i");
      } catch {
        continue;
      }
      const match = normalizedText.match(regex);
      if (!match) continue;

      if (amountMinor === null && rule.amountGroup > 0 && match[rule.amountGroup]) {
        try {
          amountMinor = parseDecimalToMinor(match[rule.amountGroup]!, currency);
        } catch {
          amountMinor = null;
        }
      }
      if (!merchant && rule.merchantGroup && rule.merchantGroup > 0 && match[rule.merchantGroup]) {
        merchant = match[rule.merchantGroup]!.trim();
        merchantExtracted = true;
      }
      if (!accountHint && rule.accountGroup && rule.accountGroup > 0 && match[rule.accountGroup]) {
        accountHint = match[rule.accountGroup]!.trim();
      }

      if (amountMinor !== null) {
        matchedRuleId = rule.id;
        matchedRuleName = rule.name;
        defaultAccountId = rule.defaultAccountId ?? null;
        break;
      }
    }
  }

  if (matchedRuleId === null) {
    for (const pat of BANK_PATTERNS) {
      const match = normalizedText.match(pat.regex);
      if (!match) continue;

      if (!merchant && match[pat.merchantGroup]) {
        merchant = match[pat.merchantGroup]!.trim();
        merchantExtracted = true;
      }
      if (amountMinor === null && match[pat.amountGroup]) {
        amountMinor = parseDecimalToMinor(match[pat.amountGroup]!, currency);
      }
      if (merchant && amountMinor !== null) break;
    }
  }

  // Fallback amount extraction: NT$1,490 or 新台幣1490元 or 1,490元
  if (amountMinor === null) {
    const amtMatch = normalizedText.match(
      /(?:NT\$?|新台幣|TWD)\s*([\d,]+(?:\.\d+)?)|([\d,]+(?:\.\d+)?)\s*元/i
    );
    const numStr = amtMatch?.[1] ?? amtMatch?.[2];
    if (numStr) {
      amountMinor = parseDecimalToMinor(numStr, currency);
    }
  }

  if (!options?.allowMissingAmount && (amountMinor === null || amountMinor < 0)) {
    throw new Error(
      `無法從通知解析有效金額: "${normalizedText}"`
    );
  }

  if (!merchant) {
    merchant = options?.allowMissingAmount ? "" : normalizedText.slice(0, 32);
  }

  // Infer account hint from text if caller didn't pass one
  if (!accountHint) {
    if (/台新|@gogo|richart/i.test(normalizedText)) accountHint = "台新";
    else if (/玉山/i.test(normalizedText)) accountHint = "玉山";
    else if (/國泰|cube/i.test(normalizedText)) accountHint = "國泰";
    else if (/中信|中國信託/i.test(normalizedText)) accountHint = "中信";
    else if (/永豐|大戶/i.test(normalizedText)) accountHint = "大戶";
  }

  return {
    normalizedText,
    merchant,
    merchantExtracted,
    amountMinor,
    currency,
    accountHint,
    matchedRuleId,
    matchedRuleName,
    defaultAccountId,
  };
}
