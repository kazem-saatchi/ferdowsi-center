// Browser-only helpers for the inspector's key file: save it and print it.
// Nothing here talks to the server.

import { InspectorKeyFile, keyFileText } from "@/lib/election/keyFile";
import { formatTehranDateTime } from "@/utils/localeDate";

export function downloadKeyFile(file: InspectorKeyFile, fileName: string) {
  const blob = new Blob([keyFileText(file)], { type: "application/json" });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = fileName;
  link.click();
  URL.revokeObjectURL(url);
}

/** A printable sheet with the key file's text. No QR library is installed,
 *  so the key is printed as text; typed back into a .json file it works like
 *  the download. Built with DOM calls, not HTML strings, so a title or name
 *  cannot inject markup. Returns false when the browser blocked the window. */
export function printKeyFile(file: InspectorKeyFile, fileName: string): boolean {
  const win = window.open("", "_blank");
  if (!win) return false;
  const doc = win.document;
  doc.title = fileName;
  doc.documentElement.lang = "fa";
  doc.documentElement.dir = "rtl";
  const style = doc.createElement("style");
  style.textContent = `
    body { font-family: Tahoma, sans-serif; margin: 24px; line-height: 1.9; color: #000; }
    h1 { font-size: 18px; margin: 0 0 8px; }
    .warn { border: 2px solid #000; padding: 8px 12px; margin: 12px 0; }
    pre { direction: ltr; text-align: left; white-space: pre-wrap; word-break: break-all;
          font: 13px/1.6 "Courier New", monospace; border: 1px solid #555; padding: 12px; }
  `;
  doc.head.appendChild(style);

  const add = (tag: string, text: string, className?: string) => {
    const el = doc.createElement(tag);
    el.textContent = text;
    if (className) el.className = className;
    doc.body.appendChild(el);
    return el;
  };
  add("h1", "کلید بازرس انتخابات");
  add("p", `انتخابات: ${file.electionTitle}`);
  add("p", `بازرس: ${file.inspectorName}`);
  add("p", `ساخته‌شده: ${formatTehranDateTime(file.createdAt)}`);
  add(
    "p",
    "این برگه را امن نگه دارید. بدون آن (یا فایل کلید) نمی‌توانید شواهد هویت را باز کنید یا رأیی را باطل کنید. هر کس آن را داشته باشد شواهد هویت را می‌بیند.",
    "warn"
  );
  add(
    "p",
    `برای استفاده، متن زیر را عیناً در یک فایل متنی با نام «${fileName}» ذخیره کنید.`
  );
  add("pre", JSON.stringify(file, null, 2));

  win.opener = null;
  win.focus();
  win.print();
  return true;
}
