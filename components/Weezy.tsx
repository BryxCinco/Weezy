"use client";

import dynamic from "next/dynamic";
import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import type { MapLabel, MapView } from "@/components/map/StreetMap";
import { Chip, Icon, Logo, type IconName } from "@/components/ui";
import { Add, NeedsForm, Received, Saved } from "@/components/views/Lists";
import { Ask, NEW_TALK, type Talk } from "@/components/views/Ask";
import { Find } from "@/components/views/Find";
import { About, Help, Privacy } from "@/components/views/Info";
import { Peek, TopBar } from "@/components/views/Peek";
import { Place } from "@/components/views/Place";
import { Settings } from "@/components/views/Settings";
import { Trip } from "@/components/views/Trip";
import { mapsLink, WalkTo } from "@/components/views/Walk";
import { useWalk } from "@/hooks/use-walk";
import { useWeezy, type Spot } from "@/hooks/use-weezy";
import { along, meters, minutesFor, pointAt } from "@/lib/geo";
import { isHidden, KINDS, match, NEED_KEYS } from "@/lib/restrooms";
import { steps } from "@/lib/roads";
import { unpack } from "@/lib/share";
import { MAX_TRIP, planTrip } from "@/lib/trip";
import type { LatLon, Place as Named } from "@/lib/types";

const StreetMap = dynamic(() => import("@/components/map/StreetMap"), { ssr: false, loading: () => <div className="h-full bg-land" /> });

const TABS: { to: string; label: string; icon: IconName }[] = [
  { to: "map", label: "Map", icon: "map" }, { to: "ask", label: "Ask", icon: "ask" }, { to: "trip", label: "Trip", icon: "trip" }, { to: "saved", label: "Saved", icon: "saved" }, { to: "options", label: "Settings", icon: "settings" },
];
const PAGES = ["options", "privacy", "help", "about"];
const EMPTY: MapLabel[] = [];
const NOWHERE: LatLon[] = [];

const useHash = () => useSyncExternalStore((f) => { window.addEventListener("hashchange", f); return () => window.removeEventListener("hashchange", f); }, () => window.location.hash.slice(1), () => "");
const useDark = (look: "light" | "dark" | "auto") => {
  const night = useSyncExternalStore((f) => { const m = matchMedia("(prefers-color-scheme: dark)"); m.addEventListener("change", f); return () => m.removeEventListener("change", f); }, () => matchMedia("(prefers-color-scheme: dark)").matches, () => false);
  return look === "dark" || (look === "auto" && night);
};
const useWide = () => useSyncExternalStore((f) => { const m = matchMedia("(min-width: 768px)"); m.addEventListener("change", f); return () => m.removeEventListener("change", f); }, () => matchMedia("(min-width: 768px)").matches, () => true);
const useOnline = () => useSyncExternalStore((f) => { window.addEventListener("online", f); window.addEventListener("offline", f); return () => { window.removeEventListener("online", f); window.removeEventListener("offline", f); }; }, () => navigator.onLine, () => true);

function Locate({ live, onClick, className }: { live: boolean; onClick: () => void; className: string }) {
  return <button type="button" aria-label="Go to my location" onClick={onClick} className={`grid h-12 w-12 place-items-center rounded-full border border-line bg-paper ${live ? "text-[#2f6fde]" : "text-red"} ${className}`}><Icon name="locate" bold /></button>;
}

