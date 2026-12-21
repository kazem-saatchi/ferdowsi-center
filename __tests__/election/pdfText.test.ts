import { pdfText } from "@/lib/election/pdfText";

describe("pdfText", () => {
  it("turns a bracketed part of Persian text into a dash", () => {
    expect(pdfText("کل رأی‌دهندگان (نفر)")).toBe("کل رأی‌دهندگان - نفر");
    expect(pdfText("رأی باطل‌شده (شمرده نشد)")).toBe("رأی باطل‌شده - شمرده نشد");
    expect(pdfText("(وزن) واحد")).toBe("- وزن واحد");
  });

  it("leaves text without Persian letters or brackets alone", () => {
    expect(pdfText("1.9% (52)")).toBe("1.9% (52)");
    expect(pdfText("۱۴۰۵/۱۰/۰۱ ۰۱:۳۴")).toBe("۱۴۰۵/۱۰/۰۱ ۰۱:۳۴");
    expect(pdfText("نیما یزدانی")).toBe("نیما یزدانی");
  });
});
