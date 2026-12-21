// The voter roll: owners of active STORE and OFFICE units, one row per owner,
// weighted by unit count or by area (docs/election/README.md, "Who votes" and
// "Vote weight"). `buildRoll` and `summarizeRoll` are pure, so the settings
// preview (ELEC-02), the Voters tab and the snapshot made at opening (ELEC-04)
// all count the same way.

import { db } from "@/lib/db";
import type { Prisma, ShopType, VoteWeighting } from "@prisma/client";

/** Unit types that carry a vote. PARKING, BOARD, STORAGE and KIOSK
 *  (مشاعات) give none. */
export const VOTING_UNIT_TYPES: readonly ShopType[] = ["STORE", "OFFICE"];

export interface RollUnit {
  ownerId: string;
  ownerName: string;
  ownerPhone?: string | null;
  plaque: number;
  area: number;
  type: ShopType;
  isActive: boolean;
}

export interface RollOwner {
  ownerId: string;
  ownerName: string;
  phone: string | null;
  plaques: number[];
  unitCount: number;
  area: number;
  weight: number;
}

export interface WeightSummary {
  totalWeight: number;
  quorumWeight: number;
  largest: { ownerName: string; weight: number; share: number } | null;
}

export interface RollSummary {
  voters: number;
  units: number;
  area: number;
  byWeighting: Record<VoteWeighting, WeightSummary>;
}

/** Floating sums of areas such as 37.4 + 12.2 drift; two decimals is the
 *  precision areas are entered with. */
function round2(value: number): number {
  return Math.round(value * 100) / 100;
}

export function weightOf(
  owner: { unitCount: number; area: number },
  weighting: VoteWeighting
): number {
  return weighting === "BY_AREA" ? round2(owner.area) : owner.unitCount;
}

/** One row per owner of an active STORE or OFFICE unit; other units are
 *  ignored even when passed in. Plaques ascending; owners by name. */
export function buildRoll(units: RollUnit[], weighting: VoteWeighting): RollOwner[] {
  const owners = new Map<string, RollOwner>();
  for (const unit of units) {
    if (!unit.isActive || !VOTING_UNIT_TYPES.includes(unit.type)) continue;
    const owner = owners.get(unit.ownerId) ?? {
      ownerId: unit.ownerId,
      ownerName: unit.ownerName,
      phone: unit.ownerPhone ?? null,
      plaques: [],
      unitCount: 0,
      area: 0,
      weight: 0,
    };
    owner.plaques.push(unit.plaque);
    owner.unitCount += 1;
    owner.area = round2(owner.area + unit.area);
    owners.set(unit.ownerId, owner);
  }
  return Array.from(owners.values())
    .map((owner) => ({
      ...owner,
      plaques: owner.plaques.sort((a, b) => a - b),
      weight: weightOf(owner, weighting),
    }))
    .sort((a, b) => a.ownerName.localeCompare(b.ownerName, "fa"));
}

/** Total weight, the weight quorum needs, and the largest single owner's
 *  share, for the roll weighted one way. */
export function summarizeWeights(
  owners: RollOwner[],
  weighting: VoteWeighting,
  quorumPercent: number
): WeightSummary {
  let totalWeight = 0;
  let largest: RollOwner | null = null;
  let largestWeight = 0;
  for (const owner of owners) {
    const weight = weightOf(owner, weighting);
    totalWeight += weight;
    if (weight > largestWeight) {
      largest = owner;
      largestWeight = weight;
    }
  }
  totalWeight = round2(totalWeight);
  return {
    totalWeight,
    quorumWeight: round2((totalWeight * quorumPercent) / 100),
    largest:
      largest && totalWeight > 0
        ? {
            ownerName: largest.ownerName,
            weight: largestWeight,
            share: largestWeight / totalWeight,
          }
        : null,
  };
}

/** Both weightings side by side, so the settings switch shows its effect
 *  without another request. */
export function summarizeRoll(units: RollUnit[], quorumPercent: number): RollSummary {
  const owners = buildRoll(units, "PER_UNIT");
  return {
    voters: owners.length,
    units: owners.reduce((sum, owner) => sum + owner.unitCount, 0),
    area: round2(owners.reduce((sum, owner) => sum + owner.area, 0)),
    byWeighting: {
      PER_UNIT: summarizeWeights(owners, "PER_UNIT", quorumPercent),
      BY_AREA: summarizeWeights(owners, "BY_AREA", quorumPercent),
    },
  };
}

/** Active STORE and OFFICE units with their owner, as the roll needs them.
 *  The owner's name is the denormalized Shop.ownerName; the phone needs the
 *  join, which one query per preview can afford. Opening an election passes
 *  its transaction, so the snapshot is read in the same transaction. */
export async function findRollUnits(
  client: Prisma.TransactionClient | typeof db = db
): Promise<RollUnit[]> {
  const shops = await client.shop.findMany({
    where: { isActive: true, type: { in: [...VOTING_UNIT_TYPES] } },
    select: {
      ownerId: true,
      ownerName: true,
      plaque: true,
      area: true,
      type: true,
      isActive: true,
      owner: { select: { phoneOne: true } },
    },
  });
  return shops.map(({ owner, ...shop }) => ({ ...shop, ownerPhone: owner.phoneOne }));
}

/** The settings preview: the current roll counted both ways. */
export async function previewRollWeights(quorumPercent: number): Promise<RollSummary> {
  return summarizeRoll(await findRollUnits(), quorumPercent);
}
