// Iranian mobile numbers as people type them: 0912…, 912…, +98912…, 0098912…,
// 98912…, with Persian or Arabic digits, spaces, dashes or brackets. Pure, no
// database: the election links (wa.me, the sms.ir file) and anything else that
// needs a dialable mobile share it.

/** Persian and Arabic digits to Latin. */
function latin(value: string): string {
  return value
    .replace(/[۰-۹]/g, (d) => String(d.charCodeAt(0) - 0x06f0))
    .replace(/[٠-٩]/g, (d) => String(d.charCodeAt(0) - 0x0660));
}

/** The national form `09XXXXXXXXX`, or null when `raw` is not an Iranian
 *  mobile (a landline such as 021…, too few digits, empty). */
export function normalizeMobile(raw: string | null | undefined): string | null {
  if (!raw) return null;
  let digits = latin(raw).replace(/\D/g, "");
  if (digits.startsWith("0098")) digits = digits.slice(4);
  else if (digits.length === 12 && digits.startsWith("98")) digits = digits.slice(2);
  else if (digits.length === 11 && digits.startsWith("0")) digits = digits.slice(1);
  return /^9\d{9}$/.test(digits) ? `0${digits}` : null;
}

/** The international form without `+`, `989XXXXXXXXX`, as wa.me wants it; or
 *  null when `raw` is not an Iranian mobile. */
export function internationalMobile(raw: string | null | undefined): string | null {
  const national = normalizeMobile(raw);
  return national ? `98${national.slice(1)}` : null;
}
