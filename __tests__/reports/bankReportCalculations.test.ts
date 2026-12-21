import { processTransactionsForReport } from "@/utils/bankReportCalculations";
import type { BankTransactionData } from "@/server/reports/bankReport";

const tx = (id: string, type: "INCOME" | "PAYMENT", amount: number, category: BankTransactionData["category"] = null): BankTransactionData => ({
  id, type, amount, category, balance: 0, description: "", date: new Date("2026-11-01T00:00:00Z"),
  bankAccountNumber: "2504-101", accountType: "BUSINESS", bankReferenceId: "",
});

describe("the bank report summary", () => {
  it("groups rows by category, income first, largest first, with totals", () => {
    const rows = [
      tx("a", "INCOME", 300, "MONTHLY"), tx("b", "INCOME", 200, "MONTHLY"), tx("c", "INCOME", 900, "YEARLY"),
      tx("d", "INCOME", 50), tx("e", "PAYMENT", 400, "ELECTRICITY"), tx("f", "PAYMENT", 70),
    ];

    const report = processTransactionsForReport(rows);

    expect(report).toMatchObject({ totalIncome: 1450, totalPayments: 470, netBalance: 980, totalTransactions: 6 });
    const nonEmpty = report.categories.filter((c) => c.transactionCount > 0)
      .map((c) => [c.type, c.category, c.totalAmount, c.transactionCount]);
    expect(nonEmpty).toEqual([
      ["INCOME", "YEARLY", 900, 1], ["INCOME", "MONTHLY", 500, 2], ["INCOME", "UNCATEGORIZED", 50, 1],
      ["PAYMENT", "ELECTRICITY", 400, 1], ["PAYMENT", "UNCATEGORIZED", 70, 1],
    ]);
    // Every known category is listed, empty or not; uncategorized only when used.
    expect(report.categories).toHaveLength(8 + 12 + 2);
  });
});
