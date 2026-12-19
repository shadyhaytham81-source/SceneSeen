import type { NextConfig } from "next";

// Same fallback as src/lib/config.ts: images and media load from the public API address.
const api = (process.env.NEXT_PUBLIC_API_URL ?? process.env.API_URL ?? "http://localhost:8000").replace(/\/$/, "");
const dev = process.env.NODE_ENV !== "production";
const csp = [
  "default-src 'self'", `img-src 'self' https://cdn.shopify.com data: blob: ${api}`, `media-src 'self' blob: ${api}`, `connect-src 'self'${dev ? " ws:" : ""}`,
  // Next.js inlines its bootstrap scripts; without a nonce middleware they need 'unsafe-inline'. No third-party script is ever allowed.
  `script-src 'self' 'unsafe-inline'${dev ? " 'unsafe-eval'" : ""}`, "style-src 'self' 'unsafe-inline'", "font-src 'self' data:", "object-src 'none'", "base-uri 'self'", "form-action 'self'",
];
const base = [
  { key: "X-Content-Type-Options", value: "nosniff" }, { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
  { key: "Permissions-Policy", value: "camera=(self), microphone=(), geolocation=()" },
];
// The dev server serves its scripts only to hosts it trusts. Opened from a phone or another computer on the Wi-Fi (the
// LAN address printed by scripts/preview.py), the page would render but never become interactive: workspaces stuck on
// their loading screen, forms submitted without JavaScript. Trust the host the site is published on.
const devHosts = [process.env.WEB_URL, process.env.NEXT_PUBLIC_WEB_URL].flatMap((u) => { try { return u ? [new URL(u).hostname] : []; } catch { return []; } });
const config: NextConfig = {
  devIndicators: false,
  allowedDevOrigins: [...new Set(devHosts.filter((h) => h !== "localhost"))],
  transpilePackages: ["@sceneseen/api-client", "@sceneseen/design-tokens"],
  poweredByHeader: false,
  distDir: process.env.NEXT_DIST ?? ".next",      // e2e uses its own, so it never disturbs a running dev server
  // The three workspaces: /studio, /business (was /brand), /control (was /admin). Old links keep working.
  async redirects() {
    return [
      { source: "/brand/:path*", destination: "/business/:path*", permanent: true },
      { source: "/admin/:path*", destination: "/control/:path*", permanent: true },
      { source: "/ops/:path*", destination: "/control", permanent: false },
    ];
  },
  async headers() {
    return [
      { source: "/reel/:path*", headers: [{ key: "Cache-Control", value: "public, max-age=86400, stale-while-revalidate=604800" }] },
      { source: "/((?!embed).*)", headers: [...base, { key: "Content-Security-Policy", value: [...csp, "frame-ancestors 'none'"].join("; ") }, { key: "X-Frame-Options", value: "DENY" }] },
      // The partner widget is meant to be framed; it has no session and no forms.
      { source: "/embed/:path*", headers: [...base, { key: "Content-Security-Policy", value: [...csp, "frame-ancestors *"].join("; ") }] },
    ];
  },
};
export default config;
