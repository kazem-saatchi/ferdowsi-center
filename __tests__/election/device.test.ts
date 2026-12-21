import {
  ACCEPT_CH,
  clientIp,
  describeDevice,
  deviceMeta,
  isLinkPreview,
  readDevice,
  RequestDevice,
} from "@/server/elections/device";

const headers = (values: Record<string, string>) => new Headers(values);

const ANDROID_REDUCED =
  "Mozilla/5.0 (Linux; Android 10; K) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Mobile Safari/537.36";
const ANDROID_OLD =
  "Mozilla/5.0 (Linux; Android 9; SM-A505F Build/PPR1.180610.011) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/74.0.3729.136 Mobile Safari/537.36";
const IPHONE =
  "Mozilla/5.0 (iPhone; CPU iPhone OS 17_2_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.2 Mobile/15E148 Safari/604.1";
const SAMSUNG =
  "Mozilla/5.0 (Linux; Android 13; SM-S911B) AppleWebKit/537.36 (KHTML, like Gecko) SamsungBrowser/23.0 Chrome/115.0.0.0 Mobile Safari/537.36";
const WINDOWS =
  "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36";

const device = (over: Partial<RequestDevice>): RequestDevice => ({
  ip: null,
  userAgent: null,
  acceptLanguage: null,
  country: null,
  city: null,
  model: null,
  platform: null,
  platformVersion: null,
  ...over,
});

describe("the client IP", () => {
  it("is the first hop of x-forwarded-for", () => {
    expect(clientIp(headers({ "x-forwarded-for": "5.160.12.9, 76.76.21.21", "x-real-ip": "1.1.1.1" }))).toBe(
      "5.160.12.9"
    );
  });

  it("falls back to x-real-ip", () => {
    expect(clientIp(headers({ "x-real-ip": "5.160.12.9" }))).toBe("5.160.12.9");
  });

  it("takes IPv6, and drops a port", () => {
    expect(clientIp(headers({ "x-forwarded-for": "2a01:5ec0:1::7" }))).toBe("2a01:5ec0:1::7");
    expect(clientIp(headers({ "x-forwarded-for": "[2a01:5ec0:1::7]:443" }))).toBe("2a01:5ec0:1::7");
    expect(clientIp(headers({ "x-forwarded-for": "5.160.12.9:51234" }))).toBe("5.160.12.9");
  });

  it("drops a forged value that is not an address", () => {
    expect(clientIp(headers({ "x-forwarded-for": "<script>alert(1)</script>" }))).toBeNull();
    expect(clientIp(headers({ "x-forwarded-for": "unknown", "x-real-ip": "5.160.12.9" }))).toBe("5.160.12.9");
    expect(clientIp(headers({}))).toBeNull();
  });
});

describe("reading the request headers", () => {
  it("reads every field, decoding the city and unquoting the client hints", () => {
    const read = readDevice(
      headers({
        "x-forwarded-for": "5.160.12.9",
        "user-agent": ANDROID_REDUCED,
        "accept-language": "fa-IR,fa;q=0.9,en;q=0.8",
        "x-vercel-ip-country": "IR",
        "x-vercel-ip-city": "Tehran",
        "sec-ch-ua-model": '"SM-A525F"',
        "sec-ch-ua-platform": '"Android"',
        "sec-ch-ua-platform-version": '"13.0.0"',
      })
    );
    expect(read).toEqual({
      ip: "5.160.12.9",
      userAgent: ANDROID_REDUCED,
      acceptLanguage: "fa-IR,fa;q=0.9,en;q=0.8",
      country: "IR",
      city: "Tehran",
      model: "SM-A525F",
      platform: "Android",
      platformVersion: "13.0.0",
    });
  });

  it("decodes a URL-encoded city", () => {
    expect(readDevice(headers({ "x-vercel-ip-city": "S%C3%A3o%20Paulo" })).city).toBe("São Paulo");
    expect(readDevice(headers({ "x-vercel-ip-city": "%E0%A4%A" })).city).toBe("%E0%A4%A");
  });

  it("treats the empty model desktops send as none", () => {
    expect(readDevice(headers({ "sec-ch-ua-model": '""' })).model).toBeNull();
  });

  it("is all nulls without headers, and cuts a huge user agent", () => {
    expect(readDevice(headers({}))).toEqual(device({}));
    expect(readDevice(headers({ "user-agent": "x".repeat(5000) })).userAgent).toHaveLength(512);
  });

  it("asks for the model, platform and version hints", () => {
    expect(ACCEPT_CH).toBe("Sec-CH-UA-Model, Sec-CH-UA-Platform, Sec-CH-UA-Platform-Version");
  });
});

describe("describing a device", () => {
  it("names an Android phone by its client-hint model and version", () => {
    expect(
      describeDevice(
        device({ userAgent: ANDROID_REDUCED, model: "SM-A525F", platform: "Android", platformVersion: "13.0.0" })
      )
    ).toBe("Android 13 · Chrome · SM-A525F");
  });

  it("reads the model from an old Android user agent", () => {
    expect(describeDevice(device({ userAgent: ANDROID_OLD }))).toBe("Android 9 · Chrome · SM-A505F");
  });

  it("leaves out the 'K' of a reduced user agent without hints", () => {
    expect(describeDevice(device({ userAgent: ANDROID_REDUCED }))).toBe("Android 10 · Chrome");
  });

  it("says iPhone and the iOS version, never a model", () => {
    expect(describeDevice(device({ userAgent: IPHONE }))).toBe("iPhone · iOS 17.2.1 · Safari");
  });

  it("knows Samsung Internet and desktop Chrome", () => {
    expect(describeDevice(device({ userAgent: SAMSUNG }))).toBe("Android 13 · Samsung Internet · SM-S911B");
    expect(describeDevice(device({ userAgent: WINDOWS }))).toBe("Windows · Chrome");
  });

  it("is null with nothing to go on", () => {
    expect(describeDevice(device({}))).toBeNull();
  });
});

describe("the log meta", () => {
  it("keeps only what has a value, with the browser's time zone and screen", () => {
    expect(
      deviceMeta(device({ userAgent: IPHONE, acceptLanguage: "fa-IR" }), {
        timeZone: "Asia/Tehran",
        screen: "390x844@3",
      })
    ).toEqual({
      device: "iPhone · iOS 17.2.1 · Safari",
      acceptLanguage: "fa-IR",
      timeZone: "Asia/Tehran",
      screen: "390x844@3",
    });
    expect(deviceMeta(null)).toEqual({});
  });
});

describe("link previews", () => {
  it.each([
    "WhatsApp/2.23.20.0 A",
    "TelegramBot (like TwitterBot)",
    "facebookexternalhit/1.1 (+http://www.facebook.com/externalhit_uatext.php)",
    "Mozilla/5.0 (compatible; Googlebot/2.1; +http://www.google.com/bot.html)",
    "Slackbot-LinkExpanding 1.0",
    "curl/8.4.0",
  ])("recognises %s", (ua) => {
    expect(isLinkPreview(ua)).toBe(true);
  });

  it("treats a request without a user agent as no browser", () => {
    expect(isLinkPreview(null)).toBe(true);
  });

  it.each([ANDROID_REDUCED, ANDROID_OLD, IPHONE, SAMSUNG, WINDOWS])("lets a browser through: %s", (ua) => {
    expect(isLinkPreview(ua)).toBe(false);
  });
});
