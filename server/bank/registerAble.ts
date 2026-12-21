// Taking a bank row off the unregistered lists, for a deposit that is not a
// charge payment. Called by the action in app/api/actions/bank, which adds the
// session and role check.

import { db } from "@/lib/db";

export async function toggleRegisterAble(
  id: string
): Promise<{ success: boolean; message: string }> {
  if (!id || typeof id !== "string") {
    return { success: false, message: "شناسه تراکنش نامعتبر است." };
  }

  const bankTransaction = await db.bankTransaction.findUnique({
    where: { id },
  });

  if (!bankTransaction) {
    return { success: false, message: "تراکنش یافت نشد" };
  }

  try {
    await db.bankTransaction.update({
      where: { id: bankTransaction.id },
      data: { registerAble: !bankTransaction.registerAble },
    });
  } catch (error) {
    return { success: false, message: "عملیلت ناموفق بود" };
  }

  return {
    success: true,
    message: `با موفقیت ${bankTransaction.registerAble ? "حذف" : "اضافه"} شد`,
  };
}
