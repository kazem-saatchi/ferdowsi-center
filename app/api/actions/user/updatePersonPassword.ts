"use server";

import { UpdatePersonPasswordData } from "@/schema/personSchema";
import { changePassword } from "@/server/persons/password";
import { handleServerAction } from "@/utils/handleServerAction";
import { cookies } from "next/headers";

/** Open to every signed-in user: changePassword lets a user change only their
 *  own, and an admin anyone's. */
export default async function updateUserPassword(
  data: UpdatePersonPasswordData
) {
  const currentSessionId = (await cookies()).get("token")?.value;
  return handleServerAction((user) =>
    changePassword(data, user, currentSessionId)
  );
}
