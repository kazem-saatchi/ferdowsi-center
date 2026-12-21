// What a request says about the device behind it (ELEC-07 step 8), for the
// access log and the cast fields on the voter row. The app runs on Vercel
// with nothing in front, so:
// - the client IP is the first address of x-forwarded-for (Vercel sets it),
//   else x-real-ip;
// - country and city come from x-vercel-ip-country / x-vercel-ip-city (the
//   city is URL-encoded);
// - Android Chrome reports its model only through client hints, and only
//   after a response asked for them with Accept-CH (ACCEPT_CH below, sent by
//   the link opening and the /v page). iPhones never report a model: we
//   record "iPhone" and the iOS version from the user agent.
//
// Everything here is what the browser claims. It is evidence for a person to
// weigh (ELEC-12, ELEC-14), never a check.

export interface RequestDevice {
  ip: string | null;
  userAgent: string | null;
  acceptLanguage: string | null;
  country: string | null;
  city: string | null;
  /** Client hints (Chromium only, after Accept-CH). */
  model: string | null;
  platform: string | null;
  platformVersion: string | null;
}

/** What the browser itself reports from script, sent with the identity step
 *  and the ballot (validated by clientInfoSchema). */
export interface BrowserInfo {
  timeZone?: string;
  screen?: string;
}

/** The client hints to ask for on the first response. */
export const ACCEPT_CH = "Sec-CH-UA-Model, Sec-CH-UA-Platform, Sec-CH-UA-Platform-Version";

interface HeaderSource {
  get(name: string): string | null;
}

const LIMIT = { ip: 64, userAgent: 512, language: 128, geo: 80, hint: 80 } as const;

/** Trimmed, without control characters, cut to `max`; null when empty. */
function clean(value: string | null | undefined, max: number): string | null {
  if (value == null) return null;
  // eslint-disable-next-line no-control-regex
  const text = value.replace(/[\u0000-\u001f\u007f]/g, "").trim();
  return text ? text.slice(0, max) : null;
}

/** An IPv4 or IPv6 address, possibly with a port or in brackets; anything
 *  else (a forged header with text in it) is dropped. */
function plausibleIp(value: string | null | undefined): string | null {
  if (!value) return null;
  let ip = value.trim();
  const bracketed = /^\[([0-9a-fA-F:.]+)\](?::\d+)?$/.exec(ip);
  if (bracketed) ip = bracketed[1];
  else if (/^\d{1,3}(\.\d{1,3}){3}:\d+$/.test(ip)) ip = ip.replace(/:\d+$/, "");
  return /^[0-9a-fA-F:.]{2,45}$/.test(ip) && /[.:]/.test(ip) ? ip : null;
}

/** The first hop of x-forwarded-for, else x-real-ip. */
export function clientIp(headers: HeaderSource): string | null {
  const forwarded = headers.get("x-forwarded-for")?.split(",")[0];
  return plausibleIp(forwarded) ?? plausibleIp(headers.get("x-real-ip"));
}

function decodeGeo(value: string | null): string | null {
  if (!value) return null;
  try {
    return clean(decodeURIComponent(value), LIMIT.geo);
  } catch {
    return clean(value, LIMIT.geo);
  }
}

/** A structured-header string (`"SM-A525F"`) without its quotes. An empty
 *  model (`""`, what desktops send) is null. */
function hintValue(value: string | null): string | null {
  if (!value) return null;
  const quoted = /^"((?:[^"\\]|\\.)*)"$/.exec(value.trim());
  const text = quoted ? quoted[1].replace(/\\(.)/g, "$1") : value;
  return clean(text, LIMIT.hint);
}

export function readDevice(headers: HeaderSource): RequestDevice {
  return {
    ip: clientIp(headers),
    userAgent: clean(headers.get("user-agent"), LIMIT.userAgent),
    acceptLanguage: clean(headers.get("accept-language"), LIMIT.language),
    country: clean(headers.get("x-vercel-ip-country"), 8),
    city: decodeGeo(headers.get("x-vercel-ip-city")),
    model: hintValue(headers.get("sec-ch-ua-model")),
    platform: hintValue(headers.get("sec-ch-ua-platform")),
    platformVersion: hintValue(headers.get("sec-ch-ua-platform-version")),
  };
}

