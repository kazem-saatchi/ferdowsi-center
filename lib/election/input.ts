// What the forms and schema/electionSchema.ts share. Kept free of Zod: owners
// vote from their own phones, and Zod 4 needs BigInt when it loads, which iOS 13
// and older lack. __tests__/election/ownerBundle.test.ts guards this.

/** Persian and Arabic digits to Latin, so a national ID or phone typed on a
 *  Persian keyboard matches the one on file. */
export function latinDigits(value: string): string {
  return value
    .replace(/[۰-۹]/g, (d) => String(d.charCodeAt(0) - 0x06f0))
    .replace(/[٠-٩]/g, (d) => String(d.charCodeAt(0) - 0x0660));
}

export const VOTER_REFER_NOTE_MAX = 500;
export const ANNUL_REASON_MIN = 10;
export const ANNUL_REASON_MAX = 500;
