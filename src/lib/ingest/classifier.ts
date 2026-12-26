import { asc, eq, sql } from "drizzle-orm";
import { getEnv } from "@/env";
import { db as defaultDb, type Database } from "@/lib/db";
import { merchantRules } from "@/lib/db/schema";
import { doesSourceMatchRule } from "./regex-parser";

const ECOMMERCE_VAGUE_KEYWORDS = [
  "蝦皮",
  "shopee",
  "momo",
  "pchome",
  "酷澎",
  "coupang",
  "好市多",
  "costco",
  "家樂福",
  "carrefour",
];

export interface ClassificationResult {
  expenseAccountId: string | null;
  categoryLabel: string | null;
  creditAccountId: string | null;
  overrideDescription: string | null;
  txKind: "EXPENSE" | "INCOME" | "TRANSFER";
  matchedUserRuleId: string | null;
  hasConflict: boolean;
  confidenceScore: number;
  reasoning: string;
  needsReview: boolean;
}

export interface ExpenseCategoryOption {
  id: string;
  name: string;
  parentName: string | null;
}

/**
 * Rule-first, LLM-second category classifier.
 * 1. Deterministic `merchant_rules` cache (confidence = 1.0, skips LLM).
 * 2. Vague e-commerce / hypermarket guard -> forces NEEDS_REVIEW.
 * 3. Gemini 2.5 Flash-Lite category classification ONLY (amount/merchant already parsed).
 */
