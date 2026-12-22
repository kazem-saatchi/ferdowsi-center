import type { ZodType } from "zod";

/** Parse `data` with `schema`, or throw every validation message joined by
 *  ", " — the error the actions have always passed back to the UI. */
export function parseOrThrow<Output, Input>(
  schema: ZodType<Output, Input>,
  data: unknown
): Output {
  const validation = schema.safeParse(data);
  if (!validation.success) {
    throw new Error(
      validation.error.issues.map((err) => err.message).join(", ")
    );
  }
  return validation.data;
}
