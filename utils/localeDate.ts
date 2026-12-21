import { format } from "date-fns-jalali";
import { toPersianDigits } from "./formatNumber";
import { faIR } from "date-fns-jalali/locale";

export function formatPersianDate(date: Date): string {
  return format(date, "yyyy/MM/dd", { locale: faIR });
}

export function currentJalaliYear(): { toString: string; toNumber: number } {
  return {
    toString: format(new Date(), "yyyy", { locale: faIR }),
    toNumber: parseInt(format(new Date(), "yyyy", { locale: faIR })),
  };
}

/** The one date format for the UI: Jalali "۱۴۰۵/۰۷/۲۵" in Persian digits.
 *  (formatPersianDate above keeps Latin digits for the Excel exports.) */
export function formatJalaliDate(date: Date | string | number): string {
  return toPersianDigits(format(new Date(date), "yyyy/MM/dd"));
}

/** Jalali date and time, "۱۴۰۵/۰۸/۰۴ ۲۲:۳۵". */
export function formatJalaliDateTime(date: Date | string | number): string {
  return toPersianDigits(format(new Date(date), "yyyy/MM/dd HH:mm"));
}

const tehranJalaliYear = new Intl.DateTimeFormat("en-US-u-ca-persian-nu-latn", {
  timeZone: "Asia/Tehran",
  year: "numeric",
});

/** The Jalali year a stored date belongs to, read on the Tehran calendar.
 *  Charges are stored as UTC midnight of their Tehran date and manual entries
 *  carry a real time of day; read in Tehran both land on the right day, so a
 *  row on 1 Farvardin is never counted in the year before, whatever time zone
 *  the browser or server is in. */
export function jalaliYearOf(date: Date | string | number): number {
  const year = tehranJalaliYear
    .formatToParts(new Date(date))
    .find((part) => part.type === "year");
  return Number(year?.value);
}

/** Every Jalali year the dates fall in, newest first. */
export function jalaliYearsOf(dates: (Date | string | number)[]): number[] {
  return Array.from(new Set(dates.map(jalaliYearOf))).sort((a, b) => b - a);
}

const tehranDateTime = new Intl.DateTimeFormat("en-US-u-ca-persian-nu-latn", {
  timeZone: "Asia/Tehran",
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
  hour: "2-digit",
  minute: "2-digit",
  hourCycle: "h23",
});

function tehranParts(date: Date | string | number): Record<string, string> {
  return Object.fromEntries(
    tehranDateTime.formatToParts(new Date(date)).map((part) => [part.type, part.value])
  );
}

/** Jalali date on the Tehran clock, "۱۴۰۵/۱۰/۲۲", whatever zone the browser
 *  or the server (UTC on Vercel) is in. For moments that must read the same
 *  for everyone, such as an election's voting window or a message the server
 *  writes. */
export function formatTehranDate(date: Date | string | number): string {
  const p = tehranParts(date);
  return toPersianDigits(`${p.year}/${p.month}/${p.day}`);
}

/** Jalali date and time on the Tehran clock, "۱۴۰۵/۱۰/۲۲ ۲۰:۰۰". */
export function formatTehranDateTime(date: Date | string | number): string {
  const p = tehranParts(date);
  return toPersianDigits(`${p.year}/${p.month}/${p.day} ${p.hour}:${p.minute}`);
}

/** The same in Latin digits, "1405/10/22 20:00", for the Excel exports. */
export function formatTehranDateTimeLatin(date: Date | string | number): string {
  const p = tehranParts(date);
  return `${p.year}/${p.month}/${p.day} ${p.hour}:${p.minute}`;
}
