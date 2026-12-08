import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  ...(process.env.VERCEL ? {} : { output: "standalone" }),
  /* config options here */
  typescript: {
    ignoreBuildErrors: true,
  },
  reactStrictMode: false,
  experimental: {
    optimizePackageImports: ["lucide-react", "recharts", "date-fns"],
  },
  // The default dev-tools indicator is a fixed bottom-left button that overlaps
  // the mobile bottom navigation during development. It is dev-only, but hiding
  // it keeps the mobile preview faithful to the real app.
  devIndicators: false,
};

export default nextConfig;
