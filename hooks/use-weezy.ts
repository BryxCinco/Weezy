"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { prepare, prepareCountry, type Country, type World } from "@/components/map/draw";
import { boxOf, isMapped, joinRoads, keysAround, keysIn, type Area, type AreaIndex, type Bounds, type Ring } from "@/lib/areas";
import { betterFix, inPhilippines, meters, type Fix } from "@/lib/geo";
import { PLACES } from "@/lib/places";
import { find, NO_NEEDS, type Result } from "@/lib/restrooms";
import { decodeRoads, LocalStreets, searchStreets, streetAt, type Reach, type Roads } from "@/lib/roads";
import type { Check, LatLon, Needs, Place, Restroom, RoadFile, SavedTrip, Settings } from "@/lib/types";
import { useStored } from "./use-stored";

export interface Spot extends Place { live: boolean; /** The real position is within this many meters */ accuracy?: number; /** Changes when the map should move to the person */ jump?: number }
export const FIRST_SPOT: Spot = { name: "Recto, Quiapo", lat: 14.60342, lon: 120.98231, live: false };
export const DEFAULTS: Settings = { pace: "normal", directions: "weezy", look: "auto", buzz: true, voice: false, onlineMap: false };
export type Locating = "idle" | "asking" | "denied" | "failed" | "outside";

const base = () => (process.env.NEXT_PUBLIC_PREVIEW ? "./data/" : "/data/");
const json = async <T,>(name: string): Promise<T> => {
  const res = await fetch(`${base()}${name}.json`);
  if (!res.ok) throw new Error(name);
  return (await res.json()) as T;
};
interface Square { roads: RoadFile; water: Ring[][] }
/** The preview link can hold few files, so there the squares come in bundles. */
const bundles = new Map<number, Promise<Record<string, Square>>>();
let where: Promise<Record<string, number>> | null = null;
const square = async (k: string): Promise<Square> => {
  if (!process.env.NEXT_PUBLIC_PREVIEW) return json<Square>(`cells/${k}`);
  const n = (await (where ??= json<Record<string, number>>("bundles")))[k];
  if (!bundles.has(n)) bundles.set(n, json<Record<string, Square>>(`bundles/${n}`));
  const all = await bundles.get(n)!.finally(() => bundles.delete(n));
  return all[k];
};
const NO_COUNTRY: Country = { land: [], places: [] };
/** Streets this far around a spot are enough for every walk Weezy suggests. */
const AROUND_M = 4500;
/** Older squares are dropped from memory above this. They stay in the offline copy. */
const KEEP = 48;

