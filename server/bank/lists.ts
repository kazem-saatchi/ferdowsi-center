// Bank statement reads for the admin panel. Called by the actions in
// app/api/actions/bank, which add the session and role check. amount/balance
// are BigInt in the database; the lists convert them (utils/bankAmount.ts).

import { db } from "@/lib/db";
import {
  serializeBankTransaction,
  SerializedBankTransaction,
} from "@/utils/bankAmount";
import {
  BankTransactionFilters,
  BankTransactionSortField,
  buildBankTransactionWhere,
} from "@/utils/bankTransactionFilters";
import { BankTransaction, Prisma } from "@prisma/client";

export interface BankTransactionPage {
  data: SerializedBankTransaction[];
  totalCount: number;
  totalPages: number;
  currentPage: number;
}

//------------------------------------------------------------------------------

/** Pagination and sorting on top of the shared filter set. Every filter is
 *  optional, so callers that pass only page/limit keep working. */
export interface GetTransactionsOptions extends BankTransactionFilters {
  page?: number;
  limit?: number;
  sortBy?: BankTransactionSortField;
  sortOrder?: "asc" | "desc";
}

/** Upper bound on page size, so one call cannot page the whole ledger out in a
 *  single request. */
const MAX_LIMIT = 100;

/** The whole statement, filtered. */
export async function listBankTransactions(
  options: GetTransactionsOptions
): Promise<BankTransactionPage> {
  const {
    page = 1,
    limit: requestedLimit = 10,
    sortBy = "date",
    sortOrder = "desc",
    ...filters
  } = options;

  const limit = Math.min(requestedLimit, MAX_LIMIT);
  const skip = (page - 1) * limit;

  // One clause for both queries — the rows and the count that pages them can
  // never disagree about what "matching" means.
  const where = buildBankTransactionWhere(filters);

  try {
    const [transactions, totalCount] = await db.$transaction([
      db.bankTransaction.findMany({
        skip,
        take: limit,
        orderBy: { [sortBy]: sortOrder },
        where,
      }),
      db.bankTransaction.count({ where }),
    ]);

    return {
      data: transactions.map(serializeBankTransaction),
      totalCount,
      totalPages: Math.ceil(totalCount / limit),
      currentPage: page,
    };
  } catch (error) {
    console.error("Failed to fetch bank transactions:", error);
    throw new Error("دریافت تراکنش‌های بانکی انجام نشد.");
  }
}

//------------------------------------------------------------------------------
// The work lists: rows not yet registered as anything and not taken off the
// list by hand, of one kind each.

export interface UnregisteredOptions {
  page?: number;
  limit?: number;
  sortBy?: keyof BankTransaction;
  sortOrder?: "asc" | "desc";
}

const unregistered = {
  registered: false,
  registerAble: true,
} satisfies Prisma.BankTransactionWhereInput;

/** Card-to-card transfers carry both account numbers; other bank deposits
 *  carry neither. */
const cardToCard = {
  recieverAccount: { not: null },
  senderAccount: { not: null },
} satisfies Prisma.BankTransactionWhereInput;

const UNREGISTERED_LISTS = {
  /** Card-to-card transfers in: charge payments to register. */
  cardTransfer: {
    rows: { ...cardToCard, ...unregistered, type: "INCOME" },
    count: { ...cardToCard, ...unregistered, type: "INCOME" },
    failure: "دریافت تراکنش‌های بانکی انجام نشد.",
  },
  /** Card-to-card transfers out: bounced or refunded payments. */
  failedCardTransfer: {
    rows: { ...cardToCard, ...unregistered, type: "PAYMENT" },
    count: { ...cardToCard, ...unregistered, type: "UNKNOWN" },
    failure: "دریافت تراکنش‌های ناموفق انجام نشد.",
  },
  /** Every other deposit. */
  incomeTransfer: {
    rows: { recieverAccount: null, senderAccount: null, ...unregistered, type: "INCOME" },
    count: { recieverAccount: null, senderAccount: null, ...unregistered, type: "INCOME" },
    failure: "دریافت تراکنش‌های بانکی انجام نشد.",
  },
} satisfies Record<
  string,
  {
    rows: Prisma.BankTransactionWhereInput;
    count: Prisma.BankTransactionWhereInput;
    failure: string;
  }
>;

export type UnregisteredList = keyof typeof UNREGISTERED_LISTS;

export async function listUnregistered(
  list: UnregisteredList,
  options: UnregisteredOptions
): Promise<BankTransactionPage> {
  const { page = 1, limit = 100, sortBy = "date", sortOrder = "desc" } = options;
  const { rows, count, failure } = UNREGISTERED_LISTS[list];

  if (isNaN(page) || page < 1) throw new Error("شماره صفحه نامعتبر است.");

  const skip = (page - 1) * limit;

  try {
    const [transactions, totalCount] = await db.$transaction([
      db.bankTransaction.findMany({
        skip,
        take: limit,
        orderBy: { [sortBy]: sortOrder },
        where: rows,
      }),
      db.bankTransaction.count({ where: count }),
    ]);

    return {
      data: transactions.map(serializeBankTransaction),
      totalCount,
      totalPages: Math.ceil(totalCount / limit),
      currentPage: page,
    };
  } catch (error) {
    console.error(`Failed to fetch ${list}:`, error);
    throw new Error(failure);
  }
}

//------------------------------------------------------------------------------

/** One statement row, as stored. */
export function findBankTransaction(id: string) {
  return db.bankTransaction.findUnique({ where: { id } });
}
