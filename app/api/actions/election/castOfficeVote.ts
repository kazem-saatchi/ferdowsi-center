"use server";

import { headers } from "next/headers";
import { OfficeVoteData } from "@/schema/electionSchema";
import { readDevice } from "@/server/elections/device";
import { castOfficeVote as cast } from "@/server/elections/officeVotes";
import { adminWriteAction } from "@/utils/handleServerAction";

/** An in-person or proxy vote on the office device (ELEC-08). ADMIN only;
 *  the staff member is logged as the actor. */
export default async function castOfficeVote(data: OfficeVoteData) {
  return adminWriteAction(async (user) =>
    cast(data, user, readDevice(await headers()))
  );
}
