"use client";

import { useState } from "react";
import { Chip, Choice, CopyButton, Row, RoundButton, Switch } from "@/components/ui";
import { minutesFor } from "@/lib/geo";
import { describe, KINDS, match, NEED_KEYS, NEED_LABEL, NO_NEEDS } from "@/lib/restrooms";
import { pack, type Shared } from "@/lib/share";
import type { Amenity, Check, Fee, Kind, LatLon, NeedKey, Restroom, SavedTrip } from "@/lib/types";
import type { Store } from "@/hooks/use-weezy";
import { shareLink } from "./Place";

const noteLine = (c: Check): string => {
  const parts = [c.stars && `${c.stars} of 5`, c.water === true && "has water", c.water === false && "no water", c.here === false && "closed", c.note].filter(Boolean);
  return parts.join(", ") || "Checked";
};

export function Saved({ w, go, openTrip }: { w: Store; go: (to: string) => void; openTrip: (t: SavedTrip) => void }) {
  const [tab, setTab] = useState<"places" | "notes" | "trips">("places");
  const mine = w.mine.filter((c) => !w.saved.includes(c.id));
  const places = [...w.saved.map((id) => w.byId.get(id)).filter((c): c is Restroom => !!c), ...mine];
  const noted = Object.entries(w.checks).map(([id, check]) => ({ cr: w.byId.get(id), check })).filter((n): n is { cr: Restroom; check: Check } => !!n.cr).sort((a, b) => b.check.at - a.check.at);
  const empty = { places: "Nothing saved yet. Open a restroom and press Save.", notes: "No notes yet. After a visit, open the restroom and say what you found.", trips: "No trips yet. Plan one and press Save this trip." }[tab];
  const count = { places: places.length, notes: noted.length, trips: w.trips.length }[tab];
  return (
    <div className="flex flex-col gap-4 p-5 md:p-7">
      <h1 className="h-title">Saved</h1>
      <Choice label="What to show" value={tab} onChange={setTab} options={[{ value: "places", label: "Places" }, { value: "notes", label: "My notes" }, { value: "trips", label: "Trips" }]} />
      {!count && <p className="py-3 text-soft">{empty}</p>}
      <div>
        {tab === "places" && places.map((c) => <Row key={c.id} title={c.name} line={describe(c, w.checks[c.id])} onClick={() => go(`place-${c.id}`)} />)}
        {tab === "notes" && noted.map(({ cr, check }) => <Row key={cr.id} title={cr.name} line={noteLine(check)} onClick={() => go(`place-${cr.id}`)} />)}
        {tab === "trips" && w.trips.map((t) => <Row key={`${t.from.name}>${t.to.name}`} title={`${t.from.name} to ${t.to.name}`} line={`${t.minutes} min. ${t.advice}`} onClick={() => openTrip(t)} />)}
      </div>
      {tab === "places" && places.length > 0 && (
        <div className="rounded-2xl bg-pale p-5">
          <strong className="text-lg">Send your list to a friend</strong>
          <p className="mb-3 mt-1 text-[15px]">The link itself carries your places and notes. Nothing is uploaded.</p>
          <CopyButton label="Copy link" className="btn-main w-full" text={() => shareLink(pack(places, w.checks, true))} />
        </div>
      )}
      <button type="button" onClick={() => go("add")} className="btn-line w-full">Add a restroom</button>
    </div>
  );
}

export function Received({ w, shared, close }: { w: Store; shared: Shared | null; close: () => void }) {
  if (!shared) return <div className="flex flex-col gap-4 p-5 md:p-7"><h1 className="h-title">This link does not work</h1><p>Part of it may be missing. Ask your friend to copy it again.</p><button type="button" className="btn-main" onClick={close}>Open the map</button></div>;
  const n = shared.restrooms.length;
  const add = () => {
    const fresh = shared.restrooms.filter((r) => !w.byId.has(r.id));
    w.setMine((old) => [...old, ...fresh]);
    w.setSaved((old) => [...shared.restrooms.map((r) => r.id).filter((id) => !old.includes(id)), ...old]);
    w.setChecks((old) => ({ ...Object.fromEntries(Object.entries(shared.notes).map(([id, note]) => [id, { at: Date.now(), note: `From a friend: ${note}`.slice(0, 200) }])), ...old }));
    close();
  };
  return (
    <div className="flex flex-col gap-4 p-5 md:p-7">
      <h1 className="h-title">{n === 1 ? "A friend sent you a restroom" : `A friend sent you ${n} restrooms`}</h1>
      <div>{shared.restrooms.map((r) => <div key={r.id} className="border-b border-line py-3"><strong className="block">{r.name}</strong><span className="text-[15px] text-soft">{describe(w.byId.get(r.id) ?? r)}{shared.notes[r.id] ? `. “${shared.notes[r.id]}”` : ""}</span></div>)}</div>
      <button type="button" className="btn-main" onClick={add}>{n === 1 ? "Save it" : "Save them"}</button>
      <button type="button" className="link min-h-11" onClick={close}>Not now</button>
    </div>
  );
}

