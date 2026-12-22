// The voting page (ELEC-07). Opening /v/<token> sets the voting cookie and
// redirects here, so the token is no longer in the address bar. Everything
// shown is read on the server from that cookie (server/elections/voterPage.ts);
// no login. The response headers (no-referrer, noindex, no-store, Accept-CH)
// come from next.config.mjs.

import type { Metadata, Viewport } from "next";
import { cookies } from "next/headers";
import { getVoterPage } from "@/server/elections/voterPage";
import { VOTER_COOKIE } from "@/server/elections/voterCookie";
import VoterApp from "@/components/election/voter/VoterApp";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "رأی‌گیری مجتمع تجاری فردوسی",
  robots: { index: false, follow: false, nocache: true },
  referrer: "no-referrer",
};

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
};

export default async function VotingPage({
  searchParams,
}: {
  searchParams: Promise<{ s?: string | string[] }>;
}) {
  const state = await getVoterPage((await cookies()).get(VOTER_COOKIE)?.value, {
    invalidLink: (await searchParams).s === "invalid",
  });
  return (
    <VoterApp state={state} officePhone={process.env.NEXT_PUBLIC_OFFICE_PHONE?.trim() || null} />
  );
}
