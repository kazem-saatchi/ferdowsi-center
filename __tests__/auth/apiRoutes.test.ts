import fs from "fs";
import path from "path";

// Server actions go through the permission wrappers, which the permission
// test checks. A route handler under app/api goes through none of that, so
// each one must be listed here on purpose.
const ALLOWED_ROUTES: string[] = ["add-admin", "set-date"];

function routeHandlers(dir: string, base = dir): string[] {
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) return routeHandlers(full, base);
    return /^route\.(ts|tsx|js)$/.test(entry.name)
      ? [path.relative(base, dir).split(path.sep).join("/")]
      : [];
  });
}

describe("API route handlers", () => {
  it("are only the ones listed on purpose", () => {
    const apiDir = path.join(process.cwd(), "app", "api");
    expect(routeHandlers(apiDir).sort()).toEqual([...ALLOWED_ROUTES].sort());
  });
});
