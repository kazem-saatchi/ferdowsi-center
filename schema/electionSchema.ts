// Input of the election actions (ELEC-02 to ELEC-06), parsed on the server
// with parseOrThrow from server/validation.ts. Zod only and type-only Prisma
// imports, so the forms can share the types and limits.

import { z } from "zod";
import { errorMSG } from "@/utils/messages";
import {
  CANDIDATE_BIO_MAX,
  CANDIDATE_STATEMENT_MAX,
} from "@/lib/election/labels";
import { MESSAGE_TEMPLATE_MAX } from "@/lib/election/template";
import { SMS_EXPORT_FILTERS } from "@/lib/election/linkStatus";
import { DOCUMENT_TYPES, jalaliMonthDays } from "@/lib/election/evidence";

/** Persian and Arabic digits to Latin, so a national ID or phone typed on a
 *  Persian keyboard matches the one on file. */
export function latinDigits(value: string): string {
  return value
    .replace(/[۰-۹]/g, (d) => String(d.charCodeAt(0) - 0x06f0))
    .replace(/[٠-٩]/g, (d) => String(d.charCodeAt(0) - 0x0660));
}

const id = z.string().min(1, errorMSG.invalidInput);
const text = (max: number) => z.string().trim().max(max);
const digits = z.string().trim().transform(latinDigits);

//--------------------------------------------------------------------------------------
// Elections

const closesAfterOpens = (value: { opensAt: Date; closesAt: Date }) =>
  value.closesAt.getTime() > value.opensAt.getTime();

export const createElectionSchema = z
  .object({
    title: text(200).min(1, "عنوان انتخابات را بنویسید."),
    opensAt: z.coerce.date(),
    closesAt: z.coerce.date(),
    /** Add «هیئت مدیره» (5 + 2) and «بازرس» (1 + 1) to start from. */
    defaultRaces: z.boolean().default(false),
  })
  .refine(closesAfterOpens, { message: errorMSG.electionCloseBeforeOpen });

export type CreateElectionData = z.input<typeof createElectionSchema>;

export const electionSettingsSchema = z
  .object({
    id,
    title: text(200).min(1, "عنوان انتخابات را بنویسید."),
    description: text(2000).nullable(),
    opensAt: z.coerce.date(),
    closesAt: z.coerce.date(),
    quorumPercent: z
      .number()
      .int()
      .min(1, "حد نصاب باید بین ۱ و ۱۰۰ درصد باشد.")
      .max(100, "حد نصاب باید بین ۱ و ۱۰۰ درصد باشد."),
    messageTemplate: z.string().max(MESSAGE_TEMPLATE_MAX).nullable(),
    weighting: z.enum(["PER_UNIT", "BY_AREA"]),
  })
  .refine(closesAfterOpens, { message: errorMSG.electionCloseBeforeOpen });

export type ElectionSettingsData = z.input<typeof electionSettingsSchema>;

export const cancelElectionSchema = z.object({
  id,
  reason: text(500).min(3, errorMSG.cancelReasonRequired),
});

export type CancelElectionData = z.input<typeof cancelElectionSchema>;

//--------------------------------------------------------------------------------------
// Races

const raceFields = z.object({
  title: text(100).min(1, errorMSG.raceTitleRequired),
  seats: z.number().int().min(1, errorMSG.raceSeatsMin).max(50),
  alternates: z.number().int().min(0, errorMSG.raceAlternatesMin).max(50),
  maxChoices: z.number().int().min(1, errorMSG.raceMaxChoicesMin).max(50),
});

export const addRaceSchema = raceFields.extend({ electionId: id });
export type AddRaceData = z.input<typeof addRaceSchema>;

export const updateRaceSchema = raceFields.extend({ id });
export type UpdateRaceData = z.input<typeof updateRaceSchema>;

/** The full new order of the races of an election, or of the candidates of
 *  a race: every id exactly once. */
export const reorderSchema = z.object({
  parentId: id,
  ids: z.array(id).min(1),
});
export type ReorderData = z.input<typeof reorderSchema>;

//--------------------------------------------------------------------------------------
// Inspectors and searches

export const addInspectorSchema = z.object({ electionId: id, personId: id });
export type AddInspectorData = z.input<typeof addInspectorSchema>;

export const removeInspectorSchema = z.object({ inspectorId: id });
export type RemoveInspectorData = z.input<typeof removeInspectorSchema>;

export const searchSchema = z.object({
  query: z.string().trim().min(2, "دست‌کم دو حرف بنویسید.").max(60),
});
export type SearchData = z.input<typeof searchSchema>;

