// Person reads for the admin panel. Called by the actions in
// app/api/actions/person, which add the session and role check. Every query
// leaves out the bcrypt hash: these rows go to the browser.

import { db } from "@/lib/db";
import { SafePerson } from "@/schema/personSchema";
import { errorMSG, successMSG } from "@/utils/messages";
import { normalizeForSearch } from "@/utils/formatNumber";

export async function findAllPersons(): Promise<{
  persons: SafePerson[];
  message: string;
}> {
  const persons = await db.person.findMany({
    where: { visable: true },
    omit: { password: true },
  });

  return { message: successMSG.personIdFound, persons };
}

/** By national ID (`IdNumber`), not by row id. */
export async function findPersonByIdNumber(
  idNumber: string
): Promise<{ person: SafePerson; message: string }> {
  const person = await db.person.findUnique({
    where: { IdNumber: idNumber },
    omit: { password: true },
  });
  if (!person) {
    throw new Error(errorMSG.personIdNotFound);
  }

  return { message: successMSG.personIdFound, person };
}

/** The unit's owner, its renter, and everyone in its history. */
export async function findPersonsByShop(
  shopId: string
): Promise<{ persons: SafePerson[]; message: string }> {
  const shop = await db.shop.findUnique({
    where: { id: shopId },
    include: {
      owner: { omit: { password: true } },
      renter: { omit: { password: true } },
      histories: { include: { person: { omit: { password: true } } } },
    },
  });

  if (!shop) {
    throw new Error(errorMSG.shopNotFound);
  }

  const personsSet = new Set<SafePerson>();
  if (shop.owner) {
    personsSet.add(shop.owner);
  }
  if (shop.renter) {
    personsSet.add(shop.renter);
  }
  shop.histories.forEach((history) => {
    if (history.person) {
      personsSet.add(history.person);
    }
  });

  return { message: successMSG.personsFound, persons: Array.from(personsSet) };
}

/** Up to `limit` active people whose name, national ID or phone contains every
 *  word of `query`, for the pickers that add someone to an election. Digits
 *  may be typed in any script; ی/ي and ک/ك are matched either way. */
export async function searchPersons(
  query: string,
  limit = 20
): Promise<SafePerson[]> {
  const words = normalizeForSearch(query).split(/\s+/).filter(Boolean);
  if (words.length === 0) return [];

  return db.person.findMany({
    where: {
      visable: true,
      isActive: true,
      AND: words.map((word) => ({
        OR: arabicLetterVariants(word).flatMap((variant) => [
          { firstName: { contains: variant, mode: "insensitive" as const } },
          { lastName: { contains: variant, mode: "insensitive" as const } },
          { IdNumber: { contains: variant } },
          { phoneOne: { contains: variant } },
        ]),
      })),
    },
    omit: { password: true },
    orderBy: [{ lastName: "asc" }, { firstName: "asc" }],
    take: limit,
  });
}

/** The word as typed with Persian letters, and with the Arabic ي and ك that
 *  older records were imported with. */
function arabicLetterVariants(word: string): string[] {
  const arabic = word.replace(/ی/g, "ي").replace(/ک/g, "ك");
  return arabic === word ? [word] : [word, arabic];
}
