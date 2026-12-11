import { sql } from "drizzle-orm";
import {
  sqliteTable,
  text,
  integer,
  AnySQLiteColumn,
  index,
} from "drizzle-orm/sqlite-core";

export const ACCOUNT_TYPES = [
  "ASSET",
  "LIABILITY",
  "INCOME",
  "EXPENSE",
  "EQUITY",
] as const;
export type AccountType = (typeof ACCOUNT_TYPES)[number];

export const ACCOUNT_SUBTYPES = [
  "CASH",
  "BANK",
  "E_WALLET",
  "CREDIT_CARD",
  "LOAN",
  "RECEIVABLE",
  "INVESTMENT",
  "TIME_DEPOSIT",
  "OTHER",
] as const;
export type AccountSubtype = (typeof ACCOUNT_SUBTYPES)[number];

export const AMORTIZATION_TYPES = [
  "INSTALLMENT",
  "EQUAL_PRINCIPAL",
  "REVOLVING",
] as const;
export type AmortizationType = (typeof AMORTIZATION_TYPES)[number];

export const RECURRING_FREQUENCIES = [
  "DAILY",
  "WEEKLY",
  "MONTHLY",
  "YEARLY",
] as const;
export type RecurringFrequency = (typeof RECURRING_FREQUENCIES)[number];

/**
 * Unified chart of accounts & 2-level category tree.
 * Balances are always derived from `journal_entries` (no redundant balance column).
 */
export const accounts = sqliteTable(
  "accounts",
  {
    id: text("id").primaryKey(),
    parentId: text("parent_id").references((): AnySQLiteColumn => accounts.id, {
      onDelete: "restrict",
    }),
    name: text("name").notNull(),
    type: text("type", { enum: ACCOUNT_TYPES }).notNull(),
    subtype: text("subtype", { enum: ACCOUNT_SUBTYPES }),
    currency: text("currency").notNull().default("TWD"),
    includeInTotal: integer("include_in_total", { mode: "boolean" })
      .notNull()
      .default(true),
    isArchived: integer("is_archived", { mode: "boolean" })
      .notNull()
      .default(false),
    sortOrder: integer("sort_order").notNull().default(0),
    metadata: text("metadata").notNull().default("{}"),
    createdAt: text("created_at")
      .notNull()
      .default(sql`(DATETIME('now'))`),
    updatedAt: text("updated_at")
      .notNull()
      .default(sql`(DATETIME('now'))`),
  },
  (table) => [
    index("idx_accounts_type").on(table.type),
    index("idx_accounts_parent_id").on(table.parentId),
  ]
);

export const creditCardConfigs = sqliteTable("credit_card_configs", {
  accountId: text("account_id")
    .primaryKey()
    .references(() => accounts.id, { onDelete: "cascade" }),
  creditLimit: integer("credit_limit").notNull(),
  statementClosingDay: integer("statement_closing_day").notNull(),
  paymentDueDay: integer("payment_due_day").notNull(),
  autoDebitAccountId: text("auto_debit_account_id").references(
    () => accounts.id,
    { onDelete: "restrict" }
  ),
  autoDebitEnabled: integer("auto_debit_enabled", { mode: "boolean" })
    .notNull()
    .default(false),
});

export const installmentPlans = sqliteTable("installment_plans", {
  id: text("id").primaryKey(),
  accountId: text("account_id")
    .notNull()
    .references(() => accounts.id, { onDelete: "cascade" }),
  expenseAccountId: text("expense_account_id")
    .notNull()
    .references(() => accounts.id, { onDelete: "restrict" }),
  description: text("description").notNull(),
  totalAmount: integer("total_amount").notNull(),
  totalPeriods: integer("total_periods").notNull(),
  currentPeriod: integer("current_period").notNull().default(1),
  periodAmount: integer("period_amount").notNull(),
  firstPeriodAmount: integer("first_period_amount").notNull(),
  startDate: text("start_date").notNull(),
  isActive: integer("is_active", { mode: "boolean" }).notNull().default(true),
  createdAt: text("created_at")
    .notNull()
    .default(sql`(DATETIME('now'))`),
});

export const loanConfigs = sqliteTable("loan_configs", {
  accountId: text("account_id")
    .primaryKey()
    .references(() => accounts.id, { onDelete: "cascade" }),
  principalAmount: integer("principal_amount").notNull(),
  /** Interest rate in basis points (e.g., 215 = 2.15%). Avoids float precision drift. */
  annualInterestRateBps: integer("annual_interest_rate_bps").notNull(),
  amortizationType: text("amortization_type", { enum: AMORTIZATION_TYPES })
    .notNull()
    .default("INSTALLMENT"),
  billingDay: integer("billing_day").notNull(),
  linkedPaymentAccountId: text("linked_payment_account_id").references(
    () => accounts.id,
    { onDelete: "restrict" }
  ),
  interestExpenseAccountId: text("interest_expense_account_id").references(
    () => accounts.id,
    { onDelete: "restrict" }
  ),
  totalPeriods: integer("total_periods").notNull(),
});

export const recurringRules = sqliteTable("recurring_rules", {
  id: text("id").primaryKey(),
  name: text("name").notNull(),
  frequency: text("frequency", { enum: RECURRING_FREQUENCIES }).notNull(),
  intervalValue: integer("interval_value").notNull().default(1),
  dayOfMonth: integer("day_of_month"),
  dayOfWeek: integer("day_of_week"),
  autoPost: integer("auto_post", { mode: "boolean" }).notNull().default(false),
  templatePayload: text("template_payload").notNull(),
  lastRunAt: text("last_run_at"),
  nextRunAt: text("next_run_at").notNull(),
  isActive: integer("is_active", { mode: "boolean" }).notNull().default(true),
});

/**
 * Editable reference FX rates (base: TWD).
 * Stored as scaled integer (scale = 1_000_000) to avoid IEEE 754 floats.
 */
export const exchangeRates = sqliteTable("exchange_rates", {
  currency: text("currency").primaryKey(),
  rateScaled: integer("rate_scaled").notNull(),
  source: text("source").notNull().default("MANUAL"),
  updatedAt: text("updated_at")
    .notNull()
    .default(sql`(DATETIME('now'))`),
});
