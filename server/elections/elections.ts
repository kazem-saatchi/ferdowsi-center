// Elections and their races (ELEC-02), opening (ELEC-04), closing (ELEC-09)
// and publishing (ELEC-10). Called by the actions in app/api/actions/election,
// which only check that the caller is an ADMIN.
//
// The rule that matters here: everything is editable only while the election
// is a DRAFT. Once it opens, the voter roll, the weights and the ballot are
// fixed, so only the description and a later close time may change. That is
// enforced here, not only hidden in the UI.

import { randomInt } from "crypto";
import { db } from "@/lib/db";
import { Election, ElectionStatus, Prisma } from "@prisma/client";
import {
  AddRaceData,
  addRaceSchema,
  CancelElectionData,
  cancelElectionSchema,
  CreateElectionData,
  createElectionSchema,
  ElectionIdData,
  electionIdSchema,
  ElectionSettingsData,
  electionSettingsSchema,
  ReorderData,
  reorderSchema,
  UpdateRaceData,
  updateRaceSchema,
} from "@/schema/electionSchema";
import { SafePerson } from "@/schema/personSchema";
import { parseOrThrow } from "@/server/validation";
import { errorMSG, successMSG } from "@/utils/messages";
import { DEFAULT_MESSAGE_TEMPLATE } from "@/lib/election/template";
import { BLANK_TALLY_KEY } from "@/lib/election/tally";
import { logAdminEvent } from "./audit";
import { openChecks } from "./openChecks";
import { getElectionResults } from "./results";
import { withDraftElection } from "./locks";
import { buildRoll, findRollUnits, summarizeWeights } from "./roll";
import { encryptToken, hashToken, newToken } from "./tokens";


type Actor = Pick<SafePerson, "id" | "firstName" | "lastName">;
type Client = Prisma.TransactionClient | typeof db;

/** Statuses an election can be cancelled from: anything before PUBLISHED. */
export const CANCELLABLE: readonly ElectionStatus[] = ["DRAFT", "OPEN", "CLOSED"];

//------------------------------------------------------------------------------
// Guards, shared with candidates.ts and inspectors.ts

export async function findElectionOrThrow(
  electionId: string,
  client: Client = db
): Promise<Election> {
  const election = await client.election.findUnique({ where: { id: electionId } });
  if (!election) throw new Error(errorMSG.electionNotFound);
  return election;
}

/** Throws unless the election is still a draft. */
export function assertDraft(election: Pick<Election, "status">): void {
  if (election.status !== "DRAFT") throw new Error(errorMSG.electionNotDraft);
}

export async function findDraftElection(electionId: string, client: Client = db) {
  const election = await findElectionOrThrow(electionId, client);
  assertDraft(election);
  return election;
}

/** The race and its election, refused unless the election is a draft. */
export async function findDraftRace(raceId: string, client: Client = db) {
  const race = await client.electionRace.findUnique({
    where: { id: raceId },
    include: { election: true },
  });
  if (!race) throw new Error(errorMSG.raceNotFound);
  assertDraft(race.election);
  return race;
}

/** Same ids, each once: a reorder must name every row and nothing else. */
export function assertSameIds(current: string[], next: string[]): void {
  const wanted = new Set(current);
  if (
    next.length !== current.length ||
    new Set(next).size !== next.length ||
    next.some((id) => !wanted.has(id))
  ) {
    throw new Error(errorMSG.reorderMismatch);
  }
}

//------------------------------------------------------------------------------
// Create, edit, cancel

const DEFAULT_RACES = [
  { title: "هیئت مدیره", seats: 5, alternates: 2, maxChoices: 5, sortOrder: 1 },
  { title: "بازرس", seats: 1, alternates: 1, maxChoices: 1, sortOrder: 2 },
];

export async function createElection(
  data: CreateElectionData,
  actor: Actor
): Promise<{ id: string; message: string }> {
  const input = parseOrThrow(createElectionSchema, data);

  const election = await db.$transaction(async (tx) => {
    const created = await tx.election.create({
      data: {
        title: input.title,
        opensAt: input.opensAt,
        closesAt: input.closesAt,
        messageTemplate: DEFAULT_MESSAGE_TEMPLATE,
        createdBy: actor.id,
        races: input.defaultRaces ? { create: DEFAULT_RACES } : undefined,
      },
    });
    await logAdminEvent(tx, {
      electionId: created.id,
      event: "ELECTION_CREATED",
      actor,
      meta: { title: input.title },
    });
    return created;
  });

  return { id: election.id, message: successMSG.electionCreated };
}

