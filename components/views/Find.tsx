import { PlacePicker } from "@/components/PlacePicker";
import { Choice, Icon, Row } from "@/components/ui";
import { showMeters } from "@/lib/geo";
import { closest, describe, NEED_KEYS, NEED_LABEL, type Result } from "@/lib/restrooms";
import type { Locating, Store } from "@/hooks/use-weezy";

export const HOLDS = [2, 5, 10, 15, 60].map((value) => ({ value, label: value === 60 ? "Any" : `${value} min` }));
const PROBLEM: Partial<Record<Locating, string>> = {
  denied: process.env.NEXT_PUBLIC_PREVIEW ? "This preview link cannot read your location. The published website can. For now, type where you are." : "Location is blocked for this site. Allow it in your browser settings, or type where you are.",
  failed: "Your location could not be found. Type where you are instead.",
  outside: "You are outside the Philippines. Type a place to look around.",
};

/** Says how exact the position is, so nobody trusts a rough one. */
function Exact({ w, onMap }: { w: Store; onMap: () => void }) {
  const { live, accuracy = 0 } = w.spot;
  if (!live) return null;
  if (accuracy <= 100) return <p className="-mt-2 text-[15px] text-soft">Accurate to about {Math.max(5, Math.round(accuracy))} m. It follows you as you move.</p>;
  return <p role="alert" className="rounded-xl bg-pale px-4 py-3 text-[15px]">Your device only knows this to about {showMeters(accuracy)}. Computers have no GPS, so a phone is more exact. <button type="button" className="link" onClick={onMap}>Point to where you are</button></p>;
}

export function LocateProblem({ state }: { state: Locating }) {
  if (state === "asking") return <p role="status" className="text-[15px] text-soft">Finding you. Allow location if your browser asks.</p>;
  return PROBLEM[state] ? <p role="alert" className="rounded-xl bg-pale px-4 py-3 text-[15px]">{PROBLEM[state]}</p> : null;
}

interface Props {
  w: Store; hold: number; setHold: (n: number) => void; found: { within: Result[]; beyond: Result[] }; picked: string | null; setPicked: (id: string) => void;
  go: (to: string) => void; walkTo: (id: string) => void; onMap: () => void;
}
export function Find({ w, hold, setHold, found, picked, setPicked, go, walkTo, onMap }: Props) {
  const { within, beyond } = found;
  const list = within.length ? within.slice(0, 12) : beyond.slice(0, 5);
  const active = list.find((r) => r.cr.id === picked) ?? list[0];
  const streets = w.hasStreets(w.from);
  const far = w.index && streets !== false && !list.length ? closest(w.all, w.from, 3) : [];
  const wants = NEED_KEYS.filter((k) => w.needs[k]).map((k) => NEED_LABEL[k]);
  return (
    <div className="flex flex-col gap-4 p-5 md:p-7 md:pt-5">
      <button type="button" onClick={() => go("ask")} className="flex h-14 w-full items-center gap-3 rounded-2xl bg-pale px-4 text-left text-soft">
        <span className="text-ink"><Icon name="ask" /></span><span className="flex-1 text-[17px]">Ask Weezy for a restroom</span>
      </button>
      <PlacePicker w={w} label="Starting from" value={w.spot.name} onPick={(p) => { w.setSpot({ ...p, live: false }); }} onLocate={() => w.locate()} onMap={onMap} />
      <LocateProblem state={w.locating} />
      <Exact w={w} onMap={onMap} />
      <div>
        <div className="mb-1.5 text-sm font-semibold">How long can you hold it?</div>
        <Choice label="How long can you hold it?" options={HOLDS} value={hold} onChange={setHold} />
      </div>
      <div className="flex items-center justify-between gap-3">
        <p role="status" className="text-[15px] text-soft">{streets === false ? "Opening the map of this area..." : within.length ? `${within.length} ${within.length === 1 ? "restroom" : "restrooms"} ${hold === 60 ? "around here" : `within ${hold} min on foot`}` : beyond.length ? `None within ${hold} min. The closest ones:` : streets === null ? "No street map here yet." : "Nothing listed within a walk."}</p>
        <button type="button" onClick={() => go("needs")} className="link min-h-11 shrink-0 text-[15px]">{wants.length ? `Needs: ${wants.length}` : "My needs"}</button>
      </div>
      {streets === null && <p className="rounded-xl bg-pale px-4 py-3 text-[15px]">Weezy does not have the streets of this place yet, so it cannot measure a walk.{far.length ? "" : " Gas stations, malls and fast food places usually have a restroom."}</p>}
      {far.length > 0 && (
        <div>
          <p className="text-[15px]">Gas stations, malls and fast food places usually have one. The closest ones on the list, in a straight line:</p>
          <div className="mt-2">{far.map((f) => <Row key={f.cr.id} title={f.cr.name} line={`${showMeters(f.meters)}. ${describe(f.cr, w.checks[f.cr.id])}`} onClick={() => go(`place-${f.cr.id}`)} />)}</div>
          {wants.length > 0 && <button type="button" onClick={() => go("needs")} className="btn-line mt-4 w-full">Change my needs</button>}
        </div>
      )}
      <ul className="-mx-2 -mt-2">
        {list.map((r) => {
          const on = r === active;
          return (
            <li key={r.cr.id} className={on ? "rounded-2xl bg-pale" : ""}>
              <button type="button" aria-expanded={on} onClick={() => setPicked(r.cr.id)} className="grid min-h-[66px] w-full grid-cols-[52px_1fr] items-start gap-2 px-2 py-3 text-left">
                <span className="text-center"><strong className="block text-[25px] font-extrabold leading-none tabular-nums">{r.minutes}</strong><span className="text-[13px] text-soft">min</span></span>
                <span className="min-w-0"><strong className="block text-[17px] leading-tight">{r.cr.name}</strong><span className="text-[15px] text-soft">{showMeters(r.meters)}. {describe(r.cr, w.checks[r.cr.id])}</span></span>
              </button>
              {on && (
                <div className="flex gap-2 px-2 pb-3 pl-[68px]">
                  <button type="button" onClick={() => walkTo(r.cr.id)} className="btn flex-1 bg-salmon px-3 font-bold text-onsalmon">Get directions</button>
                  <button type="button" onClick={() => go(`place-${r.cr.id}`)} className="btn-line px-4">Details</button>
                </div>
              )}
            </li>
          );
        })}
      </ul>
    </div>
  );
}