//--------------------------------------------------------------------------------------
// Candidates

export const mandateSchema = z.object({
  date: text(40),
  signer: text(100),
  number: text(40).optional(),
  archived: z.boolean(),
});
export type MandateData = z.input<typeof mandateSchema>;

export const newRepresentativeSchema = z.object({
  firstName: text(60).min(1, "نام نماینده را بنویسید."),
  lastName: text(60).min(1, "نام خانوادگی نماینده را بنویسید."),
  IdNumber: digits.pipe(
    z.string().min(5, "کد ملی نماینده را درست وارد کنید.").max(20)
  ),
  phoneOne: digits.pipe(
    z.string().regex(/^0?9\d{9}$/, "شماره‌ی موبایل نماینده را درست وارد کنید.")
  ),
});
export type NewRepresentativeData = z.input<typeof newRepresentativeSchema>;

const candidateTexts = {
  bio: text(CANDIDATE_BIO_MAX).default(""),
  statement: text(CANDIDATE_STATEMENT_MAX).default(""),
};

/** Refuses a representative without complete mandate details. Shared by add
 *  and update so the rule cannot drift between them. */
function checkMandate(
  mandate: z.infer<typeof mandateSchema> | undefined,
  ctx: z.RefinementCtx
) {
  if (!mandate || !mandate.date || !mandate.signer) {
    ctx.addIssue({ code: z.ZodIssueCode.custom, message: errorMSG.mandateRequired });
  } else if (!mandate.archived) {
    ctx.addIssue({ code: z.ZodIssueCode.custom, message: errorMSG.mandateNotArchived });
  }
}

export const addCandidateSchema = z
  .object({
    raceId: id,
    ownerId: id,
    kind: z.enum(["OWNER", "REPRESENTATIVE"]),
    /** An existing Person as representative… */
    representativeId: id.optional(),
    /** …or a new one, created with the candidate. */
    newRepresentative: newRepresentativeSchema.optional(),
    mandate: mandateSchema.optional(),
    ...candidateTexts,
  })
  .superRefine((value, ctx) => {
    if (value.kind !== "REPRESENTATIVE") return;
    if (!value.representativeId === !value.newRepresentative) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: errorMSG.representativeRequired,
      });
    }
    checkMandate(value.mandate, ctx);
  });
export type AddCandidateData = z.input<typeof addCandidateSchema>;

export const updateCandidateSchema = z.object({
  id,
  ...candidateTexts,
  /** Required, and checked on the server, when the candidate is a
   *  representative; ignored for an owner. */
  mandate: mandateSchema.optional(),
});
export type UpdateCandidateData = z.input<typeof updateCandidateSchema>;

/** For the server: the update rule for a representative's mandate. */
export const representativeMandateSchema = z
  .object({ mandate: mandateSchema.optional() })
  .superRefine((value, ctx) => checkMandate(value.mandate, ctx));

export const candidateIdSchema = z.object({ id });

export const withdrawCandidateSchema = z.object({
  id,
  reason: text(500).min(3, errorMSG.withdrawReasonRequired),
});
export type WithdrawCandidateData = z.input<typeof withdrawCandidateSchema>;

//--------------------------------------------------------------------------------------
// Opening, inspector keys and links (ELEC-04, ELEC-05, ELEC-06)

export const electionIdSchema = z.object({ id });
export type ElectionIdData = z.input<typeof electionIdSchema>;

/** The owner portal's receipt check (ELEC-10). The code is normalised by the
 *  lookup itself (normalizeReceiptCode); the bound only keeps junk out. */
export const receiptLookupSchema = z.object({
  electionId: id,
  code: z.string().max(64, errorMSG.invalidInput),
});
export type ReceiptLookupData = z.input<typeof receiptLookupSchema>;

export const setInspectorKeySchema = z.object({
  electionId: id,
  /** The public half only, as a JWK string; checked on the server. */
  publicKeyJwk: z.string().min(1, errorMSG.invalidInspectorKey).max(2000),
});
export type SetInspectorKeyData = z.input<typeof setInspectorKeySchema>;

export const voterIdSchema = z.object({ voterId: id });
export type VoterIdData = z.input<typeof voterIdSchema>;

export const reissueLinkSchema = z.object({
  voterId: id,
  reason: text(300).min(3, errorMSG.reissueReasonRequired),
  /** Optional: the new mobile, checked and normalised on the server. */
  newPhone: z.string().trim().max(30).optional(),
});
export type ReissueLinkData = z.input<typeof reissueLinkSchema>;

