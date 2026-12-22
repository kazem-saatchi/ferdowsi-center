/** @type {import('next').NextConfig} */
const nextConfig = {
  reactStrictMode: true,
  // Otherwise `next dev` keeps writing an AGENTS.md into the project.
  agentRules: false,
  experimental: { agentUpgrade: false },
  images: {
    remotePatterns: [
      {
        protocol: "https",
        hostname: "trustseal.enamad.ir",
        port: "",
        pathname: "/**",
      },
      {
        protocol: "https",
        hostname: "storage.c2.liara.space",
        port: "",
        pathname: "/**",
      },
    ],
  },
  transpilePackages: ["xlsx"],
  async redirects() {
    // Every page used to answer under /fa too, through the `i18n` setting,
    // which the App Router does not support. Old addresses still arrive.
    return [
      { source: "/fa", destination: "/", permanent: false },
      { source: "/fa/:path*", destination: "/:path*", permanent: false },
    ];
  },
  async headers() {
    // The voting pages (ELEC-07). Same values as VOTING_PAGE_HEADERS in
    // lib/election/votingPage.ts, which the link-opening Route Handler sets
    // itself; this file cannot import TypeScript. Accept-CH asks Android
    // Chrome for the phone model on the requests that follow.
    const voting = [
      { key: "Referrer-Policy", value: "no-referrer" },
      { key: "X-Robots-Tag", value: "noindex, nofollow" },
      { key: "Cache-Control", value: "private, no-store, max-age=0" },
      {
        key: "Accept-CH",
        value: "Sec-CH-UA-Model, Sec-CH-UA-Platform, Sec-CH-UA-Platform-Version",
      },
    ];
    return [{ source: "/v", headers: voting }];
  },
};

export default nextConfig;
