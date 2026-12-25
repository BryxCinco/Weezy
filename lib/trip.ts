import { along, meters, minutesFor } from "./geo.ts";
import { LocalStreets, type Roads, type Route } from "./roads.ts";
import type { LatLon, Restroom, Settings } from "./types";

export interface Stop { cr: Restroom; /** Metres into the walk */ at: number; /** Metres off the route, one way */ off: number }
export interface Gap { from: number; to: number; before: Stop | null; after: Stop | null }
export interface Trip { route: Route; stops: Stop[]; gap: Gap }

/** Off the route by at most this much still counts as on the way. */
const ON_THE_WAY = 200;
export const MAX_TRIP = 12_000;

/** A walk between two spots, the restrooms along it, and the longest part without one. */
export function planTrip(roads: Roads, all: Restroom[], from: LatLon, to: LatLon): Trip | null {
  const straight = meters(from, to);
  if (straight > MAX_TRIP || straight < 30) return null;
  const middle = { lat: (from.lat + to.lat) / 2, lon: (from.lon + to.lon) / 2 };
  const net = new LocalStreets(roads, middle, straight / 2 + 1500);
  const route = net.from(from).to(to);
  if (!route) return null;
  const { path } = route;
  const candidates = all.flatMap((cr) => {
    const n = along(path, cr);
    return !cr.urinal && n.off < ON_THE_WAY ? [{ cr, near: n }] : [];
  });
  const found: Stop[] = [];
  for (const { cr, near } of candidates) {
    // Straight-line close is not enough: there may be a wall or a river in between
    const walk = net.from(cr, ON_THE_WAY * 2).to(near.point);
    const off = walk ? walk.meters : Infinity;
    if (off <= ON_THE_WAY) found.push({ cr, at: near.along, off });
  }
  found.sort((a, b) => a.at - b.at);
  // Several doors of one building count once, the most useful one stays
  const stops = found.reduce<Stop[]>((out, s) => {
    const last = out[out.length - 1];
    if (!last || s.at - last.at > 60) out.push(s);
    else if (value(s) > value(last)) out[out.length - 1] = s;
    return out;
  }, []);
  const marks = [0, ...stops.map((s) => s.at), route.length];
  let widest = 0;
  for (let i = 1; i < marks.length - 1; i++) if (marks[i + 1] - marks[i] > marks[widest + 1] - marks[widest]) widest = i;
  return { route, stops, gap: { from: marks[widest], to: marks[widest + 1], before: stops[widest - 1] ?? null, after: stops[widest] ?? null } };
}
const value = (s: Stop): number => (s.cr.fee === "free" ? 2 : 0) + s.cr.amenities.length + (s.cr.source === "osm" && s.cr.name.startsWith("Restroom") ? 0 : 1) - (s.cr.customers ? 1 : 0) - s.off / 100;

/** The one thing to know before leaving. */
export function advice(trip: Trip, pace: Settings["pace"]): { title: string; detail: string } {
  const total = minutesFor(trip.route.meters, pace);
  const gap = minutesFor(trip.gap.to - trip.gap.from, pace);
  if (!trip.stops.length) return { title: "Go before you leave", detail: `${total} min walk, and no listed restroom on the way.` };
  if (gap <= 6) return { title: "You are covered", detail: `${total} min walk. There is a restroom at least every ${gap} min.` };
  if (!trip.gap.before) return { title: "Go before you leave", detail: `${total} min walk. The first restroom is ${gap} min away.` };
  const rest = trip.gap.after ? `the next one is ${gap} min later.` : `there is none for the last ${gap} min.`;
  return { title: `Go at ${trip.gap.before.cr.name}`, detail: `${total} min walk. After it, ${rest}` };
}
