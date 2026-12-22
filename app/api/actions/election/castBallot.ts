"use server";

import { headers } from "next/headers";
import { CastBallotData } from "@/schema/electionSchema";
import { readDevice } from "@/server/elections/device";
import { castOnlineBallot } from "@/server/elections/voting";
import { voterAction } from "@/utils/handleServerAction";

/** The owner's ballot through their link (ELEC-07). The voter comes from the
 *  voting cookie only, and the channel is always ONLINE. Returns the receipt
 *  code for the voter's screen, and nothing else. */
export default async function castBallot(data: CastBallotData) {
  return voterAction(async (voter) =>
    castOnlineBallot(data, voter, readDevice(await headers()))
  );
}
