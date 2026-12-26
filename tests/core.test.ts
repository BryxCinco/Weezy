import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { isMapped, joinRoads, keysAround, type AreaIndex } from "../lib/areas.ts";
import { answer, holdOf, locate, merge, needsOf, read } from "../lib/ask.ts";
import { bearing, betterFix, inPhilippines, meters, minutesFor, toLatLon, toXY } from "../lib/geo.ts";
import { PLACES } from "../lib/places.ts";
import { fact, find, isHidden, match, NO_NEEDS } from "../lib/restrooms.ts";
import { decodeRoads, LocalStreets, sayStep, searchStreets, steps, type Roads } from "../lib/roads.ts";
import { pack, unpack } from "../lib/share.ts";
import { advice, planTrip } from "../lib/trip.ts";
import type { Place, Restroom, RoadFile } from "../lib/types.ts";

const load = (n: string) => JSON.parse(readFileSync(new URL(`../public/data/${n}.json`, import.meta.url), "utf8"));
const index = load("index") as AreaIndex;
const roads = joinRoads(keysAround(index, [{ lat: 14.6034, lon: 120.9823 }], 9000).map((k) => decodeRoads((load(`cells/${k}`) as { roads: RoadFile }).roads)));
const places = [...PLACES, ...(load("places") as Place[])];
const crs = load("restrooms") as Restroom[];
const recto = { lat: 14.6034, lon: 120.9823 };
const net = new LocalStreets(roads, recto);
const reach = net.from(recto);
const run = (text: string, before = null as ReturnType<typeof read> | null, skip: string[] = []) => {
  const q = merge(before, read(text));
  const o = { hold: holdOf(q), needs: needsOf(q), pace: "normal" as const, checks: {} };
  const walk = (c: Restroom) => reach.to(c)?.meters ?? null;
  return { q, a: answer(q, find(crs, recto, walk, o), find(crs, recto, walk, { ...o, needs: NO_NEEDS, hold: 60 }).within, {}, skip) };
};

