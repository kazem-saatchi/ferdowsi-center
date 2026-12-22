import fs from "fs";
import path from "path";
import ts from "typescript";

// Owners vote and read their accounts on their own phones, some of them old.
// Zod 4 calls BigInt when it loads, so one import of a schema from a browser
// file on these pages would break them there (and add 400 KB for everyone).

const ROOT = path.resolve(__dirname, "../..");
const OWNER_PAGES = [
  "app/(routes)/(public)",
  "app/(routes)/(auth)",
  "app/(routes)/user",
  "components/election/voter",
];

const read = (file: string) => fs.readFileSync(file, "utf8");
const startsWith = (file: string, directive: string) =>
  new RegExp(`^\\s*(//.*\\s*|/\\*[\\s\\S]*?\\*/\\s*)*["']${directive}["']`).test(read(file));

function filesIn(dir: string): string[] {
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) return filesIn(full);
    return /\.tsx?$/.test(entry.name) ? [full] : [];
  });
}

/** The modules a file still imports once compiled: TypeScript drops an import
 *  used only for its types. */
function imports(file: string): string[] {
  const { outputText } = ts.transpileModule(read(file), {
    fileName: file,
    compilerOptions: {
      target: ts.ScriptTarget.ESNext,
      module: ts.ModuleKind.ESNext,
      jsx: ts.JsxEmit.Preserve,
    },
  });
  return ts.preProcessFile(outputText).importedFiles.map((i) => i.fileName);
}

function resolve(from: string, file: string): string | null {
  const base = from.startsWith("@/")
    ? path.join(ROOT, from.slice(2))
    : from.startsWith(".")
      ? path.resolve(path.dirname(file), from)
      : null;
  if (!base) return null;
  return (
    [base, `${base}.ts`, `${base}.tsx`, `${base}/index.ts`, `${base}/index.tsx`].find(
      (p) => fs.existsSync(p) && fs.statSync(p).isFile()
    ) ?? null
  );
}

/** Every chain of files that leads from one of `starts` to Zod. */
function chainsToZod(starts: string[]): string[][] {
  const queue = starts.map((file) => [file]);
  const seen = new Set(starts);
  const found: string[][] = [];
  for (let chain = queue.shift(); chain; chain = queue.shift()) {
    const file = chain[chain.length - 1];
    for (const from of imports(file)) {
      if (/^zod(\/|$)/.test(from)) found.push([...chain, from]);
      const next = resolve(from, file);
      // A "use server" module reaches the browser as a stub, not its code.
      if (!next || seen.has(next) || startsWith(next, "use server")) continue;
      seen.add(next);
      queue.push([...chain, next]);
    }
  }
  return found;
}

describe("pages owners open on their phones", () => {
  const browserFiles = OWNER_PAGES.flatMap((dir) => filesIn(path.join(ROOT, dir))).filter(
    (file) => startsWith(file, "use client")
  );

  it("finds the browser files", () => {
    expect(browserFiles.length).toBeGreaterThan(10);
  });

  it("does not load Zod", () => {
    const chains = chainsToZod(browserFiles).map((chain) =>
      chain.map((file) => path.relative(ROOT, file)).join(" -> ")
    );
    expect(chains).toEqual([]);
  });
});
