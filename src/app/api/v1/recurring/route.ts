import crypto from "node:crypto";
import { NextResponse } from "next/server";
import { eq } from "drizzle-orm";
import { z } from "zod";
import { getSessionUser } from "@/lib/auth";
import { db } from "@/lib/db";
import { recurringRules } from "@/lib/db/schema";
import { FX_RATE_SCALE } from "@/lib/ledger/money";
import { recordTransaction } from "@/lib/ledger/service";

const CreateRecurringSchema = z.object({
  name: z.string().min(1),
  frequency: z.enum(["DAILY", "WEEKLY", "MONTHLY", "YEARLY"]).default("MONTHLY"),
  dayOfMonth: z.number().int().min(1).max(31).optional(),
  kind: z.enum(["EXPENSE", "TRANSFER", "INCOME"]).default("EXPENSE"),
  amount: z.number().int().positive(),
  fromAccountId: z.string().min(1),
  toAccountId: z.string().min(1),
});

export async function GET() {
  const user = await getSessionUser();
  if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const rules = await db.select().from(recurringRules);
  return NextResponse.json({ rules });
}

export async function POST(req: Request) {
  const user = await getSessionUser();
  if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const body = (await req.json()) as { action?: string; ruleId?: string };

  if (body.action === "run_now" && body.ruleId) {
    const found = await db
      .select()
      .from(recurringRules)
      .where(eq(recurringRules.id, body.ruleId))
      .limit(1);
    const rule = found[0];
    if (!rule) {
      return NextResponse.json({ error: "找不到規則" }, { status: 404 });
    }
    const tpl = JSON.parse(rule.templatePayload) as {
      kind: string;
      amount: number;
      fromAccountId: string;
      toAccountId: string;
    };
    const nowIso = new Date().toISOString();
    await recordTransaction({
      postedAt: nowIso,
      description: rule.name,
      status: "POSTED",
      source: "RECURRING",
      entries: [
        {
          accountId: tpl.toAccountId,
          amount: tpl.amount,
          currency: "TWD",
          exchangeRateScaled: FX_RATE_SCALE,
          baseAmountMinor: tpl.amount,
        },
        {
          accountId: tpl.fromAccountId,
          amount: -tpl.amount,
          currency: "TWD",
          exchangeRateScaled: FX_RATE_SCALE,
          baseAmountMinor: -tpl.amount,
        },
      ],
    });
    await db
      .update(recurringRules)
      .set({ lastRunAt: nowIso })
      .where(eq(recurringRules.id, rule.id));
    return NextResponse.json({ ok: true });
  }

  const parsed = CreateRecurringSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: "Invalid recurring rule", issues: parsed.error.issues },
      { status: 400 }
    );
  }

  const d = parsed.data;
  const id = crypto.randomUUID();
  const nextRun = new Date();
  if (d.dayOfMonth) nextRun.setUTCDate(Math.min(28, d.dayOfMonth));

  await db.insert(recurringRules).values({
    id,
    name: d.name.trim(),
    frequency: d.frequency,
    intervalValue: 1,
    dayOfMonth: d.dayOfMonth ?? 1,
    autoPost: true,
    templatePayload: JSON.stringify({
      kind: d.kind,
      amount: d.amount,
      fromAccountId: d.fromAccountId,
      toAccountId: d.toAccountId,
    }),
    nextRunAt: nextRun.toISOString(),
    isActive: true,
  });

  return NextResponse.json({ id }, { status: 201 });
}

const PatchRecurringSchema = CreateRecurringSchema.extend({
  id: z.string().min(1),
});

export async function PATCH(req: Request) {
  const user = await getSessionUser();
  if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const body = await req.json();
  const parsed = PatchRecurringSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: "Invalid recurring rule", issues: parsed.error.issues },
      { status: 400 }
    );
  }

  const d = parsed.data;
  const nextRun = new Date();
  if (d.dayOfMonth) nextRun.setUTCDate(Math.min(28, d.dayOfMonth));

  await db
    .update(recurringRules)
    .set({
      name: d.name.trim(),
      frequency: d.frequency,
      dayOfMonth: d.dayOfMonth ?? 1,
      templatePayload: JSON.stringify({
        kind: d.kind,
        amount: d.amount,
        fromAccountId: d.fromAccountId,
        toAccountId: d.toAccountId,
      }),
      nextRunAt: nextRun.toISOString(),
    })
    .where(eq(recurringRules.id, d.id));

  return NextResponse.json({ ok: true });
}

export async function DELETE(req: Request) {
  const user = await getSessionUser();
  if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const url = new URL(req.url);
  const id = url.searchParams.get("id");
  if (!id) return NextResponse.json({ error: "Missing id" }, { status: 400 });

  await db.delete(recurringRules).where(eq(recurringRules.id, id));
  return NextResponse.json({ ok: true });
}