export const smsExportSchema = z.object({
  electionId: id,
  filter: z.enum(SMS_EXPORT_FILTERS),
  /** The reminder text, typed in the dialog; null sends the election's own
   *  link message. */
  reminderTemplate: z.string().trim().min(1).max(MESSAGE_TEMPLATE_MAX).nullable(),
});
export type SmsExportData = z.input<typeof smsExportSchema>;

//--------------------------------------------------------------------------------------
// The log (ELEC-12)

/** One page of the Log tab. Every filter is optional; `voter` is a name or a
 *  plaque, `voterId` one voter (from the voter record). */
export const electionLogSchema = z.object({
  electionId: id,
  event: z.string().trim().max(40).optional(),
  actorId: z.string().trim().max(80).optional(),
  voter: z.string().trim().max(80).optional(),
  voterId: z.string().trim().max(80).optional(),
  page: z.number().int().min(1).max(100_000).default(1),
});
export type ElectionLogData = z.input<typeof electionLogSchema>;

//--------------------------------------------------------------------------------------
// Voting (ELEC-07, ELEC-08)

/** What the browser reports from script (time zone, screen size), for the
 *  log. A value that does not look right is dropped, never a reason to
 *  refuse a vote. */
export const clientInfoSchema = z
  .object({
    timeZone: z
      .string()
      .max(64)
      .regex(/^[A-Za-z0-9_+\-/]+$/)
      .optional()
      .catch(undefined),
    screen: z
      .string()
      .max(24)
      .regex(/^\d{2,5}x\d{2,5}(@\d{1,2}(\.\d{1,3})?)?$/)
      .optional()
      .catch(undefined),
  })
  .default({})
  .catch({});
export type ClientInfoData = z.input<typeof clientInfoSchema>;

/** The identity step. The national ID is any digits, Persian or Latin, with
 *  spaces or dashes dropped; it is not compared with anything (many records
 *  hold a phone number instead), and a length other than 10 only earns a
 *  hint in the form. No message here repeats what was typed. */
const datePart = (min: number, max: number) =>
  z
    .number({ required_error: errorMSG.birthDateRequired, invalid_type_error: errorMSG.birthDateRequired })
    .int(errorMSG.birthDateInvalid)
    .min(min, errorMSG.birthDateInvalid)
    .max(max, errorMSG.birthDateInvalid);

export const identitySchema = z.object({
  nationalId: z
    .string({ required_error: errorMSG.nationalIdRequired })
    .transform((value) => latinDigits(value).replace(/[\s\-_.‐-―]/g, ""))
    .pipe(
      z
        .string()
        .min(1, errorMSG.nationalIdRequired)
        .max(20, errorMSG.nationalIdInvalid)
        .regex(/^\d+$/, errorMSG.nationalIdInvalid)
    ),
  birthDate: z
    .object(
      {
        year: datePart(1300, 1410),
        month: datePart(1, 12),
        day: datePart(1, 31),
      },
      { required_error: errorMSG.birthDateRequired, invalid_type_error: errorMSG.birthDateRequired }
    )
    .refine((date) => date.day <= jalaliMonthDays(date.month), errorMSG.birthDateInvalid),
  declared: z.literal(true, { errorMap: () => ({ message: errorMSG.declarationRequired }) }),
  browser: clientInfoSchema,
});
export type IdentityData = z.input<typeof identitySchema>;

/** One entry per race of the election: the chosen candidates, or a blank
 *  vote in that race. Checked against the races on the server (planBallot). */
export const ballotChoicesSchema = z.object({
  races: z
    .array(
      z.object({
        raceId: id,
        blank: z.boolean(),
        candidateIds: z.array(id).max(50),
      })
    )
    .min(1, errorMSG.ballotIncomplete)
    .max(20),
});
export type BallotChoicesData = z.input<typeof ballotChoicesSchema>;

/** The online ballot. There is no channel here: a ballot through the link is
 *  always ONLINE, cast by the owner. */
export const castBallotSchema = ballotChoicesSchema.extend({ browser: clientInfoSchema });
export type CastBallotData = z.input<typeof castBallotSchema>;
const seenDocumentSchema = z.object(
  {
    seen: z.literal(true, { errorMap: () => ({ message: errorMSG.documentNotSeen }) }),
    type: z.enum(DOCUMENT_TYPES, { errorMap: () => ({ message: errorMSG.documentTypeRequired }) }),
    number: z
      .string({ required_error: errorMSG.documentNumberRequired })
      .trim()
      .min(1, errorMSG.documentNumberRequired)
      .max(60),
  },
  { required_error: errorMSG.documentNotSeen, invalid_type_error: errorMSG.documentNotSeen }
);

