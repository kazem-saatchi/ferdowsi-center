"use server";

import { headers } from "next/headers";
import { IdentityData } from "@/schema/electionSchema";
import { readDevice } from "@/server/elections/device";
import { submitIdentity as submit } from "@/server/elections/voting";
import { voterAction } from "@/utils/handleServerAction";

/** The identity step of the voting page: national ID, date of birth and the
 *  declaration, sealed to the inspectors. The voter comes from the voting
 *  cookie only. */
export default async function submitIdentity(data: IdentityData) {
  return voterAction(async (voter) =>
    submit(data, voter, readDevice(await headers()))
  );
}
