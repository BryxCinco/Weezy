"use client";

import { useId, useMemo, useState } from "react";
import { plain } from "@/lib/ask";
import type { Place } from "@/lib/types";
import type { Store } from "@/hooks/use-weezy";
import { Icon } from "./ui";

interface Props { w: Store; label: string; value: string; onPick: (p: Place) => void; onLocate?: () => void; onMap?: () => void }

/** Type a landmark, a restroom or a street. Searches the stored data, so it works offline. */
export function PlacePicker({ w, label, value, onPick, onLocate, onMap }: Props) {
  const id = useId();
  const [text, setText] = useState<string | null>(null);
  const [mark, setMark] = useState(0);
  const open = text !== null;
  const options = useMemo<Place[]>(() => {
    if (text === null) return [];
    const q = plain(text);
    const { places } = w.country;
    if (!q) return places.filter((p) => p.also && p.o === undefined).slice(0, 6);
    // Names that start with the text first, then cities before small places
    const known = places.flatMap((p) => { const at = Math.min(...[p.name, ...(p.also ?? [])].map((n) => { const i = ` ${plain(n)}`.indexOf(` ${q}`); return i < 0 ? 99 : i; })); return at === 99 ? [] : [{ p, rank: (at ? 10 : 0) + (p.o ?? 2) }]; }).sort((a, b) => a.rank - b.rank).slice(0, 8).map((o) => o.p);
    const crs = w.all.filter((c) => !c.name.startsWith("Restroom") && plain(c.name).includes(q)).slice(0, 4);
    return [...known, ...crs, ...w.streets(text, 8)].filter((p, i, a) => a.findIndex((o) => o.name === p.name) === i).slice(0, 8);
  }, [text, w]);
  const choose = (p: Place) => { onPick({ name: p.name, lat: p.lat, lon: p.lon }); setText(null); (document.activeElement as HTMLElement | null)?.blur(); };

  return (
    <div className="relative" onBlur={(e) => { if (!e.currentTarget.contains(e.relatedTarget)) setText(null); }}>
      <label htmlFor={id} className="mb-1.5 block text-sm font-semibold">{label}</label>
      <div className="relative">
        <input id={id} role="combobox" aria-expanded={open} aria-controls={`${id}-list`} aria-autocomplete="list" autoComplete="off" enterKeyHint="search"
          aria-activedescendant={open && options[mark] ? `${id}-${mark}` : undefined}
          className={`field font-medium ${onLocate ? "pr-14" : ""}`} value={text ?? value} placeholder="City, landmark or street"
          onFocus={() => { setText(""); setMark(0); }} onChange={(e) => { setText(e.target.value); setMark(0); }}
          onKeyDown={(e) => {
            if (e.key === "ArrowDown") { e.preventDefault(); setMark((m) => Math.min(options.length - 1, m + 1)); }
            if (e.key === "ArrowUp") { e.preventDefault(); setMark((m) => Math.max(0, m - 1)); }
            if (e.key === "Enter" && options[mark]) { e.preventDefault(); choose(options[mark]); }
            if (e.key === "Escape") e.currentTarget.blur();
          }} />
        {onLocate && <button type="button" aria-label="Use my location" onClick={() => { setText(null); onLocate(); }} className="absolute right-0.5 top-0.5 grid h-11 w-11 place-items-center rounded-lg text-red"><Icon name="locate" size={22} /></button>}
      </div>
      {open && (
        <div className="absolute inset-x-0 top-full z-30 mt-1 max-h-72 overflow-y-auto rounded-xl border-[1.5px] border-field bg-paper">
          <ul id={`${id}-list`} role="listbox" aria-label={label}>
            {options.map((p, i) => (
              <li key={p.name} id={`${id}-${i}`} role="option" aria-selected={i === mark} tabIndex={-1} onMouseDown={(e) => e.preventDefault()} onClick={() => choose(p)}
                className={`flex min-h-12 cursor-pointer items-center px-4 py-2 font-medium ${i === mark ? "bg-pale" : ""}`}>{p.name}</li>
            ))}
          </ul>
          {!options.length && <p className="px-4 py-3 text-soft">No place with that name. Try a street or a mall.</p>}
          {onMap && <button type="button" onMouseDown={(e) => e.preventDefault()} onClick={() => { setText(null); onMap(); }} className="link min-h-12 w-full border-t border-line px-4 text-left">Point to it on the map</button>}
        </div>
      )}
    </div>
  );
}
