/** @jest-environment jsdom */
import { render } from "@testing-library/react";
import BankCostListPage from "@/app/(routes)/admin/(bank)/cost-bank-list/page";
import { useGetAllBankTransactions } from "@/tanstack/query/bankQuery";

// The page's cost form can upload a picture through a server action. In the
// app that action never reaches the browser; here, in a browser-like test
// environment, loading it would pull in the AWS package's browser build.
jest.mock("@/app/api/actions/bucket/GenerateUrl", () => jest.fn());

jest.mock("@/tanstack/query/bankQuery", () => ({
  useGetAllBankTransactions: jest.fn(() => ({ data: undefined, isLoading: true })),
}));

it("lists only withdrawals not yet registered as anything", () => {
  render(<BankCostListPage />);

  expect(useGetAllBankTransactions).toHaveBeenCalledWith(
    expect.objectContaining({ type: "PAYMENT", registered: false })
  );
});
