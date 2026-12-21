import type { AccountType } from "@prisma/client";
import { labels } from "./label";

/** The Persian name of a bank account kind. */
export function accountTypeLabel(accountType: AccountType): string {
  switch (accountType) {
    case "PROPRIETOR":
      return labels.proprietorType;
    case "BUSINESS":
      return labels.businessType;
    case "GENERAL":
      return labels.generalType;
    default:
      return String(accountType);
  }
}