test("data: every restroom is in the Philippines with a unique id and name", () => {
  assert.ok(crs.length > 500);
  assert.equal(new Set(crs.map((c) => c.id)).size, crs.length);
  assert.equal(new Set(crs.map((c) => c.name)).size, crs.length);
  for (const c of crs) assert.ok(inPhilippines(c), c.name);
});
test("route: follows streets and is never shorter than a straight line", () => {
  const goal = { lat: 14.5989, lon: 120.9813 }; // Carriedo station
  const r = reach.to(goal)!;
  assert.ok(r.meters >= meters(recto, goal));
  assert.ok(r.meters < meters(recto, goal) * 2);
  assert.equal(r.streets.length, r.path.length - 1);
  const s = steps(r);
  assert.equal(s[0].turn, "start");
  assert.equal(s.at(-1)!.turn, "arrive");
  assert.match(s.map((x) => sayStep(x, r.path)).join("; "), /(on|onto) [A-Z]/);
});
test("ask: Taglish with several needs", () => {
  const q = read("Saan malapit na libreng CR na may bidet, 5 minutes lang kaya ko");
  assert.deepEqual(q.needs, { free: true, bidet: true });
  assert.equal(q.hold, 5);
  assert.equal(q.near, null);
});
test("ask: numbers in Tagalog, urgency, places", () => {
  assert.equal(read("limang minuto na lang").hold, 5);
  assert.equal(read("natatae na ako!!").urgent, true);
  assert.equal(read("cr malapit sa Quiapo na libre").near, "quiapo");
  assert.equal(read("toilet near SM Megamall with soap").near, "sm megamall");
  assert.equal(read("restroom near me").here, true);
  assert.equal(read("restroom near me").near, null);
  assert.equal(read("may cr ba sa BGC?").near, "bgc");
  assert.equal(read("nasa Cubao ako, saan may cr").near, "cubao");
});
test("ask: not needed any more", () => {
  assert.equal(read("kahit may bayad ok lang").needs.free, false);
  assert.equal(read("kahit walang bidet").needs.bidet, false);
  assert.equal(read("walang bayad").needs.free, true);
});
test("ask: trips, greetings and nonsense", () => {
  const t = read("from Divisoria to Quiapo");
  assert.deepEqual([t.kind, t.from, t.to], ["trip", "divisoria", "quiapo"]);
  assert.deepEqual([read("galing Lawton papuntang Intramuros").from, read("galing Lawton papuntang Intramuros").to], ["lawton", "intramuros"]);
  assert.equal(read("hello").kind, "hello");
  assert.equal(read("sino presidente").kind, "unclear");
});
test("ask: finds places by nickname and by street", () => {
  const streets = (q: string) => searchStreets(roads, q);
  assert.equal(locate("moa", places, crs, streets)!.name, "SM Mall of Asia");
  assert.equal(locate("cubao ako", places, crs, streets)!.name, "Cubao");
  assert.match(locate("kalaw", places, crs, streets)!.name, /Kalaw/);
  assert.equal(locate("zzzzqq", places, crs, streets), null);
});
test("ask: answers only from the list and says what is unconfirmed", () => {
  const { a } = run("libreng cr");
  assert.equal(fact(a.pick!.cr, "free"), true);
  const b = run("cr na may bidet 3 minutes");
  assert.ok(crs.includes(b.a.pick!.cr));
  if (b.a.pick!.fit === "maybe") assert.match(b.a.text, /confirmed bidet|Nothing fits/);
});
test("ask: urgent means the closest", () => {
  const { a } = run("natatae na ako");
  const all = crs.map((c) => reach.to(c)?.meters ?? Infinity).filter((_, i) => !crs[i].urinal);
  assert.equal(a.pick!.minutes, minutesFor(Math.min(...all)));
});
test("ask: a follow-up keeps the first question", () => {
  const first = run("libreng cr sa akin 15 minutes");
  const more = run("another one", first.q, [first.a.pick!.cr.id]);
  assert.equal(more.q.needs.free, true);
  assert.equal(more.q.hold, 15);
  assert.notEqual(more.a.pick?.cr.id, first.a.pick!.cr.id);
});
test("needs: unknown places can be left out", () => {
  const o = { hold: 60, pace: "normal" as const, checks: {}, needs: { ...NO_NEEDS, bidet: true, unknown: false } };
  for (const r of find(crs, recto, (c) => reach.to(c)?.meters ?? null, o).within) assert.ok(r.cr.amenities.includes("bidet"));
});
test("closed places come back after 12 hours", () => {
  assert.equal(isHidden({ at: 0, here: false }, 11 * 3600e3), true);
  assert.equal(isHidden({ at: 0, here: false }, 13 * 3600e3), false);
});
test("trip: finds stops and the longest stretch without one", () => {
  const lucky = { lat: 14.6032, lon: 120.9739 }, end = { lat: 14.5998, lon: 120.9892 };
  const t = planTrip(roads, crs, lucky, end)!;
  assert.ok(t.stops.length >= 2);
  assert.ok(t.gap.to > t.gap.from);
  for (const s of t.stops) assert.ok(s.at <= t.gap.from + 1 || s.at >= t.gap.to - 1);
  assert.ok(advice(t, "normal").title.length > 3);
});
test("share: survives the round trip and refuses junk", () => {
  const some = crs.slice(0, 3);
  const back = unpack(pack(some, { [some[0].id]: { at: 1, note: "2nd floor, ñ ok" } }, true))!;
  assert.deepEqual(back.restrooms.map((r) => r.name), some.map((r) => r.name));
  assert.equal(back.notes[some[0].id], "2nd floor, ñ ok");
  assert.equal(unpack("not-a-list"), null);
  assert.equal(unpack(btoa('[["x","<b>",91,0]]')), null);
});
test("route: can cross a divided avenue, and says so", () => {
  // Two one-way lines of the same avenue, 20 m apart and never joined
  const line = (lat: number) => [0, 1, 2, 3, 4].map((i) => [12_100_000 + i * 60, Math.round(lat * 1e5)]);
  const points = [...line(14.6), ...line(14.60018)];
  const avenue: Roads = { count: 2, start: Int32Array.of(0, 5, 10), lon: Int32Array.from(points, (p) => p[0]), lat: Int32Array.from(points, (p) => p[1]), cls: Uint8Array.of(1, 1), name: [1, 1], names: ["", "Test Avenue"] };
  const a = { lat: 14.59995, lon: 121.0006 }, b = { lat: 14.60023, lon: 121.0018 };
  const r = new LocalStreets(avenue, a).from(a).to(b)!;
  assert.ok(r && r.meters < 400);
  assert.ok(steps(r).some((s) => s.turn === "cross" && s.street === "Test Avenue"));
});
test("route: Quiapo Church can be reached from the other side of the boulevard", () => {
  const p = { lat: 14.599, lon: 120.9842 };
  assert.ok(new LocalStreets(roads, p).from(p).to({ lat: 14.5986, lon: 120.9838 })!.meters < 450);
});
test("areas: finds the squares around a spot", () => {
  assert.equal(isMapped(index, recto), true);
  assert.ok(keysAround(index, [recto], 4500).length >= 1);
  assert.equal(isMapped(index, { lat: 15.2, lon: 118.2 }), false); // open sea
  assert.equal(isMapped({ ...index, cells: {} }, recto), false);
});
test("maths: distances hold from Batanes to Tawi-Tawi", () => {
  // One hundredth of a degree east, compared with the length of a degree at that latitude
  for (const [lat, want] of [[20.45, 1043], [14.6, 1077], [5.03, 1109]]) {
    assert.ok(Math.abs(meters({ lat, lon: 121 }, { lat, lon: 121.01 }) - want) < 3, `${lat}`);
    const p = { lat, lon: 125.6 }, back = toLatLon(toXY(p, lat + 0.02), lat + 0.02);
    assert.ok(meters(p, back) < 0.01);
    assert.equal(Math.round(bearing({ lat, lon: 121 }, { lat, lon: 121.1 })), 90);
  }
});
test("ask: cities by their short name", () => {
  const list = [{ name: "Cebu City", lat: 10.3, lon: 123.9, o: 0 }, { name: "City of Mati", lat: 6.95, lon: 126.2, o: 0 }, { name: "San Juan, La Union", lat: 16.67, lon: 120.34, o: 1 }];
  assert.equal(locate("cebu", list, [], () => [])!.name, "Cebu City");
  const malls = [{ name: "Seaside, Isabela", lat: 6.7, lon: 121.97, o: 2 }, { name: "SM Seaside City Cebu", lat: 10.28, lon: 123.88, o: 2 }];
  assert.equal(locate("sm seaside", malls, [], () => [])!.name, "SM Seaside City Cebu");
  assert.equal(locate("sm seaside", malls.slice(0, 1), [], () => []), null);
  assert.equal(locate("mati", list, [], () => [])!.name, "City of Mati");
  assert.equal(locate("san juan la union", list, [], () => [])!.name, "San Juan, La Union");
});

