import {
  ChargePaymentData,
  PersonBalanceByShopData,
  PersonBalanceData,
  ShopBalanceData,
  ShopBalanceDetails,
} from "@/schema/balanceSchema";
import { PersonInfoSafe } from "@/schema/personSchema";
import {
  exportBalanceDetailToExcel,
  type BalanceDetailExcelOptions,
} from "@/utils/balanceDetailExcel";
import {
  exportShopsBalanceToExcel,
  type ShopsBalanceVariant,
} from "@/utils/shopsBalanceExcel";
import { StateCreator } from "zustand";

type Balances = {
  allBalanceDetails: ShopBalanceDetails[] | null;
  setAllBalanceDetails: (details: ShopBalanceDetails[]) => void;
  /** Minimum debt the on-screen filter is set to, in rials — kept so the Excel
   *  report can print which threshold produced a short list. */
  allBalanceMinDebt: number | null;
  setAllBalanceMinDebt: (value: number | null) => void;
  shopBalance: ShopBalanceData | null;
  setShopBalance: (balances: ShopBalanceData) => void;
  personBalance: PersonBalanceData | null;
  setPersonBalance: (balance: PersonBalanceData) => void;
  shopsBalance: ShopBalanceData[] | null;
  setShopsBalance: (balances: ShopBalanceData[]) => void;
  personsBalance: PersonBalanceByShopData[] | null;
  setPersonsBalance: (Balances: PersonBalanceByShopData[]) => void;
  shopOwnerBalanceData: OwnerRenterBalance | null;
  shopRenterBalanceData: OwnerRenterBalance | null;
  setShopOwnerBalance: (data: OwnerRenterBalance | null) => void;
  setShopRenterBalance: (data: OwnerRenterBalance | null) => void;
  exportBalanceDetailToExcel: (options: BalanceDetailExcelOptions) => Promise<void>;
  exportShopsBalanceToExcel: (options: ShopsBalanceExportOptions) => Promise<void>;
};

export interface ShopsBalanceExportOptions {
  /** The rent page exports its own rows through utils/rentBalanceExport. */
  variant: Exclude<ShopsBalanceVariant, "rent">;
  lastBankTransactionDate?: Date | null;
  /** Export only the shops the on-screen balance filter kept. */
  filtered?: boolean;
  fileName?: string;
}

export interface OwnerRenterBalance {
  person: PersonInfoSafe;
  chargeList: ChargePaymentData[];
  paymentList: ChargePaymentData[];
}

export type BalanceSlice = Balances;

export const createBalanceSlice: StateCreator<
  BalanceSlice,
  [["zustand/immer", never]],
  [],
  BalanceSlice
> = (set, get) => ({
  // State
  allBalanceDetails: null,
  allBalanceMinDebt: null,
  shopBalance: null,
  personBalance: null,
  shopsBalance: null,
  personsBalance: null,
  shopOwnerBalanceData: null,
  shopRenterBalanceData: null,

  // Set utils
  setAllBalanceDetails: (details) => set({ allBalanceDetails: details }),
  setAllBalanceMinDebt: (value) => set({ allBalanceMinDebt: value }),
  setShopBalance: (balances) => set({ shopBalance: balances }),
  setPersonBalance: (balance) => set({ personBalance: balance }),
  setShopsBalance: (balances) => set({ shopsBalance: balances }),
  setPersonsBalance: (Balances) => set({ personsBalance: Balances }),
  setShopOwnerBalance: (data) => set({ shopOwnerBalanceData: data }),
  setShopRenterBalance: (data) => set({ shopRenterBalanceData: data }),

  exportBalanceDetailToExcel: async (options: BalanceDetailExcelOptions) => {
    if (!options.charges || !options.payments) {
      console.error("No balance detail data to export");
      return;
    }
    await exportBalanceDetailToExcel(options);
  },

  exportShopsBalanceToExcel: async ({
    variant,
    lastBankTransactionDate,
    filtered = false,
    fileName,
  }: ShopsBalanceExportOptions) => {
    const state = get();
    const rows = state.allBalanceDetails;
    if (!rows || rows.length === 0) {
      console.error("No balance data to export");
      return;
    }

    // Same rule as the on-screen filter: balance is payment − charge, so a debt
    // over the threshold is a balance below its negative.
    const minDebt = filtered ? state.allBalanceMinDebt : null;
    const shops = minDebt
      ? rows.filter((shop) => shop.totalBalance < -minDebt)
      : rows;

    await exportShopsBalanceToExcel({
      shops,
      variant,
      minDebt,
      lastBankTransactionDate,
      fileName:
        fileName ??
        `${REPORT_FILE_NAMES[variant]}${minDebt ? "-Filtered" : ""}-Report`,
    });
  },
});

const REPORT_FILE_NAMES: Record<ShopsBalanceExportOptions["variant"], string> = {
  monthly: "Shops-Balance-Monthly",
  yearly: "Shops-Balance-Yearly",
};
