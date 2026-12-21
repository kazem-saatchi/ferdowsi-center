// Votes recorded at the office (ELEC-08): in person, or by a representative
// (وکیل) with a power of attorney. Called by an ADMIN action only; the owner's
// link can never record either (castOnlineBallot is always ONLINE).
//
// Staff check an identity document instead of the online identity step: its
// type and number are sealed to the inspectors as the evidence, exactly like
// the owner's national ID online. For a proxy the document is the
// representative's own, and the power of attorney's details are typed into
// proxyDocInfo; the paper is filed in the office. Then the voter (or the
// representative) fills in the ballot on the office device, and the same
// cast transaction as online runs, with the staff member as the log's actor.

import { randomUUID } from "crypto";
import { db } from "@/lib/db";
import { Prisma } from "@prisma/client";
import { OfficeVoteData, officeVoteSchema } from "@/schema/electionSchema";
import { SafePerson } from "@/schema/personSchema";
import { parseOrThrow } from "@/server/validation";
import { hashPassword } from "@/utils/hashPassword";
import { errorMSG, successMSG } from "@/utils/messages";
import { OfficeEvidence } from "@/lib/election/evidence";
import { serializeProxyDoc } from "@/lib/election/proxyDoc";
import { actorName } from "./audit";
import { RequestDevice } from "./device";
import { castBallot, CastInput } from "./voting";

type Actor = Pick<SafePerson, "id" | "firstName" | "lastName">;

/** Records an in-person or proxy vote and returns the receipt code, for the
 *  voter's (or representative's) eyes on the office screen. */
export async function castOfficeVote(
  data: OfficeVoteData,
  actor: Actor,
  device: RequestDevice | null,
  now: Date = new Date()
): Promise<{ receiptCode: string; message: string }> {
  const input = parseOrThrow(officeVoteSchema, data);

  const voter = await db.electionVoter.findUnique({
    where: { id: input.voterId },
    select: { id: true, electionId: true, personId: true, weight: true },
  });
  if (!voter) throw new Error(errorMSG.voterNotFound);

  const evidence: OfficeEvidence = {
    kind: input.channel,
    documentType: input.document.type,
    documentNumber: input.document.number,
    seenAt: now.toISOString(),
    staffId: actor.id,
    staffName: actorName(actor),
  };

  let proxy: NonNullable<CastInput["office"]>["proxy"];
  if (input.channel === "PROXY") {
    let representative: { id: string; name: string; newPerson?: Prisma.PersonCreateInput };
    if (input.representativeId) {
      if (input.representativeId === voter.personId) {
        throw new Error(errorMSG.proxyRepresentativeIsOwner);
      }
      const person = await db.person.findUnique({
        where: { id: input.representativeId },
        select: { id: true, firstName: true, lastName: true },
      });
      if (!person) throw new Error(errorMSG.personNotFound);
      representative = { id: person.id, name: `${person.firstName} ${person.lastName}`.trim() };
    } else {
      const rep = input.newRepresentative!;
      if (await db.person.findUnique({ where: { IdNumber: rep.IdNumber }, select: { id: true } })) {
        throw new Error(errorMSG.representativeIdTaken);
      }
      const phoneOne = rep.phoneOne.startsWith("0") ? rep.phoneOne : `0${rep.phoneOne}`;
      const id = randomUUID();
      // Like every imported person, and like a new candidate representative:
      // the phone number is the first password.
      representative = {
        id,
        name: `${rep.firstName} ${rep.lastName}`,
        newPerson: {
          id,
          IdNumber: rep.IdNumber,
          firstName: rep.firstName,
          lastName: rep.lastName,
          phoneOne,
          password: await hashPassword(phoneOne),
          role: "USER",
        },
      };
    }
    evidence.representativeId = representative.id;
    evidence.representativeName = representative.name;
    proxy = {
      personId: representative.id,
      name: representative.name,
      docInfo: serializeProxyDoc(input.proxyDoc),
      newPerson: representative.newPerson,
    };
  }

  const { receiptCode } = await castBallot(
    {
      voter,
      channel: input.channel,
      ballot: input.ballot,
      device,
      office: { actor, evidence, proxy },
    },
    now
  );
  return { receiptCode, message: successMSG.officeVoteCast };
}
