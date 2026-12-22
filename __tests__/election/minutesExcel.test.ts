import type { Minutes } from "@/lib/election/minutes";
import { buildMinutesWorkbook } from "@/utils/electionMinutesExcel";

const minutes: Minutes = {
  title: "صورتجلسه‌ی انتخابات",
  subtitle: "انتخابات هیئت مدیره",
  tables: [
    {
      heading: "مشارکت",
      rows: [
        ["کل رأی‌دهندگان (نفر)", "۴"],
        ["تساوی در آخرین کرسی", "نام خانوادگی بسیار طولانی، ".repeat(12)],
      ],
    },
    {
      head: ["رتبه", "نامزد", "وزن (واحد)", "برگه", "درصد", "نتیجه"],
      rows: [["۱", "مهدی رستگار", "۴", "۲", "۸۰.۰٪", "منتخب"]],
    },
  ],
  signatures: [
    { name: "مهناز کریمی", role: "بازرس انتخابات" },
    { name: "", role: "رئیس جلسه" },
  ],
  printedAt: "۱۴۰۵/۱۰/۲۳ ۱۰:۰۰",
};

describe("buildMinutesWorkbook", () => {
  /** Every row as [column, text] of its filled cells, merged ones once. */
  const load = async () => {
    const workbook = await buildMinutesWorkbook(minutes);
    const sheet = workbook.worksheets[0];
    const rows: { height: number; cells: [number, string][] }[] = [];
    sheet.eachRow((row) => {
      const cells: [number, string][] = [];
      row.eachCell((cell, col) => {
        if (cell.master === cell && cell.value) cells.push([col, String(cell.value)]);
      });
      rows.push({ height: row.height, cells });
    });
    const find = (text: string) => rows.find((r) => r.cells.some(([, value]) => value === text))!;
    return { workbook, sheet, find };
  };

  it("carries the title, every table and the signature lines", async () => {
    const { find } = await load();
    expect(find("صورتجلسه‌ی انتخابات")).toBeDefined();
    expect(find("انتخابات هیئت مدیره")).toBeDefined();
    expect(find("مشارکت")).toBeDefined();
    expect(find("کل رأی‌دهندگان (نفر)").cells).toEqual([[1, "کل رأی‌دهندگان (نفر)"], [3, "۴"]]);
    expect(find("مهدی رستگار").cells.map(([, text]) => text)).toEqual(minutes.tables[1].rows[0]);
    expect(find("مهناز کریمی").cells).toEqual([[1, "مهناز کریمی"], [3, "بازرس انتخابات"]]);
    // Room to sign by hand, also where the name is still to be written.
    expect(find("رئیس جلسه").height).toBeGreaterThan(40);
  });

  it("makes a row taller when its text needs more than one line", async () => {
    const { find } = await load();
    expect(find("تساوی در آخرین کرسی").height).toBeGreaterThan(
      find("کل رأی‌دهندگان (نفر)").height * 2
    );
  });

  it("starts a new page rather than split the signatures", async () => {
    /** The first cell of the first row after each page break. */
    const pageStarts = async (rows: number) => {
      const table = { rows: Array.from({ length: rows }, () => ["برچسب", "۱"]) };
      const workbook = await buildMinutesWorkbook({ ...minutes, tables: [table] });
      const sheet = workbook.worksheets[0];
      const { rowBreaks } = sheet as unknown as { rowBreaks: { id: number }[] };
      // The signature block opens with an empty spacer row.
      return rowBreaks.map(({ id }) => sheet.getCell(id + 1, 1).value ?? "امضا");
    };
    expect(await pageStarts(5)).toEqual([]); // all on one page
    for (const rows of [40, 42, 44, 45]) expect(await pageStarts(rows)).toEqual(["امضا"]);
    expect(await pageStarts(50)).toEqual(["برچسب"]); // the table itself runs over
  });

  it("prints right to left on A4 and can be written to a file", async () => {
    const { workbook, sheet } = await load();
    expect(sheet.views[0].rightToLeft).toBe(true);
    expect(sheet.pageSetup).toMatchObject({ paperSize: 9, orientation: "portrait" });
    expect((await workbook.xlsx.writeBuffer()).byteLength).toBeGreaterThan(0);
  });
});
