"use client";

import { useEffect, useRef, useState } from "react";
import { Icon } from "@/components/ui";
import { answer, holdOf, locate, merge, needsOf, read, understood, type Question } from "@/lib/ask";
import { showMeters } from "@/lib/geo";
import { closest, describe, NO_NEEDS, type Result } from "@/lib/restrooms";
import type { LatLon, Place } from "@/lib/types";
import type { Store } from "@/hooks/use-weezy";

export interface Turn { id: number; asked: string; got: string[]; text: string; pick: Result | null; more: Result[]; around: LatLon | null; trip?: { from: Place; to: Place } }
export interface Talk { turns: Turn[]; last: Question | null; shown: string[]; place: Place | null }
export const NEW_TALK: Talk = { turns: [], last: null, shown: [], place: null };

const EXAMPLES = ["Natatae na ako!", "Libreng CR na malapit sa Quiapo", "Bidet and tissue, 10 minutes lang", "From Divisoria to Intramuros"];

type Read = ReturnType<typeof read>;
const findPlace = (w: Store, name: string) => locate(name, w.country.places, w.all, (s) => w.streets(s, 1));
/** The place a question is about, or null when it is about where the person is. */
const placeOf = (w: Store, talk: Talk, q: Read): Place | null => (q.next || (talk.last && q.near === talk.last.near) ? talk.place : null) ?? (q.near ? findPlace(w, q.near) : null);

/** Answers one question from the stored list. The streets of that place must be loaded. */
export function reply(w: Store, talk: Talk, asked: string): Talk {
  const q = merge(talk.last, read(asked));
  const turn: Turn = { id: Date.now(), asked, got: [], text: "", pick: null, more: [], around: null };
  const done = (t: Partial<Turn>, rest: Partial<Talk> = {}): Talk => ({ ...talk, ...rest, turns: [...talk.turns, { ...turn, ...t }].slice(-20) });
  const find = (name: string) => findPlace(w, name);

  if (q.kind === "hello") return done({ text: "Hi! Tell me what you need, how long you can hold it, or where you are." });
  if (q.kind === "unclear") return done({ text: "I only know restrooms in the Philippines. Try “libreng CR malapit sa Cubao” or “bidet within 5 minutes”." });
  if (q.kind === "trip") {
    const to = find(q.to ?? ""), from = q.from ? find(q.from) : w.spot;
    if (!to || !from) return done({ text: `I cannot find “${(to ? q.from : q.to) ?? ""}”. Try a landmark, a mall or a street.` });
    return done({ text: `Here is the walk from ${from.name} to ${to.name}, with the restrooms on the way.`, trip: { from: { name: from.name, lat: from.lat, lon: from.lon }, to } });
  }
  const place = placeOf(w, talk, q);
  if (q.near && !place) return done({ text: `I cannot find “${q.near}”. Try a city, a landmark, a mall or a street.` });
  const at = place ?? w.from;
  const skip = q.next ? talk.shown : [];
  const a = answer(q, w.search(at, holdOf(q), needsOf(q)), w.search(at, 60, NO_NEEDS).within, w.checks, skip, closest(w.all, at, 1));
  return done(
    { got: understood(q, place?.name ?? null), text: a.text, pick: a.pick, more: a.more, around: at },
    { last: q, place, shown: a.pick ? [...skip, a.pick.cr.id] : skip },
  );
}

