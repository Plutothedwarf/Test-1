import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  experimental: {
    serverActions: {
      // Registration uploads are compressed in the browser; this leaves headroom for a PDF certificate.
      bodySizeLimit: "6mb",
    },
  },
  images: { unoptimized: true },
};

export default nextConfig;
