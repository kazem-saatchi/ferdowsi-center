"use server";

import {
  ReferenceInputs,
  findReferenceInputs,
} from "@/server/references/queries";
import { adminReadAction } from "@/utils/handleServerAction";

/** The values the current references were built from, for the generate forms. */
export default async function getReferenceInputs() {
  return adminReadAction<ReferenceInputs>(() => findReferenceInputs());
}
