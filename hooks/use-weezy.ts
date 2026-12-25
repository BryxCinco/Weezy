"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { prepare, type World } from "@/components/map/draw";
import { inCity, meters } from "@/lib/geo";
import { find, NO_NEEDS, type Result } from "@/lib/restrooms";
import { decodeRoads, LocalStreets, searchStreets, streetAt, type Reach } from "@/lib/roads";
import type { Check, LatLon, Needs, Place, Restroom, RoadFile, SavedTrip, Settings, WaterFile } from "@/lib/types";
import { useStored } from "./use-stored";

export interface Spot extends Place { live: boolean }
export const FIRST_SPOT: Spot = { name: "Recto, Quiapo", lat: 14.60342, lon: 120.98231, live: false };
export const DEFAULTS: Settings = { pace: "normal", directions: "weezy", look: "auto", buzz: true, voice: false, onlineMap: false };
export type Locating = "idle" | "asking" | "denied" | "failed" | "outside";

const base = () => (process.env.NEXT_PUBLIC_PREVIEW ? "./data/" : "/data/");
const json = async <T,>(name: string): Promise<T> => {
  const res = await fetch(`${base()}${name}.json`);
  if (!res.ok) throw new Error(name);
  return (await res.json()) as T;
};

/** Everything the screens share: the data, where the person is, and what they saved. */
export function useWeezy() {
  const [world, setWorld] = useState<World | null>(null);
  const [listed, setListed] = useState<Restroom[]>([]);
  const [broken, setBroken] = useState(false);
  const [spot, setSpot] = useState<Spot>(FIRST_SPOT);
  const [locating, setLocating] = useState<Locating>("idle");
  const [settings, setSettings, ready] = useStored<Settings>("settings", DEFAULTS);
  const [needs, setNeeds] = useStored<Needs>("needs", NO_NEEDS);
  const [saved, setSaved] = useStored<string[]>("saved", []);
  const [checks, setChecks] = useStored<Record<string, Check>>("checks", {});
  const [mine, setMine] = useStored<Restroom[]>("mine", []);
  const [trips, setTrips] = useStored<SavedTrip[]>("trips", []);

  const load = useCallback(() => {
    setBroken(false);
    Promise.all([json<RoadFile>("roads"), json<WaterFile>("water"), json<Restroom[]>("restrooms")])
      .then(([r, w, list]) => { setListed(list); setWorld(prepare(decodeRoads(r), w)); })
      .catch(() => setBroken(true));
  }, []);
  useEffect(load, [load]);

  const all = useMemo(() => (mine.length ? [...listed, ...mine] : listed), [listed, mine]);
  const byId = useMemo(() => new Map(all.map((c) => [c.id, c])), [all]);
  const roads = world?.roads ?? null;

  // Walking distances from the current spot, recalculated only after moving 12 m
  const origin = useRef<LatLon>(spot);
  if (meters(origin.current, spot) > 12) origin.current = spot;
  const from = origin.current;
  const net = useRef<LocalStreets | null>(null);
  const reachFrom = useCallback((p: LatLon): Reach => {
    if (!roads) return { to: () => null };
    if (!net.current?.covers(p)) net.current = new LocalStreets(roads, p, 3500);
    return net.current.from(p);
  }, [roads]);
  const reach = useMemo(() => reachFrom(from), [reachFrom, from]);

  /** Restrooms around any spot, with real walking distances. */
  const search = useCallback((p: LatLon, hold: number, want: Needs): { within: Result[]; beyond: Result[] } => {
    const r = p === from ? reach : reachFrom(p);
    return find(all, p, (cr) => r.to(cr)?.meters ?? null, { hold, needs: want, pace: settings.pace, checks });
  }, [all, from, reach, reachFrom, settings.pace, checks]);

  const locate = useCallback((quiet = false) => {
    if (!("geolocation" in navigator)) { setLocating("failed"); return; }
    if (!quiet) setLocating("asking");
    navigator.geolocation.getCurrentPosition(
      ({ coords }) => {
        const p = { lat: coords.latitude, lon: coords.longitude };
        if (!inCity(p)) { setLocating("outside"); return; }
        setLocating("idle");
        setSpot({ ...p, name: "My location", live: true });
      },
      (e) => { if (!quiet) setLocating(e.code === e.PERMISSION_DENIED ? "denied" : "failed"); },
      { enableHighAccuracy: true, timeout: 15_000, maximumAge: 20_000 },
    );
  }, []);
  // Someone who already allowed it does not have to press the button again
  useEffect(() => {
    navigator.permissions?.query({ name: "geolocation" }).then((p) => { if (p.state === "granted") locate(true); }).catch(() => undefined);
  }, [locate]);

  const streets = useCallback((q: string, limit?: number) => (roads ? searchStreets(roads, q, limit) : []), [roads]);
  const nameOf = useCallback((p: LatLon) => (roads && streetAt(roads, p, 200)) || "Chosen spot", [roads]);
  const note = useCallback((id: string, change: Partial<Check>) => setChecks((old) => ({ ...old, [id]: { ...old[id], ...change, at: Date.now() } })), [setChecks]);
  const toggleSaved = useCallback((id: string) => setSaved((old) => (old.includes(id) ? old.filter((x) => x !== id) : [id, ...old])), [setSaved]);

  return {
    ready, world, roads, broken, load, all, byId, spot, from, setSpot, locating, setLocating, locate, reach, reachFrom, search, streets, nameOf,
    settings, setSettings, needs, setNeeds, saved, setSaved, toggleSaved, checks, setChecks, note, mine, setMine, trips, setTrips,
  };
}
export type Store = ReturnType<typeof useWeezy>;
