// Receipt codes (کد رهگیری): 8 characters, stored on Ballot.receiptCode and
// shown to the voter. After publishing, the owner portal answers only whether
// a code was counted or annulled, never what the ballot chose (ELEC-10,
// README "Receipt codes"): a code that showed the choices would let a voter
// prove their vote to whoever bought or pressured it. Client-safe.

/** No 0/O, 1/I/L: a code read off a screen or a printout and typed into a
 *  search box should not be mistyped. 31 letters, so 31^8 ≈ 8.5 × 10^11
 *  codes. */
export const RECEIPT_ALPHABET = "23456789ABCDEFGHJKMNPQRSTUVWXYZ";
export const RECEIPT_LENGTH = 8;

/** "K7QM4XR2" → "K7QM-4XR2", for reading. */
export function formatReceiptCode(code: string): string {
  return code.length === RECEIPT_LENGTH ? `${code.slice(0, 4)}-${code.slice(4)}` : code;
}

/** What a voter types back, normalised to the stored form: Persian and
 *  Arabic digits become Latin, letters upper case, and spaces, dashes of
 *  every kind, tatweel and the invisible direction marks a phone adds when
 *  copying from a right-to-left page are dropped. So "k7qm-4xr2",
 *  "K7QM 4XR2" and "K۷QM–۴XR۲" all read as "K7QM4XR2". */
export function normalizeReceiptCode(input: string): string {
  return input
    .replace(/[۰-۹]/g, (d) => String(d.charCodeAt(0) - 0x06f0))
    .replace(/[٠-٩]/g, (d) => String(d.charCodeAt(0) - 0x0660))
    .replace(/[\s\u200b-\u200f\u202a-\u202e\u2066-\u2069\ufeff\u0640_\-\u2010-\u2015\u2212.]/g, "")
    .toUpperCase();
}

const RECEIPT_PATTERN = new RegExp(`^[${RECEIPT_ALPHABET}]{${RECEIPT_LENGTH}}$`);

/** Whether a normalised code could be a receipt code at all. */
export function isReceiptCode(code: string): boolean {
  return RECEIPT_PATTERN.test(code);
}

/** The receipt check's only answers (ELEC-10). Never the choices. */
export type ReceiptStatus = "COUNTED" | "ANNULLED" | "NOT_FOUND";

export const RECEIPT_STATUS_LABEL: Record<ReceiptStatus, string> = {
  COUNTED: "شمارش شد",
  ANNULLED: "باطل شده",
  NOT_FOUND: "این کد یافت نشد",
};
