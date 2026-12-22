// Opening a voting link: /v/<token> (ELEC-07, step 1).
//
// A Route Handler, not a page: a page (a server component) cannot set a
// cookie, and the cookie has to be set on this very response,
// together with the redirect that takes the token out of the address bar.
// Middleware could do both too, but it runs on the Edge runtime, where
// Prisma and Node's crypto (the token hash, the cookie HMAC) are not
// available.
//
// The token is used once, to find the voter by its hash, and goes nowhere
// else: no console output, no log row, no error message. The page it
// redirects to (/v) reads the voter from the cookie alone.

import { NextRequest, NextResponse } from "next/server";
import { ACCEPT_CH, isLinkPreview, readDevice } from "@/server/elections/device";
import { VOTER_COOKIE, voterCookieOptions } from "@/server/elections/voterCookie";
import { openVotingLink } from "@/server/elections/voting";
import { VOTING_PAGE_HEADERS } from "@/lib/election/votingPage";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

/** What a link-preview robot gets: no cookie, nothing logged, nothing to
 *  show in a preview. */
const PREVIEW_HTML =
  '<!DOCTYPE html><html lang="fa" dir="rtl"><head><meta charset="utf-8">' +
  '<meta name="robots" content="noindex, nofollow"><meta name="referrer" content="no-referrer">' +
  "<title>رأی‌گیری</title></head><body><p>برای رأی دادن، این لینک را در مرورگر گوشی خود باز کنید.</p></body></html>";

function withVotingHeaders(response: NextResponse): NextResponse {
  for (const [name, value] of Object.entries(VOTING_PAGE_HEADERS)) {
    response.headers.set(name, value);
  }
  // Ask Android Chrome for the phone model on the next request (the
  // redirect to /v and everything after it).
  response.headers.set("Accept-CH", ACCEPT_CH);
  return response;
}

export async function GET(
  request: NextRequest,
  { params }: { params: Promise<{ token: string }> }
) {
  const device = readDevice(request.headers);
  if (isLinkPreview(device.userAgent)) {
    return withVotingHeaders(
      new NextResponse(PREVIEW_HTML, {
        status: 200,
        headers: { "Content-Type": "text/html; charset=utf-8" },
      })
    );
  }

  const opened = await openVotingLink((await params).token, device);
  const target = new URL("/v", request.url);
  if (!opened.ok) target.searchParams.set("s", "invalid");
  // 303: the browser follows with a GET to /v, without the token.
  const response = withVotingHeaders(NextResponse.redirect(target, 303));
  if (opened.ok) {
    response.cookies.set(VOTER_COOKIE, opened.cookie, voterCookieOptions);
  } else {
    // An unknown or replaced link ends any voting session in this browser,
    // so /v cannot show someone else's ballot under it.
    response.cookies.set(VOTER_COOKIE, "", { ...voterCookieOptions, maxAge: 0 });
  }
  return response;
}

/** Robots and link checkers: an answer, without opening anything. */
export function HEAD() {
  return withVotingHeaders(new NextResponse(null, { status: 200 }));
}
