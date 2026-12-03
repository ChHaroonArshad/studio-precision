import type { NextConfig } from "next";

import { validateServerEnvironment } from "./src/lib/supabase/env";

// Validate before accepting traffic. Instrumentation also checks runtime workers.
if (process.env.NODE_ENV === "production") validateServerEnvironment();

const nextConfig: NextConfig = {
  /* config options here */
  cacheComponents: true,
  devIndicators: false,
  partialPrefetching: true,
  reactCompiler: true,
  async headers() {
    return [{
      source: "/:path*",
      headers: [
        { key: "X-Content-Type-Options", value: "nosniff" },
        { key: "X-Frame-Options", value: "DENY" },
        // Preserve same-origin native form submissions while withholding cross-origin referrers.
        { key: "Referrer-Policy", value: "same-origin" },
        { key: "Content-Security-Policy", value: "base-uri 'none'; object-src 'none'; frame-ancestors 'none'; form-action 'self'" },
        { key: "Permissions-Policy", value: "camera=(), microphone=(), geolocation=()" },
      ],
    }, {
      source: "/sw.js",
      headers: [
        { key: "Cache-Control", value: "no-cache, no-store, must-revalidate" },
        { key: "Content-Type", value: "text/javascript; charset=utf-8" },
        { key: "Content-Security-Policy", value: "default-src 'self'; connect-src 'self'" },
      ],
    }];
  },
  turbopack: {
    root: process.cwd(),
    rules: {
      "*.css": {
        loaders: ["@tailwindcss/turbopack"],
        as: "*.css",
      },
    },
  },
};

export default nextConfig;
