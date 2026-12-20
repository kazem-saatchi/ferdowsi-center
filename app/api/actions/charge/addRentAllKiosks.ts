"use server";

import { AddChargeAllShopsData } from "@/schema/chargeSchema";
import { createRentChargesForRentableUnits } from "@/server/charges/generate";
import { adminWriteAction } from "@/utils/handleServerAction";

export default async function addRentToAllKiosks(data: AddChargeAllShopsData) {
  return adminWriteAction(() => createRentChargesForRentableUnits(data));
}
