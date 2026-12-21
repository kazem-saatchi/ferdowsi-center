// What a voter's identity evidence holds once an inspector opens it
// (ELEC-07, ELEC-08, ELEC-14). On the server it only ever exists sealed to
// the inspectors' keys (server/elections/seal.ts): ElectionVoter.evidence is
// `{[inspectorId]: sealed IdentityEvidence}`. Client-safe, so the inspector's
// page can read it back with the same types.

/** Identity documents the office can check (ELEC-08). */
export const DOCUMENT_TYPES = [
  "SMART_ID",
  "OLD_ID",
  "BIRTH_CERTIFICATE",
  "PASSPORT",
  "OTHER",
] as const;
export type DocumentType = (typeof DOCUMENT_TYPES)[number];

export const DOCUMENT_TYPE_LABEL: Record<DocumentType, string> = {
  SMART_ID: "کارت ملی هوشمند",
  OLD_ID: "کارت ملی قدیمی",
  BIRTH_CERTIFICATE: "شناسنامه",
  PASSPORT: "گذرنامه",
  OTHER: "سایر",
};

/** Entered by the owner on the voting page. Nothing here is checked when it
 *  is entered; the inspector compares it with the owner's ID card. */
export interface OnlineEvidence {
  kind: "ONLINE";
  /** Latin digits, as typed (may well not be 10 digits). */
  nationalId: string;
  /** Jalali, "1358/07/14". */
  birthDate: string;
  /** ISO time the declaration was ticked and sent. */
  declaredAt: string;
}

/** The document the office saw, for a vote in person or by proxy. */
export interface OfficeEvidence {
  kind: "IN_PERSON" | "PROXY";
  documentType: DocumentType;
  /** Free text, as written on the document. */
  documentNumber: string;
  /** ISO time it was recorded. */
  seenAt: string;
  staffId: string;
  staffName: string;
  /** PROXY only: whose document it is (the representative, not the owner). */
  representativeId?: string;
  representativeName?: string;
}

export type IdentityEvidence = OnlineEvidence | OfficeEvidence;

/** Jalali months, for the date-of-birth pickers. */
export const JALALI_MONTHS = [
  "فروردین",
  "اردیبهشت",
  "خرداد",
  "تیر",
  "مرداد",
  "شهریور",
  "مهر",
  "آبان",
  "آذر",
  "دی",
  "بهمن",
  "اسفند",
] as const;

/** Days in a Jalali month; Esfand is given 30 so a leap-year birthday fits. */
export function jalaliMonthDays(month: number): number {
  return month <= 6 ? 31 : 30;
}

/** "1358/07/14" from its parts. */
export function formatBirthDate(date: { year: number; month: number; day: number }): string {
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${date.year}/${pad(date.month)}/${pad(date.day)}`;
}
