"use server";

import {
  FindChargeReferencesResponse,
  findAllChargeReferences,
} from "@/server/references/queries";
import { adminReadAction } from "@/utils/handleServerAction";

export default async function findAllChargesReference() {
  return adminReadAction<FindChargeReferencesResponse>(() =>
    findAllChargeReferences()
  );
}
