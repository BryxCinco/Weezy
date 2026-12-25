"use client";

import L from "leaflet";
import { useEffect, useRef, useState, type RefObject } from "react";
import type { Bounds } from "@/lib/areas";
import type { LatLon, Restroom } from "@/lib/types";
import { CanvasLayer } from "./canvas-layer";
import { COLORS, drawPins, drawPlaces, drawStreets, setMapFont, worldOf, type Country, type Drawn, type World } from "./draw";

const CARTO_KEY = process.env.NEXT_PUBLIC_CARTO_API_KEY;
const OSM = '&copy; <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noreferrer">OpenStreetMap contributors</a>';
const CARTO = ' &copy; <a href="https://carto.com/attributions" target="_blank" rel="noreferrer">CARTO</a>';

export interface MapLabel extends LatLon { text: string; kind?: "gap" }
export interface MapView {
  start: LatLon | null;
  live: boolean;
  /** How far off the position can be, in meters. Drawn as a circle. */
  accuracy: number;
  pins: Restroom[];
  /** Drawn small: they may not have what was asked for */
  unsure: Set<string>;
  strong: string[];
  labels: MapLabel[];
  route: LatLon[] | null;
  /** The part of a trip without a restroom */
  gap: LatLon[] | null;
  end: LatLon | null;
  /** The camera moves to `fit` each time this changes */
  camera: string;
  fit: LatLon[];
  follow: boolean;
  /** Shows a pin in the middle, and reports the middle when the map stops */
  picking: boolean;
}
interface Props { view: MapView; world: World | null; country: Country; /** Pixels of the map that lie under other things */ covered: () => { top: number; bottom: number }; /** Whatever covers the bottom of the map on a phone */ panel: RefObject<HTMLElement>; dark: boolean; online: boolean; onPick: (id: string) => void; onCenter: (p: LatLon) => void; /** The part of the map that is on screen, once it is close enough for streets */ onView: (b: Bounds) => void }

const at = (p: LatLon): [number, number] => [p.lat, p.lon];

type Under = { top: number; bottom: number };
/** The middle of the part of the map that can be seen */
const middle = (m: L.Map, u: Under) => { const s = m.getSize(); return L.point(s.x / 2, (s.y + u.top - u.bottom) / 2); };
function centre(m: L.Map, p: LatLon, zoom: number, u: Under, animate: boolean) {
  const off = m.getSize().divideBy(2).subtract(middle(m, u));
  m.setView(m.unproject(m.project(at(p), zoom).add(off), zoom), zoom, animate ? { animate: true, duration: 0.4 } : { animate: false });
}

