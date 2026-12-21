// What the inspector's browser does with their key file (ELEC-14): open their
// sealed copy of a voter's ballot link and check it before an annul or a
// restore is sent, and open the voter's identity evidence. Runs in the
// browser only (WebCrypto); nothing here talks to the server, and the private
// key and what it opens stay in memory on this page.

import type { IdentityEvidence } from "./evidence";
import type { InspectorKeyFile } from "./keyFile";
import { openSealed } from "./sealOpen";

/** What castBallot sealed to each inspector: the ballot's id and a nonce. */
export interface BallotRef {
  ballotId: string;
  nonce: string;
}

function hex(buffer: ArrayBuffer): string {
  return Array.from(new Uint8Array(buffer), (b) => b.toString(16).padStart(2, "0")).join("");
}

/** SHA-256(voterId|ballotId|nonce) in hex, as server/elections/voting.ts
 *  ballotCheckOf computes it. */
export async function browserBallotCheck(
  voterId: string,
  ballotId: string,
  nonce: string
): Promise<string> {
  const subtle = globalThis.crypto?.subtle;
  if (!subtle) throw new Error("WebCrypto is not available. Open this page over https.");
  const bytes = new TextEncoder().encode(`${voterId}|${ballotId}|${nonce}`);
  return hex(await subtle.digest("SHA-256", bytes));
}

export type KeyFileProblem = "OTHER_ELECTION" | "OTHER_INSPECTOR";

/** Why a key file cannot be used here, or null when it is this inspector's
 *  key for this election. (A key file replaced before opening still passes
 *  this, and then simply opens nothing.) */
export function keyFileProblem(
  file: Pick<InspectorKeyFile, "electionId" | "inspectorId">,
  electionId: string,
  inspectorId: string
): KeyFileProblem | null {
  if (file.electionId !== electionId) return "OTHER_ELECTION";
  if (file.inspectorId !== inspectorId) return "OTHER_INSPECTOR";
  return null;
}

export type OpenBallotResult =
  | { ok: true; ref: BallotRef }
  | { ok: false; reason: "CANNOT_OPEN" | "MISMATCH" };

/** Opens the inspector's copy of the voter's ballot link and checks it
 *  against ballotCheck. Only the ballot id and the nonce come out: the
 *  choices are not in the box, and the page never asks for them. */
export async function openBallotRef(
  privateKeyJwk: string,
  sealed: string,
  voterId: string,
  ballotCheck: string | null
): Promise<OpenBallotResult> {
  let ref: BallotRef;
  try {
    const value = await openSealed<Partial<BallotRef>>(privateKeyJwk, sealed);
    if (typeof value?.ballotId !== "string" || typeof value?.nonce !== "string") {
      return { ok: false, reason: "CANNOT_OPEN" };
    }
    ref = { ballotId: value.ballotId, nonce: value.nonce };
  } catch {
    return { ok: false, reason: "CANNOT_OPEN" };
  }
  if (!ballotCheck || (await browserBallotCheck(voterId, ref.ballotId, ref.nonce)) !== ballotCheck) {
    return { ok: false, reason: "MISMATCH" };
  }
  return { ok: true, ref };
}

export interface OpenedEvidence {
  evidence: IdentityEvidence;
  /** The one on the voter row now; the others are earlier ones from the log. */
  current: boolean;
  at: string | null;
}

/** Opens every sealed copy the server sent. A copy this key cannot open
 *  (sealed before a key was replaced, say) is counted, not shown. */
export async function openEvidenceCopies(
  privateKeyJwk: string,
  copies: { sealed: string; current: boolean; at: Date | string | null }[]
): Promise<{ opened: OpenedEvidence[]; failed: number }> {
  const opened: OpenedEvidence[] = [];
  let failed = 0;
  for (const copy of copies) {
    try {
      const evidence = await openSealed<IdentityEvidence>(privateKeyJwk, copy.sealed);
      opened.push({
        evidence,
        current: copy.current,
        at: copy.at ? new Date(copy.at).toISOString() : null,
      });
    } catch {
      failed++;
    }
  }
  return { opened, failed };
}

/** The moment an evidence box says it was entered or seen. */
export function evidenceTime(evidence: IdentityEvidence): string {
  return evidence.kind === "ONLINE" ? evidence.declaredAt : evidence.seenAt;
}

/** Whether two online submissions differ in what was entered. */
export function sameOnlineValues(a: IdentityEvidence, b: IdentityEvidence): boolean {
  return (
    a.kind === "ONLINE" &&
    b.kind === "ONLINE" &&
    a.nationalId === b.nationalId &&
    a.birthDate === b.birthDate
  );
}

/** Whether `text` (a note or a reason the inspector typed) contains one of
 *  the opened values, digits compared in any script: those must stay in the
 *  browser, not go into the log. */
export function mentionsEvidence(text: string, opened: readonly OpenedEvidence[]): boolean {
  const digits = (value: string) =>
    value
      .replace(/[۰-۹]/g, (d) => String(d.charCodeAt(0) - 0x06f0))
      .replace(/[٠-٩]/g, (d) => String(d.charCodeAt(0) - 0x0660))
      .replace(/\D/g, "");
  const typed = digits(text);
  if (!typed) return false;
  const values: string[] = [];
  for (const { evidence } of opened) {
    if (evidence.kind === "ONLINE") values.push(evidence.nationalId, evidence.birthDate);
    else values.push(evidence.documentNumber);
  }
  return values
    .map(digits)
    .filter((v) => v.length >= 4)
    .some((v) => typed.includes(v));
}
