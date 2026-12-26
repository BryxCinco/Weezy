import type { LatLon, RoadFile } from "./types";
import { bearing, meters, pointAt, toLatLon, toXY, type XY } from "./geo.ts";

/**
 * Streets and walking routes on them, fully offline.
 *
 * File format: every line is one stretch of street between two junctions,
 * stored as polyline-encoded deltas in 1e-5 degrees. The first point of a
 * line is relative to the first point of the line before it.
 */
export interface Roads {
  count: number;
  /** Points of road i are pts[start[i]] .. pts[start[i + 1] - 1], as lon/lat * 1e5 pairs */
  start: Int32Array;
  lon: Int32Array;
  lat: Int32Array;
  cls: Uint8Array;
  name: ArrayLike<number>;
  names: string[];
}
/** Class 0 is expressway: shown on the map, never walked on. */
const EXPRESSWAY = 0;

export function decodeRoads(file: RoadFile): Roads {
  const { lines, cls } = file;
  const count = cls.length;
  const start = new Int32Array(count + 1);
  // A coordinate takes at least one character, so this is always enough
  const lon = new Int32Array(lines.length);
  const lat = new Int32Array(lines.length);
  let firstLon = 12_100_000;
  let firstLat = 1_458_000;
  let n = 0;
  let at = 0;
  const read = (): number => {
    let value = 0;
    let shift = 0;
    let c: number;
    do {
      c = lines.charCodeAt(at++) - 63;
      value |= (c & 31) << shift;
      shift += 5;
    } while (c >= 32);
    return value & 1 ? ~(value >> 1) : value >> 1;
  };
  for (let i = 0; i < count; i++) {
    start[i] = n;
    let x = (firstLon += read());
    let y = (firstLat += read());
    lon[n] = x;
    lat[n++] = y;
    while (at < lines.length && lines.charCodeAt(at) !== 10) {
      lon[n] = x += read();
      lat[n++] = y += read();
    }
    at++; // newline
  }
  start[count] = n;
  return { count, start, lon: lon.slice(0, n), lat: lat.slice(0, n), cls: Uint8Array.from(cls, Number), name: file.name, names: file.names };
}

export interface Route {
  /** Walking distance, with some extra for each road that must be crossed */
  meters: number;
  /** Length of the line on the map */
  length: number;
  path: LatLon[];
  /** Street of each piece of the path, one fewer than the points. Empty when it has no name. */
  streets: string[];
}
export interface Reach {
  /** Walking route to a point, or null when it is off the network or too far. */
  to: (p: LatLon) => Route | null;
}

interface Snap { a: number; b: number; road: number; p: XY; off: number }
const MAX_SNAP_M = 250;
/** A footpath this close to a street is open to it, even if the map does not join the two */
const DOOR_M = 40;
/** A spot on a separate footpath from which people step over to a street */
interface Door { node: number; street: Snap }
/** Getting to a crossing, footbridge or underpass and waiting there */
const CROSSING_M = 80;
/** Marks a piece of the path that crosses a divided road */
const CROSS = "cross ";
/** Stepping from a footpath to a street, which is on no road */
const NO_ROAD = -Infinity;
const lengthOf = (path: LatLon[]): number => path.reduce((sum, p, i) => (i ? sum + meters(path[i - 1], p) : 0), 0);

/** The walkable streets around a point. Build once, then ask from many spots inside it. */
export class LocalStreets {
  readonly center: LatLon;
  readonly radius: number;
  private xy: XY[] = [];
  private next: number[][] = [];
  private cost: number[][] = [];
  private road: number[][] = [];
  private segments: [number, number, number][] = [];
  private roads: Roads;
  /** Which connected piece of the network each point is in */
  private piece: Int32Array;
  /** The largest piece: the streets. The others are footpaths that the map does not join to them. */
  private main = -1;
  private known = new Map<number, Door[]>();

