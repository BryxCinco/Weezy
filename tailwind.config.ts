import type { Config } from "tailwindcss";

const v = (name: string) => `var(--${name})`;
const config: Config = {
  darkMode: ["class"],
  content: ["./app/**/*.{ts,tsx}", "./components/**/*.{ts,tsx}"],
  theme: {
    extend: {
      colors: { paper: v("paper"), ink: v("ink"), soft: v("soft"), salmon: v("salmon"), onsalmon: v("onsalmon"), red: v("red"), pale: v("pale"), line: v("line"), field: v("field"), free: v("free"), land: v("land") },
      fontFamily: { sans: ["var(--font-sans)", "system-ui", "sans-serif"], brand: ["var(--font-brand)", "var(--font-sans)", "sans-serif"] },
    },
  },
  plugins: [],
};
export default config;
