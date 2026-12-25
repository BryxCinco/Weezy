import { inPhilippines } from "./geo.ts";
import type { Amenity, Check, Restroom } from "./types";

/** A list that travels inside the link itself. Nothing is stored on a server. */
export interface Shared { restrooms: Restroom[]; notes: Record<string, string> }
const AMENITIES: Amenity[] = ["bidet", "tissue", "soap", "wheelchair", "baby", "aircon"];
const MAX = 40;

const encode = (s: string): string => btoa(String.fromCharCode(...new TextEncoder().encode(s))).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
const decode = (s: string): string => new TextDecoder().decode(Uint8Array.from(atob(s.replace(/-/g, "+").replace(/_/g, "/")), (c) => c.charCodeAt(0)));

export function pack(restrooms: Restroom[], checks: Record<string, Check>, withNotes: boolean): string {
  return encode(JSON.stringify(restrooms.slice(0, MAX).map((r) => [r.id, r.name, +r.lat.toFixed(5), +r.lon.toFixed(5), "fpu"["free paid unknown".split(" ").indexOf(r.fee)], AMENITIES.map((a) => +r.amenities.includes(a)).join(""), withNotes ? (checks[r.id]?.note ?? "").slice(0, 200) : ""])));
}
/** Links come from other people, so everything is checked before it is shown. */
export function unpack(code: string): Shared | null {
  try {
    const rows: unknown = JSON.parse(decode(code));
    if (!Array.isArray(rows) || !rows.length || rows.length > MAX) return null;
    const out: Shared = { restrooms: [], notes: {} };
    for (const row of rows as unknown[]) {
      if (!Array.isArray(row)) return null;
      const [id, name, lat, lon, fee, has, note] = row as unknown[];
      if (typeof id !== "string" || !/^[\w-]{1,40}$/.test(id) || typeof name !== "string" || !name.trim() || typeof lat !== "number" || typeof lon !== "number" || !inPhilippines({ lat, lon })) return null;
      out.restrooms.push({
        id, name: name.slice(0, 80), area: "", lat, lon, fee: fee === "f" ? "free" : fee === "p" ? "paid" : "unknown",
        amenities: AMENITIES.filter((_, i) => typeof has === "string" && has[i] === "1"), source: "me",
      });
      if (typeof note === "string" && note) out.notes[id] = note.slice(0, 200);
    }
    return out;
  } catch {
    return null;
  }
}