  constructor(roads: Roads, center: LatLon, radius = 3000) {
    this.roads = roads;
    this.center = center;
    this.radius = radius;
    const c = { lon: center.lon * 1e5, lat: center.lat * 1e5 };
    const dLat = (radius / 110_640) * 1e5;
    const dLon = dLat / Math.cos((center.lat * Math.PI) / 180);
    const ids = new Map<number, number>();
    const node = (lon: number, lat: number): number => {
      const key = lon * 1e7 + lat;
      let id = ids.get(key);
      if (id === undefined) {
        id = this.xy.length;
        ids.set(key, id);
        this.xy.push(toXY({ lon: lon / 1e5, lat: lat / 1e5 }, center.lat));
        this.next.push([]);
        this.cost.push([]);
        this.road.push([]);
      }
      return id;
    };
    for (let i = 0; i < roads.count; i++) {
      const s = roads.start[i];
      if (roads.cls[i] === EXPRESSWAY || Math.abs(roads.lon[s] - c.lon) > dLon || Math.abs(roads.lat[s] - c.lat) > dLat) continue;
      let a = node(roads.lon[s], roads.lat[s]);
      for (let k = s + 1; k < roads.start[i + 1]; k++) {
        const b = node(roads.lon[k], roads.lat[k]);
        if (a !== b) {
          const m = Math.hypot(this.xy[a].x - this.xy[b].x, this.xy[a].y - this.xy[b].y);
          this.next[a].push(b); this.cost[a].push(m); this.road[a].push(i);
          this.next[b].push(a); this.cost[b].push(m); this.road[b].push(i); // people can walk against one-way traffic
          this.segments.push([a, b, i]);
        }
        a = b;
      }
    }
    this.addCrossings();
    this.piece = new Int32Array(this.xy.length).fill(-1);
    let most = 0;
    for (let i = 0; i < this.xy.length; i++) {
      if (this.piece[i] !== -1) continue;
      const found = [i];
      this.piece[i] = i;
      for (let k = 0; k < found.length; k++) for (const n of this.next[found[k]]) if (this.piece[n] === -1) { this.piece[n] = i; found.push(n); }
      if (found.length > most) { most = found.length; this.main = i; }
    }
  }

  /**
   * On OpenStreetMap a divided avenue is two separate lines, so a route would
   * need to go around to reach the other side. People cross, so parallel lines
   * of the same avenue are linked, at a cost.
   */
  private addCrossings() {
    const byName = new Map<number, [number, number, number][]>();
    for (const s of this.segments) {
      const cls = this.roads.cls[s[2]], name = this.roads.name[s[2]];
      if (cls < 1 || cls > 3 || this.roads.names[name].length < 2) continue;
      const list = byName.get(name);
      if (list) list.push(s); else byName.set(name, [s]);
    }
    const link = (a: number, b: number, m: number, road: number) => {
      // Negative numbers are crossings of that road
      this.next[a].push(b); this.cost[a].push(m); this.road[a].push(-road - 1);
      this.next[b].push(a); this.cost[b].push(m); this.road[b].push(-road - 1);
    };
    for (const list of byName.values()) {
      for (const [p, q, road] of list) {
        const P = this.xy[p], Q = this.xy[q];
        const ux = Q.x - P.x, uy = Q.y - P.y, ul = Math.hypot(ux, uy);
        for (const [a, b, other] of list) {
          if (other === road) continue;
          const A = this.xy[a], B = this.xy[b];
          const dx = B.x - A.x, dy = B.y - A.y, len = Math.hypot(dx, dy);
          if (len < 5 || ul < 5 || Math.abs(ux * dx + uy * dy) < 0.87 * ul * len) continue;
          const k = ((P.x - A.x) * dx + (P.y - A.y) * dy) / (len * len);
          if (k < 0 || k > 1) continue;
          const gap = Math.abs((P.x - A.x) * dy - (P.y - A.y) * dx) / len;
          if (gap < 5 || gap > 45) continue;
          const [end, rest] = k < 0.5 ? [a, k * len] : [b, (1 - k) * len];
          if (rest < 150) link(p, end, gap + rest + CROSSING_M, road);
        }
      }
    }
  }

  /** Still usable from here, or should a new one be built? */
  covers(p: LatLon): boolean {
    return meters(p, this.center) < this.radius / 3;
  }

