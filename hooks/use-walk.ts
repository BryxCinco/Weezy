"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { along, minutesFor, pointAt } from "@/lib/geo";
import { sayStep, steps, type Route, type Step } from "@/lib/roads";
import type { LatLon, Restroom } from "@/lib/types";
import type { Store } from "./use-weezy";

export type WalkMode = "live" | "demo";
interface Walk { cr: Restroom; route: Route; steps: Step[]; mode: WalkMode; pos: LatLon; off: number; done: number; key: number; signal: "waiting" | "ok" | "lost" }
/** This far off the route, twice in a row, means a new route is needed. */
const LOST_M = 40;
const ARRIVED_M = 18;

/** Turn-by-turn walking. Runs on the device: GPS, stored streets, and the phone's own voice. */
export function useWalk(w: Store) {
  const [walk, setWalk] = useState<Walk | null>(null);
  const [arrived, setArrived] = useState(false);
  const strays = useRef(0);
  const { reachFrom, settings } = w;

  const plan = useCallback((cr: Restroom, from: LatLon, mode: WalkMode): Walk | null => {
    const route = reachFrom(from).to(cr);
    return route && { cr, route, steps: steps(route), mode, pos: from, off: 0, done: 0, key: Date.now(), signal: mode === "live" ? "waiting" : "ok" };
  }, [reachFrom]);
  const start = useCallback((cr: Restroom, from: LatLon, mode: WalkMode) => { strays.current = 0; setArrived(false); setWalk(plan(cr, from, mode)); }, [plan]);
  const stop = useCallback(() => { setWalk(null); setArrived(false); window.speechSynthesis?.cancel(); }, []);

  const move = useCallback((pos: LatLon, accuracy: number) => {
    setWalk((old) => {
      if (!old) return old;
      const n = along(old.route.path, pos);
      const lost = n.off > LOST_M + Math.min(accuracy, 40);
      strays.current = lost ? strays.current + 1 : 0;
      if (strays.current >= 2) {
        strays.current = 0;
        const again = plan(old.cr, pos, old.mode);
        if (again) return { ...again, signal: "ok" };
      }
      return { ...old, pos, off: n.off, done: n.along, signal: "ok" };
    });
  }, [plan]);

  const mode = walk?.mode;
  useEffect(() => {
    if (mode !== "live") return;
    if (!("geolocation" in navigator)) { setWalk((o) => o && { ...o, signal: "lost" }); return; }
    const id = navigator.geolocation.watchPosition(
      ({ coords }) => move({ lat: coords.latitude, lon: coords.longitude }, coords.accuracy),
      () => setWalk((o) => o && { ...o, signal: "lost" }),
      { enableHighAccuracy: true, maximumAge: 2000, timeout: 20_000 },
    );
    return () => navigator.geolocation.clearWatch(id);
  }, [mode, move]);

  // The preview walks the route by itself, twelve times faster than a person
  const demoKey = walk?.mode === "demo" ? walk.key : 0;
  useEffect(() => {
    if (!demoKey) return;
    const id = setInterval(() => setWalk((o) => {
      if (!o || o.mode !== "demo") return o;
      const done = Math.min(o.route.length, o.done + 7.5);
      return { ...o, done, pos: pointAt(o.route.path, done) };
    }), 500);
    return () => clearInterval(id);
  }, [demoKey]);

  // Keeps the screen on, where the browser allows it
  useEffect(() => {
    if (!mode) return;
    let lock: WakeLockSentinel | null = null;
    let gone = false;
    const ask = () => { if (document.visibilityState === "visible") navigator.wakeLock?.request("screen").then((l) => { if (gone) void l.release(); else lock = l; }).catch(() => undefined); };
    ask();
    document.addEventListener("visibilitychange", ask);
    return () => { gone = true; document.removeEventListener("visibilitychange", ask); void lock?.release(); };
  }, [mode]);

  const now = useMemo(() => {
    if (!walk) return null;
    const left = Math.max(0, walk.route.length - walk.done);
    const next = walk.steps.find((s) => s.at > walk.done + 4 && s.turn !== "start") ?? walk.steps[walk.steps.length - 1];
    const current = [...walk.steps].reverse().find((s) => s.at <= walk.done + 4) ?? walk.steps[0];
    return { left, minutes: minutesFor(left, settings.pace), next, toNext: Math.max(0, next.at - walk.done), current };
  }, [walk, settings.pace]);

  // Says each turn once when it becomes the next one, and once more right before it
  const said = useRef("");
  const line = now && walk ? (now.toNext < 28 ? sayStep(now.next) : now.next.turn === "arrive" ? `Keep going for ${Math.round(now.toNext / 10) * 10} metres` : `In ${Math.round(now.toNext / 10) * 10} metres, ${sayStep(now.next).toLowerCase()}`) : "";
  const moment = now && walk ? `${walk.key}/${now.next.at}/${now.toNext < 28}` : "";
  useEffect(() => {
    if (!moment || said.current === moment) return;
    const first = said.current === "";
    said.current = moment;
    if (settings.voice && "speechSynthesis" in window) { window.speechSynthesis.cancel(); window.speechSynthesis.speak(new SpeechSynthesisUtterance(line)); }
    if (settings.buzz && !first && moment.endsWith("true")) navigator.vibrate?.(120);
  }, [moment, line, settings.voice, settings.buzz]);

  const close = now !== null && now.left < ARRIVED_M;
  useEffect(() => {
    if (!close) return;
    setArrived(true);
    if (settings.buzz) navigator.vibrate?.([200, 100, 200]);
  }, [close, settings.buzz]);

  return { walk, now, arrived, start, stop };
}
export type WalkState = ReturnType<typeof useWalk>;
