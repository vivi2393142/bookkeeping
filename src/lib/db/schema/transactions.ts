import { sql } from "drizzle-orm";
import {
  sqliteTable,
  text,
  integer,
  index,
  uniqueIndex,
} from "drizzle-orm/sqlite-core";
import { accounts } from "./accounts";

export const TRANSACTION_STATUSES = [
  "POSTED",
  "NEEDS_REVIEW",
  "DRAFT",
] as const;
export type TransactionStatus = (typeof TRANSACTION_STATUSES)[number];

export const TRANSACTION_SOURCES = [
  "MANUAL",
  "IOS_SHORTCUT",
  "RECURRING",
  "AUTO_DEBIT",
  "IMPORT_XLSX",
] as const;
export type TransactionSource = (typeof TRANSACTION_SOURCES)[number];

export const AR_STATUSES = ["OPEN", "SETTLED"] as const;
export type ArStatus = (typeof AR_STATUSES)[number];

export const AR_DIRECTIONS = ["RECEIVABLE", "PAYABLE"] as const;
export type ArDirection = (typeof AR_DIRECTIONS)[number];

export const counterparties = sqliteTable("counterparties", {
  id: text("id").primaryKey(),
  name: text("name").notNull().unique(),
  notes: text("notes"),
  createdAt: text("created_at")
    .notNull()
    .default(sql`(DATETIME('now'))`),
});

export const transactions = sqliteTable(
  "transactions",
  {
    id: text("id").primaryKey(),
    postedAt: text("posted_at").notNull(),
    description: text("description").notNull(),
    memo: text("memo"),
    tags: text("tags").notNull().default("[]"),
    status: text("status", { enum: TRANSACTION_STATUSES })
      .notNull()
      .default("POSTED"),
    source: text("source", { enum: TRANSACTION_SOURCES })
      .notNull()
      .default("MANUAL"),
    idempotencyKey: text("idempotency_key"),
    rawPayload: text("raw_payload"),
    createdAt: text("created_at")
      .notNull()
      .default(sql`(DATETIME('now'))`),
    updatedAt: text("updated_at")
      .notNull()
      .default(sql`(DATETIME('now'))`),
  },
  (table) => [
    index("idx_transactions_posted_at").on(table.postedAt),
    index("idx_transactions_status").on(table.status),
    uniqueIndex("idx_transactions_idempotency").on(table.idempotencyKey),
  ]
);

export const journalEntries = sqliteTable(
  "journal_entries",
  {
    id: text("id").primaryKey(),
    transactionId: text("transaction_id")
      .notNull()
      .references(() => transactions.id, { onDelete: "cascade" }),
    accountId: text("account_id")
      .notNull()
      .references(() => accounts.id, { onDelete: "restrict" }),
    /** Original currency amount in minor units (TWD = integer yuan). Signed: debit > 0, credit < 0. */
    amount: integer("amount").notNull(),
    currency: text("currency").notNull().default("TWD"),
    /** Locked FX rate scaled by 1_000_000 (1_000_000 = 1.0). */
    exchangeRateScaled: integer("exchange_rate_scaled")
      .notNull()
      .default(1_000_000),
    /** Base currency (TWD) integer amount. Sum within a transaction MUST equal 0. */
    baseAmountMinor: integer("base_amount_minor").notNull(),
    createdAt: text("created_at")
      .notNull()
      .default(sql`(DATETIME('now'))`),
  },
  (table) => [
    index("idx_journal_entries_tx_id").on(table.transactionId),
    index("idx_journal_entries_account_id").on(table.accountId),
  ]
);

export const arRecords = sqliteTable(
  "ar_records",
  {
    id: text("id").primaryKey(),
    journalEntryId: text("journal_entry_id")
      .notNull()
      .unique()
      .references(() => journalEntries.id, { onDelete: "cascade" }),
    counterpartyId: text("counterparty_id")
      .notNull()
      .references(() => counterparties.id, { onDelete: "restrict" }),
    originalAmount: integer("original_amount").notNull(),
    direction: text("direction", { enum: AR_DIRECTIONS })
      .notNull()
      .default("RECEIVABLE"),
    status: text("status", { enum: AR_STATUSES }).notNull().default("OPEN"),
    settledTransactionId: text("settled_transaction_id").references(
      () => transactions.id,
      { onDelete: "set null" }
    ),
    settledAt: text("settled_at"),
    createdAt: text("created_at")
      .notNull()
      .default(sql`(DATETIME('now'))`),
  },
  (table) => [
    index("idx_ar_records_status").on(table.status),
    index("idx_ar_records_counterparty").on(table.counterpartyId),
  ]
);
