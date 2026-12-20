import { SafePerson } from "@/schema/personSchema";
import { errorMSG } from "@/utils/messages";
import { Shop } from "@prisma/client";

/** A unit — its details and its ledger — is visible to its owner, its renter,
 *  and staff. */
export function assertCanViewShop(
  shop: Pick<Shop, "ownerId" | "renterId">,
  viewer: SafePerson
) {
  if (
    shop.ownerId !== viewer.id &&
    shop.renterId !== viewer.id &&
    viewer.role !== "ADMIN" &&
    viewer.role !== "MANAGER"
  ) {
    throw new Error(errorMSG.unauthorized);
  }
}