const HELP: Record<NeedKey, string> = { free: "Hide places that charge", bidet: "For washing up", tissue: "Provided inside", soap: "At the sink", wheelchair: "Step-free entry and a wide door", baby: "A table or a clean counter", aircon: "Cool inside", open24: "Any time of the day or night" };
export function NeedsForm({ w, back }: { w: Store; back: () => void }) {
  const { needs } = w;
  const near = w.search(w.from, 60, { ...needs, unknown: true });
  const list = [...near.within, ...near.beyond];
  const sure = list.filter((r) => match(r.cr, needs, w.checks[r.cr.id]) === "yes").length;
  const n = needs.unknown ? list.length : sure;
  return (
    <div className="flex flex-col gap-3 p-5 md:p-7">
      <div className="flex items-center justify-between"><h1 className="h-title">Filters</h1><RoundButton icon="close" label="Close" onClick={back} /></div>
      <p className="text-soft">Weezy remembers this and uses it every time.</p>
      <div>
        <div className="mb-2 font-bold">Kind of place</div>
        <div role="group" aria-label="Kind of place" className="mb-4 flex flex-wrap gap-1.5">
          {KINDS.map(({ kind, label }) => { const on = !!needs.kinds?.includes(kind); return <Chip key={kind} on={on} icon={kind} label={label} onClick={() => w.setNeeds((o) => ({ ...o, kinds: on ? o.kinds.filter((k) => k !== kind) : [...(o.kinds ?? []), kind] }))} />; })}
        </div>
        {NEED_KEYS.map((k) => <Switch key={k} name={NEED_LABEL[k]} line={HELP[k]} on={needs[k]} onChange={(on) => w.setNeeds((o) => ({ ...o, [k]: on }))} />)}
        <Switch name="Include places with missing info" line="Most restrooms have some. You may need to ask." on={needs.unknown} onChange={(on) => w.setNeeds((o) => ({ ...o, unknown: on }))} />
      </div>
      <p role="status" className="mt-2 text-center text-[15px]">{sure} {sure === 1 ? "is" : "are"} sure to match around {w.spot.live ? "you" : w.spot.name}</p>
      <button type="button" className="btn-main" onClick={back}>{n ? `Show ${n} ${n === 1 ? "restroom" : "restrooms"}` : "Nothing matches, go back"}</button>
      <button type="button" className="link min-h-11" onClick={() => w.setNeeds(NO_NEEDS)}>Clear all</button>
    </div>
  );
}

const THINGS: { key: Amenity; label: string }[] = [{ key: "tissue", label: "Tissue" }, { key: "bidet", label: "Bidet" }, { key: "soap", label: "Soap" }, { key: "wheelchair", label: "Wheelchair access" }, { key: "baby", label: "Baby changing" }, { key: "aircon", label: "Air-conditioned" }];
export function Add({ w, at, back, done }: { w: Store; at: LatLon; back: () => void; done: (id: string) => void }) {
  const [name, setName] = useState("");
  const [fee, setFee] = useState<Fee>("free");
  const [has, setHas] = useState<Amenity[]>([]);
  const [kind, setKind] = useState<Kind>("other");
  const [tried, setTried] = useState(false);
  const chip = (on: boolean) => `h-11 rounded-xl border-[1.5px] px-4 font-semibold ${on ? "border-ink bg-pale" : "border-field"}`;
  const missing = tried && name.trim().length < 2;
  return (
    <form className="flex flex-col gap-5 p-5 md:p-7" onSubmit={(e) => {
      e.preventDefault();
      setTried(true);
      if (name.trim().length < 2) return;
      const id = `me-${Date.now()}`;
      w.setMine((old) => [...old, { id, name: name.trim().slice(0, 80), area: w.nameOf(at), lat: at.lat, lon: at.lon, fee, amenities: has, kind, source: "me" }]);
      done(id);
    }}>
      <div className="flex items-center justify-between"><h1 className="h-title">Add a restroom</h1><RoundButton icon="close" label="Close" onClick={back} /></div>
      <p className="-mt-2 text-soft">Move the map until the pin is on the door. It is near {w.nameOf(at)}, {minutesFor(w.reach.to(at)?.meters ?? 1e5, w.settings.pace) < 60 ? "close to you" : "far from your start"}.</p>
      <div><label htmlFor="name" className="mb-1.5 block font-bold">Name of the place</label><input id="name" className="field" value={name} maxLength={80} onChange={(e) => setName(e.target.value)} placeholder="Shell, Quezon Avenue" aria-invalid={missing} aria-describedby={missing ? "name-help" : undefined} />{missing && <p id="name-help" role="alert" className="mt-1.5 text-[15px] font-semibold text-red">Type the name of the place first.</p>}</div>
      <div role="group" aria-label="Do they charge?"><div className="mb-1.5 font-bold">Do they charge?</div><div className="grid grid-cols-3 gap-2">{([["free", "Free"], ["paid", "Paid"], ["unknown", "Not sure"]] as const).map(([v, l]) => <button key={v} type="button" aria-pressed={fee === v} className={`${chip(fee === v)} px-1`} onClick={() => setFee(v)}>{l}</button>)}</div></div>
      <div role="group" aria-label="What kind of place is it?"><div className="mb-1.5 font-bold">What kind of place is it?</div><div className="flex flex-wrap gap-1.5">{KINDS.map((k) => <Chip key={k.kind} on={kind === k.kind} icon={k.kind} label={k.label} onClick={() => setKind(k.kind)} />)}</div></div>
      <div role="group" aria-label="What is inside?"><div className="mb-1.5 font-bold">What is inside?</div><div className="flex flex-wrap gap-2">{THINGS.map((t) => { const on = has.includes(t.key); return <button key={t.key} type="button" aria-pressed={on} className={chip(on)} onClick={() => setHas(on ? has.filter((x) => x !== t.key) : [...has, t.key])}>{t.label}</button>; })}</div></div>
      <button type="submit" className="btn-main">Save on this device</button>
      <p className="text-[15px] text-soft">Only you will see it. To share it with everyone, <a className="link" target="_blank" rel="noreferrer" href={`https://www.openstreetmap.org/note/new#map=19/${at.lat.toFixed(5)}/${at.lon.toFixed(5)}`}>leave a note on OpenStreetMap</a>.</p>
    </form>
  );
}
