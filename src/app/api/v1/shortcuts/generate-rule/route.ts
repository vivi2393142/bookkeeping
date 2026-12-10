import { NextResponse } from "next/server";
import { z } from "zod";
import { getEnv } from "@/env";
import { getSessionUser } from "@/lib/auth";

const GenerateRuleSchema = z.object({
  sampleTexts: z.array(z.string().min(1)).min(1, "請提供至少一段範例通知文字"),
  sourceHint: z.string().trim().optional(),
});

export async function POST(req: Request) {
  const user = await getSessionUser();
  if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  try {
    const body = await req.json();
    const { sampleTexts, sourceHint } = GenerateRuleSchema.parse(body);

    const env = getEnv();
    if (!env.GEMINI_API_KEY) {
      return NextResponse.json(
        { error: "尚未設定 GEMINI_API_KEY，無法使用 AI 生成規則（仍可手動填寫 Regex 並測試）" },
        { status: 400 }
      );
    }

    const prompt = `你是台灣銀行與行動支付通知 Regex 解析專家。
使用者會提供 1 到多則消費通知文字，請分析共同格式並產出一個 JavaScript RegExp 字串（不含前後斜線 /.../, 會以 new RegExp(regexPattern, "i") 編譯）。

要求：
1. 必須至少用一個括號群組 ( ) 抓出消費金額（純數字或含逗號小數，不含「NT$」「元」）。
2. 若通知文字內包含商家名稱，請用另一個括號群組抓出商家名稱；若沒有商家名稱，merchantGroup 請回傳 null。
3. 若通知文字內包含卡別或末四碼，可用括號群組抓出並設定 accountGroup；否則 accountGroup 回傳 null。
4. 確認該 Regex 能成功匹配以下所有範例文字。

來源提示：${sourceHint || "未指定"}
範例通知文字：
${sampleTexts.map((t, i) => `${i + 1}. ${t}`).join("\n")}

請只回傳嚴格 JSON：
{
  "name": "規則名稱（簡短中文）",
  "sourcePattern": "建議的 source 標籤（例如 richart、line_pay 或 *）",
  "regexPattern": "JavaScript RegExp 字串",
  "amountGroup": 1,
  "merchantGroup": 2,
  "accountGroup": null,
  "explanation": "一句話說明這個 Regex 如何運作"
}`;

    const res = await fetch(
      `https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash-lite:generateContent?key=${encodeURIComponent(env.GEMINI_API_KEY)}`,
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
      throw new Error(`Gemini API 呼叫失敗 (HTTP ${res.status})`);
    }

    const data = (await res.json()) as {
      candidates?: Array<{ content?: { parts?: Array<{ text?: string }> } }>;
    };
    const jsonText = data.candidates?.[0]?.content?.parts?.[0]?.text;
    if (!jsonText) {
      throw new Error("Gemini 未回傳有效結果");
    }

    const generated = JSON.parse(jsonText) as {
      name: string;
      sourcePattern: string;
      regexPattern: string;
      amountGroup: number;
      merchantGroup: number | null;
      accountGroup: number | null;
      explanation?: string;
    };

    // Validate regex compiles cleanly
    const re = new RegExp(generated.regexPattern, "i");
    const previewMatches = sampleTexts.map((text) => {
      const normalized = text.normalize("NFKC").replace(/\s+/g, " ").trim();
      const m = normalized.match(re);
      return {
        text: normalized,
        matched: Boolean(m),
        amount: m?.[generated.amountGroup] ?? null,
        merchant:
          generated.merchantGroup && m?.[generated.merchantGroup]
            ? m[generated.merchantGroup]
            : null,
        account:
          generated.accountGroup && m?.[generated.accountGroup]
            ? m[generated.accountGroup]
            : null,
      };
    });

    return NextResponse.json({ generated, previewMatches });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "生成規則失敗" },
      { status: 400 }
    );
  }
}
