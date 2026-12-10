import { NextResponse } from "next/server";
import { getSessionUser } from "@/lib/auth";
import { analyzeNotificationScreenshots } from "@/lib/ingest/screenshot-analyzer";

export async function POST(req: Request) {
  const user = await getSessionUser();
  if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  try {
    const formData = await req.formData();
    const files = formData.getAll("files");
    const images: Array<{ mimeType: string; base64Data: string }> = [];

    for (const item of files) {
      if (item instanceof File) {
        const buf = Buffer.from(await item.arrayBuffer());
        images.push({
          mimeType: item.type || "image/png",
          base64Data: buf.toString("base64"),
        });
      }
    }

    const analysis = await analyzeNotificationScreenshots(images);
    return NextResponse.json({ analysis });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Analysis failed" },
      { status: 400 }
    );
  }
}
