import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { isMapped, joinRoads, keysAround, type AreaIndex } from "../lib/areas.ts";
import { answer, holdOf, locate, merge, needsOf, read } from "../lib/ask.ts";
import { bearing, inPhilippines, meters, minutesFor, toLatLon, toXY } from "../lib/geo.ts";
import { PLACES } from "../lib/places.ts";
import { fact, find, isHidden, NO_NEEDS } from "../lib/restrooms.ts";
import { decodeRoads, LocalStreets, sayStep, searchStreets, steps } from "../lib/roads.ts";
import { pack, unpack } from "../lib/share.ts";
import { advice, planTrip } from "../lib/trip.ts";
import type { Place, Restroom, RoadFile } from "../lib/types.ts";

const load = (n: string) => JSON.parse(readFileSync(new URL(`../public/data/${n}.json`, import.meta.url), "utf8"));
const index = load("index") as AreaIndex;
const roads = joinRoads(Object.keys(index.cells).filter((k) => /^60[45]-7[123]$/.test(k)).map((k) => decodeRoads((load(`cells/${k}`) as { roads: RoadFile }).roads)));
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
  const goal = crs.find((c) => c.name.startsWith("Carriedo"))!;
  const r = reach.to(goal)!;
  assert.ok(r.meters >= meters(recto, goal));
  assert.ok(r.meters < meters(recto, goal) * 2);
  assert.equal(r.streets.length, r.path.length - 1);
  const s = steps(r);
  assert.equal(s[0].turn, "start");
  assert.equal(s.at(-1)!.turn, "arrive");
  assert.match(s.map((x) => sayStep(x, r.path)).join("; "), /Rizal Avenue/);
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
  const lucky = crs.find((c) => c.name.startsWith("Lucky"))!, end = crs.find((c) => c.name === "San Sebastian Church")!;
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
  const p = { lat: 14.599, lon: 120.9842 };
  const church = crs.find((c) => c.name === "Quiapo Church")!;
  const r = new LocalStreets(roads, p).from(p).to(church)!;
  assert.ok(r.meters < 260, `${r.meters}`);
  assert.ok(steps(r).some((s) => s.turn === "cross"));
});
test("areas: finds the squares around a spot", () => {
  assert.equal(isMapped(index, recto), true);
  assert.ok(keysAround(index, [recto], 4500).includes("604-73"));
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
  assert.equal(locate("mati", list, [], () => [])!.name, "City of Mati");
  assert.equal(locate("san juan la union", list, [], () => [])!.name, "San Juan, La Union");
});
