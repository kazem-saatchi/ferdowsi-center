/** @jest-environment jsdom */
import { fireEvent, render, waitFor } from "@testing-library/react";
import { toast } from "sonner";
import AnnualForm from "@/app/(routes)/admin/(charge)/generate-annual-charge-list/page";
import MonthlyForm from "@/app/(routes)/admin/(charge)/generate-charge-list/page";
import { errorMSG } from "@/utils/messages";

const mockCreate = jest.fn();
jest.mock("sonner", () => ({ toast: { error: jest.fn(), success: jest.fn() } }));
jest.mock("@/components/ConfirmDialog", () => ({
  useConfirm: () => ({ confirm: async () => true, dialog: null }),
}));
jest.mock("@/tanstack/query/chargeQuery", () => ({ useReferenceInputs: () => ({ data: undefined }) }));
jest.mock("@/tanstack/mutation/chargeMutation", () => ({
  useCreateChargeReference: () => ({ mutateAsync: mockCreate, isPending: false }),
  useCreateAnnualChargeReference: () => ({ mutateAsync: mockCreate, isPending: false }),
}));

// A refused amount used to show the whole validation error as JSON.
it.each([
  ["monthly", MonthlyForm, ["storeConst", "storeMetric", "officeConst", "officeMetric"]],
  ["annual", AnnualForm, ["storeMetric", "officeMetric"]],
])("the %s reference form says once, in plain Persian, why amounts are refused", async (_name, Form, fields) => {
  jest.clearAllMocks();
  const { container } = render(<Form />);
  for (const id of fields) {
    fireEvent.change(container.querySelector(`#${id}`)!, { target: { value: "99999999999" } });
  }
  fireEvent.submit(container.querySelector("form")!);

  await waitFor(() => expect(toast.error).toHaveBeenCalled());
  expect((toast.error as jest.Mock).mock.calls).toEqual([[errorMSG.invalidReferenceAmount]]);
  expect(mockCreate).not.toHaveBeenCalled();
});