  /** Where a separate footpath meets the streets: every close spot, or else the closest one. */
  private doors(piece: number): Door[] {
    let doors = this.known.get(piece);
    if (!doors) {
      const nodes: number[] = [];
      this.piece.forEach((p, node) => { if (p === piece) nodes.push(node); });
      // Only the streets around the footpath, or a large area takes a second
      const xs = nodes.map((n) => this.xy[n].x), ys = nodes.map((n) => this.xy[n].y);
      const west = Math.min(...xs) - MAX_SNAP_M, east = Math.max(...xs) + MAX_SNAP_M, south = Math.min(...ys) - MAX_SNAP_M, north = Math.max(...ys) + MAX_SNAP_M;
      const streets = this.segments.filter(([a, b]) => {
        const A = this.xy[a], B = this.xy[b];
        return this.piece[a] === this.main && Math.max(A.x, B.x) > west && Math.min(A.x, B.x) < east && Math.max(A.y, B.y) > south && Math.min(A.y, B.y) < north;
      });
      const all = nodes.flatMap((node) => { const street = this.closest(this.xy[node], streets); return street ? [{ node, street }] : []; });
      all.sort((a, b) => a.street.off - b.street.off);
      doors = all.filter((d, i) => i === 0 || d.street.off <= DOOR_M);
      this.known.set(piece, doors);
    }
    return doors;
  }

  private snap(at: LatLon): Snap | null {
    return this.closest(toXY(at, this.center.lat));
  }

  private closest(q: XY, segments = this.segments): Snap | null {
    let best: Snap | null = null;
    for (const [a, b, road] of segments) {
      const A = this.xy[a];
      const B = this.xy[b];
      const dx = B.x - A.x;
      const dy = B.y - A.y;
      const k = Math.max(0, Math.min(1, ((q.x - A.x) * dx + (q.y - A.y) * dy) / (dx * dx + dy * dy)));
      const p = { x: A.x + k * dx, y: A.y + k * dy };
      const off = Math.hypot(p.x - q.x, p.y - q.y);
      if (off < (best?.off ?? MAX_SNAP_M)) best = { a, b, road, p, off };
    }
    return best;
  }

  private street(road: number): string {
    if (road === NO_ROAD) return "";
    const name = this.roads.names[this.roads.name[road < 0 ? -road - 1 : road]] ?? "";
    return road < 0 ? CROSS + name : name.length > 1 ? name : "";
  }

  /** Walking distance from one spot to everywhere around it (Dijkstra), up to a limit in metres. */
  from(origin: LatLon, limit = Infinity): Reach {
    const s = this.snap(origin);
    if (!s) return { to: () => null };
    const dist = new Float64Array(this.xy.length).fill(Infinity);
    const prev = new Int32Array(this.xy.length).fill(-1);
    const by = new Int32Array(this.xy.length).fill(-1);
    const heap = new Heap();
    const gap = (id: number, p: XY) => Math.hypot(this.xy[id].x - p.x, this.xy[id].y - p.y);
    // Stepping between a footpath and a street: the spot on the street, and the street
    const step = new Map<number, { p: XY; before: number; after: number }>();
    const reached = (id: number, d: number, from: number) => {
      if (d >= dist[id]) return false;
      dist[id] = d;
      prev[id] = from;
      heap.push(d, id);
      return true;
    };
    for (const id of [s.a, s.b]) reached(id, s.off + gap(id, s.p), -1);
    const spread = () => { while (heap.size) {
      const [d, id] = heap.pop();
      if (d > dist[id]) continue;
      if (d > limit) break;
      const near = this.next[id];
      for (let k = 0; k < near.length; k++) {
        const nd = d + this.cost[id][k];
        if (nd < dist[near[k]]) {
          dist[near[k]] = nd;
          prev[near[k]] = id;
          by[near[k]] = this.road[id][k];
          step.delete(near[k]);
          heap.push(nd, near[k]);
        }
      }
    } };
    spread();
    const home = this.piece[s.a];
    if (home !== this.main) {
      for (const { node, street: t } of this.doors(home)) for (const id of [t.a, t.b]) if (reached(id, dist[node] + t.off + gap(id, t.p), node)) step.set(id, { p: t.p, before: NO_ROAD, after: t.road });
      spread();
    }
    const entered = new Set([home, this.main]);
    /** Separate footpaths are only walked on to reach a place there, never as a short cut */
    const enter = (piece: number) => {
      entered.add(piece);
      for (const { node, street: t } of this.doors(piece)) {
        for (const id of [t.a, t.b]) if (reached(node, dist[id] + gap(id, t.p) + t.off, id)) step.set(node, { p: t.p, before: t.road, after: NO_ROAD });
        const same = (t.a === s.a && t.b === s.b) || (t.a === s.b && t.b === s.a);
        if (same && reached(node, s.off + Math.hypot(t.p.x - s.p.x, t.p.y - s.p.y) + t.off, -1)) step.set(node, { p: t.p, before: s.road, after: NO_ROAD });
      }
      spread();
    };
    return {
      to: (goal) => {
        const g = this.snap(goal);
        if (!g) return null;
        if (!entered.has(this.piece[g.a])) enter(this.piece[g.a]);
        const sameStreet = (g.a === s.a && g.b === s.b) || (g.a === s.b && g.b === s.a);
        const direct = sameStreet ? s.off + Math.hypot(g.p.x - s.p.x, g.p.y - s.p.y) + g.off : Infinity;
        const via = [g.a, g.b].map((id) => ({ id, m: dist[id] + gap(id, g.p) + g.off })).sort((x, y) => x.m - y.m)[0];
        // Both inside the same park or block: closer to each other than to any street
        const apart = meters(origin, goal);
        if (apart < s.off + g.off && apart * 1.3 < Math.min(direct, via.m)) return { meters: apart * 1.3, length: apart, path: [origin, goal], streets: [""] };
        const total = Math.min(direct, via.m);
        if (total === Infinity) return null;
        const ids: number[] = [];
        if (via.m < direct) for (let id = via.id; id !== -1; id = prev[id]) ids.push(id);
        ids.reverse();
        const first = this.street(s.road);
        const last = this.street(g.road);
        const middle: XY[] = [], streets: string[] = [];
        ids.forEach((id, i) => {
          const over = step.get(id);
          if (over) { middle.push(over.p); streets.push(this.street(over.before)); }
          middle.push(this.xy[id]);
          streets.push(over ? this.street(over.after) : i ? this.street(by[id]) : first);
        });
        const path = [origin, ...[s.p, ...middle, g.p].map((p) => toLatLon(p, this.center.lat)), goal];
        return {
          meters: total,
          length: lengthOf(path),
          path,
          streets: [first, ...streets, last, last],
        };
      },
    };
  }
}