//------------------------------------------------------------------------------
// A short description for people: "Android 13 · Chrome · SM-A525F"

function operatingSystem(ua: string, device: RequestDevice): string | null {
  const apple = /\((iPhone|iPad|iPod)[^)]*?OS (\d+(?:_\d+)*)/.exec(ua);
  if (apple) return `${apple[1]} · iOS ${apple[2].replace(/_/g, ".")}`;
  const android = /Android\s?(\d+(?:\.\d+)*)?/.exec(ua);
  if (android) {
    const version =
      device.platform === "Android" && device.platformVersion
        ? device.platformVersion.replace(/(\.0)+$/, "")
        : android[1];
    return version ? `Android ${version}` : "Android";
  }
  if (/Windows NT/.test(ua)) return "Windows";
  if (/Macintosh|Mac OS X/.test(ua)) return "macOS";
  if (/CrOS/.test(ua)) return "ChromeOS";
  if (/Linux/.test(ua)) return "Linux";
  return device.platform;
}

const BROWSERS: [RegExp, string][] = [
  [/EdgA?\/|EdgiOS\//, "Edge"],
  [/OPR\/|Opera/, "Opera"],
  [/SamsungBrowser\//, "Samsung Internet"],
  [/YaBrowser\//, "Yandex"],
  [/FxiOS\/|Firefox\//, "Firefox"],
  [/CriOS\//, "Chrome"],
  [/Chrome\//, "Chrome"],
  [/Safari\//, "Safari"],
];

function browser(ua: string): string | null {
  return BROWSERS.find(([pattern]) => pattern.test(ua))?.[1] ?? null;
}

/** The Android model: the client hint, else the old full user agent
 *  ("Android 9; SM-A505F Build/…"). Reduced user agents say only "K". */
function androidModel(ua: string, device: RequestDevice): string | null {
  if (device.model) return device.model;
  const match = /Android[^;)]*;\s*([^;)]+?)(?:\s+Build\/[^;)]*)?\)/.exec(ua);
  const model = match?.[1]?.trim();
  return model && model !== "K" && !/^wv$/.test(model) ? clean(model, LIMIT.hint) : null;
}

export function describeDevice(device: RequestDevice): string | null {
  const ua = device.userAgent ?? "";
  if (!ua && !device.platform) return null;
  const parts = [
    operatingSystem(ua, device),
    browser(ua),
    /Android/.test(ua) ? androidModel(ua, device) : null,
  ].filter(Boolean);
  return parts.length ? parts.join(" · ").slice(0, 160) : null;
}

/** The device fields of an access-log row's `meta`: what does not have its
 *  own column. */
export function deviceMeta(
  device: RequestDevice | null,
  browserInfo?: BrowserInfo
): Record<string, string> {
  const meta: Record<string, string | null | undefined> = {
    device: device ? describeDevice(device) : null,
    acceptLanguage: device?.acceptLanguage,
    model: device?.model,
    platform: device?.platform,
    platformVersion: device?.platformVersion,
    timeZone: browserInfo?.timeZone,
    screen: browserInfo?.screen,
  };
  return Object.fromEntries(
    Object.entries(meta).filter((entry): entry is [string, string] => !!entry[1])
  );
}

/** Link-preview fetchers and other robots. WhatsApp and Telegram fetch a
 *  link to draw its preview, often from the sender's phone: opening the link
 *  for them would log the admin's device as the owner's and mark the link
 *  opened before the owner ever saw it. A request without a user agent is no
 *  browser either. */
export function isLinkPreview(userAgent: string | null): boolean {
  if (!userAgent) return true;
  return /bot\b|bot\/|crawl|spider|preview|facebookexternalhit|facebookcatalog|WhatsApp|TelegramBot|Slack|Discord|Twitterbot|LinkedInBot|SkypeUriPreview|vkShare|Pinterest|Embedly|Google-PageRenderer|HeadlessChrome|curl\/|Wget\/|python-requests|okhttp/i.test(
    userAgent
  );
}
