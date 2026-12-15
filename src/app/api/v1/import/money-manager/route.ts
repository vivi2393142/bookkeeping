import { NextResponse } from "next/server";
import { getSessionUser } from "@/lib/auth";
import {
  executeMoneyManagerImport,
  previewMoneyManagerImport,
} from "@/lib/importers/money-manager-xlsx";

export async function POST(req: Request) {
  const user = await getSessionUser();
  if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  try {
    const formData = await req.formData();
    const file = formData.get("file");
    const mode = String(formData.get("mode") ?? "preview");
    const incremental = formData.get("incremental") !== "false";

    if (!(file instanceof File)) {
      return NextResponse.json({ error: "請選擇 .xlsx 檔案" }, { status: 400 });
    }

    const buffer = Buffer.from(await file.arrayBuffer());

    if (mode === "preview") {
      const preview = previewMoneyManagerImport(buffer);
      return NextResponse.json({ preview });
    }

    const result = await executeMoneyManagerImport(buffer, undefined, undefined, {
      incremental,
    });
    return NextResponse.json({ result });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Import failed" },
      { status: 400 }
    );
  }
}
