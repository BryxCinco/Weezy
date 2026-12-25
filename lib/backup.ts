import { inPhilippines } from "./geo.ts";
import type { Restroom } from "./types";

export const KEYS = ["settings", "needs", "saved", "checks", "mine", "trips"] as const;

export function exportData(): string {
  const data = Object.fromEntries(KEYS.map((k) => [k, JSON.parse(localStorage.getItem(`weezy.${k}`) ?? "null") as unknown]));
  return JSON.stringify({ app: "weezy", version: 1, data }, null, 1);
}
const isList = (k: string) => k === "saved" || k === "mine" || k === "trips";

/** Puts a saved copy back. Returns false, and changes nothing, when the file is not from Weezy. */
export function importData(text: string): boolean {
  try {
    const file = JSON.parse(text) as { app?: unknown; data?: Record<string, unknown> };
    if (file.app !== "weezy" || !file.data) return false;
    const ok = Object.entries(file.data).filter(([k, v]) => (KEYS as readonly string[]).includes(k) && v && typeof v === "object" && Array.isArray(v) === isList(k));
    const mine = file.data.mine;
    if (Array.isArray(mine) && !(mine as Restroom[]).every((r) => r && typeof r.name === "string" && typeof r.id === "string" && Array.isArray(r.amenities) && inPhilippines(r))) return false;
    if (!ok.length) return false;
    for (const [k, v] of ok) localStorage.setItem(`weezy.${k}`, JSON.stringify(v));
    return true;
  } catch {
    return false;
  }
}
export function deleteData() {
  for (const k of KEYS) localStorage.removeItem(`weezy.${k}`);
}