test("a rough position does not replace an exact one", () => {
  const good = { lat: 14.6, lon: 120.98, accuracy: 12, at: 0 };
  assert.equal(betterFix({ ...good, accuracy: 2000 }, { ...good, at: 1000 }), true);
  assert.equal(betterFix(good, { ...good, accuracy: 25, at: 1000 }), true);
  assert.equal(betterFix(good, { ...good, accuracy: 1500, at: 1000 }), false);
  assert.equal(betterFix(good, { ...good, accuracy: 1500, at: 40_000 }), true);
});

test("filters: sorts of places and confirmed things first", () => {
  const at = { area: "", fee: "free" as const, source: "osm" as const, lat: 14.6, lon: 120.98 };
  const shell = { ...at, id: "a", name: "Shell", kind: "gas" as const, amenities: [] };
  const mall = { ...at, id: "b", name: "Mall", kind: "mall" as const, amenities: ["bidet" as const] };
  const street = { ...at, id: "c", name: "Restroom", amenities: [] };
  const all = [shell, street, mall];
  assert.equal(match(shell, { ...NO_NEEDS, kinds: ["gas"] }), "yes");
  assert.equal(match(mall, { ...NO_NEEDS, kinds: ["gas"] }), "no");
  assert.equal(match(street, { ...NO_NEEDS, kinds: ["other"] }), "yes");
  const walk = (c: { id: string }) => (c.id === "b" ? 700 : 100);
  const got = find(all, at, walk, { hold: 15, needs: { ...NO_NEEDS, bidet: true }, pace: "normal", checks: {} });
  assert.deepEqual(got.within.map((r) => r.cr.id), ["b", "a", "c"]);
});

