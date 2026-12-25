import type { Roads } from "./roads.ts";
import type { LatLon } from "./types";

/**
 * The country is stored in squares of about 22 km. Only the squares around the
 * person, a place they look at or a trip are loaded. See scripts/build_map.py.
 */
export interface AreaIndex { step: number; updated: string; /** Size of each square in KB */ cells: Record<string, number> }
export type Ring = [number, number][];
export interface Area { roads: Roads; water: Ring[][] }

const at = (v: number, step: number) => Math.floor(v / step + 1e-9);
export interface Bounds { west: number; south: number; east: number; north: number }

/** Existing squares that touch a box. */
export function keysIn(index: AreaIndex, b: Bounds): string[] {
  const out: string[] = [];
  for (let x = at(b.west, index.step); x <= at(b.east, index.step); x++) for (let y = at(b.south, index.step); y <= at(b.north, index.step); y++) if (`${x}-${y}` in index.cells) out.push(`${x}-${y}`);
  return out;
}
export const boxAround = (p: LatLon, meters: number): Bounds => {
  const lat = meters / 110_640, lon = lat / Math.cos((p.lat * Math.PI) / 180);
  return { west: p.lon - lon, south: p.lat - lat, east: p.lon + lon, north: p.lat + lat };
};
export const keysAround = (index: AreaIndex, points: LatLon[], meters: number): string[] => [...new Set(points.flatMap((p) => keysIn(index, boxAround(p, meters))))];
/** Is there a street map for this spot? */
export const isMapped = (index: AreaIndex, p: LatLon): boolean => `${at(p.lon, index.step)}-${at(p.lat, index.step)}` in index.cells;
export const boxOf = (key: string, step: number): Bounds => {
  const [x, y] = key.split("-").map(Number);
  return { west: x * step, south: y * step, east: (x + 1) * step, north: (y + 1) * step };
};

/** Puts the streets of several squares together. */
export function joinRoads(parts: Roads[]): Roads {
  if (parts.length === 1) return parts[0];
  const count = parts.reduce((n, p) => n + p.count, 0), points = parts.reduce((n, p) => n + p.lon.length, 0);
  const out = { count, start: new Int32Array(count + 1), lon: new Int32Array(points), lat: new Int32Array(points), cls: new Uint8Array(count), name: new Int32Array(count), names: [""] };
  const ids = new Map<string, number>([["", 0]]);
  let r = 0, k = 0;
  for (const p of parts) {
    const map = p.names.map((n) => {
      let id = ids.get(n);
      if (id === undefined) { id = out.names.length; ids.set(n, id); out.names.push(n); }
      return id;
    });
    out.lon.set(p.lon, k);
    out.lat.set(p.lat, k);
    out.cls.set(p.cls, r);
    for (let i = 0; i < p.count; i++) { out.start[r + i] = p.start[i] + k; out.name[r + i] = map[p.name[i]]; }
    r += p.count;
    k += p.lon.length;
  }
  out.start[count] = k;
  return out;
}
