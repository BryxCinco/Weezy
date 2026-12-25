import type { LatLon, Settings } from "./types";

// Flat-earth maths. A degree of longitude is shorter further north, so flat
// coordinates are always made around a nearby latitude (`ref`).
const LON0 = 122;
const M_PER_LAT = 110_640;
const perLon = (lat: number) => 111_320 * Math.cos((lat * Math.PI) / 180);

export interface XY { x: number; y: number }
/** Flat position in metres, y points down. Only compare positions made with the same `ref`. */
export const toXY = (p: LatLon, ref: number): XY => ({ x: (p.lon - LON0) * perLon(ref), y: -p.lat * M_PER_LAT });
export const toLatLon = (p: XY, ref: number): LatLon => ({ lat: -p.y / M_PER_LAT, lon: LON0 + p.x / perLon(ref) });

export function meters(a: LatLon, b: LatLon): number {
  const ref = (a.lat + b.lat) / 2;
  const p = toXY(a, ref), q = toXY(b, ref);
  return Math.hypot(p.x - q.x, p.y - q.y);
}
/** 0 = north, 90 = east. */
export function bearing(from: LatLon, to: LatLon): number {
  const p = toXY(from, from.lat), q = toXY(to, from.lat);
  return ((Math.atan2(q.x - p.x, p.y - q.y) * 180) / Math.PI + 360) % 360;
}

const PACE: Record<Settings["pace"], number> = { slow: 55, normal: 75, fast: 95 };
export const minutesFor = (m: number, pace: Settings["pace"] = "normal"): number => Math.max(1, Math.ceil(m / PACE[pace]));
export const showMeters = (m: number): string => (m < 1000 ? `${Math.max(5, Math.round(m / 5) * 5)} m` : `${(m / 1000).toFixed(1)} km`);
export const inPhilippines = (p: LatLon): boolean => p.lat > 4.4 && p.lat < 21.3 && p.lon > 116.7 && p.lon < 126.8;

/** The closest spot on a path: how far along it is, and how far off the path we are. */
export function along(path: LatLon[], at: LatLon): { along: number; off: number; index: number; point: LatLon } {
  const ref = path[0].lat;
  const q = toXY(at, ref);
  let best = { along: 0, off: Infinity, index: 0, point: path[0] };
  let done = 0;
  for (let i = 1; i < path.length; i++) {
    const a = toXY(path[i - 1], ref), b = toXY(path[i], ref);
    const dx = b.x - a.x, dy = b.y - a.y, len = Math.hypot(dx, dy);
    const k = len ? Math.max(0, Math.min(1, ((q.x - a.x) * dx + (q.y - a.y) * dy) / (len * len))) : 0;
    const p = { x: a.x + k * dx, y: a.y + k * dy };
    const off = Math.hypot(p.x - q.x, p.y - q.y);
    if (off < best.off) best = { along: done + k * len, off, index: i - 1, point: toLatLon(p, ref) };
    done += len;
  }
  return best;
}
/** The spot a given distance down a path. */
export function pointAt(path: LatLon[], distance: number): LatLon {
  let left = distance;
  for (let i = 1; i < path.length; i++) {
    const m = meters(path[i - 1], path[i]);
    if (m >= left && m > 0) {
      const k = Math.max(0, left / m);
      return { lat: path[i - 1].lat + (path[i].lat - path[i - 1].lat) * k, lon: path[i - 1].lon + (path[i].lon - path[i - 1].lon) * k };
    }
    left -= m;
  }
  return path[path.length - 1];
}

export interface Fix extends LatLon { /** Meters */ accuracy: number; at: number }
/**
 * Should a new position replace the last one? Yes when it is about as exact or better.
 * A much rougher one (GPS dropping to Wi-Fi) only counts after 30 seconds without a good one.
 */
export const betterFix = (last: Fix, next: Fix): boolean => next.accuracy <= Math.max(last.accuracy * 1.5, 30) || next.at - last.at > 30_000;
