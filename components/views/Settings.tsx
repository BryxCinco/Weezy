"use client";

import { useRef, useState } from "react";
import { Choice, CopyButton, Row, Section, Switch } from "@/components/ui";
import { reloadStored } from "@/hooks/use-stored";
import type { Store } from "@/hooks/use-weezy";
import { keysAround } from "@/lib/areas";
import { deleteData, exportData, importData } from "@/lib/backup";
import { minutesFor } from "@/lib/geo";
import { KINDS, NEED_KEYS, NEED_LABEL } from "@/lib/restrooms";

export function Settings({ w, go }: { w: Store; go: (to: string) => void }) {
  const { settings: s, setSettings } = w;
  const set = (change: Partial<typeof s>) => setSettings((o) => ({ ...o, ...change }));
  const [open, setOpen] = useState<"" | "save" | "restore">("");
  const [erase, setErase] = useState(0);
  const [message, setMessage] = useState("");
  const [pasted, setPasted] = useState("");
  const [saving, setSaving] = useState<"" | "busy" | "done" | "failed">("");
  const areaKeys = w.index ? keysAround(w.index, [w.from], 25_000) : [];
  const areaKb = areaKeys.reduce((n, k) => n + (w.index?.cells[k] ?? 0), 0);
  const saveArea = () => { setSaving("busy"); void w.loadKeys(areaKeys).then((ok) => setSaving(ok ? "done" : "failed")); };
  const file = useRef<HTMLInputElement>(null);
  const wants = [...KINDS.filter((k) => w.needs.kinds?.includes(k.kind)).map((k) => k.label), ...NEED_KEYS.filter((k) => w.needs[k]).map((k) => NEED_LABEL[k])].join(", ");
  const restore = (text: string) => { const ok = importData(text); if (ok) { reloadStored(); setOpen(""); setPasted(""); } setMessage(ok ? "Your copy is back." : "That is not a copy from Weezy. Nothing was changed."); };
  const download = () => {
    const url = URL.createObjectURL(new Blob([exportData()], { type: "application/json" }));
    const a = document.createElement("a");
    a.href = url; a.download = "weezy-copy.json"; a.click();
    setTimeout(() => URL.revokeObjectURL(url), 5000);
  };
  return (
    <div className="mx-auto w-full max-w-[1080px] p-5 md:px-7 md:py-11">
      <h1 className="mb-7 text-[32px] font-extrabold leading-tight tracking-[-0.01em] md:text-[44px]">Settings</h1>
      <div className="grid items-start gap-x-[72px] gap-y-8 md:grid-cols-2">
        <div className="flex flex-col gap-8">
          <Section title="How fast do you walk?">
            <Choice label="Walking pace" value={s.pace} onChange={(pace) => set({ pace })} options={[{ value: "slow", label: "Slow" }, { value: "normal", label: "Normal" }, { value: "fast", label: "Fast" }]} />
            <p className="mt-2 text-[15px] text-soft">A 600 m walk takes {minutesFor(600, s.pace)} min.</p>
          </Section>
          <Section title="Open directions in">
            <Choice label="Directions app" value={s.directions} onChange={(directions) => set({ directions })} options={[{ value: "weezy", label: "Weezy" }, { value: "google", label: "Google" }, { value: "waze", label: "Waze" }, { value: "apple", label: "Apple" }]} />
          </Section>
          <Section title="Colors">
            <Choice label="Colors" value={s.look} onChange={(look) => set({ look })} options={[{ value: "light", label: "Light" }, { value: "dark", label: "Dark" }, { value: "auto", label: "Auto" }]} />
          </Section>
          <div>
            <Switch name="Vibrate" line="Before each turn and when you arrive. Not on iPhone." on={s.buzz} onChange={(buzz) => set({ buzz })} />
            <Switch name="Read directions aloud" line="Uses the voice of your device" on={s.voice} onChange={(voice) => set({ voice })} />
            <Switch name="Detailed online map" line={s.onlineMap ? "Shows buildings and shops. Uses data." : "Off. The street map on your device is used."} on={s.onlineMap} onChange={(onlineMap) => set({ onlineMap })} />
            <button type="button" disabled={!w.index || saving === "busy"} onClick={saveArea} className="flex min-h-[68px] w-full items-center border-b border-line py-2 text-left"><span aria-live="polite"><strong className="block leading-tight">{saving === "busy" ? "Saving..." : "Save this area for offline"}</strong><span className="text-sm text-soft">{saving === "done" ? `Saved. Weezy works offline around ${w.spot.name}.` : saving === "failed" ? "It did not finish. Check your internet and try again." : `25 km around ${w.spot.name}, about ${Math.max(1, Math.round(areaKb / 1024))} MB`}</span></span></button>
          </div>
        </div>
        <div className="flex flex-col gap-8">
          <Row title="My filters" line={wants || "Anything will do"} onClick={() => go("needs")} />
          <Section title="Your data">
            <p className="mb-1 text-[15px] text-soft">Your places, notes and settings live only in this browser. Save a copy before you change devices.</p>
            <Row title="Save a copy" line="A small file you can keep" onClick={() => { setMessage(""); setOpen(open === "save" ? "" : "save"); }} />
            {open === "save" && <div className="grid grid-cols-2 gap-2 py-3"><button type="button" className="btn-line px-2" onClick={download}>Download file</button><div><CopyButton label="Copy as text" text={exportData} className="btn-line w-full px-2" /></div></div>}
            <Row title="Bring back a copy" onClick={() => { setMessage(""); setOpen(open === "restore" ? "" : "restore"); }} />
            {open === "restore" && (
              <div className="flex flex-col gap-2 py-3">
                <input ref={file} type="file" accept="application/json,.json" className="hidden" aria-label="Copy file" onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ""; f?.text().then(restore).catch(() => setMessage("That file could not be opened.")); }} />
                <button type="button" className="btn-line" onClick={() => file.current?.click()}>Choose a file</button>
                <textarea id="pasted" aria-label="Or paste the text" placeholder="Or paste the text here" value={pasted} onChange={(e) => setPasted(e.target.value)} className="field h-20 py-3" />
                <button type="button" disabled={!pasted.trim()} className="btn-line disabled:opacity-50" onClick={() => restore(pasted)}>Use this text</button>
              </div>
            )}
            <button type="button" className="min-h-14 w-full text-left font-bold text-red" onClick={() => {
              if (!erase) { setErase(1); setMessage(""); return; }
              deleteData(); reloadStored(); setErase(0); setMessage("Everything is deleted from this browser.");
            }}>{erase ? "Tap again to delete everything" : "Delete everything"}</button>
            <p role="status" className="font-semibold">{message}</p>
          </Section>
          <div><Row title="Privacy" onClick={() => go("privacy")} /><Row title="Help and support" onClick={() => go("help")} /><Row title="About the map and data" line="OpenStreetMap, CARTO" onClick={() => go("about")} /></div>
        </div>
      </div>
    </div>
  );
}
