// Taking a bank row off the unregistered lists, for a deposit that is not a
// charge payment. Called by the action in app/api/actions/bank, which adds the
// session and role check.

import { db } from "@/lib/db";

/**
 * One-way: a second click, or a second admin acting on a stale list, finds the
 * row already off the lists and leaves it there. It used to flip the flag, so
 * a repeated click quietly put the row back.
 */
export async function removeFromUnregisteredLists(
  id: string
): Promise<{ success: boolean; message: string }> {
  if (!id || typeof id !== "string") {
    return { success: false, message: "شناسه تراکنش نامعتبر است." };
  }

  let removed: number;
  try {
    ({ count: removed } = await db.bankTransaction.updateMany({
      where: { id, registerAble: true },
      data: { registerAble: false },
    }));
  } catch (error) {
    console.error("Failed to remove bank row from the lists:", error);
    return { success: false, message: "عملیات ناموفق بود" };
  }

  if (removed === 1) return { success: true, message: "با موفقیت حذف شد" };

  const exists = await db.bankTransaction.findUnique({
    where: { id },
    select: { id: true },
  });
  return exists
    ? { success: true, message: "این تراکنش قبلاً از لیست حذف شده بود" }
    : { success: false, message: "تراکنش یافت نشد" };
}
