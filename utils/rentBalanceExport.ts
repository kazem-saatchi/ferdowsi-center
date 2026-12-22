import { exportShopsBalanceToExcel } from "./shopsBalanceExcel";
import type { RentBalanceData } from "./rentBalance";

/** The rent list through the shared all-shops Excel report ("rent" layout). */
export async function exportRentsBalanceToExcel(
  rows: RentBalanceData[],
  lastBankTransactionDate?: Date | null
) {
  if (rows.length === 0) return;
  await exportShopsBalanceToExcel({
    shops: rows,
    variant: "rent",
    lastBankTransactionDate,
    fileName: "Rents-Balance-Report",
  });
}
