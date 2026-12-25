import { RoundButton } from "@/components/ui";
import { showMeters, minutesFor } from "@/lib/geo";
import { feeText } from "@/lib/restrooms";
import { sayStep, type Route, type Step, type Turn } from "@/lib/roads";
import type { Restroom } from "@/lib/types";
import type { WalkState } from "@/hooks/use-walk";
import type { Store } from "@/hooks/use-weezy";

const SHAPE: Record<Turn, string> = {
  start: "M12 21V4M5 11l7-7 7 7", straight: "M12 21V4M5 11l7-7 7 7",
  left: "M17 21v-9a3 3 0 0 0-3-3H5M10 4L5 9l5 5", right: "M7 21v-9a3 3 0 0 1 3-3h9M14 4l5 5-5 5",
  "slight left": "M14 21v-7L6 6M6 13V6h7", "slight right": "M10 21v-7l8-8M18 13V6h-7",
  cross: "M4 5v14M20 5v14M7 12h10M13 8l4 4-4 4",
  back: "M7 21V9a5 5 0 0 1 10 0v7M12 12l5 5 5-5", arrive: "M12 21s-7-6.2-7-11.5a7 7 0 0 1 14 0C19 14.8 12 21 12 21zM12 9.5h.01",
};
const Arrow = ({ turn, size = 28 }: { turn: Turn; size?: number }) => <svg aria-hidden="true" width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round" className="shrink-0"><path d={SHAPE[turn]} /></svg>;

export const mapsLink = (app: "google" | "waze" | "apple", c: Restroom): string => {
  const to = `${c.lat},${c.lon}`;
  return { google: `https://www.google.com/maps/dir/?api=1&destination=${to}&travelmode=walking`, waze: `https://waze.com/ul?ll=${to}&navigate=yes`, apple: `https://maps.apple.com/?daddr=${to}&dirflg=w` }[app];
};

interface Props { w: Store; nav: WalkState; cr: Restroom; route: Route | null; list: Step[]; fromName: string; back: () => void; begin: (mode: "live" | "demo") => void; check: () => void }

export function WalkTo({ w, nav, cr, route, list, fromName, back, begin, check }: Props) {
  const { walk, now, arrived, stop } = nav;
  const end = () => { stop(); };

  if (arrived) return (
    <div className="flex flex-col gap-4 p-5 md:p-7" role="status">
      <h1 className="h-title">You are here</h1>
      <p className="text-[17px]">{cr.name} should be right next to you. {cr.customers ? "It is for customers, so ask first." : ""}</p>
      <button type="button" className="btn-main" onClick={() => { stop(); check(); }}>Say what you found</button>
      <button type="button" className="btn-line" onClick={() => { stop(); back(); }}>Done</button>
    </div>
  );

  if (walk && now) return (
    <div className="flex h-full flex-col">
      <div className="flex items-center gap-4 bg-salmon px-5 py-4 text-onsalmon md:px-7" role="status">
        <Arrow turn={now.next.turn === "arrive" && now.toNext > 28 ? "straight" : now.next.turn} size={52} />
        <div className="min-w-0"><strong className="block text-[34px] font-extrabold leading-none tabular-nums">{showMeters(now.toNext)}</strong><span className="mt-1 block text-lg font-semibold leading-snug">{now.next.turn === "arrive" && now.toNext > 28 ? `Keep going to ${cr.name}` : sayStep(now.next)}</span></div>
      </div>
      <div className="flex flex-1 flex-col gap-3 px-5 py-4 md:px-7">
        {walk.signal === "waiting" && <p role="status" className="rounded-xl bg-pale px-4 py-3 text-[15px]">Waiting for your location. Allow it if your browser asks.</p>}
        {walk.signal === "lost" && <p role="alert" className="rounded-xl bg-pale px-4 py-3 text-[15px]">No location right now{process.env.NEXT_PUBLIC_PREVIEW ? ", this preview link cannot read it" : ""}. The steps below still work, or preview the walk instead. <button type="button" className="link" onClick={() => begin("demo")}>Preview</button></p>}
        {walk.mode === "demo" && <p className="text-[15px] text-soft">Preview. The blue dot walks the route by itself, faster than you would.</p>}
        <div className="flex items-end justify-between gap-3">
          <div><strong className="text-[25px] font-extrabold leading-tight tabular-nums">{now.minutes} min</strong><p className="text-soft">{showMeters(now.left)} to {cr.name}</p></div>
          <button type="button" className="btn-line px-6" onClick={end}>End</button>
        </div>
        {now.current.street && <p className="text-[15px]">Now on <strong>{now.current.street}</strong></p>}
      </div>
    </div>
  );

  const pace = w.settings.pace;
  return (
    <div className="flex flex-col gap-5 p-5 md:p-7">
      <div><RoundButton icon="back" label="Back" onClick={back} /></div>
      <div><h1 className="h-title">Walk to {cr.name}</h1>
        {route ? <p className="mt-1.5 text-[17px]"><strong>{minutesFor(route.meters, pace)} min</strong>, {showMeters(route.meters)} from {fromName === "My location" ? "your location" : fromName}. {feeText(cr, w.checks[cr.id])}.</p> : <p role="alert" className="mt-1.5">There is no walking route from here. It may be too far.</p>}
      </div>
      {route && (
        <>
          <div className="flex gap-2"><button type="button" className="btn-main flex-1" onClick={() => begin("live")}>Start walking</button><button type="button" className="btn-line h-[54px] px-5" onClick={() => begin("demo")}>Preview</button></div>
          <ol>
            {list.map((s, i) => (
              <li key={`${s.at}-${i}`} className="flex min-h-[64px] items-center gap-4 border-t border-line py-2">
                <span className="text-red"><Arrow turn={s.turn} /></span>
                <span><strong className="block leading-snug">{sayStep(s, route.path)}</strong>{s.meters > 0 && s.turn !== "cross" && <span className="text-[15px] text-soft">{showMeters(s.meters)}</span>}</span>
              </li>
            ))}
          </ol>
        </>
      )}
      <a className="btn-line" target="_blank" rel="noreferrer" href={mapsLink("google", cr)}>Open in Google Maps</a>
      <p className="text-[15px] text-soft">Look out for closed streets and gates.</p>
    </div>
  );
}