export async function classifyTransactionCategory(
  merchant: string,
  rawText: string,
  categories: ExpenseCategoryOption[],
  database: Database = defaultDb,
  source = "*",
  rawMerchant = ""
): Promise<ClassificationResult> {
  // 1. Deterministic enabled user/merchant rules match (User Rules > Built-in Regex > LLM)
  const allRules = await database
    .select()
    .from(merchantRules)
    .orderBy(asc(merchantRules.priority));

  const activeRules = allRules.filter(
    (r) => r.isEnabled && doesSourceMatchRule(source, r.sourcePattern ?? "*")
  );

  const target = `${merchant} ${rawMerchant} ${rawText}`.trim();
  const matchedRules: typeof activeRules = [];

  for (const rule of activeRules) {
    let matched = false;
    if (rule.matchType === "EXACT") {
      const pat = rule.matchPattern.toLowerCase();
      matched =
        merchant.toLowerCase() === pat ||
        (rawMerchant ? rawMerchant.toLowerCase() === pat : false) ||
        target.toLowerCase().includes(pat);
    } else {
      try {
        matched = new RegExp(rule.matchPattern, "i").test(target);
      } catch {
        matched = false;
      }
    }
    if (matched) matchedRules.push(rule);
  }

  if (matchedRules.length > 0) {
    const topPriority = matchedRules[0]!.priority;
    const topTier = matchedRules.filter((r) => r.priority === topPriority);
    const signatures = new Set(
      topTier.map(
        (r) =>
          `${r.debitAccountId}|${r.creditAccountId ?? ""}|${r.txKind ?? "EXPENSE"}|${r.overrideDescription ?? ""}`
      )
    );
    if (signatures.size > 1) {
      return {
        expenseAccountId: null,
        categoryLabel: null,
        creditAccountId: null,
        overrideDescription: null,
        txKind: "EXPENSE",
        matchedUserRuleId: null,
        hasConflict: true,
        confidenceScore: 0.3,
        reasoning: `命中多條衝突的已學習規則（${topTier.map((r) => r.matchPattern).join("、")}），轉入待審核`,
        needsReview: true,
      };
    }

    const winner = topTier[0]!;
    try {
      await database
        .update(merchantRules)
        .set({
          hitCount: sql`${merchantRules.hitCount} + 1`,
          lastHitAt: new Date().toISOString(),
        })
        .where(eq(merchantRules.id, winner.id));
    } catch {}

    const cat = categories.find((c) => c.id === winner.debitAccountId);
    return {
      expenseAccountId: winner.debitAccountId,
      categoryLabel: cat
        ? cat.parentName
          ? `${cat.parentName}/${cat.name}`
          : cat.name
        : null,
      creditAccountId: winner.creditAccountId ?? null,
      overrideDescription: winner.overrideDescription ?? null,
      txKind: (winner.txKind as "EXPENSE" | "INCOME" | "TRANSFER") ?? "EXPENSE",
      matchedUserRuleId: winner.id,
      hasConflict: false,
      confidenceScore: 1.0,
      reasoning: `命中已學習規則「${winner.matchPattern}」`,
      needsReview: false,
    };
  }

  // 2. E-commerce / vague hypermarket guard (fail-safe to NEEDS_REVIEW)
  const lowerTarget = target.toLowerCase();
  const vagueHit = ECOMMERCE_VAGUE_KEYWORDS.find((kw) =>
    lowerTarget.includes(kw.toLowerCase())
  );
  if (vagueHit) {
    return {
      expenseAccountId: null,
      categoryLabel: null,
      creditAccountId: null,
      overrideDescription: null,
      txKind: "EXPENSE",
      matchedUserRuleId: null,
      hasConflict: false,
      confidenceScore: 0.4,
      reasoning: `偵測到綜合電商或賣場（${vagueHit}），需人工確認實際消費科目`,
      needsReview: true,
    };
  }

  // 3. Gemini 2.5 Flash-Lite category classification (only if GEMINI_API_KEY is configured)
  const env = getEnv();
  if (!env.GEMINI_API_KEY || categories.length === 0) {
    return {
      expenseAccountId: null,
      categoryLabel: null,
      creditAccountId: null,
      overrideDescription: null,
      txKind: "EXPENSE",
      matchedUserRuleId: null,
      hasConflict: false,
      confidenceScore: 0.5,
      reasoning: env.GEMINI_API_KEY
        ? "無可用費用科目，轉入待審核"
        : "未設定 GEMINI_API_KEY，保守轉入待審核",
      needsReview: true,
    };
  }

  try {
    const categoryListText = categories
      .map((c) => (c.parentName ? `${c.parentName}/${c.name}` : c.name))
      .join(", ");

    const prompt = `你是記帳分類助手。請根據商家名稱「${merchant}」與原文「${rawText}」，從以下費用科目中選出最合適的一個（優先選大項目，僅高度明確時選子項目）：
[${categoryListText}]
請只回傳 JSON：{"category": "選中的科目字串", "confidence": 0.0到1.0的數字, "reasoning": "簡短理由"}`;

    const res = await fetch(
      `https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:generateContent?key=${encodeURIComponent(env.GEMINI_API_KEY)}`,
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          contents: [{ parts: [{ text: prompt }] }],
          generationConfig: {
            responseMimeType: "application/json",
            temperature: 0.1,
          },
        }),
      }
    );

    if (!res.ok) {
      throw new Error(`Gemini API HTTP ${res.status}`);
    }

    const data = (await res.json()) as {
      candidates?: Array<{ content?: { parts?: Array<{ text?: string }> } }>;
    };
    const jsonText = data.candidates?.[0]?.content?.parts?.[0]?.text;
    if (!jsonText) {
      throw new Error("Empty Gemini response");
    }

    const parsed = JSON.parse(jsonText) as {
      category?: string;
      confidence?: number;
      reasoning?: string;
    };

    const matchedCat = categories.find((c) => {
      const full = c.parentName ? `${c.parentName}/${c.name}` : c.name;
      return full === parsed.category || c.name === parsed.category;
    });

    const confidence =
      typeof parsed.confidence === "number"
        ? Math.min(1, Math.max(0, parsed.confidence))
        : 0.5;

    const needsReview = !matchedCat || confidence < 0.85;

    return {
      expenseAccountId: matchedCat?.id ?? null,
      categoryLabel: matchedCat
        ? matchedCat.parentName
          ? `${matchedCat.parentName}/${matchedCat.name}`
          : matchedCat.name
        : null,
      creditAccountId: null,
      overrideDescription: null,
      txKind: "EXPENSE",
      matchedUserRuleId: null,
      hasConflict: false,
      confidenceScore: confidence,
      reasoning: parsed.reasoning ?? "Gemini 2.5 Flash-Lite 分類推論",
      needsReview,
    };
  } catch (err) {
    return {
      expenseAccountId: null,
      categoryLabel: null,
      creditAccountId: null,
      overrideDescription: null,
      txKind: "EXPENSE",
      matchedUserRuleId: null,
      hasConflict: false,
      confidenceScore: 0.3,
      reasoning: `LLM 分類失敗（${err instanceof Error ? err.message : "unknown"}），轉入待審核`,
      needsReview: true,
    };
  }
}
