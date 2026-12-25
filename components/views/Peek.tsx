import { useEffect, useRef } from "react";
import { LocateProblem } from "./Find";
import { Icon, Logo } from "@/components/ui";
import { showMeters } from "@/lib/geo";
import { describe, type Result } from "@/lib/restrooms";
import type { Store } from "@/hooks/use-weezy";

interface Props { w: Store; hold: number; list: Result[]; within: number; picked: string | null; setPicked: (id: string) => void; open: () => void; go: (to: string) => void; walkTo: (id: string) => void }

/** On a phone the map fills the screen. The restrooms float above it as cards to swipe through. */
export function Peek({ w, hold, list, within, picked, setPicked, open, go, walkTo }: Props) {
  const row = useRef<HTMLUListElement>(null);
  const timer = useRef(0);
  const active = Math.max(0, list.findIndex((r) => r.cr.id === picked));
  const shown = useRef(0);
  // A pin was tapped, or the list changed: bring its card forward
  const key = list[active]?.cr.id;
  useEffect(() => {
    if (shown.current === active && active !== 0) return;
    shown.current = active;
    const el = row.current;
    el?.scrollTo({ left: (el.children[active] as HTMLElement | undefined)?.offsetLeft ?? 0 });
  }, [active, key]);
  useEffect(() => () => window.clearTimeout(timer.current), []);
  const swiped = () => {
    window.clearTimeout(timer.current);
    timer.current = window.setTimeout(() => {
      const el = row.current;
      if (!el || !el.clientWidth) return;
      const i = Math.min(list.length - 1, Math.round(el.scrollLeft / el.clientWidth));
      if (list[i] && i !== shown.current) { shown.current = i; setPicked(list[i].cr.id); }
    }, 120);
  };
  const streets = w.hasStreets(w.from);
  const rough = w.spot.live && (w.spot.accuracy ?? 0) > 100;
  const status = w.locating === "asking" ? "Finding you. Allow location if your browser asks." : streets === false ? "Opening the map of this area..."
    : within ? `${within} within ${hold === 60 ? "a walk" : `${hold} min`}` : list.length ? `None within ${hold} min. The closest:` : "Nothing found within a walk";
  return (
    <div className="pointer-events-auto mx-2.5 overflow-hidden rounded-2xl border border-line bg-paper">
      <button type="button" onClick={open} className="flex min-h-11 w-full items-center justify-between gap-3 px-4 text-left text-[15px]">
        <span role="status" className="min-w-0 truncate text-soft">{status}{rough && `, your spot is off by up to ${showMeters(w.spot.accuracy!)}`}</span>
        <span className="link shrink-0">{list.length > 1 ? "See list" : "Options"}</span>
      </button>
      {(w.locating === "denied" || w.locating === "failed" || w.locating === "outside") && <div className="px-3 pb-3"><LocateProblem state={w.locating} /></div>}
      {list.length > 0 && (
        <ul ref={row} onScroll={swiped} aria-label="Closest restrooms" className="relative flex snap-x snap-mandatory overflow-x-auto [scrollbar-width:none]">
          {list.map((r) => (
            <li key={r.cr.id} className="w-full shrink-0 snap-center px-4 pb-3.5">
              <div className="flex items-center gap-3">
                <span className="w-11 shrink-0 text-center"><strong className="block text-[27px] font-extrabold leading-none tabular-nums">{r.minutes}</strong><span className="text-[13px] text-soft">min</span></span>
                <button type="button" onClick={() => go(`place-${r.cr.id}`)} className="min-h-12 min-w-0 flex-1 text-left"><strong className="block truncate text-[17px] leading-tight">{r.cr.name}</strong><span className="block truncate text-[15px] text-soft">{showMeters(r.meters)}. {describe(r.cr, w.checks[r.cr.id])}</span></button>
                <button type="button" aria-label={`Directions to ${r.cr.name}`} onClick={() => walkTo(r.cr.id)} className="btn min-h-[52px] shrink-0 bg-salmon px-5 text-[17px] font-bold text-onsalmon">Go</button>
              </div>
            </li>
          ))}
        </ul>
      )}
      {list.length > 1 && <p aria-hidden="true" className="flex justify-center gap-1.5 pb-3">{list.slice(0, 8).map((r, i) => <span key={r.cr.id} className={`h-1.5 rounded-full ${i === Math.min(active, 7) ? "w-4 bg-ink" : "w-1.5 bg-field"}`} />)}</p>}
    </div>
  );
}

/** What floats at the top of the map on a phone: where the search starts, and the filters. */
export function TopBar({ w, count, open, go }: { w: Store; count: number; open: () => void; go: (to: string) => void }) {
  return (
    <div className="flex gap-2 px-2.5 pt-[max(10px,env(safe-area-inset-top))] md:hidden">
      <button type="button" onClick={open} className="flex h-[52px] min-w-0 flex-1 items-center gap-2.5 rounded-2xl border border-line bg-paper px-4 text-left">
        <span className="-ml-2 flex items-center gap-1 font-brand text-[24px] leading-none text-red"><Logo size={38} />Weezy</span>
        <span className="min-w-0 flex-1 truncate border-l border-line pl-3 font-medium">{w.spot.name}</span>
      </button>
      <button type="button" aria-label={count ? `Filters, ${count} on` : "Filters"} onClick={() => go("needs")} className={`relative grid h-[52px] w-[52px] shrink-0 place-items-center rounded-2xl border ${count ? "border-ink bg-salmon text-onsalmon" : "border-line bg-paper"}`}><Icon name="settings" />{count > 0 && <span className="absolute -right-1 -top-1 grid h-5 min-w-5 place-items-center rounded-full bg-ink px-1 text-[12px] font-bold text-paper">{count}</span>}</button>
    </div>
  );
}
