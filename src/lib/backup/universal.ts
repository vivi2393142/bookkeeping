import crypto from "node:crypto";
import { strFromU8, strToU8, unzipSync, zipSync } from "fflate";
import * as XLSX from "xlsx";
import { db as defaultDb, type Database } from "@/lib/db";
import * as schema from "@/lib/db/schema";
import { validateTransactionBalance } from "@/lib/ledger/balance";

const TABLE_REGISTRY = [
  { name: "accounts", table: schema.accounts },
  { name: "credit_card_configs", table: schema.creditCardConfigs },
  { name: "installment_plans", table: schema.installmentPlans },
  { name: "loan_configs", table: schema.loanConfigs },
  { name: "recurring_rules", table: schema.recurringRules },
  { name: "exchange_rates", table: schema.exchangeRates },
  { name: "counterparties", table: schema.counterparties },
  { name: "transactions", table: schema.transactions },
  { name: "journal_entries", table: schema.journalEntries },
  { name: "ar_records", table: schema.arRecords },
  { name: "merchant_rules", table: schema.merchantRules },
  { name: "ingest_dedup_log", table: schema.ingestDedupLog },
] as const;

export interface BackupManifest {
  schema_version: string;
  exported_at: string;
  tables: Record<
    string,
    {
      rows: number;
      sha256: string;
    }
  >;
}