/** Saves the Settings tab. A draft takes every field. An open election takes
 *  only the description and a later close time, each logged; any other field
 *  that differs from what is stored is refused, so a stale form cannot slip a
 *  change through. A close time can be pushed back only while voting is
 *  still on: once closesAt has passed the election is over (the voting page
 *  and the cast already refuse) and must be closed, not reopened by an
 *  extension. Closed, published and cancelled elections take nothing. */
export async function updateElectionSettings(
  data: ElectionSettingsData,
  actor: Actor,
  now: Date = new Date()
): Promise<{ message: string }> {
  const input = parseOrThrow(electionSettingsSchema, data);
  const election = await findElectionOrThrow(input.id);
  const description = input.description || null;

  if (election.status === "DRAFT") {
    // Locked first: an election opened meanwhile is not rewritten under its
    // frozen roll.
    await withDraftElection(election.id, async (tx) => {
      await tx.election.update({
        where: { id: election.id },
        data: {
          title: input.title,
          description,
          opensAt: input.opensAt,
          closesAt: input.closesAt,
          quorumPercent: input.quorumPercent,
          messageTemplate: input.messageTemplate || null,
          weighting: input.weighting,
        },
      });
      await logAdminEvent(tx, { electionId: election.id, event: "ELECTION_UPDATED", actor });
    });
    return { message: successMSG.electionUpdated };
  }

  if (election.status !== "OPEN") {
    throw new Error(errorMSG.electionNotEditable);
  }

  if (input.weighting !== election.weighting) {
    throw new Error(errorMSG.electionWeightingLocked);
  }
  const lockedChanged =
    input.title !== election.title ||
    input.opensAt.getTime() !== election.opensAt.getTime() ||
    input.quorumPercent !== election.quorumPercent ||
    (input.messageTemplate || null) !== (election.messageTemplate || null);
  if (lockedChanged) {
    throw new Error(errorMSG.electionLockedFields);
  }
  if (input.closesAt.getTime() < election.closesAt.getTime()) {
    throw new Error(errorMSG.electionCloseOnlyExtend);
  }

  const extended = input.closesAt.getTime() > election.closesAt.getTime();
  const described = description !== (election.description || null);
  if (!extended && !described) {
    return { message: successMSG.electionUpdated };
  }
  if (
    extended &&
    (now.getTime() >= election.closesAt.getTime() || input.closesAt.getTime() <= now.getTime())
  ) {
    throw new Error(errorMSG.electionCloseTimePassed);
  }

  await db.$transaction(async (tx) => {
    // The status in the where clause: if the election closed meanwhile,
    // nothing is written. An extension also needs the stored close time to
    // be still ahead, checked in the same statement, so voting that ran out
    // meanwhile is not reopened.
    const { count } = await tx.election.updateMany({
      where: {
        id: election.id,
        status: "OPEN",
        ...(extended ? { closesAt: { gt: now } } : {}),
      },
      data: { description, ...(extended ? { closesAt: input.closesAt } : {}) },
    });
    if (count !== 1) {
      const current = await tx.election.findUnique({
        where: { id: election.id },
        select: { status: true },
      });
      throw new Error(
        current?.status === "OPEN" ? errorMSG.electionCloseTimePassed : errorMSG.electionNotEditable
      );
    }
    if (extended) {
      await logAdminEvent(tx, {
        electionId: election.id,
        event: "CLOSE_EXTENDED",
        actor,
        meta: {
          from: election.closesAt.toISOString(),
          to: input.closesAt.toISOString(),
        },
      });
    }
    if (described) {
      await logAdminEvent(tx, { electionId: election.id, event: "DESCRIPTION_CHANGED", actor });
    }
  });
  return { message: successMSG.electionUpdated };
}

