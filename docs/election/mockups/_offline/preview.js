// Throwaway: copies of the pages with icons.js and shared.js inlined, for the
// Claude desktop browser pane (it loads local stylesheets but not local scripts).
const fs = require("fs");
const path = require("path");
const dir = path.join(__dirname, "..");
const out = path.join(__dirname, "_preview");
fs.mkdirSync(out, { recursive: true });
for (const f of fs.readdirSync(dir).filter((f) => f.endsWith(".html"))) {
  let html = fs.readFileSync(path.join(dir, f), "utf8");
  html = html.replace('<script src="https://cdn.tailwindcss.com"></script>', "");
  for (const js of ["icons.js", "shared.js"]) {
    const code = fs.readFileSync(path.join(dir, js), "utf8");
    html = html.replace(`<script src="${js}"></script>`, () => `<script>${code}</script>`);
  }
  fs.writeFileSync(path.join(out, f), html);
}
for (const css of ["tailwind.css", "shared.css"]) fs.copyFileSync(path.join(dir, css), path.join(out, css));
console.log("preview copies in", out);
