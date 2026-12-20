// The bank statement import (the internet-bank export). Called by the action in
// app/api/actions/import, which adds the session and role check. Each call
// handles one chunk of the file.
//
// There used to be a second importer for the original statement format. It
// wrote rows without rowHash, so the same period imported through both would
// have doubled the income; it was removed.

import type { NetBankTransactionData } from "@/components/upload-file/readFile";
import { db } from "@/lib/db";
import { bankRowHash } from "@/utils/bankRowHash";
import { AccountType, Prisma, TransactionType } from "@prisma/client";

type StatementRow = Pick<
  NetBankTransactionData,
  "inputAmount" | "outputAmount" | "description"
>;

/** Money in is INCOME, money out is PAYMENT; a row with neither is UNKNOWN. */
function amountAndType(row: StatementRow): {
  amount: number;
  type: TransactionType;
} {
  if (row.inputAmount > 0) return { amount: row.inputAmount, type: "INCOME" };
  if (row.outputAmount > 0) return { amount: row.outputAmount, type: "PAYMENT" };
  return { amount: 0, type: "UNKNOWN" };
}

/** A card-to-card description names exactly two 16-digit cards: the sender's,
 *  then the receiver's. Anything else names no card pair. */
function cardPair(description: string): {
  senderAccount: string | null;
  recieverAccount: string | null;
} {
  const cards = description.match(/\b\d{16}\b/g) ?? [];
  return cards.length === 2
    ? { senderAccount: cards[0], recieverAccount: cards[1] }
    : { senderAccount: null, recieverAccount: null };
}

function requireAccountNumber(bankAccountNumber: string) {
  if (bankAccountNumber === "") {
    throw new Error("شماره حساب بانک الزامی هست");
  }
}

//------------------------------------------------------------------------------
// The internet-bank export.

export interface ImportFailure {
  /** Enough of the row to find it in the statement. */
  reference: string;
  reason: string;
}

export interface AddBankDataResponse {
  message: string;
  /** Rows written. Kept under the original name so the other importers, which
   *  share useChunkedUpload, are unaffected. */
  addedShops: number;
  /** Rows that genuinely could not be written. Was previously inflated by
   *  duplicates, which made a partial import indistinguishable from a clean
   *  one — that is how the INT4 overflow stayed invisible for weeks. */
  failedShops: number;
  /** Rows already present. A statement is fetched by date range, so overlapping
   *  ranges are normal and skipping is the expected, healthy outcome. */
  skipped: number;
  processed: number;
  failures: ImportFailure[];
}

/** Failure reasons are reported per chunk; cap what travels to the client. */
const MAX_REPORTED_FAILURES = 20;

/** Turns a driver error into something an admin can act on. */
function describeError(error: unknown): string {
  const message = error instanceof Error ? error.message : String(error);
  const lastLine = message.split("\n").filter((l) => l.trim()).slice(-1)[0];

  // The bug this reporting exists for: a rial value above 2^31-1 cannot fit
  // Postgres INT4, so the row was dropped silently.
  if (/into an INT4|out of range for type integer/i.test(message)) {
    return "مبلغ یا مانده بزرگ‌تر از حد مجاز ستون عددی است (سرریز عددی).";
  }
  if (error instanceof Prisma.PrismaClientKnownRequestError) {
    return `${error.code}: ${lastLine ?? message}`;
  }
  return lastLine ?? message;
}

function toNetBankRow(
  row: NetBankTransactionData,
  accountType: AccountType,
  bankAccountNumber: string
): Prisma.BankTransactionCreateManyInput {
  const { amount, type } = amountAndType(row);

  return {
    date: new Date(row.date).toISOString(),
    description: row.description,
    bankReferenceId: row.transactionId,
    balance: row.balanceAmount,
    amount,
    type,
    registered: false,
    ...cardPair(row.description),
    branch: row.branch,
    bankAccountNumber,
    accountType,
    bankRecieptId: row.bankRecieptId,
    chequeNumber: row.chequeNumber,
    // Identity: the unique index on this column is what makes re-importing an
    // overlapping date range idempotent.
    // bankReferenceId is deliberately absent — see utils/bankRowHash.ts.
    rowHash: bankRowHash({
      accountType,
      bankAccountNumber,
      amount,
      balance: row.balanceAmount,
      date: row.date,
      description: row.description,
    }),
  };
}

function netImportMessage(result: Omit<AddBankDataResponse, "message">) {
  const parts = [`${result.addedShops} ثبت شد`];
  if (result.skipped) parts.push(`${result.skipped} تکراری`);
  if (result.failedShops) parts.push(`${result.failedShops} ناموفق`);
  return `${parts.join("، ")} از ${result.processed} ردیف.`;
}

export async function importNetBankStatement(
  accountType: AccountType,
  bankAccountNumber: string,
  data: NetBankTransactionData[]
): Promise<AddBankDataResponse> {
  requireAccountNumber(bankAccountNumber);

  const rows = data.map((row) =>
    toNetBankRow(row, accountType, bankAccountNumber)
  );
  const processed = data.length;
  const failures: ImportFailure[] = [];

  // Fast path: one round trip for the whole chunk. skipDuplicates lets the
  // unique index absorb rows we already hold, so `count` is exactly the number
  // of genuinely new rows and the remainder were duplicates.
  try {
    const { count } = await db.bankTransaction.createMany({
      data: rows,
      skipDuplicates: true,
    });

    const result = {
      addedShops: count,
      skipped: processed - count,
      failedShops: 0,
      processed,
      failures,
    };
    return { ...result, message: netImportMessage(result) };
  } catch {
    // createMany is all-or-nothing, so a single bad row fails the batch. Fall
    // back to per-row inserts to isolate exactly which rows are bad and why,
    // instead of losing the whole chunk.
  }

  let added = 0;
  let skipped = 0;

  for (let i = 0; i < rows.length; i++) {
    const row = rows[i];
    try {
      await db.bankTransaction.create({ data: row });
      added++;
    } catch (error) {
      if (
        error instanceof Prisma.PrismaClientKnownRequestError &&
        error.code === "P2002"
      ) {
        skipped++; // already imported — expected on an overlapping date range
        continue;
      }
      if (failures.length < MAX_REPORTED_FAILURES) {
        failures.push({
          reference: `${data[i].date} / ${data[i].bankRecieptId || row.bankReferenceId} / ${row.amount}`,
          reason: describeError(error),
        });
      }
      console.error("[NetBankImport] row failed:", row.bankReferenceId, error);
    }
  }

  const result = {
    addedShops: added,
    skipped,
    failedShops: processed - added - skipped,
    processed,
    failures,
  };
  return { ...result, message: netImportMessage(result) };
}
