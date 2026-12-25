import type { Bounds, Ring } from "@/lib/areas";
import type { Roads } from "@/lib/roads";
import type { LatLon, Place, Restroom } from "@/lib/types";
import type { Frame } from "./canvas-layer";

export const COLORS = {
  light: { land: "#FBF1EF", water: "#CFE3E6", casing: "#EBCFCC", minor: "#FFFFFF", mid: "#FFFFFF", major: "#FFCFCB", highway: "#FFB9B4", text: "#7A4B55", big: "#3B1019", halo: "#FFF8F7", pin: "#C92F40", ring: "#FFFFFF", glyph: "#FFFFFF" },
  dark: { land: "#2B181C", water: "#1D3338", casing: "#1E0F12", minor: "#46292F", mid: "#54323A", major: "#6E3F47", highway: "#8A4C54", text: "#D9B3B5", big: "#FFECEA", halo: "#2B181C", pin: "#FF8A85", ring: "#241317", glyph: "#3B1019" },
};
export type Palette = (typeof COLORS)["light"];

/** Web-mercator position, 0 to 1. Same maths as the online tiles, so both line up. */
const wx = (lon: number) => lon / 360 + 0.5;
const wy = (lat: number) => {
  const s = Math.sin((lat * Math.PI) / 180);
  return 0.5 - Math.log((1 + s) / (1 - s)) / (4 * Math.PI);
};
type Shape = Float64Array[];
export interface World {
  roads: Roads; x: Float64Array; y: Float64Array; box: Float64Array;
  /** Squares with full detail: their edges and their water */
  squares: { edge: [number, number, number, number]; water: Shape[] }[];
}
/** What is known everywhere: the islands and the names of places */
export interface Country { land: Shape[]; places: Place[] }
const shapes = (list: Ring[][]): Shape[] => list.map((poly) => poly.map((ring) => Float64Array.from(ring.flatMap(([lon, lat]) => [wx(lon), wy(lat)]))));
export const prepareCountry = (land: Ring[][], places: Place[]): Country => ({ land: shapes(land), places });

export function prepare(roads: Roads, squares: { bounds: Bounds; water: Ring[][] }[]): World {
  const n = roads.lon.length;
  const x = new Float64Array(n), y = new Float64Array(n);
  for (let i = 0; i < n; i++) { x[i] = wx(roads.lon[i] / 1e5); y[i] = wy(roads.lat[i] / 1e5); }
  const box = new Float64Array(roads.count * 4);
  for (let r = 0; r < roads.count; r++) {
    let [a, b, c, d] = [1, 1, 0, 0];
    for (let k = roads.start[r]; k < roads.start[r + 1]; k++) { a = Math.min(a, x[k]); b = Math.min(b, y[k]); c = Math.max(c, x[k]); d = Math.max(d, y[k]); }
    box.set([a, b, c, d], r * 4);
  }
  return { roads, x, y, box, squares: squares.map(({ bounds: b, water }) => ({ edge: [wx(b.west), wy(b.north), wx(b.east), wy(b.south)], water: shapes(water) })) };
}

const grow = (zoom: number, at12: number, at16: number, at18: number) => (zoom <= 16 ? at12 * Math.pow(at16 / at12, Math.max(0, zoom - 11) / 5) : at16 * Math.pow(at18 / at16, (zoom - 16) / 2));
/** Width of a street in pixels: expressway, main road, avenue, street, small street. */
const widthOf = (cls: number, zoom: number) => [grow(zoom, 2, 13, 26), grow(zoom, 2, 12, 26), grow(zoom, 1.4, 10, 23), grow(zoom, 0.9, 8, 20), grow(zoom, 0.5, 5.5, 15), grow(zoom, 0.4, 2, 5)][cls];

let FONT = "system-ui, sans-serif";
/** The page font has a generated name, so it is read from the page itself. */
export const setMapFont = (family: string) => { FONT = family; };

interface Box { x: number; y: number; w: number; h: number }
const hits = (a: Box, list: Box[]) => list.some((b) => a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h);

/** Cities show from far away, towns and districts when closer. */
export function drawPlaces(f: Frame, places: Place[], taken: Box[], c: Palette) {
  const { ctx, width, height, zoom, origin } = f;
  const size = 256 * 2 ** zoom;
  const deepest = zoom >= 13.5 ? 3 : zoom >= 11.5 ? 2 : zoom >= 9 ? 1 : 0;
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.lineWidth = 3.5;
  ctx.strokeStyle = c.halo;
  ctx.fillStyle = c.big;
  for (const p of places) {
    const order = p.o ?? 2;
    if (order > deepest) continue;
    const cx = wx(p.lon) * size - origin.x, cy = wy(p.lat) * size - origin.y;
    if (cx < 0 || cy < 0 || cx > width || cy > height) continue;
    const font = order === 0 ? 14 : zoom < 13 ? 12 : 13.5;
    ctx.font = `700 ${font}px ${FONT}`;
    const w = ctx.measureText(p.name).width + 12;
    const b = { x: cx - w / 2, y: cy - 30, w, h: 20 };
    if (hits(b, taken)) continue;
    taken.push(b);
    ctx.strokeText(p.name, cx, cy - 20);
    ctx.fillText(p.name, cx, cy - 20);
  }
}