/** Any status before PUBLISHED, with a reason, logged. The status check is
 *  part of the update, so two cancels or a cancel racing a publish cannot
 *  both win. */
export async function cancelElection(
  data: CancelElectionData,
  actor: Actor
): Promise<{ message: string }> {
  const input = parseOrThrow(cancelElectionSchema, data);
  const election = await findElectionOrThrow(input.id);
  if (!CANCELLABLE.includes(election.status)) {
    throw new Error(errorMSG.electionCannotCancel);
  }

  await db.$transaction(async (tx) => {
    const { count } = await tx.election.updateMany({
      where: { id: election.id, status: { in: [...CANCELLABLE] } },
      data: { status: "CANCELLED" },
    });
    if (count !== 1) throw new Error(errorMSG.electionCannotCancel);
    await logAdminEvent(tx, {
      electionId: election.id,
      event: "ELECTION_CANCELLED",
      actor,
      meta: { reason: input.reason, from: election.status },
    });
  });

  return { message: successMSG.electionCancelled };
}

//------------------------------------------------------------------------------
// Opening (ELEC-04)

// The key of a race's BLANK tally row; it lives in lib/election/tally.ts so
// the count (results.ts) can use it without importing this module's writes.
export { BLANK_TALLY_KEY };

/** Every ElectionTally row of an election, at zero: one per candidate and one
 *  BLANK per race. Made when the election opens, because candidates are fixed
 *  from then on (a withdrawn one keeps its row, at whatever it had). */
export function tallyRows(
  races: { id: string; candidates: { id: string }[] }[]
): { raceId: string; key: string; weight: number; ballots: number }[] {
  return races.flatMap((race) => [
    ...race.candidates.map((c) => ({ raceId: race.id, key: c.id, weight: 0, ballots: 0 })),
    { raceId: race.id, key: BLANK_TALLY_KEY, weight: 0, ballots: 0 },
  ]);
}

/** Rows per createMany: a few hundred owners fit in one, but a bound keeps a
 *  single statement well under Postgres' parameter limit whatever the size. */
const VOTER_BATCH = 500;

/** How long the opening transaction may run. Prisma's default is 5 s, and
 *  Supabase from Vercel can spend a good part of that on round trips alone;
 *  a few hundred voters with their tokens take far less than this. */
export const OPEN_TRANSACTION = { maxWait: 10_000, timeout: 60_000 } as const;

/** Opens a DRAFT election: freezes the voter roll and makes every voter's
 *  link, in one transaction.
 *
 *  1. The status flips with a conditional update first, so a second open, or
 *     any write that checks for DRAFT, cannot slip in: exactly one row must
 *     change, otherwise nothing happens.
 *  2. Then, inside the same transaction, the races, the close time and the
 *     inspectors' keys are checked again (the Voters tab showed them, but a
 *     page can be stale).
 *  3. One ElectionVoter per owner of active STORE or OFFICE units, with a
 *     snapshot of name, phone, plaques, unit count, area and weight. A unit
 *     sold later does not change it.
 *  4. Each voter gets a fresh token, stored only as its hash (lookup) and its
 *     encrypted copy (so an admin can send the same link again). The token
 *     itself is never stored.
 *  5. Every tally row, at zero: one per candidate and one BLANK per race
 *     (tallyRows). Casting a ballot only ever increments existing rows, so
 *     two ballots cast at once can neither lose an increment nor both try
 *     to create the same row.
 *  6. openedAt / openedBy, and ELECTION_OPENED in the log. */
