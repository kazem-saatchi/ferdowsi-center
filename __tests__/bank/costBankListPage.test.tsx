/** @jest-environment jsdom */
import { render } from "@testing-library/react";
import BankCostListPage from "@/app/(routes)/admin/(bank)/cost-bank-list/page";
import { useGetAllBankTransactions } from "@/tanstack/query/bankQuery";

jest.mock("@/tanstack/query/bankQuery", () => ({
  useGetAllBankTransactions: jest.fn(() => ({ data: undefined, isLoading: true })),
}));

it("lists only withdrawals not yet registered as anything", () => {
  render(<BankCostListPage />);

  expect(useGetAllBankTransactions).toHaveBeenCalledWith(
    expect.objectContaining({ type: "PAYMENT", registered: false })
  );
});
