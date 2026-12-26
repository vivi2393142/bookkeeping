import { eq } from "drizzle-orm";
import { getEnv } from "@/env";
import { db as defaultDb, type Database } from "@/lib/db";
import { llmTitleCache } from "@/lib/db/schema";

export function looksLikeRawNotification(text: string): boolean {
  const t = text.trim();
  if (!t) return true;
  if (t.length > 24) return true;
  return /標題[:：]|內文[:：]|App[:：]|付款完成|交易已完成|消費(?:新台幣|NT\$?|TWD)|\bNT\$\s*\d|\d{4}[./-]\d{2}[./-]\d{2}/i.test(
    t
  );
}

export function deterministicStripTitle(rawText: string): string {
  const cleaned = rawText
    .normalize("NFKC")
    .replace(/標題[:：]\s*[^\s]+\s*/g, " ")
    .replace(/內文[:：]\s*/g, " ")
    .replace(/App[:：]\s*[^\s]+/gi, " ")
    .replace(/(?:NT\$?|新台幣|新臺幣|TWD)\s*[\d,]+(?:\.\d+)?\s*元?/gi, " ")
    .replace(/[\d,]+(?:\.\d+)?\s*元/g, " ")
    .replace(/\d{4}[./-]\d{1,2}[./-]\d{1,2}(?:\s+\d{1,2}:\d{2}(?::\d{2})?)?/g, " ")
    .replace(/付款完成[。.]?|交易已完成[。.]?|感謝您使用[^。.]*[。.]?/g, " ")
    .replace(/\s+/g, " ")
    .trim();

  if (!cleaned) return "自動記帳項目";
  return cleaned.slice(0, 16);
}

function buildTitleCacheKey(merchant: string, rawText: string): string {
  const base = (merchant && !looksLikeRawNotification(merchant) ? merchant : rawText)
    .normalize("NFKC")
    .replace(/(?:NT\$?|新台幣|新臺幣|TWD)\s*[\d,]+(?:\.\d+)?\s*元?/gi, "{AMT}")
    .replace(/\d{4}[./-]\d{1,2}[./-]\d{1,2}(?:\s+\d{1,2}:\d{2}(?::\d{2})?)?/g, "{DT}")
    .replace(/\d{1,2}:\d{2}(?::\d{2})?/g, "{TM}")
    .replace(/\s+/g, " ")
    .trim()
    .toLowerCase();
  return base.slice(0, 180);
}

export async function resolveShortTitle(
  input: {
    merchant: string;
    merchantExtracted: boolean;
    rawText: string;
  },
  database: Database = defaultDb
): Promise<{ shortTitle: string; usedCache: boolean; usedLlm: boolean }> {
  if (
    input.merchantExtracted &&
    input.merchant.trim() &&
    !looksLikeRawNotification(input.merchant)
  ) {
    return {
      shortTitle: input.merchant.trim(),
      usedCache: false,
      usedLlm: false,
    };
  }

  const cacheKey = buildTitleCacheKey(input.merchant, input.rawText);
  try {
    const cached = await database
      .select()
      .from(llmTitleCache)
      .where(eq(llmTitleCache.cacheKey, cacheKey))
      .limit(1);
    if (cached[0]?.shortTitle) {
      return {
        shortTitle: cached[0].shortTitle,
        usedCache: true,
        usedLlm: false,
      };
    }
  } catch {
    // Cache table might not exist in older DBs; continue safely
  }

  const env = getEnv();
  if (env.GEMINI_API_KEY) {
    try {
      const prompt = `請從以下通知文字精簡出「商家名稱或消費品項」短標題（2到12字，例如「全聯」「Uber Eats」「台北捷運」）。不要包含金額、日期、時間、餘額、卡號或「付款完成」等字眼。\n原文：${input.rawText}\n請只回傳 JSON：{"title": "短標題"}`;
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
      if (res.ok) {
        const data = (await res.json()) as {
          candidates?: Array<{ content?: { parts?: Array<{ text?: string }> } }>;
        };
        const jsonText = data.candidates?.[0]?.content?.parts?.[0]?.text;
        if (jsonText) {
          const parsed = JSON.parse(jsonText) as { title?: string };
          const title = parsed.title?.trim().slice(0, 24);
          if (title) {
            try {
              await database
                .insert(llmTitleCache)
                .values({ cacheKey, shortTitle: title })
                .onConflictDoNothing();
            } catch {}
            return { shortTitle: title, usedCache: false, usedLlm: true };
          }
        }
      }
    } catch {
      // Fall through to deterministic strip
    }
  }

  return {
    shortTitle: deterministicStripTitle(input.merchant || input.rawText),
    usedCache: false,
    usedLlm: false,
  };
}