function escapeCsvCell(val: unknown): string {
  if (val === null || val === undefined) return "";
  const str = typeof val === "boolean" ? (val ? "1" : "0") : String(val);
  if (/[",\r\n]/.test(str)) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

function toCsv(rows: Array<Record<string, unknown>>): string {
  if (rows.length === 0) return "\uFEFF";
  const headers = Object.keys(rows[0]!);
  const lines = [headers.join(",")];
  for (const row of rows) {
    lines.push(headers.map((h) => escapeCsvCell(row[h])).join(","));
  }
  return "\uFEFF" + lines.join("\n");
}

function escapeSqlValue(val: unknown): string {
  if (val === null || val === undefined) return "NULL";
  if (typeof val === "number") return String(val);
  if (typeof val === "boolean") return val ? "1" : "0";
  return `'${String(val).replace(/'/g, "''")}'`;
}

/**
 * Export all tables into a portable ZIP containing:
 * - `tables/*.csv` (UTF-8 BOM)
 * - `manifest.json` (row counts + SHA-256 checksums)
 * - `dump.sql` (standard SQLite INSERT statements)
 */
export async function exportUniversalBackupZip(
  database: Database = defaultDb
): Promise<{ filename: string; buffer: Uint8Array; manifest: BackupManifest }> {
  const files: Record<string, Uint8Array> = {};
  const manifest: BackupManifest = {
    schema_version: "1.0.0",
    exported_at: new Date().toISOString(),
    tables: {},
  };

  const sqlStatements: string[] = [
    "-- MoneyLog Universal SQL Dump",
    `-- Exported at: ${manifest.exported_at}`,
    "BEGIN TRANSACTION;",
  ];

  for (const { name, table } of TABLE_REGISTRY) {
    const rows = (await database.select().from(table)) as Array<
      Record<string, unknown>
    >;
    const csvContent = toCsv(rows);
    const csvBytes = strToU8(csvContent);
    const sha256 = crypto.createHash("sha256").update(csvBytes).digest("hex");

    files[`tables/${name}.csv`] = csvBytes;
    manifest.tables[name] = { rows: rows.length, sha256 };

    if (rows.length > 0) {
      const cols = Object.keys(rows[0]!);
      for (const row of rows) {
        const values = cols.map((c) => escapeSqlValue(row[c])).join(", ");
        sqlStatements.push(
          `INSERT INTO "${name}" ("${cols.join('", "')}") VALUES (${values});`
        );
      }
    }
  }

  sqlStatements.push("COMMIT;");
  files["dump.sql"] = strToU8(sqlStatements.join("\n"));
  files["manifest.json"] = strToU8(JSON.stringify(manifest, null, 2));

  const dateStr = manifest.exported_at.slice(0, 10);
  return {
    filename: `moneylog-backup-${dateStr}.zip`,
    buffer: zipSync(files, { level: 6 }),
    manifest,
  };
}

/**
 * Export a human-readable 2-sheet Excel workbook (.xlsx) for offline inspection.
 */
export async function exportReadableExcel(
  database: Database = defaultDb
): Promise<{ filename: string; buffer: Buffer }> {
  const allAccounts = await database.select().from(schema.accounts);
  const allTxs = await database.select().from(schema.transactions);
  const allEntries = await database.select().from(schema.journalEntries);
  const allAr = await database.select().from(schema.arRecords);
  const allCps = await database.select().from(schema.counterparties);

  const accMap = new Map(allAccounts.map((a) => [a.id, a]));
  const txMap = new Map(allTxs.map((t) => [t.id, t]));
  const arByEntry = new Map(allAr.map((r) => [r.journalEntryId, r]));
  const cpMap = new Map(allCps.map((c) => [c.id, c.name]));

  const ledgerRows = allEntries.map((e) => {
    const tx = txMap.get(e.transactionId);
    const acc = accMap.get(e.accountId);
    const ar = arByEntry.get(e.id);
    return {
      記帳時間: tx?.postedAt ?? "",
      交易摘要: tx?.description ?? "",
      狀態: tx?.status ?? "",
      來源: tx?.source ?? "",
      科目名稱: acc?.name ?? e.accountId,
      科目類型: acc?.type ?? "",
      原幣金額: e.amount,
      原幣別: e.currency,
      台幣金額: e.baseAmountMinor,
      備註: tx?.memo ?? "",
      代墊對象: ar ? (cpMap.get(ar.counterpartyId) ?? "") : "",
      代墊狀態: ar?.status ?? "",
    };
  });

  const balanceMap = new Map<string, number>();
  for (const e of allEntries) {
    const tx = txMap.get(e.transactionId);
    if (tx?.status !== "POSTED") continue;
    balanceMap.set(
      e.accountId,
      (balanceMap.get(e.accountId) ?? 0) + e.baseAmountMinor
    );
  }

  const snapshotRows = allAccounts
    .filter((a) => a.type === "ASSET" || a.type === "LIABILITY")
    .map((a) => ({
      帳戶名稱: a.name,
      類型: a.type,
      子類型: a.subtype ?? "",
      幣別: a.currency,
      計入總資產: a.includeInTotal ? "是" : "否",
      台幣餘額: balanceMap.get(a.id) ?? 0,
    }));

  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(
    wb,
    XLSX.utils.json_to_sheet(ledgerRows),
    "交易明細總表"
  );
  XLSX.utils.book_append_sheet(
    wb,
    XLSX.utils.json_to_sheet(snapshotRows),
    "帳戶餘額快照"
  );

  const buffer = XLSX.write(wb, { type: "buffer", bookType: "xlsx" }) as Buffer;
  const dateStr = new Date().toISOString().slice(0, 10);
  return {
    filename: `moneylog-readable-${dateStr}.xlsx`,
    buffer,
  };
}

function parseCsv(content: string): Array<Record<string, string>> {
  const clean = content.replace(/^\uFEFF/, "");
  if (!clean.trim()) return [];

  const rows: string[][] = [];
  let curRow: string[] = [];
  let curField = "";
  let inQuotes = false;

  for (let i = 0; i < clean.length; i++) {
    const ch = clean[i]!;
    if (inQuotes) {
      if (ch === '"' && clean[i + 1] === '"') {
        curField += '"';
        i++;
      } else if (ch === '"') {
        inQuotes = false;
      } else {
        curField += ch;
      }
    } else {
      if (ch === '"') {
        inQuotes = true;
      } else if (ch === ",") {
        curRow.push(curField);
        curField = "";
      } else if (ch === "\n") {
        curRow.push(curField);
        rows.push(curRow);
        curRow = [];
        curField = "";
      } else if (ch !== "\r") {
        curField += ch;
      }
    }
  }
  if (curField.length > 0 || curRow.length > 0) {
    curRow.push(curField);
    rows.push(curRow);
  }

  if (rows.length < 2) return [];
  const headers = rows[0]!;
  return rows.slice(1).map((r) => {
    const obj: Record<string, string> = {};
    headers.forEach((h, idx) => {
      obj[h] = r[idx] ?? "";
    });
    return obj;
  });
}

/**
 * Verify SHA-256 checksums & double-entry conservation, then atomically restore from a backup .zip.
 */
export async function restoreFromUniversalZip(
  zipBuffer: Uint8Array,
  database: Database = defaultDb
): Promise<{ restoredTables: number; totalRows: number }> {
  const files = unzipSync(zipBuffer);
  const manifestBytes = files["manifest.json"];
  if (!manifestBytes) {
    throw new Error("備份檔缺少 manifest.json");
  }

  const manifest = JSON.parse(strFromU8(manifestBytes)) as BackupManifest;
  const parsedTables = new Map<string, Array<Record<string, string>>>();
  let totalRows = 0;

  // 1. Verify SHA-256 checksums and row counts
  for (const { name } of TABLE_REGISTRY) {
    const meta = manifest.tables[name];
    const bytes = files[`tables/${name}.csv`];
    if (!meta || !bytes) {
      throw new Error(`備份檔缺少資料表: ${name}`);
    }
    const sha256 = crypto.createHash("sha256").update(bytes).digest("hex");
    if (sha256 !== meta.sha256) {
      throw new Error(`資料表 ${name} SHA-256 校驗失敗，備份可能已損毀`);
    }
    const rows = parseCsv(strFromU8(bytes));
    if (rows.length !== meta.rows) {
      throw new Error(
        `資料表 ${name} 筆數不符（預期 ${meta.rows}，實際 ${rows.length}）`
      );
    }
    parsedTables.set(name, rows);
    totalRows += rows.length;
  }

  // 2. Verify double-entry conservation across all journal_entries
  const jeRows = parsedTables.get("journal_entries") ?? [];
  const byTx = new Map<string, Array<{ baseAmountMinor: number }>>();
  for (const je of jeRows) {
    const txId = je.transaction_id ?? je.transactionId ?? "";
    const amt = Number(je.base_amount_minor ?? je.baseAmountMinor ?? 0);
    const list = byTx.get(txId) ?? [];
    list.push({ baseAmountMinor: amt });
    byTx.set(txId, list);
  }
  for (const [txId, legs] of byTx.entries()) {
    try {
      validateTransactionBalance(legs);
    } catch (err) {
      throw new Error(
        `交易 ${txId} 借貸不平衡: ${err instanceof Error ? err.message : "unknown"}`
      );
    }
  }

  // 3. Atomic wipe & rebuild in reverse/forward FK order
  await database.transaction(async (tx) => {
    for (const { table } of [...TABLE_REGISTRY].reverse()) {
      await tx.delete(table);
    }

    const insertBatch = async (
      table: (typeof TABLE_REGISTRY)[number]["table"],
      rows: Array<Record<string, unknown>>
    ) => {
      for (let i = 0; i < rows.length; i += 200) {
        await tx.insert(table).values(rows.slice(i, i + 200) as never[]);
      }
    };

    const bool = (v: string | undefined) => v === "1" || v === "true";
    const nullable = (v: string | undefined) => (v === "" || v === undefined ? null : v);

    await insertBatch(
      schema.accounts,
      (parsedTables.get("accounts") ?? []).map((r) => ({
        id: r.id!,
        parentId: nullable(r.parentId ?? r.parent_id),
        name: r.name!,
        type: r.type!,
        subtype: nullable(r.subtype),
        currency: r.currency || "TWD",
        includeInTotal: bool(r.includeInTotal ?? r.include_in_total),
        isArchived: bool(r.isArchived ?? r.is_archived),
        sortOrder: Number(r.sortOrder ?? r.sort_order ?? 0),
        metadata: r.metadata || "{}",
        createdAt: r.createdAt ?? r.created_at!,
        updatedAt: r.updatedAt ?? r.updated_at!,
      }))
    );

    await insertBatch(
      schema.counterparties,
      (parsedTables.get("counterparties") ?? []).map((r) => ({
        id: r.id!,
        name: r.name!,
        notes: nullable(r.notes),
        createdAt: r.createdAt ?? r.created_at!,
      }))
    );

    await insertBatch(
      schema.transactions,
      (parsedTables.get("transactions") ?? []).map((r) => ({
        id: r.id!,
        postedAt: r.postedAt ?? r.posted_at!,
        description: r.description!,
        memo: nullable(r.memo),
        tags: r.tags || "[]",
        status: r.status || "POSTED",
        source: r.source || "MANUAL",
        idempotencyKey: nullable(r.idempotencyKey ?? r.idempotency_key),
        rawPayload: nullable(r.rawPayload ?? r.raw_payload),
        createdAt: r.createdAt ?? r.created_at!,
        updatedAt: r.updatedAt ?? r.updated_at!,
      }))
    );

    await insertBatch(
      schema.journalEntries,
      jeRows.map((r) => ({
        id: r.id!,
        transactionId: r.transactionId ?? r.transaction_id!,
        accountId: r.accountId ?? r.account_id!,
        amount: Number(r.amount),
        currency: r.currency || "TWD",
        exchangeRateScaled: Number(r.exchangeRateScaled ?? r.exchange_rate_scaled ?? 1_000_000),
        baseAmountMinor: Number(r.baseAmountMinor ?? r.base_amount_minor),
        createdAt: r.createdAt ?? r.created_at!,
      }))
    );

    await insertBatch(
      schema.arRecords,
      (parsedTables.get("ar_records") ?? []).map((r) => ({
        id: r.id!,
        journalEntryId: r.journalEntryId ?? r.journal_entry_id!,
        counterpartyId: r.counterpartyId ?? r.counterparty_id!,
        originalAmount: Number(r.originalAmount ?? r.original_amount),
        status: r.status || "OPEN",
        settledTransactionId: nullable(r.settledTransactionId ?? r.settled_transaction_id),
        settledAt: nullable(r.settledAt ?? r.settled_at),
        createdAt: r.createdAt ?? r.created_at!,
      }))
    );

    await insertBatch(
      schema.merchantRules,
      (parsedTables.get("merchant_rules") ?? []).map((r) => ({
        id: r.id!,
        matchPattern: r.matchPattern ?? r.match_pattern!,
        matchType: r.matchType ?? r.match_type ?? "EXACT",
        debitAccountId: r.debitAccountId ?? r.debit_account_id!,
        creditAccountId: nullable(r.creditAccountId ?? r.credit_account_id),
        priority: Number(r.priority ?? 100),
        createdAt: r.createdAt ?? r.created_at!,
      }))
    );

    await insertBatch(
      schema.creditCardConfigs,
      (parsedTables.get("credit_card_configs") ?? []).map((r) => ({
        accountId: r.accountId ?? r.account_id!,
        creditLimit: Number(r.creditLimit ?? r.credit_limit ?? 0),
        statementClosingDay: Number(r.statementClosingDay ?? r.statement_closing_day ?? 27),
        paymentDueDay: Number(r.paymentDueDay ?? r.payment_due_day ?? 13),
        autoDebitAccountId: nullable(r.autoDebitAccountId ?? r.auto_debit_account_id),
        autoDebitEnabled: bool(r.autoDebitEnabled ?? r.auto_debit_enabled),
      }))
    );

    await insertBatch(
      schema.recurringRules,
      (parsedTables.get("recurring_rules") ?? []).map((r) => ({
        id: r.id!,
        name: r.name!,
        frequency: r.frequency || "MONTHLY",
        intervalValue: Number(r.intervalValue ?? r.interval_value ?? 1),
        dayOfMonth:
          r.dayOfMonth || r.day_of_month
            ? Number(r.dayOfMonth ?? r.day_of_month)
            : null,
        autoPost: bool(r.autoPost ?? r.auto_post),
        templatePayload: r.templatePayload ?? r.template_payload ?? "{}",
        nextRunAt: r.nextRunAt ?? r.next_run_at!,
        lastRunAt: nullable(r.lastRunAt ?? r.last_run_at),
        isActive: bool(r.isActive ?? r.is_active),
        createdAt: r.createdAt ?? r.created_at!,
      }))
    );

    await insertBatch(
      schema.exchangeRates,
      (parsedTables.get("exchange_rates") ?? []).map((r) => ({
        currency: r.currency!,
        rateScaled: Number(r.rateScaled ?? r.rate_scaled),
        source: r.source || "MANUAL",
        updatedAt: r.updatedAt ?? r.updated_at!,
      }))
    );
  });

  return { restoredTables: TABLE_REGISTRY.length, totalRows };
}
