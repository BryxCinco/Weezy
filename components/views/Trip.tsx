import { PlacePicker } from "@/components/PlacePicker";
import { RoundButton } from "@/components/ui";
import { minutesFor } from "@/lib/geo";
import { describe } from "@/lib/restrooms";
import { advice, type Trip as Plan } from "@/lib/trip";
import type { Place } from "@/lib/types";
import type { Store } from "@/hooks/use-weezy";

interface Props { w: Store; from: Place; to: Place | null; setFrom: (p: Place) => void; setTo: (p: Place) => void; swap: () => void; plan: Plan | null | "far" | "loading"; go: (to: string) => void }

export function Trip({ w, from, to, setFrom, setTo, swap, plan, go }: Props) {
  const pace = w.settings.pace;
  const known = plan && typeof plan !== "string" ? plan : null;
  const tip = known && advice(known, pace);
  const key = to ? `${from.name}>${to.name}` : "";
  const kept = w.trips.some((t) => `${t.from.name}>${t.to.name}` === key);
  const min = (m: number) => minutesFor(m, pace);
  // The start, the stops around the long stretch and the end always show; the rest is counted
  const rows = known ? known.stops : [];
  const shown = rows.length <= 6 ? rows : rows.filter((s, i) => i < 2 || i >= rows.length - 2 || s === known?.gap.before || s === known?.gap.after);
  const gapMin = known ? min(known.gap.to - known.gap.from) : 0;
  const line = "grid grid-cols-[62px_20px_1fr] gap-2";
  const dot = <span aria-hidden="true" className="relative z-10 mt-[3px] h-4 w-4 rounded-full border-4 border-ink bg-paper" />;
  const rail = <span aria-hidden="true" className="absolute bottom-[-6px] left-[77px] top-2 w-[3px] bg-ink" />;
  const dotted = <span aria-hidden="true" className="absolute bottom-[-2px] left-[76px] top-6 border-l-[5px] border-dotted border-red" />;
  const longHere = (at: number) => known && gapMin > 6 && Math.abs(known.gap.from - at) < 1;

  return (
    <div className="flex flex-col gap-5 p-5 md:p-7">
      <div className="flex items-end gap-3">
        <div className="flex min-w-0 flex-1 flex-col gap-3">
          <PlacePicker w={w} label="From" value={from.name} onPick={setFrom} onLocate={() => { w.locate(); }} />
          <PlacePicker w={w} label="To" value={to?.name ?? ""} onPick={setTo} />
        </div>
        {to && <div className="pb-0.5"><RoundButton icon="swap" label="Swap start and end" onClick={swap} /></div>}
      </div>
      {!to && <div><h1 className="h-title">Know before you walk</h1><p className="mt-2 text-soft">Pick where you are going. Weezy shows the restrooms on the way and warns you about the longest part without one.</p></div>}
      {plan === "loading" && <p role="status" className="text-soft">Opening the streets on the way...</p>}
      {plan === "far" && <p role="alert" className="rounded-xl bg-pale px-4 py-3">That is too far to walk, or there is no walking route. Try two places within 12 km.</p>}
      {known && tip && (
        <>
          <div aria-live="polite"><h1 className="h-title">{tip.title}</h1><p className="mt-1.5 text-[17px]">{tip.detail}</p></div>
          <ol>
            <li className={`relative pb-5 ${line}`}><strong>Start</strong>{longHere(0) ? dotted : rail}{dot}<span><strong>{from.name}</strong>{longHere(0) && <span className="mt-2 block font-bold text-red">{gapMin} min with no restroom</span>}</span></li>
            {shown.map((s) => (
              <li key={s.cr.id} className={`relative pb-5 ${line}`}>
                <strong className="tabular-nums">{s.at < 40 ? "0 min" : `${min(s.at)} min`}</strong>{longHere(s.at) ? dotted : rail}{dot}
                <span className="min-w-0"><button type="button" onClick={() => go(`place-${s.cr.id}`)} className="text-left font-bold underline-offset-4 hover:underline">{s.cr.name}</button><span className="block text-[15px] text-soft">{describe(s.cr, w.checks[s.cr.id])}{s.off > 60 ? `. ${min(s.off)} min off the route` : ""}</span>
                  {longHere(s.at) && <span className="mt-2 block font-bold text-red">Then {gapMin} min with no restroom</span>}</span>
              </li>
            ))}
            <li className={line}><strong className="tabular-nums">{min(known.route.meters)} min</strong>{dot}<strong>{to?.name}</strong></li>
          </ol>
          {shown.length < rows.length && <p className="text-[15px] text-soft">{rows.length - shown.length} more on the way are on the map.</p>}
          <button type="button" className="btn-main w-full" onClick={() => {
            if (!to) return;
            w.setTrips((old) => (kept ? old.filter((t) => `${t.from.name}>${t.to.name}` !== key) : [{ from, to, minutes: min(known.route.meters), advice: tip.title }, ...old].slice(0, 30)));
          }}>{kept ? "Trip saved" : "Save this trip"}</button>
          <p className="text-[15px] text-soft">Only restrooms on the list are counted. There may be others.</p>
        </>
      )}
    </div>
  );
}
