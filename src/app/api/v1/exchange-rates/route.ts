import { NextResponse } from "next/server";
import { eq } from "drizzle-orm";
import { z } from "zod";
import { getSessionUser } from "@/lib/auth";
import { db } from "@/lib/db";
import { ensureDefaultAccounts } from "@/lib/db/seed";
import { exchangeRates } from "@/lib/db/schema";
import { FX_RATE_SCALE } from "@/lib/ledger/money";

const UpdateRateSchema = z.object({
  currency: z.string().length(3),
  rateToTwd: z.number().positive(),
});

export async function GET() {
  const user = await getSessionUser();
  if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  await ensureDefaultAccounts();
  const rows = await db.select().from(exchangeRates);
  return NextResponse.json({
    rates: rows.map((r) => ({
      currency: r.currency,
      rateToTwd: r.rateScaled / FX_RATE_SCALE,
      rateScaled: r.rateScaled,
      source: r.source,
      updatedAt: r.updatedAt,
    })),
  });
}

export async function POST(req: Request) {
  const user = await getSessionUser();
  if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  try {
    const body = (await req.json()) as { action?: string };
    if (body.action === "refresh_public") {
      // Optional one-click refresh from free public open.er-api.com (no API key needed)
      const res = await fetch("https://open.er-api.com/v6/latest/TWD");
      if (!res.ok) throw new Error("無法連線公開匯率來源");
      const data = (await res.json()) as { rates?: Record<string, number> };
      const ratesMap = data.rates ?? {};
      const targets = ["USD", "JPY", "GBP", "EUR", "HKD", "AUD", "CNY", "KRW", "THB", "PHP"];
      const now = new Date().toISOString();

      for (const cur of targets) {
        const perTwd = ratesMap[cur];
        if (!perTwd || perTwd <= 0) continue;
        const twdPerUnit = 1 / perTwd;
        const rateScaled = Math.round(twdPerUnit * FX_RATE_SCALE);
        await db
          .insert(exchangeRates)
          .values({
            currency: cur,
            rateScaled,
            source: "PUBLIC_API",
            updatedAt: now,
          })
          .onConflictDoUpdate({
            target: exchangeRates.currency,
            set: { rateScaled, source: "PUBLIC_API", updatedAt: now },
          });
      }

      return NextResponse.json({ ok: true });
    }

    const parsed = UpdateRateSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: "Invalid rate payload", issues: parsed.error.issues },
        { status: 400 }
      );
    }

    const cur = parsed.data.currency.toUpperCase();
    const rateScaled = Math.round(parsed.data.rateToTwd * FX_RATE_SCALE);
    const now = new Date().toISOString();

    const existing = await db
      .select()
      .from(exchangeRates)
      .where(eq(exchangeRates.currency, cur))
      .limit(1);

    if (existing[0]) {
      await db
        .update(exchangeRates)
        .set({ rateScaled, source: "MANUAL", updatedAt: now })
        .where(eq(exchangeRates.currency, cur));
    } else {
      await db.insert(exchangeRates).values({
        currency: cur,
        rateScaled,
        source: "MANUAL",
        updatedAt: now,
      });
    }

    return NextResponse.json({ ok: true });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Rate update failed" },
      { status: 400 }
    );
  }
}
