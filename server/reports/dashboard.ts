// The admin dashboard's figures. Called by the action in
// app/api/actions/reports, which adds the session and role check.

import { db } from "@/lib/db";
import { unregisteredWhere } from "@/server/bank/lists";
import {
  summariseDashboard,
  type BalanceBucket,
  type BucketSummary,
  type DebtorRow,
} from "@/utils/dashboardStats";
import { AccountType, ShopType, TransactionType } from "@prisma/client";

export type {
  BalanceBucket,
  BucketSummary,
  DebtorRow,
} from "@/utils/dashboardStats";

export interface AdminDashboardData {
  shops: {
    total: number;
    active: number;
    rented: number;
    byType: Array<{ type: ShopType; count: number }>;
  };
  personCount: number;
  bank: {
    /** Newest imported statement row: every figure here is only as fresh as
     *  this date. */
    lastTransactionDate: Date | null;
    /** Each account's balance at the end of its newest imported day. */
    accounts: AccountBalance[];
    /** Incoming card transfers still waiting to be booked as payments. */
    pendingCardTransfers: number;
  };
  balances: Record<BalanceBucket, BucketSummary>;
  /** Units owing the most, counting every kind of charge together. */
  topDebtors: DebtorRow[];
  /** Payments and charges booked in the last `days` days. */
  recent: {
    days: number;
    paymentCount: number;
    paymentTotal: number;
    chargeCount: number;
    chargeTotal: number;
  };
}

export interface AccountBalance {
  accountNumber: string;
  accountType: AccountType;
  /** The newest day imported for this account. */
  date: Date;
  balance: number;
}

/** One statement row, as far as the balance chain needs it. */
interface ChainRow {
  amount: bigint;
  balance: bigint;
  type: TransactionType;
  createdAt: Date;
}

const signedAmount = (row: ChainRow) =>
  row.type === "INCOME" ? row.amount : row.type === "PAYMENT" ? -row.amount : BigInt(0);

/**
 * The balance an account closed a day on, from that day's rows.
 *
 * Rows carry a date but no time, and one account has several a day, so the
 * newest row cannot be picked by sorting. Each row's balance is the balance
 * after it, so the day's rows form a chain: every row's opening balance
 * (balance − its signed amount) is the previous row's balance. The closing
 * row is the one whose balance no other row opens from. If the chain does not
 * single one out (a gap in the import), the latest-imported row stands in.
 */
export function closingBalance(rows: ChainRow[]): bigint | null {
  if (rows.length === 0) return null;
  const openings = new Set(rows.map((row) => row.balance - signedAmount(row)));
  const ends = rows.filter((row) => !openings.has(row.balance));
  if (ends.length === 1) return ends[0].balance;
  return rows.reduce((a, b) => (b.createdAt > a.createdAt ? b : a)).balance;
}

/** Each account's closing balance on its newest imported day. */
async function accountBalances(): Promise<AccountBalance[]> {
  const accounts = await db.bankTransaction.groupBy({
    by: ["bankAccountNumber", "accountType"],
    _max: { date: true },
    orderBy: { bankAccountNumber: "asc" },
  });

  const balances = await Promise.all(
    accounts.map(async (account) => {
      const date = account._max.date;
      if (!date) return null;
      const rows = await db.bankTransaction.findMany({
        where: { bankAccountNumber: account.bankAccountNumber, date },
        select: { amount: true, balance: true, type: true, createdAt: true },
      });
      const balance = closingBalance(rows);
      if (balance === null) return null;
      return {
        accountNumber: account.bankAccountNumber,
        accountType: account.accountType,
        date,
        // BigInt in the column, Number here: a rial balance stays far below
        // Number.MAX_SAFE_INTEGER.
        balance: Number(balance),
      };
    })
  );
  return balances.filter((b): b is AccountBalance => b !== null);
}

const RECENT_DAYS = 30;
const TOP_DEBTORS = 8;

export async function buildAdminDashboard(): Promise<AdminDashboardData> {
  const since = new Date();
  since.setDate(since.getDate() - RECENT_DAYS);

  // Postgres does the summing: two groupBy queries cover all three balance
  // lists instead of one aggregate per shop. Read-only aggregates, so no
  // transaction holds a pooled connection open.
  const [
    shops,
    chargeSums,
    paymentSums,
    personCount,
    accounts,
    pendingCardTransfers,
    recentPayments,
    recentCharges,
  ] = await Promise.all([
    db.shop.findMany({
      orderBy: { plaque: "asc" },
      select: {
        id: true,
        plaque: true,
        type: true,
        isActive: true,
        ownerName: true,
        renterName: true,
        renterId: true,
      },
    }),
    db.charge.groupBy({
      by: ["shopId", "proprietor"],
      _sum: { amount: true },
    }),
    db.payment.groupBy({
      by: ["shopId", "proprietor"],
      _sum: { amount: true },
    }),
    db.person.count(),
    accountBalances(),
    // The same clause as the card transfer page, so the count matches it.
    db.bankTransaction.count({ where: unregisteredWhere("cardTransfer") }),
    db.payment.aggregate({
      where: { date: { gte: since } },
      _sum: { amount: true },
      _count: { _all: true },
    }),
    db.charge.aggregate({
      where: { date: { gte: since } },
      _sum: { amount: true },
      _count: { _all: true },
    }),
  ]);

  const flatten = (
    rows: Array<{ shopId: string; proprietor: boolean; _sum: { amount: number | null } }>
  ) =>
    rows.map((row) => ({
      shopId: row.shopId,
      proprietor: row.proprietor,
      amount: row._sum.amount ?? 0,
    }));

  const { balances, topDebtors, byType } = summariseDashboard(
    shops,
    flatten(chargeSums),
    flatten(paymentSums),
    TOP_DEBTORS
  );

  return {
    shops: {
      total: shops.length,
      active: shops.filter((shop) => shop.isActive).length,
      rented: shops.filter((shop) => !!shop.renterId).length,
      byType,
    },
    personCount,
    bank: {
      lastTransactionDate: accounts.reduce<Date | null>(
        (latest, account) =>
          !latest || account.date > latest ? account.date : latest,
        null
      ),
      accounts,
      pendingCardTransfers,
    },
    balances,
    topDebtors,
    recent: {
      days: RECENT_DAYS,
      paymentCount: recentPayments._count._all,
      paymentTotal: recentPayments._sum.amount ?? 0,
      chargeCount: recentCharges._count._all,
      chargeTotal: recentCharges._sum.amount ?? 0,
    },
  };
}
