"use server";

import { LoginData, SESSION_SECONDS, startSession } from "@/server/auth/login";
import { labels } from "@/utils/label";
import { Role } from "@prisma/client";
import { cookies } from "next/headers";

interface LoginResponse {
  success: boolean;
  message: string;
  role?: Role;
}

export async function loginUser(data: LoginData): Promise<LoginResponse> {
  try {
    const result = await startSession(data);
    if (!result.success) {
      return result;
    }

    (await cookies()).set("token", result.sessionId, {
      httpOnly: true,
      maxAge: SESSION_SECONDS,
    });

    return { success: true, message: labels.loginSuccessful, role: result.role };
  } catch (error) {
    console.error("Login error:", error);
    return { success: false, message: labels.errorOnLogin };
  }
}
