// The link message (SMS, WhatsApp, copy). Plain functions with no imports
// from the server, so the settings page and the export dialog preview exactly
// what the server writes (ELEC-05, ELEC-06).

import { formatTehranDateTime } from "@/utils/localeDate";
import { plaqueList } from "./plaques";

export const TEMPLATE_PLACEHOLDERS = ["name", "plaques", "link", "closesAt"] as const;
export type TemplateValues = Record<(typeof TEMPLATE_PLACEHOLDERS)[number], string>;

export const DEFAULT_MESSAGE_TEMPLATE =
  "{name} عزیز، مالک واحد {plaques}\n" +
  "لینک شخصی شما برای انتخابات هیئت مدیره و بازرس مجتمع تجاری فردوسی:\n" +
  "{link}\n" +
  "مهلت رأی: {closesAt}\n" +
  "این لینک فقط مال شماست؛ آن را برای کسی نفرستید.";

/** The reminder for the sms.ir export (ELEC-06). Not stored on the election:
 *  the admin edits it in the export dialog each time. */
export const DEFAULT_REMINDER_TEMPLATE =
  "{name} عزیز، تا پایان رأی‌گیری انتخابات هیئت مدیره کمتر از یک روز مانده است.\n" +
  "لینک شخصی شما:\n" +
  "{link}\n" +
  "مهلت: {closesAt}";

export const MESSAGE_TEMPLATE_MAX = 1000;

/** Every voting token is 22 characters (server/elections/tokens.ts), so a
 *  preview with this stand-in is exactly as long as the real message. */
export const SAMPLE_TOKEN = "Xk3m9QpL2vT8bW1nR5yZcA";

/** `https://<domain>/v/<token>`, `base` without a trailing slash. */
export function votingLink(base: string, token: string): string {
  return `${base.replace(/\/+$/, "")}/v/${token}`;
}

/** One voter's message: their name, plaques, link and the close time on the
 *  Tehran clock, which the server (UTC on Vercel) and every browser agree on. */
export function linkMessage(
  template: string,
  voter: { personName: string; plaques: number[] },
  link: string,
  closesAt: Date
): string {
  return fillTemplate(template, {
    name: voter.personName,
    plaques: plaqueList(voter.plaques),
    link,
    closesAt: formatTehranDateTime(closesAt),
  });
}

/** `template` with each known {placeholder} replaced. Unknown ones stay as
 *  typed, so a typo such as {nmae} shows up in the preview. */
export function fillTemplate(template: string, values: TemplateValues): string {
  return template.replace(/\{(\w+)\}/g, (match, key: string) =>
    key in values ? values[key as keyof TemplateValues] : match
  );
}

/** Characters and SMS parts for a Persian (UCS-2) message: 70 characters
 *  fit one SMS; a longer one is split into parts of 67. */
export function smsParts(text: string): { chars: number; parts: number } {
  const chars = Array.from(text).length;
  return { chars, parts: chars <= 70 ? 1 : Math.ceil(chars / 67) };
}
