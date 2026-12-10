import { sql } from "drizzle-orm";
import { sqliteTable, text, integer, index } from "drizzle-orm/sqlite-core";
import { accounts } from "./accounts";
import { transactions } from "./transactions";

export const MATCH_TYPES = ["EXACT", "REGEX"] as const;
export type MatchType = (typeof MATCH_TYPES)[number];

export const merchantRules = sqliteTable(
  "merchant_rules",
  {
    id: text("id").primaryKey(),
    matchPattern: text("match_pattern").notNull(),
    matchType: text("match_type", { enum: MATCH_TYPES })
      .notNull()
      .default("EXACT"),
    debitAccountId: text("debit_account_id")
      .notNull()
      .references(() => accounts.id, { onDelete: "restrict" }),
    creditAccountId: text("credit_account_id").references(() => accounts.id, {
      onDelete: "restrict",
    }),
    priority: integer("priority").notNull().default(100),
    createdAt: text("created_at")
      .notNull()
      .default(sql`(DATETIME('now'))`),
  },
  (table) => [index("idx_merchant_rules_priority").on(table.priority)]
);

export const ingestDedupLog = sqliteTable("ingest_dedup_log", {
  hash: text("hash").primaryKey(),
  transactionId: text("transaction_id").references(() => transactions.id, {
    onDelete: "set null",
  }),
  source: text("source").notNull(),
  createdAt: text("created_at")
    .notNull()
    .default(sql`(DATETIME('now'))`),
});