export async function openElection(
  data: ElectionIdData,
  actor: Actor,
  now: Date = new Date()
): Promise<{ message: string; voters: number; warnings: string[] }> {
  const input = parseOrThrow(electionIdSchema, data);
  // Fail fast, outside the transaction, on the common mistake.
  assertDraft(await findElectionOrThrow(input.id));

  return db.$transaction(async (tx) => {
    const { count } = await tx.election.updateMany({
      where: { id: input.id, status: "DRAFT" },
      data: { status: "OPEN", openedAt: now, openedBy: actor.id },
    });
    if (count !== 1) throw new Error(errorMSG.electionNotDraft);

    const election = await findElectionOrThrow(input.id, tx);
    const [races, inspectors, units] = await Promise.all([
      tx.electionRace.findMany({
        where: { electionId: election.id },
        select: {
          id: true,
          title: true,
          seats: true,
          candidates: { select: { id: true, withdrawn: true } },
        },
      }),
      tx.electionInspector.findMany({
        where: { electionId: election.id },
        select: { personName: true, publicKey: true },
        orderBy: { personName: "asc" },
      }),
      findRollUnits(tx),
    ]);
    const owners = buildRoll(units, election.weighting);

    const checks = openChecks({
      races: races.map((race) => ({
        title: race.title,
        seats: race.seats,
        candidates: race.candidates.filter((c) => !c.withdrawn).length,
      })),
      closesAt: election.closesAt,
      inspectors: inspectors.map((i) => ({ personName: i.personName, hasKey: !!i.publicKey })),
      voters: owners.length,
      now,
    });
    // Throwing rolls the status back too.
    if (checks.blocking.length) throw new Error(checks.blocking[0]);

    const rows = owners.map((owner) => {
      const token = newToken();
      return {
        electionId: election.id,
        personId: owner.ownerId,
        personName: owner.ownerName,
        phone: owner.phone?.trim() ?? "",
        plaques: owner.plaques,
        unitCount: owner.unitCount,
        area: owner.area,
        weight: owner.weight,
        tokenHash: hashToken(token),
        tokenCipher: encryptToken(token),
      };
    });
    for (let i = 0; i < rows.length; i += VOTER_BATCH) {
      await tx.electionVoter.createMany({ data: rows.slice(i, i + VOTER_BATCH) });
    }
    await tx.electionTally.createMany({ data: tallyRows(races) });

    const weights = summarizeWeights(owners, election.weighting, election.quorumPercent);
    await logAdminEvent(tx, {
      electionId: election.id,
      event: "ELECTION_OPENED",
      actor,
      meta: {
        voters: owners.length,
        units: owners.reduce((sum, owner) => sum + owner.unitCount, 0),
        weighting: election.weighting,
        totalWeight: weights.totalWeight,
        quorumWeight: weights.quorumWeight,
        inspectors: inspectors.map((i) => i.personName),
        warnings: checks.warnings,
      },
    });

    return {
      message: successMSG.electionOpened,
      voters: owners.length,
      warnings: checks.warnings,
    };
  }, OPEN_TRANSACTION);
}

//------------------------------------------------------------------------------
// Closing (ELEC-09)

/** Returns a new array with the items in a uniformly random order. */
export type Shuffle = <T>(items: readonly T[]) => T[];

/** Fisher–Yates with crypto.randomInt: every order equally likely, and no
 *  seed anyone could recover to undo it. */
export const secureShuffle: Shuffle = (items) => {
  const out = [...items];
  for (let i = out.length - 1; i > 0; i--) {
    const j = randomInt(i + 1);
    [out[i], out[j]] = [out[j], out[i]];
  }
  return out;
};

/** Ballot and BallotChoice rows per createMany when they are written back. */
const BALLOT_BATCH = 500;

/** How long the close may run: a few hundred ballots read, deleted and
 *  written back in a handful of statements take a second or two; the rest is
 *  room for Vercel-to-Supabase round trips. */
export const CLOSE_TRANSACTION = { maxWait: 10_000, timeout: 60_000 } as const;

/** «بستن و شمارش»: closes an OPEN election whose voting time is over.
 *
 *  1. The status flips OPEN → CLOSED with a conditional update that must
 *     change exactly one row, and only once closesAt has passed (checked in
 *     the same statement, so an extension saved meanwhile wins). The update
 *     waits for the ballots in flight, which hold the election row FOR
 *     SHARE; a ballot after it sees CLOSED and is refused.
 *  2. The shuffle. Postgres keeps rows roughly in insertion order, and that
 *     order follows ElectionVoter.votedAt. So every Ballot and BallotChoice
 *     row of the election is read, deleted and written back in a random
 *     order, keeping ids, receipt codes and the blank and annulled flags. The
 *     new rows go to fresh space in the table (space freed in this same
 *     transaction is not reused), so a later dump or backup lists them in
 *     the shuffled order. It does not help against someone who watched the
 *     database while voting was open (README, known limits).
 *  3. ELECTION_CLOSED in the log, with the number of ballots only.
 *  Any mismatch in what was written back rolls everything back. The results
 *  themselves are read afterwards (results.ts); nothing is stored here. */
