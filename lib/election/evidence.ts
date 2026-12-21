// What a voter's identity evidence holds once an inspector opens it
// (ELEC-07, ELEC-08, ELEC-14). On the server it only ever exists sealed to
// the inspectors' keys (server/elections/seal.ts): ElectionVoter.evidence is
// `{[inspectorId]: sealed IdentityEvidence}`, plus, for evidence entered
// online, `session`: the unsealed id of the voting session that entered it
// (EVIDENCE_SESSION_KEY in server/elections/voting.ts). Client-safe, so the
// inspector's page can read it back with the same types.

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

//------------------------------------------------------------------------------
// The national ID on file, next to the one entered (ELEC-14)

/** Persian or Arabic digits to Latin, everything else dropped. */
function digitsOf(value: string): string {
  return value
    .replace(/[۰-۹]/g, (d) => String(d.charCodeAt(0) - 0x06f0))
    .replace(/[٠-٩]/g, (d) => String(d.charCodeAt(0) - 0x0660))
    .replace(/\D/g, "");
}

/** What Person.IdNumber holds: many owners have a phone number there in
 *  place of their national ID, which the inspector must be told plainly. */
export type OnFileIdKind = "NATIONAL_ID" | "PHONE" | "OTHER";

export function onFileIdKind(value: string | null | undefined): OnFileIdKind {
  const digits = digitsOf(value ?? "");
  // 09…, 021…, +98 9…, 0098 9…
  // (A bare 9XXXXXXXXX is 10 digits like a national ID, which may start
  // with any digit, so it is not taken for a phone.)
  if (/^0\d{10}$/.test(digits) || /^(98|0098)9\d{9}$/.test(digits)) {
    return "PHONE";
  }
  return /^\d{10}$/.test(digits) ? "NATIONAL_ID" : "OTHER";
}

/** Whether two national IDs are the same digits, whatever the digit script
 *  or separators. */
export function sameNationalId(a: string | null | undefined, b: string | null | undefined): boolean {
  const x = digitsOf(a ?? "");
  return x.length > 0 && x === digitsOf(b ?? "");
}
