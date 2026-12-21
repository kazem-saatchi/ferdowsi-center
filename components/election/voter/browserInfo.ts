// What the voting page reports about the browser from script, for the log
// (ELEC-07 step 8): the time zone and the screen size. Never anything else.

import type { BrowserInfo } from "@/server/elections/device";

export function browserInfo(): BrowserInfo {
  const info: BrowserInfo = {};
  try {
    info.timeZone = Intl.DateTimeFormat().resolvedOptions().timeZone || undefined;
  } catch {
    // very old browsers
  }
  if (typeof window !== "undefined" && window.screen) {
    const ratio = Math.round((window.devicePixelRatio || 1) * 100) / 100;
    info.screen = `${window.screen.width}x${window.screen.height}@${ratio}`;
  }
  return info;
}
