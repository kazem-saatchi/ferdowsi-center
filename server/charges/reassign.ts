// Moving an existing charge to another person. Called by the action in
// app/api/actions/charge, which adds the session and role check.

import { db } from "@/lib/db";
import { errorMSG, successMSG } from "@/utils/messages";

export interface UpdateChargeUserProps {
  userId: string;
  shopId: string;
  chargeId: string;
}

export async function reassignCharge(data: UpdateChargeUserProps) {
  const { userId, chargeId } = data;

  const user = await db.person.findUnique({
    where: { id: userId },
  });

  if (!user) {
    throw new Error(errorMSG.userNotFound);
  }

  const charge = await db.charge.findUnique({
    where: { id: chargeId },
  });

  if (!charge) {
    throw new Error(errorMSG.chargeNotFound);
  }

  if (charge.shopId !== data.shopId) {
    throw new Error(errorMSG.shopIdMismatch);
  }

  await db.charge.update({
    where: { id: chargeId },
    data: {
      personId: userId,
      personName: `${user.firstName} ${user.lastName}`,
    },
  });

  return {
    success: true,
    message: successMSG.chargeUpdated,
  };
}