export function Weezy() {
  const w = useWeezy();
  const nav = useWalk(w);
  const hash = useHash();
  const [view, id] = useMemo(() => { const i = hash.indexOf("-"); return i < 0 ? [hash || "map", ""] : [hash.slice(0, i), hash.slice(i + 1)]; }, [hash]);
  const dark = useDark(w.settings.look);
  const online = useOnline();
  const [hold, setHold] = useState(10);
  const [picked, setPicked] = useState<string | null>(null);
  const [talk, setTalk] = useState<Talk>(NEW_TALK);
  const [tripFrom, setTripFrom] = useState<Named | null>(null);
  const [tripTo, setTripTo] = useState<Named | null>(null);
  const [walkFrom, setWalkFrom] = useState<LatLon | null>(null);
  const [center, setCenter] = useState<LatLon | null>(null);
  const [pointing, setPointing] = useState(false);
  const [welcome, setWelcome] = useState(false);
  const panel = useRef<HTMLDivElement>(null);
  const scroller = useRef<HTMLDivElement>(null);
  const depth = useRef(0);
  // On a phone the map fills the screen and the rest lies on top as a sheet: low, normal or tall
  const wide = useWide();
  const [sheet, setSheet] = useState<-1 | 0 | 1>(0);
  const top = useRef<HTMLDivElement>(null);
  const drag = useRef<number | null>(null);
  /** The parts of the map that are covered, so that routes stay in the free part */
  const covered = useCallback(() => {
    const over = panel.current, map = over?.previousElementSibling?.getBoundingClientRect();
    const bars = top.current?.offsetHeight ?? 0;
    if (!over?.offsetHeight || !map || matchMedia("(min-width: 768px)").matches) return { top: bars, bottom: 0 };
    return { top: bars, bottom: Math.max(0, Math.min(map.bottom - over.getBoundingClientRect().top, map.height * 0.62)) };
  }, []);

  const go = useCallback((to: string) => { depth.current++; window.location.hash = to; }, []);
  const back = useCallback(() => { if (depth.current > 0) { depth.current--; window.history.back(); } else window.location.hash = "map"; }, []);
  useEffect(() => { scroller.current?.scrollTo(0, 0); if (view !== "map") setPointing(false); setSheet(0); }, [hash, view]);
  useEffect(() => { document.documentElement.classList.toggle("dark", dark); }, [dark]);
  const { stop } = nav;
  useEffect(() => { if (view !== "walk") stop(); }, [view, stop]);
  useEffect(() => {
    try { if (!localStorage.getItem("weezy.hello")) setWelcome(true); } catch { setWelcome(true); }
    if (!process.env.NEXT_PUBLIC_PREVIEW && process.env.NODE_ENV === "production") navigator.serviceWorker?.register("/sw.js").catch(() => undefined);
  }, []);
  // The nearest restroom means nothing without the real position, so Weezy asks for it when it opens
  const { locate } = w;
  useEffect(() => { try { if (localStorage.getItem("weezy.hello")) locate(); } catch { /* the welcome screen asks */ } }, [locate]);
  const enter = (locate: boolean) => { setWelcome(false); try { localStorage.setItem("weezy.hello", "1"); } catch { /* shown again next time */ } if (locate) w.locate(); };

  const { search, from, needs, world, spot, checks, all, byId, reach, reachFrom, settings } = w;
  const found = useMemo(() => search(from, hold, needs), [search, from, hold, needs]);
  const cr = byId.get(id) ?? null;

  const walkTo = useCallback((to: string, start?: LatLon) => {
    const goal = byId.get(to);
    if (!goal) return;
    if (settings.directions !== "weezy") { window.open(mapsLink(settings.directions, goal), "_blank", "noreferrer"); return; }
    setWalkFrom(start && start !== from ? start : null);
    go(`walk-${to}`);
  }, [byId, settings.directions, go, from]);
  const openTrip = (t: { from: Named; to: Named }) => { setTripFrom(t.from.name === spot.name ? null : t.from); setTripTo(t.to); go("trip"); };

  const start = tripFrom ?? spot;
  // A walk of up to 12 km can cross a few squares of the map
  const { ensure, hasStreets, index } = w;
  const line = useMemo<LatLon[]>(() => (tripTo && meters(start, tripTo) <= MAX_TRIP ? [0, 0.33, 0.66, 1].map((k) => ({ lat: start.lat + (tripTo.lat - start.lat) * k, lon: start.lon + (tripTo.lon - start.lon) * k })) : []), [start, tripTo]);
  useEffect(() => { if (view === "trip" && line.length) void ensure(line); }, [view, line, ensure]);
  const seen = view === "place" || view === "walk" ? cr : null;
  useEffect(() => { if (seen) void ensure([seen]); }, [seen, ensure]);
  const lineReady = line.every((p) => hasStreets(p) !== false);
  const plan = useMemo(() => (view !== "trip" || !tripTo || !index ? null : !lineReady ? ("loading" as const) : world ? planTrip(world.roads, all.filter((c) => !isHidden(checks[c.id])), start, tripTo) ?? ("far" as const) : ("far" as const)), [view, tripTo, index, lineReady, world, all, checks, start]);
  const walkStart = walkFrom ?? from;
  const walkRoute = useMemo(() => (view === "walk" && cr ? (walkStart === from ? reach : reachFrom(walkStart)).to(cr) : null), [view, cr, walkStart, from, reach, reachFrom]);
  const walkSteps = useMemo(() => (walkRoute ? steps(walkRoute) : []), [walkRoute]);
  const shared = useMemo(() => (view === "get" ? unpack(id) : null), [view, id]);

  const listed = found.within.length ? found.within.slice(0, 12) : found.beyond.slice(0, 5);
  const active = listed.find((r) => r.cr.id === picked) ?? listed[0] ?? null;
  const pins = useMemo(() => all.filter((c) => !isHidden(checks[c.id]) && match(c, needs, checks[c.id]) !== "no" && (needs.unknown || match(c, needs, checks[c.id]) === "yes")), [all, checks, needs]);
  // With a filter on, places where nobody has confirmed it are drawn small
  const unsure = useMemo(() => new Set(NEED_KEYS.some((k) => needs[k]) ? pins.filter((c) => match(c, needs, checks[c.id]) === "maybe").map((c) => c.id) : []), [pins, needs, checks]);
  const lastTurn = talk.turns[talk.turns.length - 1];

  // What the map shows for the screen that is open
  const mapView = useMemo<MapView>(() => {
    const me = spot.live ? spot : from;
    const v: MapView = { start: me, accuracy: spot.live ? spot.accuracy ?? 0 : 0, live: spot.live, pins, unsure, strong: [], labels: EMPTY, route: null, gap: null, end: null, camera: "", fit: NOWHERE, follow: false, picking: false };
    const target = (goal: LatLon & { id?: string }, origin: LatLon, text: (m: number) => string, key: string): MapView => {
      const r = (origin === from ? reach : reachFrom(origin)).to(goal);
      return { ...v, start: origin === from ? me : origin, accuracy: origin === from ? v.accuracy : 0, live: origin === from && v.live, strong: goal.id ? [goal.id] : [], labels: r ? [{ lat: goal.lat, lon: goal.lon, text: text(r.meters) }] : EMPTY, route: r?.path ?? null, end: goal, camera: key, fit: r ? r.path : [goal] };
    };
    const min = (m: number) => `${minutesFor(m, settings.pace)} min`;
    const ready = world ? "1" : "0";
    const here = spot.live ? `live${spot.jump}` : `${from.lat},${from.lon}`;
    if (view === "add" || pointing) return { ...v, picking: true, start: pointing ? null : v.start, accuracy: pointing ? 0 : v.accuracy, camera: `pick${ready}`, fit: [from] };
    if (nav.walk) return { ...v, start: nav.walk.pos, live: true, accuracy: 0, pins: [nav.walk.cr], strong: [nav.walk.cr.id], route: nav.walk.route.path, end: nav.walk.cr, camera: `nav${nav.walk.key}`, fit: [nav.walk.pos], follow: !nav.arrived };
    if (view === "walk" && cr) return target(cr, walkStart, min, `walk${cr.id}${ready}`);
    if (view === "place" && cr) return target(cr, from, min, `place${cr.id}${ready}`);
    if (view === "trip" && plan && typeof plan !== "string" && tripTo) {
      const { route, gap, stops } = plan;
      const long = minutesFor(gap.to - gap.from, settings.pace);
      const cut = [pointAt(route.path, gap.from), ...route.path.filter((p) => { const a = along(route.path, p).along; return a > gap.from && a < gap.to; }), pointAt(route.path, gap.to)];
      const labels: MapLabel[] = long > 6 ? [{ ...pointAt(route.path, (gap.from + gap.to) / 2), text: `${long} min with none`, kind: "gap" }] : [];
      if (long > 6 && gap.before) labels.push({ lat: gap.before.cr.lat, lon: gap.before.cr.lon, text: "Go here first" });
      return { ...v, start: tripFrom ?? me, accuracy: tripFrom ? 0 : v.accuracy, live: spot.live && !tripFrom, strong: stops.map((s) => s.cr.id), route: route.path, gap: long > 6 ? cut : null, labels, end: tripTo, camera: `trip${start.name}${tripTo.name}`, fit: route.path };
    }
    if (view === "ask" && lastTurn?.pick) return target(lastTurn.pick.cr, lastTurn.around ?? from, min, `ask${lastTurn.id}`);
    if (view === "get" && shared) return { ...v, pins: shared.restrooms, strong: shared.restrooms.map((r) => r.id), camera: "get", fit: shared.restrooms };
    if (active && view !== "trip") return { ...target(active.cr, from, min, `find${here},${active.cr.id}`), strong: [active.cr.id, ...listed.map((r) => r.cr.id)] };
    return { ...v, camera: `spot${here}${ready}`, fit: [from] };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [view, cr, from, spot, pins, unsure, world, nav.walk, nav.arrived, plan, tripTo, tripFrom, start, lastTurn, shared, active?.cr.id, pointing, settings.pace, reach, reachFrom, walkStart]);

  const pick = useCallback((to: string) => {
    if (view === "map" && listed.some((r) => r.cr.id === to)) setPicked(to);
    else if (view !== "walk" && view !== "get") go(`place-${to}`);
  }, [view, listed, go]);

  const page = PAGES.includes(view);
  const missing = (view === "place" || view === "walk") && !cr && !!world;
  const tab = view === "place" || view === "walk" || view === "needs" || view === "add" || view === "get" ? "map" : page ? "options" : view;
  const walking = !!nav.walk && !nav.arrived;
  // Forms and pages have no map behind them on a phone
  const plain = page || view === "needs" || view === "saved";
  const floating = view === "map" && !pointing && sheet !== 1;
  const filters = (needs.kinds?.length ?? 0) + NEED_KEYS.filter((k) => needs[k]).length;
  const size = plain ? "inset-0" : floating ? "inset-x-0 bottom-0 pointer-events-none" : pointing ? "hidden" : `inset-x-0 bottom-0 rounded-t-3xl border-t border-line ${sheet === 1 ? "h-[90%]" : sheet === -1 ? "h-[132px]" : walking ? "max-h-[55%]" : view === "ask" && talk.turns.length === 0 ? "h-[72%]" : "h-[50%]"}`;
  const slide = (by: number) => setSheet((n) => (view === "map" ? (by > 0 ? 1 : 0) : (Math.max(-1, Math.min(1, n + by)) as -1 | 0 | 1)));

  return (
    <div className="flex h-[100dvh] flex-col overflow-hidden bg-paper">
      <header className="hidden min-h-[68px] items-center gap-6 border-b border-line px-7 md:flex">
        <a href="#map" className="flex items-center gap-1.5 font-brand text-[32px] leading-none text-red"><Logo size={50} />Weezy</a>
        <nav aria-label="Main" className="flex flex-1 gap-1">
          {TABS.map((t) => <a key={t.to} href={`#${t.to}`} aria-current={t.to === tab ? "page" : undefined} className={`grid h-11 place-items-center rounded-[10px] px-3.5 ${t.to === tab ? "bg-pale font-bold" : "font-medium"}`}>{t.label}</a>)}
        </nav>
        <a href="#add" className="btn min-h-11 bg-salmon px-4 font-bold text-onsalmon">Add a restroom</a>
      </header>

      <div className="relative flex min-h-0 flex-1 md:flex-row">
        <div className={`${plain ? "hidden md:block" : ""} ${view === "map" && !pointing ? "with-chips" : ""} absolute inset-x-0 top-0 z-0 ${floating ? "-bottom-[90px]" : "bottom-0"} md:relative md:inset-auto md:order-2 md:flex-1 ${page ? "md:hidden" : ""}`}>
          <StreetMap view={mapView} world={world} dark={dark} online={online && (settings.onlineMap || w.hasStreets(from) === null) && !process.env.NEXT_PUBLIC_PREVIEW} onPick={pick} onCenter={setCenter} onView={w.seeView} country={w.country} covered={covered} panel={panel} />
          {view === "map" && !pointing && (
            <div ref={top} className={`${sheet === 1 ? "hidden md:block" : ""} absolute inset-x-0 top-0 z-[1000]`}>
              <TopBar w={w} count={filters} open={() => setSheet(1)} go={go} />
              <div role="group" aria-label="Kind of place" className="flex gap-1.5 overflow-x-auto p-2.5 [scrollbar-width:none]">
                <Chip onMap on={!needs.kinds?.length} label="All" onClick={() => w.setNeeds((o) => ({ ...o, kinds: [] }))} />
                {KINDS.map(({ kind, label }) => { const on = !!needs.kinds?.includes(kind); return <Chip key={kind} onMap on={on} icon={kind} label={label} onClick={() => w.setNeeds((o) => ({ ...o, kinds: on ? o.kinds.filter((k) => k !== kind) : [...(o.kinds ?? []), kind] }))} />; })}
              </div>
            </div>
          )}
          {pointing && (
            <div className="absolute inset-x-4 bottom-8 z-[1000] flex gap-2">
              <button type="button" className="btn flex-1 bg-salmon font-bold text-onsalmon" onClick={() => { if (center) { const s: Spot = { ...center, name: w.nameOf(center), live: false }; w.setSpot(s); } setPointing(false); }}>I am here</button>
              <button type="button" className="btn border-[1.5px] border-ink bg-paper" onClick={() => setPointing(false)}>Cancel</button>
            </div>
          )}
          {!pointing && !nav.walk && wide && <Locate live={spot.live} onClick={w.locate} className="absolute bottom-6 right-3 z-[1000]" />}
          {w.broken && <div role="alert" className="absolute inset-x-4 top-32 z-[1001] rounded-xl bg-paper p-4 md:top-20"><p>This part of the map did not load. Check your internet.</p><button type="button" className="btn mt-2 w-full bg-salmon text-onsalmon" onClick={() => { if (w.index) void ensure([spot]); else w.load(); }}>Try again</button></div>}
        </div>

        <main ref={panel} className={`absolute z-10 flex flex-col ${floating ? "" : "bg-paper"} ${size} md:pointer-events-auto md:static md:order-1 md:flex md:h-auto md:max-h-none md:rounded-none md:border-t-0 md:bg-paper ${page ? "md:w-full" : "md:w-[380px] md:flex-none md:border-r md:border-line"}`}>
          {!wide && floating && (
            <div className="flex flex-col gap-2 pb-2">
              <Locate live={spot.live} onClick={w.locate} className="pointer-events-auto mb-4 mr-3 self-end" />
              <Peek w={w} hold={hold} list={listed} within={found.within.length} picked={picked} setPicked={setPicked} open={() => setSheet(1)} go={go} walkTo={walkTo} />
            </div>
          )}
          {!wide && !floating && !plain && !walking && (
            <button type="button" aria-label={sheet === 1 ? "Show the map" : "Show more"} className="grid h-7 w-full shrink-0 touch-none place-items-center"
              onPointerDown={(e) => { drag.current = e.clientY; e.currentTarget.setPointerCapture(e.pointerId); }}
              onPointerUp={(e) => { const by = drag.current === null ? 0 : drag.current - e.clientY; drag.current = null; if (Math.abs(by) > 24) { slide(by > 0 ? 1 : -1); e.currentTarget.dataset.moved = "1"; } }}
              onClick={(e) => { if (e.currentTarget.dataset.moved) { delete e.currentTarget.dataset.moved; return; } slide(sheet === 1 ? -1 : 1); }}>
              <span className="h-1.5 w-11 rounded-full bg-field" />
            </button>
          )}
          <div ref={scroller} className={`${!wide && floating ? "hidden" : ""} min-h-0 flex-1 overflow-y-auto ${plain ? "pt-[env(safe-area-inset-top)]" : ""} ${walking ? "overflow-hidden rounded-t-3xl md:rounded-none" : ""}`}>
            {missing ? <div className="flex flex-col gap-4 p-5 md:p-7"><h1 className="h-title">This restroom is not on the list</h1><p>It may have been removed.</p><a href="#map" className="btn-main">Open the map</a></div>
            : view === "ask" ? <Ask w={w} talk={talk} setTalk={setTalk} go={go} walkTo={walkTo} openTrip={openTrip} />
            : view === "trip" ? <Trip w={w} from={start} to={tripTo} setFrom={setTripFrom} setTo={setTripTo} swap={() => { if (tripTo) { setTripFrom(tripTo); setTripTo({ name: start.name, lat: start.lat, lon: start.lon }); } }} plan={plan} go={go} />
            : view === "saved" ? <Saved w={w} go={go} openTrip={openTrip} />
            : view === "options" ? <Settings w={w} go={go} />
            : view === "needs" ? <NeedsForm w={w} back={back} />
            : view === "add" ? <Add w={w} at={center ?? from} back={back} done={(n) => { window.location.replace(`#place-${n}`); }} />
            : view === "get" ? <Received w={w} shared={shared} close={() => go("map")} />
            : view === "place" && cr ? <Place key={cr.id} w={w} cr={cr} back={back} walkTo={walkTo} />
            : view === "walk" && cr ? <WalkTo w={w} nav={nav} cr={cr} route={walkRoute} list={walkSteps} fromName={walkFrom ? talk.place?.name ?? "there" : spot.name} back={back} begin={(mode) => nav.start(cr, walkStart, mode)} check={() => go(`place-${cr.id}`)} />
            : page ? <div className="mx-auto max-w-2xl p-5 md:py-10"><a href="#options" className="mb-5 grid h-11 w-11 place-items-center rounded-full bg-pale" aria-label="Back to settings"><Icon name="back" size={20} bold /></a>{view === "privacy" ? <Privacy /> : view === "help" ? <Help /> : <About count={w.all.length - w.mine.length} updated={w.index?.updated ?? ""} />}</div>
            : <Find w={w} hold={hold} setHold={(n) => { setHold(n); setPicked(null); }} found={found} picked={picked} setPicked={setPicked} go={go} walkTo={walkTo} onMap={() => { setCenter(null); setPointing(true); setSheet(0); }} />}
          </div>
        </main>
      </div>

      {!walking && (
        <nav aria-label="Main" className={`grid shrink-0 grid-cols-5 bg-paper px-1 pt-1.5 md:hidden ${floating ? "mx-2.5 mb-[max(10px,env(safe-area-inset-bottom))] rounded-2xl border border-line pb-1.5 relative z-20" : "border-t border-line pb-[max(6px,env(safe-area-inset-bottom))]"}`}>
          {TABS.map((t) => <a key={t.to} href={`#${t.to}`} aria-current={t.to === tab ? "page" : undefined} className={`flex min-h-[50px] flex-col items-center justify-center gap-0.5 text-[13px] ${t.to === tab ? "font-bold text-red" : "font-medium"}`}><Icon name={t.icon} bold={t.to === tab} />{t.label}</a>)}
        </nav>
      )}

      {welcome && view === "map" && (
        <div role="dialog" aria-modal="true" aria-labelledby="hello" className="fixed inset-0 z-[2000] flex items-end md:items-center md:justify-center" style={{ background: "rgb(36 19 23 / 0.45)" }}>
          <div className="w-full rounded-t-3xl bg-paper px-6 pb-[max(28px,env(safe-area-inset-bottom))] pt-7 md:max-w-md md:rounded-3xl md:pb-7">
            <p className="-ml-2 flex items-center gap-1.5 font-brand text-[46px] leading-none text-red"><Logo size={78} />Weezy</p>
            <h1 id="hello" className="h-title mt-3.5">Find a restroom you can reach in time.</h1>
            <p className="mb-5 mt-2.5 text-[17px]">Your location is used to measure the walk. It stays on this device, and there is no account.</p>
            <button type="button" autoFocus className="btn-main w-full" onClick={() => enter(true)}>Use my location</button>
            <button type="button" className="btn-line mt-2.5 w-full" onClick={() => enter(false)}>Choose a place instead</button>
            <p className="mt-3 text-center text-[15px]"><a href="#privacy" className="link" onClick={() => enter(false)}>Read the privacy page</a></p>
          </div>
        </div>
      )}
    </div>
  );
}
