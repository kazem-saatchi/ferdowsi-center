// The representative's mandate letter (نامه‌ی نمایندگی), typed in from the
// paper kept in the office. No uploads yet (no bucket): ElectionCandidate
// stores these details as JSON text in `mandateInfo`. Client-safe.

export interface MandateInfo {
  /** Free text as written on the letter, e.g. "۱۰ دی ۱۴۰۵". */
  date: string;
  /** Who signed it, normally the owner. */
  signer: string;
  number?: string;
  /** The office ticked «اصل نامه در دفتر بایگانی شد». Always true when saved. */
  archived: true;
}

export function serializeMandate(info: MandateInfo): string {
  const { date, signer, number } = info;
  return JSON.stringify({ date, signer, ...(number ? { number } : {}), archived: true });
}

/** The stored details, or null for an owner standing themself. Text that is
 *  not our JSON (typed in by hand some other way) comes back as the date, so
 *  it is still shown rather than lost. */
export function parseMandate(text: string | null | undefined): MandateInfo | null {
  if (!text) return null;
  try {
    const value = JSON.parse(text);
    if (value && typeof value.date === "string" && typeof value.signer === "string") {
      return {
        date: value.date,
        signer: value.signer,
        number: typeof value.number === "string" ? value.number : undefined,
        archived: true,
      };
    }
  } catch {
    // fall through
  }
  return { date: text, signer: "", archived: true };
}

/** "نامه‌ی شماره‌ی ۱۲ · ۱۰ دی ۱۴۰۵ · امضای حسین کاویانی · بایگانی شد" */
export function describeMandate(info: MandateInfo): string {
  return [
    info.number ? `نامه‌ی شماره‌ی ${info.number}` : "نامه",
    info.date,
    info.signer ? `امضای ${info.signer}` : "",
    "بایگانی شد",
  ]
    .filter(Boolean)
    .join(" · ");
}
