// The power of attorney (وکالت‌نامه) of a proxy vote, typed in from the paper
// that is filed in the office (ELEC-08). No uploads yet (no bucket):
// ElectionVoter stores these details as JSON text in `proxyDocInfo`, like a
// candidate's mandate letter (mandate.ts). Client-safe.

export interface ProxyDocInfo {
  /** All free text, as written on the document. */
  number: string;
  date: string;
  /** The notary office (دفترخانه). */
  notaryOffice: string;
  /** The office ticked «اصل یا کپی وکالت‌نامه در دفتر بایگانی شد». Always
   *  true when saved: a vote without it is refused. */
  archived: true;
}

export function serializeProxyDoc(info: Omit<ProxyDocInfo, "archived">): string {
  const { number, date, notaryOffice } = info;
  return JSON.stringify({ number, date, notaryOffice, archived: true });
}

/** The stored details, or null when there are none. Text that is not our
 *  JSON comes back as the number, so it is still shown rather than lost. */
export function parseProxyDoc(text: string | null | undefined): ProxyDocInfo | null {
  if (!text) return null;
  try {
    const value = JSON.parse(text);
    if (
      value &&
      typeof value.number === "string" &&
      typeof value.date === "string" &&
      typeof value.notaryOffice === "string"
    ) {
      return { number: value.number, date: value.date, notaryOffice: value.notaryOffice, archived: true };
    }
  } catch {
    // fall through
  }
  return { number: text, date: "", notaryOffice: "", archived: true };
}

/** "وکالت‌نامه‌ی شماره‌ی ۱۲۳ · ۸ دی ۱۴۰۵ · دفترخانه‌ی ۱۸ تهران · اصل در دفتر بایگانی شد" */
export function describeProxyDoc(info: ProxyDocInfo): string {
  return [
    `وکالت‌نامه‌ی شماره‌ی ${info.number}`,
    info.date,
    info.notaryOffice,
    "بایگانی شد",
  ]
    .filter(Boolean)
    .join(" · ");
}
