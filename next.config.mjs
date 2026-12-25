/**
 * Weezy has no server: `next build` writes plain files to /out and Vercel serves them.
 * WEEZY_PREVIEW=1 is only for a preview inside another page, where location and offline are not available.
 * @type {import('next').NextConfig}
 */
const nextConfig = {
  output: "export",
  images: { unoptimized: true },
  env: { NEXT_PUBLIC_PREVIEW: process.env.WEEZY_PREVIEW === "1" ? "1" : "" },
};
export default nextConfig;
