import type { Metadata, Viewport } from "next";
import localFont from "next/font/local";
import "leaflet/dist/leaflet.css";
import "./globals.css";

const sans = localFont({ src: "./albert-sans.woff2", variable: "--font-sans", weight: "400 800" });
const brand = localFont({ src: "./bagel-fat-one.woff2", variable: "--font-brand", weight: "400" });

export const metadata: Metadata = {
  title: "Weezy, find a restroom in the Philippines",
  description: "Find a restroom you can reach in time. Works offline, with no account.",
  manifest: "./manifest.webmanifest",
  appleWebApp: { capable: true, title: "Weezy", statusBarStyle: "default" },
  icons: { icon: "./icon-192.png", apple: "./icon-180.png" },
};
export const viewport: Viewport = { width: "device-width", initialScale: 1, viewportFit: "cover", themeColor: "#ff8a85" };

// Sets the saved colours before the first paint, so dark mode never flashes white
const LOOK = `try{var l=(JSON.parse(localStorage.getItem("weezy.settings")||"{}")).look;if(l==="dark"||(l!=="light"&&matchMedia("(prefers-color-scheme: dark)").matches))document.documentElement.classList.add("dark")}catch(e){}`;

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" className={`${sans.variable} ${brand.variable}`} suppressHydrationWarning>
      <head><script dangerouslySetInnerHTML={{ __html: LOOK }} /></head>
      <body>{children}</body>
    </html>
  );
}
