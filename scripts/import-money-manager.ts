import fs from "node:fs";
import path from "node:path";
import { db } from "@/lib/db";
import {
  executeMoneyManagerImport,
  previewMoneyManagerImport,
} from "@/lib/importers/money-manager-xlsx";

async function main() {
  const filePath = process.argv[2] ?? path.resolve(process.cwd(), "2026-12-10.xlsx");
  if (!fs.existsSync(filePath)) {
    console.error(`File not found: ${filePath}`);
    process.exit(1);
  }

  const buffer = fs.readFileSync(filePath);
  const preview = previewMoneyManagerImport(buffer);
  console.log("Import Preview:", JSON.stringify(preview, null, 2));

  if (process.argv.includes("--dry-run")) {
    console.log("Dry-run complete.");
    return;
  }

  const result = await executeMoneyManagerImport(buffer, db);
  console.log("Import Executed:", JSON.stringify(result, null, 2));
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