class Heap {
  private d: number[] = [];
  private v: number[] = [];
  get size() { return this.d.length; }
  push(d: number, v: number) {
    let i = this.d.length;
    this.d.push(d);
    this.v.push(v);
    while (i > 0) {
      const up = (i - 1) >> 1;
      if (this.d[up] <= d) break;
      this.d[i] = this.d[up];
      this.v[i] = this.v[up];
      i = up;
    }
    this.d[i] = d;
    this.v[i] = v;
  }
  pop(): [number, number] {
    const top: [number, number] = [this.d[0], this.v[0]];
    const d = this.d.pop()!;
    const v = this.v.pop()!;
    const n = this.d.length;
    if (n) {
      let i = 0;
      for (;;) {
        let c = 2 * i + 1;
        if (c >= n) break;
        if (c + 1 < n && this.d[c + 1] < this.d[c]) c++;
        if (this.d[c] >= d) break;
        this.d[i] = this.d[c];
        this.v[i] = this.v[c];
        i = c;
      }
      this.d[i] = d;
      this.v[i] = v;
    }
    return top;
  }
}

/** Name of the closest named street, within 60 m unless told otherwise. */
export function streetAt(roads: Roads, p: LatLon, within = 60): string | null {
  const lon = p.lon * 1e5;
  const lat = p.lat * 1e5;
  const perLon = 1.1132 * Math.cos((p.lat * Math.PI) / 180);
  let best = within;
  let found: string | null = null;
  for (let i = 0; i < roads.count; i++) {
    const s = roads.start[i];
    if (roads.names[roads.name[i]].length < 2 || Math.abs(roads.lon[s] - lon) > 1000 || Math.abs(roads.lat[s] - lat) > 1000) continue;
    for (let k = s; k < roads.start[i + 1] - 1; k++) {
      const [ax, ay] = [(roads.lon[k] - lon) * perLon, (roads.lat[k] - lat) * 1.1064];
      const [dx, dy] = [(roads.lon[k + 1] - roads.lon[k]) * perLon, (roads.lat[k + 1] - roads.lat[k]) * 1.1064];
      const f = Math.max(0, Math.min(1, -(ax * dx + ay * dy) / (dx * dx + dy * dy || 1)));
      const d = Math.hypot(ax + f * dx, ay + f * dy);
      if (d < best) { best = d; found = roads.names[roads.name[i]]; }
    }
  }
  return found;
}

