import { NextResponse } from "next/server";
import { verifyBearerToken } from "@/lib/auth";
import { ensureDefaultAccounts } from "@/lib/db/seed";
import { IngestRequestSchema } from "@/lib/ingest/regex-parser";
import { processIngestRequest } from "@/lib/ingest/service";

export async function POST(req: Request) {
  if (!verifyBearerToken(req)) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  try {
    const body = await req.json();
    const parsed = IngestRequestSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: "Invalid request payload", issues: parsed.error.issues },
        { status: 400 }
      );
    }

    await ensureDefaultAccounts();
    const result = await processIngestRequest(parsed.data);
    return NextResponse.json(result, { status: 200 });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Ingest failed" },
      { status: 500 }
    );
  }
}
