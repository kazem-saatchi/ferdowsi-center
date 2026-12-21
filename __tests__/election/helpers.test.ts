import { fillTemplate, smsParts } from "@/lib/election/template";
import { initials } from "@/lib/election/initials";

describe("message template", () => {
  it("fills the known placeholders and leaves a typo visible", () => {
    expect(
      fillTemplate("{name} · {plaques} · {link} · {closesAt} · {nmae}", {
        name: "حسین کاویانی",
        plaques: "۲۱۲",
        link: "https://x/v/abc",
        closesAt: "۲۲ دی",
      })
    ).toBe("حسین کاویانی · ۲۱۲ · https://x/v/abc · ۲۲ دی · {nmae}");
  });

  it("counts Persian SMS parts: 70 in one, 67 per part after that", () => {
    expect(smsParts("ا".repeat(70))).toEqual({ chars: 70, parts: 1 });
    expect(smsParts("ا".repeat(71))).toEqual({ chars: 71, parts: 2 });
    expect(smsParts("ا".repeat(135))).toEqual({ chars: 135, parts: 3 });
  });
});

describe("initials", () => {
  it("takes the first letters of the first and last words", () => {
    expect(initials("حسین کاویانی")).toBe("ح.ک");
    expect(initials("سید محمد علوی")).toBe("س.ع");
    expect(initials("مهناز")).toBe("م");
  });
});