interface Props { w: Store; talk: Talk; setTalk: (t: Talk) => void; go: (to: string) => void; walkTo: (id: string, from?: LatLon) => void; openTrip: (t: { from: Place; to: Place }) => void }
export function Ask({ w, talk, setTalk, go, walkTo, openTrip }: Props) {
  const [text, setText] = useState("");
  const end = useRef<HTMLDivElement>(null);
  const count = talk.turns.length;
  useEffect(() => { if (count) end.current?.scrollIntoView({ block: "end" }); }, [count]);
  // A question about another place first needs the streets of that place
  const [asking, setAsking] = useState("");
  const { ensure, hasStreets, loading } = w;
  useEffect(() => {
    if (!asking) return;
    const q = merge(talk.last, read(asking));
    const at = q.kind === "find" ? placeOf(w, talk, q) ?? w.from : null;
    if (at && hasStreets(at) === false) { if (!loading && !w.broken) void ensure([at]); if (!w.broken) return; }
    setTalk(reply(w, talk, asking));
    setAsking("");
  }, [asking, w, talk, setTalk, ensure, hasStreets, loading]);
  const send = (s: string) => { if (!s.trim() || !w.index || asking) return; setAsking(s.trim()); setText(""); };
  const fromHere = w.spot.live ? "your location" : w.spot.name;

  return (
    <div className="flex min-h-full flex-col">
      <div className="flex-1 px-5 pt-5 md:px-7">
        <div className="flex items-center justify-between gap-3">
          <h1 className="h-title">Ask Weezy</h1>
          {count > 0 && <button type="button" className="link min-h-11 text-[15px]" onClick={() => setTalk(NEW_TALK)}>Start over</button>}
        </div>
        <p className="mt-1 text-[15px] text-soft">Measured from {fromHere}. {!w.spot.live && <button type="button" className="link" onClick={() => w.locate()}>Use my location</button>}</p>
        {!count && (
          <div className="mt-5 pb-5">
            <p className="mb-2">Ask in English, Tagalog or a mix.</p>
            <ul>{EXAMPLES.map((e) => <li key={e} className="border-t border-line"><button type="button" onClick={() => send(e)} className="flex min-h-[52px] w-full items-center justify-between gap-3 text-left font-semibold">{e}<Icon name="next" size={20} /></button></li>)}</ul>
          </div>
        )}
        <ol aria-live="polite" className="mt-4 flex flex-col gap-6 pb-5">
          {talk.turns.map((t, i) => (
            <li key={t.id}>
              <p className="ml-auto w-fit max-w-[85%] rounded-2xl rounded-br-md bg-pale px-4 py-2.5 font-medium">{t.asked}</p>
              {t.got.length > 0 && <p className="mt-3 text-sm text-soft">{t.got.join(", ")}</p>}
              <p className={`text-[17px] font-medium leading-snug ${t.got.length ? "mt-1" : "mt-3"}`}>{t.text}</p>
              {t.pick && (
                <div className="mt-3">
                  <p className="text-[15px] text-soft">{showMeters(t.pick.meters)}. {describe(t.pick.cr, w.checks[t.pick.cr.id])}</p>
                  <div className="mt-2.5 flex gap-2">
                    <button type="button" className="btn flex-1 bg-salmon font-bold text-onsalmon" onClick={() => walkTo(t.pick!.cr.id, t.around ?? undefined)}>Get directions</button>
                    <button type="button" className="btn-line px-4" onClick={() => go(`place-${t.pick!.cr.id}`)}>Details</button>
                  </div>
                </div>
              )}
              {t.more.length > 0 && (
                <ul className="mt-3">{t.more.map((r) => <li key={r.cr.id}><button type="button" onClick={() => go(`place-${r.cr.id}`)} className="flex min-h-12 w-full items-center gap-3 border-t border-line text-left"><strong className="w-14 shrink-0 tabular-nums">{r.minutes} min</strong><span className="min-w-0 flex-1 truncate">{r.cr.name}</span><Icon name="next" size={18} /></button></li>)}</ul>
              )}
              {t.trip && <button type="button" className="btn mt-3 w-full bg-salmon font-bold text-onsalmon" onClick={() => openTrip(t.trip!)}>Show this trip</button>}
              {i === count - 1 && t.pick && <button type="button" className="link mt-2 min-h-11 text-[15px]" onClick={() => send("Another one")}>Another one</button>}
            </li>
          ))}
          {asking && <li role="status" className="text-soft">Opening the map of that place...</li>}
        </ol>
        <div ref={end} className="scroll-mb-24" />
      </div>
      <form onSubmit={(e) => { e.preventDefault(); send(text); }} className="sticky bottom-0 flex gap-2 border-t border-line bg-paper px-5 py-3 md:px-7">
        <input id="ask" aria-label="Your question" className="field flex-1" value={text} onChange={(e) => setText(e.target.value)} placeholder="Saan may malapit na CR?" autoComplete="off" enterKeyHint="send" maxLength={200} />
        <button type="submit" aria-label="Ask" disabled={!w.index} className="grid h-12 w-12 shrink-0 place-items-center rounded-xl bg-salmon text-onsalmon disabled:opacity-60"><Icon name="send" bold /></button>
      </form>
    </div>
  );
}
