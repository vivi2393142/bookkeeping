/**
 * Custom domain errors for the double-entry accounting engine.
 */
export class UnbalancedJournalEntryError extends Error {
  public readonly sum: number;

  constructor(sum: number, message?: string) {
    super(
      message ??
        `Journal entries are unbalanced: base_amount_minor sum is ${sum}, expected 0`
    );
    this.name = "UnbalancedJournalEntryError";
    this.sum = sum;
  }
}

export class InvalidJournalEntryError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "InvalidJournalEntryError";
  }
}

export class DomainNotFoundError extends Error {
  constructor(entity: string, id: string) {
    super(`${entity} not found: ${id}`);
    this.name = "DomainNotFoundError";
  }
}

export class InvalidArOperationError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "InvalidArOperationError";
  }
}
