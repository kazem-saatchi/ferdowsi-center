"use server";

import { getPersonBalance } from "@/server/balances/person";
import { handleServerAction } from "@/utils/handleServerAction";

/** Open to the person themself as well as staff; the check is in
 *  getPersonBalance. */
export default async function findBalanceByPerson(data: { personId: string }) {
  return handleServerAction((user) => getPersonBalance(data.personId, user));
}