const proxyText = (max: number) =>
  z
    .string({ required_error: errorMSG.proxyDocRequired, invalid_type_error: errorMSG.proxyDocRequired })
    .trim()
    .min(1, errorMSG.proxyDocRequired)
    .max(max);

/** The power of attorney (وکالت‌نامه), typed in; the paper stays in the
 *  office, so the «filed» tick is required. */
const proxyDocSchema = z.object(
  {
    number: proxyText(60),
    date: proxyText(40),
    notaryOffice: proxyText(120),
    archived: z.literal(true, { errorMap: () => ({ message: errorMSG.proxyDocNotArchived }) }),
  },
  { required_error: errorMSG.proxyDocRequired, invalid_type_error: errorMSG.proxyDocRequired }
);

/** A vote recorded at the office (ELEC-08): in person, or by a
 *  representative with a power of attorney. */
export const officeVoteSchema = z
  .discriminatedUnion("channel", [
    z.object({
      channel: z.literal("IN_PERSON"),
      voterId: id,
      document: seenDocumentSchema,
      ballot: ballotChoicesSchema,
    }),
    z.object({
      channel: z.literal("PROXY"),
      voterId: id,
      /** An existing Person as representative… */
      representativeId: id.optional(),
      /** …or a new one, created with the vote. */
      newRepresentative: newRepresentativeSchema.optional(),
      /** The representative's own document, not the owner's. */
      document: seenDocumentSchema,
      proxyDoc: proxyDocSchema,
      ballot: ballotChoicesSchema,
    }),
  ])
  .superRefine((value, ctx) => {
    if (value.channel === "PROXY" && !value.representativeId === !value.newRepresentative) {
      ctx.addIssue({ code: z.ZodIssueCode.custom, message: errorMSG.proxyRepresentativeRequired });
    }
  });
export type OfficeVoteData = z.input<typeof officeVoteSchema>;

//--------------------------------------------------------------------------------------
// The voter record, evidence and annulment (ELEC-14)

/** One voter of one election. The election id is checked against the
 *  voter's own: for an inspector it is what chose their inspector row. */
export const voterRecordSchema = z.object({ electionId: id, voterId: id });
export type VoterRecordData = z.input<typeof voterRecordSchema>;

export const VOTER_REFER_NOTE_MAX = 500;
export const referVoterSchema = z.object({
  electionId: id,
  voterId: id,
  note: text(VOTER_REFER_NOTE_MAX).min(3, errorMSG.referNoteRequired),
});
export type ReferVoterData = z.input<typeof referVoterSchema>;

export const EVIDENCE_RESULTS = ["MATCH", "MISMATCH", "UNAVAILABLE"] as const;
export type EvidenceResult = (typeof EVIDENCE_RESULTS)[number];

/** What the inspector concluded. Only the result and their note: the values
 *  they compared stay in their browser. */
export const reviewEvidenceSchema = z.object({
  electionId: id,
  voterId: id,
  result: z.enum(EVIDENCE_RESULTS, {
    errorMap: () => ({ message: errorMSG.evidenceResultRequired }),
  }),
  note: text(500).optional().default(""),
});
export type ReviewEvidenceData = z.input<typeof reviewEvidenceSchema>;

export const ANNUL_REASON_MIN = 10;
export const ANNUL_REASON_MAX = 500;

/** What the inspector's browser read from the voter's sealed ballot link:
 *  the ballot id and the nonce, checked on the server against ballotCheck. */
const ballotRefFields = {
  electionId: id,
  voterId: id,
  ballotId: z.string().trim().min(1, errorMSG.ballotCheckMismatch).max(64),
  nonce: z.string().trim().min(1, errorMSG.ballotCheckMismatch).max(64),
};

export const annulVoteSchema = z.object({
  ...ballotRefFields,
  reason: text(ANNUL_REASON_MAX).min(ANNUL_REASON_MIN, errorMSG.annulReasonTooShort),
  revoteAllowed: z.boolean(),
});
export type AnnulVoteData = z.input<typeof annulVoteSchema>;

export const restoreVoteSchema = z.object(ballotRefFields);
export type RestoreVoteData = z.input<typeof restoreVoteSchema>;