export default function StreetMap({ view, world, country, dark, online, onPick, onCenter, onView, covered, panel }: Props) {
  const box = useRef<HTMLDivElement>(null);
  const map = useRef<L.Map | null>(null);
  const streets = useRef<CanvasLayer | null>(null);
  const pins = useRef<CanvasLayer | null>(null);
  const drawn = useRef<Drawn[]>([]);
  const aim = useRef<(() => void) | null>(null);
  const act = useRef({ onPick, onCenter, onView, covered, picking: view.picking });
  act.current = { onPick, onCenter, onView, covered, picking: view.picking };
  const [under, setUnder] = useState({ top: 0, bottom: 0 });
  // Follows the size of the sheet, for the middle pin and the credit line
  useEffect(() => {
    const el = panel.current;
    if (!el || !box.current) return;
    const watch = new ResizeObserver(() => { const next = act.current.covered(); setUnder((o) => (o.top === next.top && o.bottom === next.bottom ? o : next)); });
    watch.observe(el);
    watch.observe(box.current);
    return () => watch.disconnect();
  }, [panel, view.picking]);

  useEffect(() => {
    const el = box.current!;
    const m = L.map(el, { center: [14.6, 120.984], zoom: 15, minZoom: 5.5, maxZoom: 18, zoomSnap: 0.5, zoomControl: false, maxBounds: [[3, 114], [22.5, 129]], maxBoundsViscosity: 0.8 });
    m.attributionControl.setPrefix(false);
    L.control.zoom({ position: "topright" }).addTo(m);
    const pane = (name: string, z: number) => { m.createPane(name).style.zIndex = String(z); };
    pane("streets", 150);
    pane("lines", 410);
    pane("dots", 420);
    setMapFont(getComputedStyle(el).fontFamily);
    m.on("click", (e) => {
      if (act.current.picking) return;
      const p = worldOf({ lat: e.latlng.lat, lon: e.latlng.lng }, m.getZoom());
      const hit = drawn.current.map((d) => ({ d, far: Math.hypot(d.x - p.x, d.y - p.y) })).sort((a, b) => a.far - b.far)[0];
      if (hit && hit.far < 24) act.current.onPick(hit.d.id);
    });
    m.on("moveend", () => { if (act.current.picking) { const c = m.containerPointToLatLng(middle(m, act.current.covered())); act.current.onCenter({ lat: c.lat, lon: c.lng }); }
      if (m.getZoom() >= 13) { const b = m.getBounds(); act.current.onView({ west: b.getWest(), south: b.getSouth(), east: b.getEast(), north: b.getNorth() }); }
    });
    map.current = m;
    // Opened while hidden (a phone on the Settings screen): move the camera once there is a map to see
    const watch = new ResizeObserver(() => { m.invalidateSize({ pan: false }); if (el.clientWidth && el.clientHeight && aim.current) { const go = aim.current; aim.current = null; go(); } });
    watch.observe(el);
    return () => { watch.disconnect(); m.remove(); map.current = null; streets.current = null; pins.current = null; };
  }, []);

  // The stored street map: always there, also under the online one
  useEffect(() => {
    const m = map.current;
    if (!m) return;
    const draw = (f: Parameters<typeof drawStreets>[0]) => drawStreets(f, world, country, dark ? COLORS.dark : COLORS.light);
    if (streets.current) streets.current.setDraw(draw);
    else streets.current = new CanvasLayer(draw, "streets").addTo(m);
    document.fonts?.ready.then(() => streets.current?.redraw());
  }, [world, country, dark]);

  useEffect(() => {
    const m = map.current;
    if (!m) return;
    if (!online) { m.attributionControl.addAttribution(OSM); return () => { m.attributionControl.removeAttribution(OSM); }; }
    const url = CARTO_KEY ? `https://{s}.basemaps.cartocdn.com/${dark ? "dark_all" : "rastertiles/voyager"}/{z}/{x}/{y}{r}.png?key=${encodeURIComponent(CARTO_KEY)}` : "https://tile.openstreetmap.org/{z}/{x}/{y}.png";
    const layer = L.tileLayer(url, { attribution: CARTO_KEY ? OSM + CARTO : OSM, subdomains: "abcd", maxZoom: 18, className: dark && !CARTO_KEY ? "tiles osm-dark" : "tiles" }).addTo(m);
    return () => { layer.remove(); };
  }, [online, dark]);

  const strong = view.strong.join();
  useEffect(() => {
    const m = map.current;
    if (!m) return;
    const set = new Set(strong.split(","));
    const colors = dark ? COLORS.dark : COLORS.light;
    const draw = (f: Parameters<typeof drawPins>[0]) => {
      drawn.current = drawPins(f, view.pins, set, view.unsure, colors);
      // Many dots together would cover the names, so the names are written again on top
      if (f.zoom < 12.5) drawPlaces(f, country.places, [], colors);
    };
    if (pins.current) pins.current.setDraw(draw);
    else pins.current = new CanvasLayer(draw, "dots").addTo(m);
  }, [view.pins, view.unsure, strong, dark, country]);

  useEffect(() => {
    const m = map.current;
    if (!m) return;
    const group = L.layerGroup().addTo(m);
    const ink = dark ? "#FFECEA" : "#3B1019", white = dark ? "#241317" : "#FFFFFF", red = dark ? "#FF8A85" : "#C92F40";
    const line = (path: LatLon[], options: L.PolylineOptions) => L.polyline(path.map(at), { pane: "lines", interactive: false, lineCap: "round", lineJoin: "round", ...options }).addTo(group);
    if (view.route) { line(view.route, { color: white, weight: 12 }); line(view.route, { color: ink, weight: 6 }); }
    if (view.gap) { line(view.gap, { color: white, weight: 12 }); line(view.gap, { color: red, weight: 7, dashArray: "1 13" }); }
    if (view.end) L.circleMarker(at(view.end), { pane: "lines", radius: 9, color: white, weight: 4, fillColor: ink, fillOpacity: 1, interactive: false }).addTo(group);
    for (const l of view.labels) {
      const span = document.createElement("span");
      span.textContent = l.text;
      if (l.kind) span.className = l.kind;
      const icon = L.divIcon({ className: "map-label", html: span, iconSize: [0, 0] });
      L.marker(at(l), { icon, interactive: false, keyboard: false, zIndexOffset: 500 }).addTo(group);
    }
    return () => { group.remove(); };
  }, [view.route, view.gap, view.end, view.labels, dark]);

  const { start, live, accuracy } = view;
  useEffect(() => {
    const m = map.current;
    if (!m || !start) return;
    const icon = L.divIcon({ className: live ? "me" : "me chosen", iconSize: [24, 24] });
    const dot = L.marker(at(start), { icon, interactive: false, keyboard: false, zIndexOffset: 400, alt: live ? "You are here" : "Starting point" }).addTo(m);
    const ring = live && accuracy > 15 ? L.circle(at(start), { pane: "lines", radius: accuracy, color: "#2f6fde", weight: 1.5, opacity: 0.5, fillColor: "#2f6fde", fillOpacity: accuracy > 300 ? 0.05 : 0.12, interactive: false }).addTo(m) : null;
    return () => { dot.remove(); ring?.remove(); };
  }, [start, live, accuracy]);

  useEffect(() => {
    const m = map.current;
    if (!m || !view.fit.length) return;
    const { fit } = view;
    const go = () => {
      m.invalidateSize({ pan: false });
      const gone = act.current.covered();
      if (fit.length === 1) centre(m, fit[0], Math.max(m.getZoom(), 16), gone, false);
      else m.fitBounds(L.latLngBounds(fit.map(at)), { paddingTopLeft: [40, gone.top + 52], paddingBottomRight: [48, gone.bottom + 34], maxZoom: 17, animate: false });
    };
    if (m.getContainer().clientWidth && m.getContainer().clientHeight) { aim.current = null; go(); } else aim.current = go;
    // Only when the camera key changes, so the person can look around freely
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [view.camera]);

  useEffect(() => {
    if (view.follow && start) { if (map.current) centre(map.current, start, Math.max(map.current.getZoom(), 17), act.current.covered(), true); }
  }, [view.follow, start]);

  return (
    <div className="relative isolate h-full w-full" style={{ "--under": `${under.bottom}px` } as React.CSSProperties}>
      <div ref={box} role="application" aria-label="Map of restrooms" className="h-full w-full" />
      {view.picking && (
        <svg role="img" aria-label="Middle of the map" width="46" height="58" viewBox="0 0 46 58" style={{ top: `calc(50% + ${(under.top - under.bottom) / 2}px)` }} className="pointer-events-none absolute left-1/2 z-[1000] -translate-x-1/2 -translate-y-full">
          <path d="M23 56S3 37 3 22a20 20 0 0 1 40 0c0 15-20 34-20 34z" fill="#3B1019" stroke="#fff" strokeWidth="3" />
          <circle cx="23" cy="22" r="7" fill="#fff" />
        </svg>
      )}
    </div>
  );
}
