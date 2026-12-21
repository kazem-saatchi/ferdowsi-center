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

/** What a voter types back, normalised: upper case, without the dash or
 *  spaces. */
export function normalizeReceiptCode(input: string): string {
  return input.replace(/[\s-]/g, "").toUpperCase();
}
