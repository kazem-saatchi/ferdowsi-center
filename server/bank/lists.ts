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

/** Checks page and page size the same way for every list: whole numbers from
 *  1, with the size capped at MAX_LIMIT. Page 0 used to reach Prisma as a
 *  negative skip, and size 0 divided the page count by zero. */
function readPaging(page: number, limit: number) {
  if (!Number.isInteger(page) || page < 1) {
    throw new Error("شماره صفحه نامعتبر است.");
  }
  if (!Number.isInteger(limit) || limit < 1) {
    throw new Error("تعداد ردیف در صفحه نامعتبر است.");
  }
  const take = Math.min(limit, MAX_LIMIT);
  return { take, skip: (page - 1) * take };
}

/** The whole statement, filtered. */
export async function listBankTransactions(
  options: GetTransactionsOptions
): Promise<BankTransactionPage> {
  const {
    page = 1,
    limit = 10,
    sortBy = "date",
    sortOrder = "desc",
    ...filters
  } = options;

  const { take, skip } = readPaging(page, limit);

  // One clause for both queries — the rows and the count that pages them can
  // never disagree about what "matching" means.
  const where = buildBankTransactionWhere(filters);

  try {
    const [transactions, totalCount] = await db.$transaction([
      db.bankTransaction.findMany({
        skip,
        take,
        orderBy: { [sortBy]: sortOrder },
        where,
      }),
      db.bankTransaction.count({ where }),
    ]);

    return {
      data: transactions.map(serializeBankTransaction),
      totalCount,
      totalPages: Math.ceil(totalCount / take),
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

// One clause per list, used for both the rows and the count that pages them,
// so the two can never disagree about what belongs on the list.
const UNREGISTERED_LISTS = {
  /** Card-to-card transfers in: charge payments to register. */
  cardTransfer: {
    where: { ...cardToCard, ...unregistered, type: "INCOME" },
    failure: "دریافت تراکنش‌های بانکی انجام نشد.",
  },
  /** Card-to-card transfers out: bounced or refunded payments. */
  failedCardTransfer: {
    where: { ...cardToCard, ...unregistered, type: "PAYMENT" },
    failure: "دریافت تراکنش‌های ناموفق انجام نشد.",
  },
  /** Every other deposit. */
  incomeTransfer: {
    where: { recieverAccount: null, senderAccount: null, ...unregistered, type: "INCOME" },
    failure: "دریافت تراکنش‌های بانکی انجام نشد.",
  },
} satisfies Record<
  string,
  { where: Prisma.BankTransactionWhereInput; failure: string }
>;

export type UnregisteredList = keyof typeof UNREGISTERED_LISTS;

/** The clause behind one work list, for counts shown elsewhere (the dashboard)
 *  that must match the list they link to. */
export const unregisteredWhere = (list: UnregisteredList) =>
  UNREGISTERED_LISTS[list].where;

export async function listUnregistered(
  list: UnregisteredList,
  options: UnregisteredOptions
): Promise<BankTransactionPage> {
  const { page = 1, limit = 100, sortBy = "date", sortOrder = "desc" } = options;
  const { where, failure } = UNREGISTERED_LISTS[list];

  const { take, skip } = readPaging(page, limit);

  try {
    const [transactions, totalCount] = await db.$transaction([
      db.bankTransaction.findMany({
        skip,
        take,
        orderBy: { [sortBy]: sortOrder },
        where,
      }),
      db.bankTransaction.count({ where }),
    ]);

    return {
      data: transactions.map(serializeBankTransaction),
      totalCount,
      totalPages: Math.ceil(totalCount / take),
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