export function drawStreets(f: Frame, world: World | null, country: Country, c: Palette) {
  const { ctx, width, height, zoom, origin } = f;
  const size = 256 * 2 ** zoom;
  const px = (v: number) => v * size - origin.x, py = (v: number) => v * size - origin.y;
  const paint = (poly: Shape) => {
    ctx.beginPath();
    for (const ring of poly) {
      for (let i = 0; i < ring.length; i += 2) (i ? ctx.lineTo : ctx.moveTo).call(ctx, px(ring[i]), py(ring[i + 1]));
      ctx.closePath();
    }
    ctx.fill("evenodd");
  };
  ctx.fillStyle = country.land.length ? c.water : c.land;
  ctx.fillRect(0, 0, width, height);
  ctx.fillStyle = c.land;
  country.land.forEach(paint);
  // From far away the island outlines are enough. Closer, all the land goes first and then all the
  // water with a thin edge, or the borders between squares would show as lines.
  const near = zoom < 9 ? [] : (world?.squares ?? []).map((s) => ({ s, a: px(s.edge[0]), b: py(s.edge[1]), d: px(s.edge[2]), e: py(s.edge[3]) })).filter((q) => q.a <= width && q.d >= 0 && q.b <= height && q.e >= 0);
  ctx.fillStyle = c.land;
  for (const q of near) ctx.fillRect(q.a - 0.5, q.b - 0.5, q.d - q.a + 1, q.e - q.b + 1);
  ctx.fillStyle = ctx.strokeStyle = c.water;
  ctx.lineWidth = 1.5;
  for (const q of near) q.s.water.forEach((poly) => { paint(poly); ctx.stroke(); });
  const taken: Box[] = [];
  const names = () => drawPlaces(f, country.places, taken, c);
  if (!world || zoom < 9) { names(); return; }
  const { roads, x, y, box } = world;
  const [x0, y0, x1, y1] = [origin.x / size, origin.y / size, (origin.x + width) / size, (origin.y + height) / size];
  const deepest = zoom >= 15.5 ? 5 : zoom >= 14 ? 4 : zoom >= 12.5 ? 3 : zoom >= 11 ? 2 : 1;
  const seen: number[][] = [[], [], [], [], [], []];
  for (let r = 0; r < roads.count; r++) {
    const b = r * 4;
    if (roads.cls[r] <= deepest && box[b] < x1 && box[b + 2] > x0 && box[b + 1] < y1 && box[b + 3] > y0) seen[roads.cls[r]].push(r);
  }
  ctx.lineCap = "round";
  ctx.lineJoin = "round";
  const trace = (list: number[]) => {
    ctx.beginPath();
    for (const r of list) for (let k = roads.start[r]; k < roads.start[r + 1]; k++) (k === roads.start[r] ? ctx.moveTo : ctx.lineTo).call(ctx, px(x[k]), py(y[k]));
    ctx.stroke();
  };
  const fill = [c.highway, c.major, c.mid, c.minor, c.minor, c.casing];
  ctx.strokeStyle = c.casing;
  ctx.lineWidth = widthOf(5, zoom);
  ctx.setLineDash([2, 5]);
  trace(seen[5]);
  ctx.setLineDash([]);
  if (zoom >= 14) for (let k = 4; k >= 0; k--) { ctx.strokeStyle = c.casing; ctx.lineWidth = widthOf(k, zoom) + 1.6; trace(seen[k]); }
  for (let k = 4; k >= 0; k--) { ctx.strokeStyle = zoom < 14 && k > 1 ? c.casing : fill[k]; ctx.lineWidth = widthOf(k, zoom); trace(seen[k]); }

  // Names: big streets first, never on top of each other, repeated only far apart
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.lineWidth = 3.5;
  ctx.strokeStyle = c.halo;
  if (zoom < 16) names();
  ctx.strokeStyle = c.halo;
  ctx.lineWidth = 3.5;
  const last = new Map<number, [number, number][]>();
  ctx.fillStyle = c.text;
  for (let k = 0; k <= 4; k++) {
    if (zoom < [14, 13.5, 14, 15.5, 16][k]) continue;
    const font = k < 2 ? 12.5 : 11.5;
    ctx.font = `600 ${font}px ${FONT}`;
    const list = seen[k].filter((r) => roads.names[roads.name[r]].length > 2).map((r) => {
      const a = roads.start[r], b = roads.start[r + 1] - 1;
      return { r, a, b, len: Math.hypot(x[b] - x[a], y[b] - y[a]) * size };
    }).filter((o) => o.len > 22).sort((p, q) => q.len - p.len);
    for (const o of list) {
      const id = roads.name[o.r];
      const [ax, ay, bx, by] = [px(x[o.a]), py(y[o.a]), px(x[o.b]), py(y[o.b])];
      const [mx, my] = [(ax + bx) / 2, (ay + by) / 2];
      if (mx < 0 || my < 0 || mx > width || my > height) continue;
      // Only on straight pieces, where the middle of the line is really on the street
      const mid = (o.a + o.b) >> 1;
      if (o.b - o.a > 1 && Math.abs((bx - ax) * (py(y[mid]) - ay) - (by - ay) * (px(x[mid]) - ax)) / o.len > 4) continue;
      const before = last.get(id) ?? [];
      if (before.some(([u, v]) => Math.hypot(u - mx, v - my) < 320)) continue;
      const text = roads.names[id];
      const w = ctx.measureText(text).width;
      if (w > Math.max(o.len * (k < 3 ? 4 : 2.2), 60)) continue;
      let angle = Math.atan2(by - ay, bx - ax);
      if (angle > Math.PI / 2) angle -= Math.PI;
      if (angle < -Math.PI / 2) angle += Math.PI;
      const bw = Math.abs(Math.cos(angle)) * w + Math.abs(Math.sin(angle)) * font + 8, bh = Math.abs(Math.sin(angle)) * w + Math.abs(Math.cos(angle)) * font + 8;
      const b = { x: mx - bw / 2, y: my - bh / 2, w: bw, h: bh };
      if (hits(b, taken)) continue;
      taken.push(b);
      last.set(id, [...before, [mx, my]]);
      ctx.save();
      ctx.translate(mx, my);
      ctx.rotate(angle);
      ctx.strokeText(text, 0, 0);
      ctx.fillText(text, 0, 0);
      ctx.restore();
    }
  }
}