export async function closeElection(
  data: ElectionIdData,
  actor: Actor,
  now: Date = new Date(),
  shuffle: Shuffle = secureShuffle
): Promise<{ message: string; ballots: number }> {
  const input = parseOrThrow(electionIdSchema, data);
  const election = await findElectionOrThrow(input.id);
  if (election.status !== "OPEN") throw new Error(errorMSG.electionNotOpen);
  if (now.getTime() < election.closesAt.getTime()) {
    throw new Error(errorMSG.electionCloseTooEarly);
  }

  return db.$transaction(async (tx) => {
    const { count } = await tx.election.updateMany({
      where: { id: election.id, status: "OPEN", closesAt: { lte: now } },
      data: { status: "CLOSED", closedAt: now, closedBy: actor.id },
    });
    if (count !== 1) throw new Error(errorMSG.electionCloseChanged);

    // Read in receipt-code order, like every list of ballots; the order they
    // go back in comes from the shuffle alone.
    const ballots = await tx.ballot.findMany({
      where: { electionId: election.id },
      select: {
        id: true,
        receiptCode: true,
        blank: true,
        annulled: true,
        choices: { select: { candidateId: true } },
      },
      orderBy: { receiptCode: "asc" },
    });
    const choices = ballots.flatMap((ballot) =>
      ballot.choices.map((choice) => ({ ballotId: ballot.id, candidateId: choice.candidateId }))
    );

    await tx.ballotChoice.deleteMany({ where: { ballot: { electionId: election.id } } });
    const removed = await tx.ballot.deleteMany({ where: { electionId: election.id } });
    if (removed.count !== ballots.length) throw new Error(errorMSG.ballotShuffleMismatch);

    const ballotRows = shuffle(ballots).map((ballot) => ({
      id: ballot.id,
      electionId: election.id,
      receiptCode: ballot.receiptCode,
      blank: ballot.blank,
      annulled: ballot.annulled,
    }));
    let written = 0;
    for (let i = 0; i < ballotRows.length; i += BALLOT_BATCH) {
      const batch = await tx.ballot.createMany({ data: ballotRows.slice(i, i + BALLOT_BATCH) });
      written += batch.count;
    }
    // The choices in an order of their own, not grouped by ballot.
    const choiceRows = shuffle(choices);
    let writtenChoices = 0;
    for (let i = 0; i < choiceRows.length; i += BALLOT_BATCH) {
      const batch = await tx.ballotChoice.createMany({
        data: choiceRows.slice(i, i + BALLOT_BATCH),
      });
      writtenChoices += batch.count;
    }
    if (written !== ballots.length || writtenChoices !== choices.length) {
      throw new Error(errorMSG.ballotShuffleMismatch);
    }

    await logAdminEvent(tx, {
      electionId: election.id,
      event: "ELECTION_CLOSED",
      actor,
      meta: { ballots: ballots.length, closesAt: election.closesAt.toISOString() },
    });
    return { message: successMSG.electionClosed, ballots: ballots.length };
  }, CLOSE_TRANSACTION);
}

//------------------------------------------------------------------------------
// Publishing (ELEC-10)

/** «انتشار نتایج»: CLOSED → PUBLISHED, once.
 *
 *  1. The count is read first, only to record in the log whether its
 *     cross-checks held. A failed check does not block publishing: the
 *     dialog warns, the admin decides, and the log keeps that it was
 *     published anyway.
 *  2. The status flips with a conditional update that must change exactly
 *     one row, so two publishes, or a publish racing a cancel, cannot both
 *     win. The update waits for any annulment in flight (those hold the
 *     election row FOR SHARE); one that comes after sees PUBLISHED and is
 *     refused, so the published count no longer changes.
 *  3. publishedAt, and RESULTS_PUBLISHED in the log with the actor.
 *
 *  The owner portal reads PUBLISHED elections for its news page and the
 *  election page (ownerPortal.ts); there is nothing else to write. */
