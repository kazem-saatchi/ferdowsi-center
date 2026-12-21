"use server";

import { SetInspectorKeyData } from "@/schema/electionSchema";
import { setInspectorKey as setKey } from "@/server/elections/inspectors";
import { inspectorAction } from "@/utils/handleServerAction";

/** The inspector's public key, made in their browser. The inspector row comes
 *  from the session; `electionId` only says which election. */
export default async function setInspectorKey(data: SetInspectorKeyData) {
  return inspectorAction(data?.electionId, (user, inspector) =>
    setKey(data, inspector, user)
  );
}