const GLYPH = "M6.5 3.5h5v8h-5zM5 12.5h14c0 3.6-2.2 5.7-5.5 6.1v2.9h-5v-3.7C6.2 16.8 5 15 5 12.5z";
export interface Drawn { id: string; x: number; y: number; r: number }

/** Restroom pins. Where there is no room for a full pin, a small dot is drawn. */
export function drawPins(f: Frame, pins: Restroom[], strong: Set<string>, unsure: Set<string>, c: Palette): Drawn[] {
  const { ctx, width, height, zoom, origin } = f;
  const size = 256 * 2 ** zoom;
  const glyph = new Path2D(GLYPH);
  const full = zoom >= 13.5 ? 13 : 0;
  // Far away only a few dots per area, or the map would be all red
  const apart = zoom < 9 ? 6 : 0;
  const placed: Drawn[] = [], dots: Drawn[] = [];
  const order = [...pins].sort((a, b) => Number(strong.has(b.id)) - Number(strong.has(a.id)));
  for (const p of order) {
    const x = wx(p.lon) * size - origin.x, y = wy(p.lat) * size - origin.y;
    if (x < -20 || y < -20 || x > width + 20 || y > height + 20) continue;
    if (full && (!unsure.has(p.id) || strong.has(p.id)) && !placed.some((q) => Math.hypot(q.x - x, q.y - y) < 23)) placed.push({ id: p.id, x, y, r: full });
    else if (!apart || !dots.some((q) => Math.abs(q.x - x) + Math.abs(q.y - y) < apart)) dots.push({ id: p.id, x, y, r: zoom < 12 ? 3 : 4.5 });
  }
  for (const d of [...dots, ...placed.reverse()]) {
    ctx.beginPath();
    ctx.arc(d.x, d.y, d.r, 0, 7);
    ctx.fillStyle = c.pin;
    ctx.fill();
    ctx.lineWidth = d.r > 6 ? 2.5 : 1.5;
    ctx.strokeStyle = c.ring;
    ctx.stroke();
    if (d.r > 6) {
      ctx.save();
      ctx.translate(d.x - 8.4, d.y - 8.7);
      ctx.scale(0.7, 0.7);
      ctx.fillStyle = c.glyph;
      ctx.fill(glyph);
      ctx.restore();
    }
  }
  return [...placed, ...dots].map((d) => ({ ...d, x: d.x + origin.x, y: d.y + origin.y }));
}
export const worldOf = (p: LatLon, zoom: number) => ({ x: wx(p.lon) * 256 * 2 ** zoom, y: wy(p.lat) * 256 * 2 ** zoom });