/** Streets whose name contains the text, one result per street and area. */
export function searchStreets(roads: Roads, query: string, limit = 12): (LatLon & { name: string })[] {
  const q = query.trim().toLowerCase();
  if (q.length < 2) return [];
  const match = new Map<number, number>();
  roads.names.forEach((n, i) => {
    const at = n.toLowerCase().indexOf(q);
    if (at >= 0) match.set(i, at === 0 ? 0 : 1);
  });
  const out: (LatLon & { name: string; order: number })[] = [];
  for (let i = 0; i < roads.count; i++) {
    const order = match.get(roads.name[i]);
    if (order === undefined) continue;
    const mid = (roads.start[i] + roads.start[i + 1] - 1) >> 1;
    const p = { lon: roads.lon[mid] / 1e5, lat: roads.lat[mid] / 1e5 };
    const name = roads.names[roads.name[i]];
    if (out.some((o) => o.name === name && meters(o, p) < 2500)) continue;
    out.push({ ...p, name, order: order * 10 + roads.cls[i] });
  }
  return out.sort((a, b) => a.order - b.order || a.name.length - b.name.length).slice(0, limit).map(({ name, lat, lon }) => ({ name, lat, lon }));
}

export type Turn = "start" | "straight" | "left" | "right" | "slight left" | "slight right" | "back" | "cross" | "arrive";
export interface Step { turn: Turn; street: string; /** Metres from the start of the walk */ at: number; meters: number; point: LatLon }

/** Turns a route into short instructions: a new one at each corner or new street name. */
export function steps(route: Route): Step[] {
  const { path, streets } = route;
  const pieces: { street: string; from: number; at: number; meters: number }[] = [];
  let at = 0;
  for (let i = 1; i < path.length; i++) {
    const m = meters(path[i - 1], path[i]);
    const street = streets[i - 1] ?? "";
    const last = pieces[pieces.length - 1];
    if (last && (last.street === street || (!last.street.startsWith(CROSS) && !street) || m < 1)) last.meters += m;
    else if (m >= 1) pieces.push({ street, from: i - 1, at, meters: m });
    at += m;
  }
  // A few metres of another street in the middle of a crossing is not worth a line
  const kept = pieces.reduce<typeof pieces>((out, p) => {
    const last = out[out.length - 1];
    const crossing = p.street.startsWith(CROSS) || last?.street.startsWith(CROSS);
    if (last && !crossing && (p.meters < 14 || last.street === p.street)) last.meters += p.meters;
    else out.push({ ...p });
    return out;
  }, []);
  const out: Step[] = kept.map((p, i) => {
    let turn: Turn = "start";
    if (p.street.startsWith(CROSS)) return { turn: "cross", street: p.street.slice(CROSS.length), at: p.at, meters: p.meters, point: path[p.from] };
    if (i > 0) {
      const back = pointAt(path, p.at - 12), corner = path[p.from], ahead = pointAt(path, p.at + 12);
      const angle = ((bearing(corner, ahead) - bearing(back, corner) + 540) % 360) - 180;
      const size = Math.abs(angle);
      turn = size < 25 ? "straight" : size > 160 ? "back" : size < 50 ? (angle < 0 ? "slight left" : "slight right") : angle < 0 ? "left" : "right";
    }
    return { turn, street: p.street, at: p.at, meters: p.meters, point: path[p.from] };
  });
  out.push({ turn: "arrive", street: "", at, meters: 0, point: path[path.length - 1] });
  return out;
}
const COMPASS = ["north", "northeast", "east", "southeast", "south", "southwest", "west", "northwest"];
export function sayStep(step: Step, path?: LatLon[]): string {
  const onto = step.street ? ` onto ${step.street}` : "";
  switch (step.turn) {
    case "arrive": return "The restroom is here";
    case "start": {
      const way = path ? ` ${COMPASS[Math.round(bearing(pointAt(path, 2), pointAt(path, 30)) / 45) % 8]}` : "";
      return `Head${way}${step.street ? ` on ${step.street}` : ""}`;
    }
    case "straight": return `Continue${onto || " straight"}`;
    case "cross": return `Cross ${step.street} at the nearest safe crossing`;
    case "back": return `Turn around${onto}`;
    default: return step.turn.startsWith("slight") ? `Keep ${step.turn.slice(7)}${onto}` : `Turn ${step.turn}${onto}`;
  }
}
