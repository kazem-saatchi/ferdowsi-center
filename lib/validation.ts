import type { ZodType } from "zod";

/** Parse `data` with `schema`, or throw an Error whose message can be shown as
 *  it is: each validation message once, joined by ", ". Forms that toast
 *  `error.message` need this rather than `schema.parse`, whose error message is
 *  the whole list of issues as JSON. */
export function parseOrThrow<Output, Input>(
  schema: ZodType<Output, Input>,
  data: unknown
): Output {
  const validation = schema.safeParse(data);
  if (!validation.success) {
    const messages = validation.error.issues.map((issue) => issue.message);
    throw new Error([...new Set(messages)].join(", "));
  }
  return validation.data;
}
