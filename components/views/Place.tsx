"use client";

import { useState } from "react";
import { mapsLink } from "./Walk";
import { CopyButton, RoundButton, Section } from "@/components/ui";
import { meters, showMeters, minutesFor } from "@/lib/geo";
import { fact, feeText, KINDS, NEED_KEYS, NEED_LABEL } from "@/lib/restrooms";
import { pack } from "@/lib/share";
import type { Check, NeedKey, Restroom } from "@/lib/types";
import type { Store } from "@/hooks/use-weezy";

export const shareLink = (code: string) => `${location.origin}${location.pathname}#get-${code}`;
const STAR = "M12 3l2.8 5.9 6.4.8-4.7 4.5 1.2 6.4L12 17.5l-5.7 3.1 1.2-6.4-4.7-4.5 6.4-.8z";
const ASKS: { key: NeedKey | "water"; label: string }[] = [{ key: "water", label: "Running water" }, ...NEED_KEYS.map((key) => ({ key, label: NEED_LABEL[key] }))];

export function Place({ w, cr, back, walkTo }: { w: Store; cr: Restroom; back: () => void; walkTo: (id: string) => void }) {
  const check: Check | undefined = w.checks[cr.id];
  const walk = w.reach.to(cr);
  const saved = w.saved.includes(cr.id);
  const [asked, setAsked] = useState(false);
  const link = () => shareLink(pack([cr], w.checks, false));
  const yesNo = (on: boolean) => `h-11 min-w-[60px] rounded-xl border-[1.5px] font-semibold ${on ? "border-ink bg-pale" : "border-field"}`;
  const free = fact(cr, "free", check);
  const about = [KINDS.find((k) => k.kind === cr.kind && k.kind !== "other")?.label, cr.customers && "For customers of the place", cr.urinal ? "Urinals only" : cr.only && `For ${cr.only} only`, cr.open24 && "Open 24 hours"].filter(Boolean).join(". ");
  const day = check ? new Date(check.at).toLocaleDateString("en-PH", { day: "numeric", month: "short" }) : "";
  return (
    <div className="flex flex-col gap-7 p-5 md:p-7">
      <div>
        <div className="flex items-center justify-between"><RoundButton icon="back" label="Back" onClick={back} /><button type="button" aria-pressed={saved} onClick={() => w.toggleSaved(cr.id)} className={`h-11 rounded-full px-5 font-bold ${saved ? "bg-salmon text-onsalmon" : "bg-pale"}`}>{saved ? "Saved" : "Save"}</button></div>
        <h1 className="h-title mt-4">{cr.name}</h1>
        {cr.area && !cr.name.includes(cr.area) && <p className="mt-1 text-soft">{cr.area}</p>}
        <p className="mt-2 font-semibold">{walk ? `${minutesFor(walk.meters, w.settings.pace)} min walk, ${showMeters(walk.meters)}. ` : `${showMeters(meters(w.from, cr))} away in a straight line, too far to walk. `}<span className={free ? "text-free" : ""}>{free === null ? "Fee unknown." : free ? "Free to use." : `${feeText(cr, check)}.`}</span></p>
        {about && <p className="mt-1 text-soft">{about}.</p>}
        <div className="mt-4 flex gap-2">
          {walk ? <button type="button" className="btn-main flex-1" onClick={() => walkTo(cr.id)}>Get directions</button> : <a className="btn-main flex-1" target="_blank" rel="noreferrer" href={mapsLink("google", cr)}>Open in Google Maps</a>}
          <div className="w-28"><CopyButton label="Share" text={link} className="btn-line h-[54px] w-full px-2" /></div>
        </div>
      </div>
      <Section title="Is it still here?">
        <p className="mb-2.5 text-[15px] text-soft" role="status">{check?.here === true ? `You confirmed it on ${day}.` : check?.here === false ? "Hidden from your results for 12 hours." : cr.source === "me" ? "You added this one." : cr.source === "osm" ? "Listed on OpenStreetMap. You have not checked it yet." : "Picked by hand. You have not checked it yet."}</p>
        <div className="grid grid-cols-2 gap-2">
          <button type="button" aria-pressed={check?.here === true} className={yesNo(check?.here === true)} onClick={() => w.note(cr.id, { here: check?.here === true ? undefined : true })}>Yes, still here</button>
          <button type="button" aria-pressed={check?.here === false} className={yesNo(check?.here === false)} onClick={() => w.note(cr.id, { here: check?.here === false ? undefined : false })}>Closed or gone</button>
        </div>
      </Section>
      <Section title="What is inside">
        {ASKS.map(({ key, label }) => {
          const own = check?.[key];
          const listed = key === "water" || own !== undefined ? null : fact(cr, key);
          return (
            <div key={key} className="flex min-h-[60px] items-center gap-2 border-t border-line">
              <div className="flex-1"><span className="font-medium">{label}</span>{listed !== null && <span className="block text-sm text-soft">Listed: {listed ? "yes" : "no"}</span>}</div>
              {[true, false].map((v) => <button key={String(v)} type="button" aria-label={`${label}, ${v ? "yes" : "no"}`} aria-pressed={own === v} className={yesNo(own === v)} onClick={() => w.note(cr.id, { [key]: own === v ? undefined : v })}>{v ? "Yes" : "No"}</button>)}
            </div>
          );
        })}
      </Section>
      <Section title="How clean was it?">
        <div role="group" aria-label="Your rating" className="-ml-2 flex">
          {[1, 2, 3, 4, 5].map((n) => (
            <button key={n} type="button" aria-label={`${n} of 5`} aria-pressed={check?.stars === n} className="grid h-12 w-12 place-items-center" onClick={() => w.note(cr.id, { stars: check?.stars === n ? undefined : n })}>
              <svg aria-hidden="true" width="32" height="32" viewBox="0 0 24 24" fill={n <= (check?.stars ?? 0) ? "var(--salmon)" : "none"} stroke="currentColor" strokeWidth="1.6" strokeLinejoin="round"><path d={STAR} /></svg>
            </button>
          ))}
        </div>
        <label htmlFor="note" className="mb-1.5 mt-3 block font-bold">A note for next time</label>
        <textarea id="note" maxLength={200} defaultValue={check?.note ?? ""} onBlur={(e) => { const note = e.target.value.trim(); if (note !== (check?.note ?? "")) w.note(cr.id, { note: note || undefined }); }} placeholder="2nd floor, beside the food court" className="field h-20 resize-none py-3" />
        <p className="mt-2 text-[15px] text-soft">Saved on this device. Only you see it.</p>
      </Section>
      {cr.source === "me" ? (
        <button type="button" className="min-h-12 text-left font-bold text-red" onClick={() => {
          if (!asked) { setAsked(true); return; }
          back();
          w.setMine((old) => old.filter((c) => c.id !== cr.id));
          w.setSaved((old) => old.filter((id) => id !== cr.id));
        }}>{asked ? "Tap again to delete this restroom" : "Delete this restroom"}</button>
      ) : (
        <p className="text-[15px] text-soft">Wrong for everyone? <a className="link" target="_blank" rel="noreferrer" href={`https://www.openstreetmap.org/note/new#map=19/${cr.lat}/${cr.lon}`}>Tell OpenStreetMap</a></p>
      )}
    </div>
  );
}
