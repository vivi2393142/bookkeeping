import { getEnv } from "@/env";

export interface ScreenshotAnalysisResult {
  bankOrWallet: string;
  sampleTexts: string[];
  regexPattern: string;
  shortcutSteps: string[];
  suggestedAccountHint: string;
}

/**
 * Analyze 1 or more bank/wallet notification screenshots with Gemini 2.5 Flash-Lite
 * to produce a tested Regex and step-by-step iOS Shortcut setup instructions.
 */
export async function analyzeNotificationScreenshots(
  images: Array<{ mimeType: string; base64Data: string }>
): Promise<ScreenshotAnalysisResult> {
  const env = getEnv();
  if (!env.GEMINI_API_KEY) {
    throw new Error("請先於環境變數設定 GEMINI_API_KEY 才能使用截圖分析精靈");
  }
  if (images.length === 0) {
    throw new Error("請至少上傳一張通知截圖");
  }

  const prompt = `你是台灣銀行／行動支付 iOS 捷徑自動化專家。請分析這幾張消費通知截圖：
1. 辨識這是哪一家銀行或行動支付（例如：台新Richart、玉山Wallet、國泰CUBE、LINE Pay、街口支付）。
2. 擷取圖片裡的通知文字範例。
3. 寫出一個通用且準確的正則表達式（Regex），能從該通知中抓出「商家名稱」與「消費金額」。
4. 條列 iOS「捷徑 → 自動化」的設定步驟（包含觸發條件、比對文字、與 POST /api/v1/ingest 的欄位建議）。

請只回傳嚴格 JSON：
{
  "bankOrWallet": "銀行或支付名稱",
  "sampleTexts": ["範例通知文字1"],
  "regexPattern": "正則表達式字串",
  "suggestedAccountHint": "建議的 account_hint 名稱",
  "shortcutSteps": ["步驟1...", "步驟2..."]
}`;

  const parts: Array<Record<string, unknown>> = [{ text: prompt }];
  for (const img of images) {
    parts.push({
      inlineData: {
        mimeType: img.mimeType,
        data: img.base64Data,
      },
    });
  }

  const res = await fetch(
    `https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash-lite:generateContent?key=${encodeURIComponent(env.GEMINI_API_KEY)}`,
    {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        contents: [{ parts }],
        generationConfig: {
          responseMimeType: "application/json",
          temperature: 0.1,
        },
      }),
    }
  );

  if (!res.ok) {
    throw new Error(`Gemini API 呼叫失敗 (HTTP ${res.status})`);
  }

  const data = (await res.json()) as {
    candidates?: Array<{ content?: { parts?: Array<{ text?: string }> } }>;
  };
  const jsonText = data.candidates?.[0]?.content?.parts?.[0]?.text;
  if (!jsonText) {
    throw new Error("Gemini 未回傳有效結果");
  }

  return JSON.parse(jsonText) as ScreenshotAnalysisResult;
}
