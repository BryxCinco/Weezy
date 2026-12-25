// Weezy has no server: `next build` writes plain files to /out and Vercel serves them.
// WEEZY_PREVIEW=1 builds with relative paths so the files can also be opened from a sub-folder.
const preview = process.env.WEEZY_PREVIEW === "1";

/** @type {import('next').NextConfig} */
const nextConfig = {
  output: "export",
  images: { unoptimized: true },
  ...(preview && { assetPrefix: "./" }),
  env: { NEXT_PUBLIC_PREVIEW: preview ? "1" : "" },
};
export default nextConfig;
