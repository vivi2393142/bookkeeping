import { sql } from "drizzle-orm";
import { sqliteTable, text, integer, index } from "drizzle-orm/sqlite-core";
import { accounts } from "./accounts";
import { transactions } from "./transactions";

export const MATCH_TYPES = ["EXACT", "REGEX"] as const;
export type MatchType = (typeof MATCH_TYPES)[number];

export const RULE_TX_KINDS = ["EXPENSE", "INCOME", "TRANSFER"] as const;
export type RuleTxKind = (typeof RULE_TX_KINDS)[number];

export const merchantRules = sqliteTable(
  "merchant_rules",
  {
    id: text("id").primaryKey(),
    matchPattern: text("match_pattern").notNull(),
    matchType: text("match_type", { enum: MATCH_TYPES })
      .notNull()
      .default("EXACT"),
    sourcePattern: text("source_pattern").notNull().default("*"),
    overrideDescription: text("override_description"),
    txKind: text("tx_kind", { enum: RULE_TX_KINDS })
      .notNull()
      .default("EXPENSE"),
    debitAccountId: text("debit_account_id")
      .notNull()
      .references(() => accounts.id, { onDelete: "restrict" }),
    creditAccountId: text("credit_account_id").references(() => accounts.id, {
      onDelete: "restrict",
    }),
    priority: integer("priority").notNull().default(100),
    isEnabled: integer("is_enabled", { mode: "boolean" }).notNull().default(true),
    hitCount: integer("hit_count").notNull().default(0),
    lastHitAt: text("last_hit_at"),
    origin: text("origin").notNull().default("MANUAL"),
    createdAt: text("created_at")
      .notNull()
      .default(sql`(DATETIME('now'))`),
  },
  (table) => [index("idx_merchant_rules_priority").on(table.priority)]
);

export const llmTitleCache = sqliteTable("llm_title_cache", {
  cacheKey: text("cache_key").primaryKey(),
  shortTitle: text("short_title").notNull(),
  createdAt: text("created_at")
    .notNull()
    .default(sql`(DATETIME('now'))`),
});

export const ingestRules = sqliteTable(
  "ingest_rules",
  {
    id: text("id").primaryKey(),
    name: text("name").notNull(),
    sourcePattern: text("source_pattern").notNull().default("*"),
    regexPattern: text("regex_pattern").notNull(),
    amountGroup: integer("amount_group").notNull().default(1),
    merchantGroup: integer("merchant_group"),
    accountGroup: integer("account_group"),
    defaultAccountId: text("default_account_id").references(() => accounts.id, {
      onDelete: "set null",
    }),
    priority: integer("priority").notNull().default(100),
    isEnabled: integer("is_enabled", { mode: "boolean" }).notNull().default(true),
    createdAt: text("created_at")
      .notNull()
      .default(sql`(DATETIME('now'))`),
  },
  (table) => [index("idx_ingest_rules_priority").on(table.priority)]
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