test("ask: a sort of place is not a place name", () => {
  assert.deepEqual([read("cr sa gas station").kinds, read("cr sa gas station").near], [["gas"], null]);
  assert.deepEqual(read("nearest mall restroom").kinds, ["mall"]);
  assert.deepEqual([read("cr malapit sa Cubao station").kinds, read("cr malapit sa Cubao station").near], [[], "cubao station"]);
  assert.equal(read("may aircon na cr").needs.aircon, true);
});
/** A street of 540 m, and a footpath in a park north of it that the map never joins to the street */
const park = (gap: number): Roads => {
  const line = (lat: number, lons: number[]) => lons.map((x) => [12_100_000 + x, 1_460_000 + lat]);
  const points = [...line(0, [0, 100, 200, 300, 400, 500]), ...line(gap, [300, 340, 380])];
  return { count: 2, start: Int32Array.of(0, 6, 9), lon: Int32Array.from(points, (p) => p[0]), lat: Int32Array.from(points, (p) => p[1]), cls: Uint8Array.of(4, 5), name: [1, 0], names: ["", "Test Street"] };
};
const onStreet = { lat: 14.6, lon: 121.0005 }, inPark = { lat: 14.60042, lon: 121.0034 };
test("route: reaches a place on a footpath that is not joined to the streets", () => {
  const r = new LocalStreets(park(40), onStreet).from(onStreet).to(inPark);
  assert.ok(r, "no route");
  assert.ok(r.meters >= meters(onStreet, inPark) && r.meters < meters(onStreet, inPark) * 1.5);
  assert.equal(r.streets.length, r.path.length - 1);
});
test("route: starts from a footpath that is not joined to the streets", () => {
  const r = new LocalStreets(park(40), onStreet).from(inPark).to(onStreet);
  assert.ok(r, "no route");
  assert.ok(r.meters >= meters(onStreet, inPark) && r.meters < meters(onStreet, inPark) * 1.5);
  assert.deepEqual(r.path[0], inPark);
});
test("route: a footpath too far from any street stays out of reach", () => {
  assert.equal(new LocalStreets(park(400), onStreet).from(onStreet).to({ lat: 14.60402, lon: 121.0034 }), null);
});
test("route: Ayala Triangle is closer than Dowell Tower from Ayala Avenue", () => {
  const ayala = { lat: 14.5547, lon: 121.0244 };
  const walk = new LocalStreets(roads, ayala).from(ayala);
  const to = (id: string) => walk.to(crs.find((c) => c.id === id)!)?.meters ?? Infinity;
  assert.ok(to("n3305192579") < 400, `${to("n3305192579")} m`);
  assert.ok(to("seed-22") < to("n14143922867"));
});
