"use server";

import { endSession } from "@/server/auth/session";
import { revalidatePath } from "next/cache";
import { cookies } from "next/headers";

export async function logoutUser() {
  try {
    const cookieStore = await cookies();
    const token = cookieStore.get("token")?.value;

    // End the session itself: deleting only the cookie left the token valid
    // for anyone who had a copy of it, until it expired 30 days later.
    if (token) {
      await endSession(token);
    }
    cookieStore.delete("token");

    revalidatePath("/");

    return { success: true, message: "با موفقیت خارج شدید" };
  } catch (error) {
    if (error instanceof Error) {
      return { success: false, message: error.message };
    } else {
      return { success: false, message: "خطا در خروج از حساب" };
    }
  }
}
