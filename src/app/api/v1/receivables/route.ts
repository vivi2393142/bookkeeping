import { NextResponse } from "next/server";
import { and, eq } from "drizzle-orm";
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
  direction: z.enum(["RECEIVABLE", "PAYABLE"]).default("RECEIVABLE"),
  selfShareAmount: z.number().int().min(0).optional(),
  selfExpenseAccountId: z.string().min(1).optional(),
  description: z.string().optional(),
});

export async function GET() {
  const user = await getSessionUser();
  if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const [groups, payableGroups] = await Promise.all([
    getOpenArByCounterparty(db, "RECEIVABLE"),
    getOpenArByCounterparty(db, "PAYABLE"),
  ]);
  return NextResponse.json({ groups, payableGroups });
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

    const isPayable = parsed.data.direction === "PAYABLE";
    const acc = await db
      .select()
      .from(accounts)
      .where(
        and(
          eq(accounts.type, isPayable ? "LIABILITY" : "ASSET"),
          eq(accounts.subtype, "RECEIVABLE")
        )
      )
      .limit(1);

    if (!acc[0]) {
      return NextResponse.json(
        { error: isPayable ? "找不到 AP 應付帳戶" : "找不到 AR 應收帳戶" },
        { status: 400 }
      );
    }

    const result = await settleArRecords({
      arIds: parsed.data.arIds,
      targetAccountId: parsed.data.targetAccountId,
      arAccountId: acc[0].id,
      direction: parsed.data.direction,
      ...(parsed.data.selfShareAmount !== undefined
        ? { selfShareAmount: parsed.data.selfShareAmount }
        : {}),
      ...(parsed.data.selfExpenseAccountId !== undefined
        ? { selfExpenseAccountId: parsed.data.selfExpenseAccountId }
        : {}),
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
