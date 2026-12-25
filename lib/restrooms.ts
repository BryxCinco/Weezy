import { meters, minutesFor } from "./geo.ts";
import type { Check, Kind, LatLon, NeedKey, Needs, Restroom, Settings } from "./types";

export const NEED_KEYS: NeedKey[] = ["free", "bidet", "tissue", "soap", "baby", "aircon", "open24", "wheelchair"];
export const NEED_LABEL: Record<NeedKey, string> = {
  free: "Free to use", bidet: "Bidet", tissue: "Tissue", soap: "Soap", wheelchair: "Wheelchair access", baby: "Baby changing", aircon: "Air-conditioned", open24: "Open 24 hours",
};
/** Short words for the filter buttons */
export const NEED_SHORT: Record<NeedKey, string> = { free: "Free", bidet: "Bidet", tissue: "Tissue", soap: "Soap", aircon: "Aircon", open24: "24 hours", wheelchair: "Wheelchair", baby: "Baby" };
export const KINDS: { kind: Kind; label: string }[] = [
  { kind: "gas", label: "Gas station" }, { kind: "mall", label: "Mall" }, { kind: "food", label: "Food" }, { kind: "station", label: "Station" }, { kind: "park", label: "Park" },
  { kind: "market", label: "Market" }, { kind: "church", label: "Church" }, { kind: "school", label: "School" }, { kind: "hospital", label: "Hospital" }, { kind: "other", label: "Other" },
];
export const kindOf = (cr: Restroom): Kind => cr.kind ?? "other";
export const NO_NEEDS: Needs = { free: false, bidet: false, tissue: false, soap: false, wheelchair: false, baby: false, aircon: false, open24: false, kinds: [], unknown: true };

/** true = yes, false = no, null = nobody has said. What the person saw beats the list. */
export function fact(cr: Restroom, key: NeedKey, check?: Check): boolean | null {
  const own = check?.[key];
  if (own !== undefined) return own;
  if (key === "free") return cr.fee === "unknown" ? null : cr.fee === "free";
  if (key === "open24") return cr.open24 ? true : null;
  return cr.amenities.includes(key) ? true : null;
}
/** yes = everything is confirmed, maybe = something is unknown, no = something is missing. */
export function match(cr: Restroom, needs: Needs, check?: Check): "yes" | "maybe" | "no" {
  // Needs saved by an older version have no kinds
  if (needs.kinds?.length && !needs.kinds.includes(kindOf(cr))) return "no";
  const facts = NEED_KEYS.filter((k) => needs[k]).map((k) => fact(cr, k, check));
  return facts.includes(false) ? "no" : facts.includes(null) ? "maybe" : "yes";
}

const HIDE_MS = 12 * 60 * 60 * 1000;
/** Reported closed: hidden for 12 hours, then it comes back. */
export const isHidden = (check: Check | undefined, now = Date.now()): boolean => check?.here === false && now - check.at < HIDE_MS;

export interface Result { cr: Restroom; meters: number; minutes: number; fit: "yes" | "maybe" }

/** Reasons to walk a little further, worth about a minute each. */
function worth(r: Result, check?: Check): number {
  const { cr } = r;
  let w = r.fit === "yes" ? 2 : 0;
  if (fact(cr, "free", check)) w += 1.5;
  if (fact(cr, "bidet", check)) w += 1;
  if (fact(cr, "tissue", check)) w += 0.5;
  if (check?.water) w += 2;
  if (check?.water === false) w -= 5;
  if (check?.stars) w += check.stars - 3;
  if (cr.customers) w -= 1;
  if (cr.only) w -= 1.5;
  if (cr.urinal) w -= 6;
  return w;
}

export interface FindOptions { hold: number; needs: Needs; pace: Settings["pace"]; checks: Record<string, Check>; now?: number }

/**
 * Reachable restrooms first, best one on top, then the rest by distance.
 * With 2 minutes left only distance matters.
 */
export function find(all: Restroom[], from: LatLon, walk: (cr: Restroom) => number | null, o: FindOptions): { within: Result[]; beyond: Result[] } {
  const found: Result[] = [];
  for (const cr of all) {
    const check = o.checks[cr.id];
    if (meters(cr, from) > 3000 || isHidden(check, o.now)) continue;
    const fit = match(cr, o.needs, check);
    if (fit === "no" || (fit === "maybe" && !o.needs.unknown)) continue;
    const m = walk(cr);
    if (m === null) continue;
    found.push({ cr, meters: m, minutes: minutesFor(m, o.pace), fit });
  }
  const near = found.sort((a, b) => a.meters - b.meters);
  const within = near.filter((r) => r.minutes <= o.hold);
  // With a filter on, the sure ones come first and the unconfirmed ones after them
  const asked = NEED_KEYS.some((k) => o.needs[k]);
  if (o.hold > 2) within.sort((a, b) => (asked ? Number(b.fit === "yes") - Number(a.fit === "yes") : 0) || a.minutes - worth(a, o.checks[a.cr.id]) - (b.minutes - worth(b, o.checks[b.cr.id])));
  return { within, beyond: near.filter((r) => r.minutes > o.hold) };
}

/** The closest ones in a straight line, up to 60 km, for places where nothing is within a walk. */
export function closest(all: Restroom[], from: LatLon, n: number): { cr: Restroom; meters: number }[] {
  return all.filter((c) => !c.urinal).map((cr) => ({ cr, meters: meters(cr, from) })).filter((f) => f.meters < 60_000).sort((a, b) => a.meters - b.meters).slice(0, n);
}

export function feeText(cr: Restroom, check?: Check): string {
  const free = fact(cr, "free", check);
  return free === null ? "Fee unknown" : free ? "Free" : "Paid";
}
/** One short line about a place, unknown things left out. */
export function describe(cr: Restroom, check?: Check): string {
  const parts = [feeText(cr, check)];
  for (const k of ["bidet", "tissue", "soap", "aircon", "wheelchair", "baby", "open24"] as const) if (fact(cr, k, check)) parts.push(NEED_LABEL[k].toLowerCase());
  if (cr.urinal) parts.push("urinals only");
  else if (cr.only) parts.push(`${cr.only} only`);
  if (cr.customers) parts.push("for customers");
  return parts.join(", ");
}