/** Everything the screens share: the data, where the person is, and what they saved. */
export function useWeezy() {
  const [index, setIndex] = useState<AreaIndex | null>(null);
  const [country, setCountry] = useState<Country>(NO_COUNTRY);
  const [world, setWorld] = useState<World | null>(null);
  const [loading, setLoading] = useState(0);
  const [listed, setListed] = useState<Restroom[]>([]);
  const [broken, setBroken] = useState(false);
  const [spot, putSpot] = useState<Spot>(FIRST_SPOT);
  const jumps = useRef(0);
  const [locating, setLocating] = useState<Locating>("idle");
  const [settings, setSettings, ready] = useStored<Settings>("settings", DEFAULTS);
  const [needs, setNeeds] = useStored<Needs>("needs", NO_NEEDS);
  const [saved, setSaved] = useStored<string[]>("saved", []);
  const [checks, setChecks] = useStored<Record<string, Check>>("checks", {});
  const [mine, setMine] = useStored<Restroom[]>("mine", []);
  const [trips, setTrips] = useStored<SavedTrip[]>("trips", []);

  const load = useCallback(() => {
    setBroken(false);
    Promise.all([json<AreaIndex>("index"), json<Restroom[]>("restrooms"), json<Ring[][]>("land"), json<Place[]>("places")])
      .then(([i, list, land, towns]) => {
        // The built-in places have nicknames, so they win over the same name from the map
        const own = new Set(PLACES.map((p) => p.name));
        setCountry(prepareCountry(land, [...PLACES, ...towns.filter((p) => !own.has(p.name))].sort((a, b) => (a.o ?? 2) - (b.o ?? 2))));
        setListed(list);
        setIndex(i);
      })
      .catch(() => setBroken(true));
  }, []);
  useEffect(load, [load]);

  const areas = useRef(new Map<string, Area>());
  const waiting = useRef(new Map<string, Promise<void>>());
  /** Loads squares that are not here yet. True when all of them are ready. */
  const loadKeys = useCallback(async (keys: string[]): Promise<boolean> => {
    if (!index) return false;
    const missing = keys.filter((k) => !areas.current.has(k));
    if (!missing.length) return true;
    setLoading((n) => n + 1);
    try {
      await Promise.all(missing.map((k) => {
        const running = waiting.current.get(k);
        if (running) return running;
        const job = square(k).then((f) => { areas.current.set(k, { roads: decodeRoads(f.roads), water: f.water }); }).finally(() => waiting.current.delete(k));
        waiting.current.set(k, job);
        return job;
      }));
      for (const k of [...areas.current.keys()]) if (areas.current.size > KEEP && !keys.includes(k)) areas.current.delete(k);
      const now = [...areas.current];
      setWorld(prepare(joinRoads(now.map(([, a]) => a.roads)), now.map(([k, a]) => ({ bounds: boxOf(k, index.step), water: a.water }))));
      setBroken(false);
      return true;
    } catch {
      setBroken(true);
      return false;
    } finally {
      setLoading((n) => n - 1);
    }
  }, [index]);
  const ensure = useCallback((points: LatLon[]) => (index ? loadKeys(keysAround(index, points, AROUND_M)) : Promise.resolve(false)), [index, loadKeys]);
  const seeView = useCallback((b: Bounds) => { if (index) { const keys = keysIn(index, b); if (keys.length <= 24) void loadKeys(keys); } }, [index, loadKeys]);
  /** Are the streets around this spot in memory? Null when Weezy has no street map there. */
  const hasStreets = useCallback((p: LatLon): boolean | null => (!index ? false : !isMapped(index, p) ? null : keysAround(index, [p], AROUND_M).every((k) => areas.current.has(k))), [index]);
  useEffect(() => { void ensure([spot]); }, [ensure, spot]);

  const all = useMemo(() => (mine.length ? [...listed, ...mine] : listed), [listed, mine]);
  const byId = useMemo(() => new Map(all.map((c) => [c.id, c])), [all]);
  const roads = world?.roads ?? null;

  // Walking distances from the current spot, recalculated only after moving 12 m
  const origin = useRef<LatLon>(spot);
  if (meters(origin.current, spot) > 12) origin.current = spot;
  const from = origin.current;
  const net = useRef<{ roads: Roads; streets: LocalStreets } | null>(null);
  const reachFrom = useCallback((p: LatLon): Reach => {
    if (!roads) return { to: () => null };
    if (net.current?.roads !== roads || !net.current.streets.covers(p)) net.current = { roads, streets: new LocalStreets(roads, p, 3500) };
    return net.current.streets.from(p);
  }, [roads]);
  const reach = useMemo(() => reachFrom(from), [reachFrom, from]);

  /** Restrooms around any spot, with real walking distances. */
  const search = useCallback((p: LatLon, hold: number, want: Needs): { within: Result[]; beyond: Result[] } => {
    const r = p === from ? reach : reachFrom(p);
    return find(all, p, (cr) => r.to(cr)?.meters ?? null, { hold, needs: want, pace: settings.pace, checks });
  }, [all, from, reach, reachFrom, settings.pace, checks]);

  /** Follows the person until they choose another starting point. Each new number starts over. */
  const [watching, setWatching] = useState(0);
  const locate = useCallback(() => { setLocating("asking"); setWatching((n) => Math.abs(n) + 1); }, []);
  /** A place chosen by hand always wins over the location. */
  const setSpot = useCallback((s: Spot) => { setWatching((n) => -Math.abs(n)); setLocating("idle"); putSpot(s); }, []);
  useEffect(() => {
    if (watching <= 0) return;
    if (!("geolocation" in navigator)) { setLocating("failed"); return; }
    let id = 0;
    let last: Fix | null = null;
    let anchor: LatLon | null = null;
    let precise = true;
    const listen = () => {
      id = navigator.geolocation.watchPosition(
        ({ coords, timestamp }) => {
          const next: Fix = { lat: coords.latitude, lon: coords.longitude, accuracy: coords.accuracy, at: timestamp };
          if (!inPhilippines(next)) { if (!last) setLocating("outside"); return; }
          if (last && !betterFix(last, next)) return;
          last = next;
          // The map only jumps for the first position and for big corrections, not for every step
          if (!anchor || meters(anchor, next) > 150) { anchor = next; jumps.current++; }
          setLocating("idle");
          putSpot({ lat: next.lat, lon: next.lon, accuracy: next.accuracy, name: "My location", live: true, jump: jumps.current });
        },
        (e) => {
          if (e.code === e.PERMISSION_DENIED) { navigator.geolocation.clearWatch(id); setLocating("denied"); return; }
          if (last) return;
          // Some laptops only answer when they are not asked for GPS
          if (precise) { precise = false; navigator.geolocation.clearWatch(id); listen(); } else setLocating("failed");
        },
        { enableHighAccuracy: precise, timeout: 15_000, maximumAge: precise ? 0 : 60_000 },
      );
    };
    listen();
    return () => navigator.geolocation.clearWatch(id);
  }, [watching]);

  const streets = useCallback((q: string, limit?: number) => (roads ? searchStreets(roads, q, limit) : []), [roads]);
  const nameOf = useCallback((p: LatLon) => (roads && streetAt(roads, p, 200)) || "Chosen spot", [roads]);
  const note = useCallback((id: string, change: Partial<Check>) => setChecks((old) => ({ ...old, [id]: { ...old[id], ...change, at: Date.now() } })), [setChecks]);
  const toggleSaved = useCallback((id: string) => setSaved((old) => (old.includes(id) ? old.filter((x) => x !== id) : [id, ...old])), [setSaved]);

  return {
    ready, index, country, world, roads, loading: loading > 0, ensure, loadKeys, seeView, hasStreets, broken, load, all, byId, spot, from, setSpot, locating, setLocating, locate, reach, reachFrom, search, streets, nameOf,
    settings, setSettings, needs, setNeeds, saved, setSaved, toggleSaved, checks, setChecks, note, mine, setMine, trips, setTrips,
  };
}
export type Store = ReturnType<typeof useWeezy>;