export async function publishResults(
  data: ElectionIdData,
  actor: Actor,
  now: Date = new Date()
): Promise<{ message: string }> {
  const input = parseOrThrow(electionIdSchema, data);
  const election = await findElectionOrThrow(input.id);
  if (election.status !== "CLOSED") throw new Error(errorMSG.electionNotClosed);

  const counted = await getElectionResults(election.id);
  const failedChecks = counted.checks.filter((check) => !check.ok).length;

  await db.$transaction(async (tx) => {
    const { count } = await tx.election.updateMany({
      where: { id: election.id, status: "CLOSED" },
      data: { status: "PUBLISHED", publishedAt: now },
    });
    if (count !== 1) throw new Error(errorMSG.electionPublishChanged);
    await logAdminEvent(tx, {
      electionId: election.id,
      event: "RESULTS_PUBLISHED",
      actor,
      meta: {
        checksOk: failedChecks === 0,
        failedChecks,
        votedVoters: counted.turnout.votedVoters,
        ballots: counted.ballots.counted,
      },
    });
  });

  return { message: successMSG.resultsPublished };
}

//------------------------------------------------------------------------------
// Races: only while DRAFT

export async function addRace(data: AddRaceData, actor: Actor): Promise<{ message: string }> {
  const input = parseOrThrow(addRaceSchema, data);
  await findDraftElection(input.electionId);

  await withDraftElection(input.electionId, async (tx) => {
    const last = await tx.electionRace.aggregate({
      where: { electionId: input.electionId },
      _max: { sortOrder: true },
    });
    await tx.electionRace.create({
      data: {
        electionId: input.electionId,
        title: input.title,
        seats: input.seats,
        alternates: input.alternates,
        maxChoices: input.maxChoices,
        sortOrder: (last._max.sortOrder ?? 0) + 1,
      },
    });
    await logAdminEvent(tx, {
      electionId: input.electionId,
      event: "RACE_ADDED",
      actor,
      meta: { title: input.title },
    });
  });
  return { message: successMSG.raceSaved };
}

export async function updateRace(
  data: UpdateRaceData,
  actor: Actor
): Promise<{ message: string }> {
  const input = parseOrThrow(updateRaceSchema, data);
  const race = await findDraftRace(input.id);

  await withDraftElection(race.electionId, async (tx) => {
    await tx.electionRace.update({
      where: { id: race.id },
      data: {
        title: input.title,
        seats: input.seats,
        alternates: input.alternates,
        maxChoices: input.maxChoices,
      },
    });
    await logAdminEvent(tx, {
      electionId: race.electionId,
      event: "RACE_UPDATED",
      actor,
      meta: { raceId: race.id, title: input.title },
    });
  });
  return { message: successMSG.raceSaved };
}

/** Deletes the race and its candidates. Only a draft has neither ballots nor
 *  tallies, so nothing else points at them. */
export async function deleteRace(raceId: string, actor: Actor): Promise<{ message: string }> {
  const race = await findDraftRace(raceId);

  await withDraftElection(race.electionId, async (tx) => {
    await tx.electionCandidate.deleteMany({ where: { raceId: race.id } });
    await tx.electionRace.delete({ where: { id: race.id } });
    await logAdminEvent(tx, {
      electionId: race.electionId,
      event: "RACE_DELETED",
      actor,
      meta: { raceId: race.id, title: race.title },
    });
  });
  return { message: successMSG.raceDeleted };
}

/** The races in their new ballot order. */
export async function reorderRaces(data: ReorderData): Promise<{ message: string }> {
  const input = parseOrThrow(reorderSchema, data);
  await findDraftElection(input.parentId);

  await withDraftElection(input.parentId, async (tx) => {
    const races = await tx.electionRace.findMany({
      where: { electionId: input.parentId },
      select: { id: true },
    });
    assertSameIds(
      races.map((race) => race.id),
      input.ids
    );
    for (let index = 0; index < input.ids.length; index++) {
      await tx.electionRace.update({
        where: { id: input.ids[index] },
        data: { sortOrder: index + 1 },
      });
    }
  });
  return { message: successMSG.orderSaved };
}
