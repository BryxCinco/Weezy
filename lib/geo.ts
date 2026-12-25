import type { LatLon, Settings } from "./types";

// Flat-earth maths around the middle of Metro Manila: under 0.1% error across the city.
const LAT0 = 14.58;
const LON0 = 121.0;
const M_PER_LAT = 110_640;
const M_PER_LON = 111_320 * Math.cos((LAT0 * Math.PI) / 180);

export interface XY { x: number; y: number }
/** Metres from the middle of the city, y points down. */
export const toXY = (p: LatLon): XY => ({ x: (p.lon - LON0) * M_PER_LON, y: (LAT0 - p.lat) * M_PER_LAT });
export const toLatLon = (p: XY): LatLon => ({ lat: LAT0 - p.y / M_PER_LAT, lon: LON0 + p.x / M_PER_LON });

export function meters(a: LatLon, b: LatLon): number {
  const p = toXY(a), q = toXY(b);
  return Math.hypot(p.x - q.x, p.y - q.y);
}
/** 0 = north, 90 = east. */
export function bearing(from: LatLon, to: LatLon): number {
  const p = toXY(from), q = toXY(to);
  return ((Math.atan2(q.x - p.x, p.y - q.y) * 180) / Math.PI + 360) % 360;
}

const PACE: Record<Settings["pace"], number> = { slow: 55, normal: 75, fast: 95 };
export const minutesFor = (m: number, pace: Settings["pace"] = "normal"): number => Math.max(1, Math.ceil(m / PACE[pace]));
export const showMeters = (m: number): string => (m < 1000 ? `${Math.max(5, Math.round(m / 5) * 5)} m` : `${(m / 1000).toFixed(1)} km`);
/** Weezy only knows Metro Manila. */
export const inCity = (p: LatLon): boolean => p.lat > 14.35 && p.lat < 14.79 && p.lon > 120.9 && p.lon < 121.14;

/** The closest spot on a path: how far along it is, and how far off the path we are. */
export function along(path: LatLon[], at: LatLon): { along: number; off: number; index: number; point: LatLon } {
  const q = toXY(at);
  let best = { along: 0, off: Infinity, index: 0, point: path[0] };
  let done = 0;
  for (let i = 1; i < path.length; i++) {
    const a = toXY(path[i - 1]), b = toXY(path[i]);
    const dx = b.x - a.x, dy = b.y - a.y, len = Math.hypot(dx, dy);
    const k = len ? Math.max(0, Math.min(1, ((q.x - a.x) * dx + (q.y - a.y) * dy) / (len * len))) : 0;
    const p = { x: a.x + k * dx, y: a.y + k * dy };
    const off = Math.hypot(p.x - q.x, p.y - q.y);
    if (off < best.off) best = { along: done + k * len, off, index: i - 1, point: toLatLon(p) };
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
