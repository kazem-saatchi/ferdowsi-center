import { ZodType, ZodTypeDef } from "zod";

/** Parse `data` with `schema`, or throw every validation message joined by
 *  ", " — the error the actions have always passed back to the UI. */
export function parseOrThrow<Output, Input>(
  schema: ZodType<Output, ZodTypeDef, Input>,
  data: unknown
): Output {
  const validation = schema.safeParse(data);
  if (!validation.success) {
    throw new Error(
      validation.error.errors.map((err) => err.message).join(", ")
    );
  }
  return validation.data;
}
