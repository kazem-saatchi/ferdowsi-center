// Input of the election admin actions (ELEC-02, ELEC-03), parsed on the server
// with parseOrThrow from server/validation.ts. Zod only and type-only Prisma
// imports, so the forms can share the types and limits.

import { z } from "zod";
import { errorMSG } from "@/utils/messages";
import { MESSAGE_TEMPLATE_MAX } from "@/lib/election/template";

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
