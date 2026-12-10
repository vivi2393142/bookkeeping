import { NextResponse } from "next/server";
import { eq } from "drizzle-orm";
import { z } from "zod";
import { getSessionUser } from "@/lib/auth";
import { db } from "@/lib/db";
import { accounts } from "@/lib/db/schema";
import {
  getOpenArByCounterparty,
  settleArRecords,
} from "@/lib/ledger/ar-service";

const SettleSchema = z.object({
  arIds: z.array(z.string().min(1)).min(1),
  targetAccountId: z.string().min(1),
  description: z.string().optional(),
});

export async function GET() {
  const user = await getSessionUser();
  if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const groups = await getOpenArByCounterparty();
  return NextResponse.json({ groups });
}

export async function POST(req: Request) {
  const user = await getSessionUser();
  if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  try {
    const body = await req.json();
    const parsed = SettleSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: "Invalid settlement payload", issues: parsed.error.issues },
        { status: 400 }
      );
    }

    const arAcc = await db
      .select()
      .from(accounts)
      .where(eq(accounts.subtype, "RECEIVABLE"))
      .limit(1);

    if (!arAcc[0]) {
      return NextResponse.json(
        { error: "找不到應收帳款 (AR) 帳戶" },
        { status: 400 }
      );
    }

    const result = await settleArRecords({
      arIds: parsed.data.arIds,
      targetAccountId: parsed.data.targetAccountId,
      arAccountId: arAcc[0].id,
      ...(parsed.data.description
        ? { description: parsed.data.description }
        : {}),
    });

    return NextResponse.json(result);
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Settlement failed" },
      { status: 400 }
    );
  }
}
