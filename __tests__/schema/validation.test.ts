import { chargeAmountSchema } from "@/schema/chargeSchema";
import { identitySchema } from "@/schema/electionSchema";
import { paymentAmountSchema } from "@/schema/paymentSchema";
import { addShopSchema } from "@/schema/shopSchema";
import { parseOrThrow } from "@/lib/validation";
import { errorMSG } from "@/utils/messages";

// What a Zod upgrade can change without a type error: which ids pass, and
// whether the admin or owner reads our Persian text or Zod's English default.

describe("shop ids", () => {
  const id = addShopSchema.shape.ownerId;

  it("accepts a UUID whatever its version digits say", () => {
    expect(id.safeParse("3f2504e0-4f89-41d3-9a0c-0305e82c3301").success).toBe(true);
    expect(id.safeParse("11111111-1111-1111-1111-111111111111").success).toBe(true);
  });

  it("refuses text that is not one", () => {
    expect(id.safeParse("").error?.issues[0].message).toBe("مالک را انتخاب کنید.");
    expect(id.safeParse("owner-1").success).toBe(false);
  });
});

describe("messages people read", () => {
  it.each([
    ["charge", chargeAmountSchema],
    ["payment", paymentAmountSchema],
  ])("says a %s amount is invalid, in Persian", (_, schema) => {
    for (const amount of [NaN, 1.5, 3_000_000_000]) {
      expect(() => parseOrThrow(schema, amount)).toThrow(new Error(errorMSG.invalidAmount));
    }
  });

  it("asks a voter for each missing part of their identity, in Persian", () => {
    const result = identitySchema.safeParse({});
    expect(result.error?.issues.map((issue) => issue.message)).toEqual([
      errorMSG.nationalIdRequired,
      errorMSG.birthDateRequired,
      errorMSG.declarationRequired,
    ]);
  });
});
