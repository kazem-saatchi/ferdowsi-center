// Election inspectors (بازرس). For now only the lookup `inspectorAction`
// needs; adding and removing inspectors and saving their keys come with the
// admin and inspector pages (ELEC-02, ELEC-04).

import { db } from "@/lib/db";
import { ElectionInspector } from "@prisma/client";

/** The inspector row of `personId` in `electionId`, or null when that person
 *  does not inspect that election. Being an inspector does not depend on the
 *  person's role: inspectors are often plain owners (USER). */
export function findInspector(
  electionId: string,
  personId: string
): Promise<ElectionInspector | null> {
  return db.electionInspector.findUnique({
    where: { electionId_personId: { electionId, personId } },
  });
}
