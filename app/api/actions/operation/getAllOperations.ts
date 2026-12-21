"use server";

import { adminReadAction } from "@/utils/handleServerAction";
import {
  listOperations,
  type AllOperationResponse,
} from "@/server/operations/queries";

export default async function getAllOperations() {
  return adminReadAction<AllOperationResponse>(async () => listOperations());
}
