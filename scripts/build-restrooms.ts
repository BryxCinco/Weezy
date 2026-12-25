/**
 * Builds public/data/restrooms.json from data/osm-toilets.txt and data/seeds.json.
 * Run `npm run data` after changing either file.
 */
import { readFile, writeFile } from "node:fs/promises";
import { meters } from "../lib/geo.ts";
import { PLACES } from "../lib/places.ts";
import { decodeRoads, streetAt } from "../lib/roads.ts";
import type { Amenity, Restroom, RoadFile } from "../lib/types.ts";

const root = new URL("../", import.meta.url);
const text = (p: string) => readFile(new URL(p, root), "utf8");
const roads = decodeRoads(JSON.parse(await text("public/data/roads.json")) as RoadFile);
const seeds = (JSON.parse(await text("data/seeds.json")) as Restroom[]).map((s) => ({ ...s, name: s.name.replace(/ CR\b/, "") }));

/** No street next to it: name it after the landmark or street close by. */
function nearby(p: { lat: number; lon: number }): string {
  const place = PLACES.map((x) => ({ x, m: meters(x, p) })).sort((a, b) => a.m - b.m)[0];
  if (place.m < 220) return `Restroom near ${place.x.name}`;
  const street = streetAt(roads, p, 400);
  return street ? `Restroom near ${street}` : "Public restroom";
}

const LETTER: Record<string, Amenity> = { w: "wheelchair", b: "bidet", t: "tissue", s: "soap", c: "baby" };
const FUEL = /^(Petron|Shell|Caltex|Seaoil|Unioil|CleanFuel|Phoenix|Jetti|Uno|Metro|Nitro|PTT|Jadeblue|Greenergy|Global Oil|Power Fill|Flying V|Fuel Express|Petro Gazz|Bonjour)$/;
const out: Restroom[] = [...seeds];
const used = new Map<string, number>(seeds.map((s) => [s.name, 1]));
for (const line of (await text("data/osm-toilets.txt")).split("\n")) {
  const m = /^(\d{4}),(\d{5})(?: ([a-z]+))?(?: =(.+))?$/.exec(line.trim());
  if (!m) { if (line && !line.startsWith("#")) throw new Error(`Cannot read: ${line}`); continue; }
  const p = { lat: Number(`14.${m[1]}`), lon: Number(`12${m[2][0]}.${m[2].slice(1)}`) };
  const flags = m[3] ?? "";
  // The hand-picked entry wins within 30 m; doors 14 m apart are the same restroom
  if (seeds.some((s) => meters(s, p) < 30) || out.some((o) => meters(o, p) < 14)) continue;
  const street = streetAt(roads, p) ?? "";
  let name = m[4] ? (FUEL.test(m[4]) && street ? `${m[4]}, ${street}` : m[4]) : street ? `Restroom on ${street}` : nearby(p);
  const n = (used.get(name) ?? 0) + 1;
  used.set(name, n);
  if (n > 1) name += ` (${n})`;
  out.push({
    id: `o${m[1]}${m[2]}`, name, area: street, ...p,
    fee: flags.includes("f") ? "free" : flags.includes("p") ? "paid" : "unknown",
    amenities: [...flags].flatMap((c) => LETTER[c] ?? []),
    ...(flags.includes("k") && { customers: true }),
    ...(flags.includes("h") && { open24: true }),
    ...(flags.includes("u") ? { urinal: true, only: "men" as const } : flags.includes("m") ? { only: "men" as const } : flags.includes("g") ? { only: "women" as const } : {}),
    source: "osm",
  });
}
await writeFile(new URL("public/data/restrooms.json", root), `[\n${out.map((r) => JSON.stringify(r)).join(",\n")}\n]\n`);
console.log(`${out.length} restrooms`);
