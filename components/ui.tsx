"use client";

import { useEffect, useId, useState, type ReactNode } from "react";

const PATHS = {
  map: <><path d="M12 21s-7-6.2-7-11.5a7 7 0 0 1 14 0C19 14.8 12 21 12 21z" /><circle cx="12" cy="9.5" r="2.5" /></>,
  ask: <><path d="M4 5h16v11H11l-5 4v-4H4z" /><path d="M8 9h8M8 12h5" /></>,
  trip: <><circle cx="6" cy="18" r="2.5" /><circle cx="18" cy="6" r="2.5" /><path d="M8.5 18H15a3 3 0 0 0 0-6H9a3 3 0 0 1 0-6h6.5" /></>,
  saved: <path d="M6 4h12v16l-6-4.5L6 20z" />,
  settings: <><path d="M4 7h9M19 7h1M4 17h1M11 17h9" /><circle cx="16" cy="7" r="2.5" /><circle cx="8" cy="17" r="2.5" /></>,
  locate: <><circle cx="12" cy="12" r="6" /><path d="M12 2v4M12 18v4M2 12h4M18 12h4" /></>,
  back: <path d="M15 5l-7 7 7 7" />,
  next: <path d="M9 5l7 7-7 7" />,
  close: <path d="M6 6l12 12M18 6L6 18" />,
  send: <path d="M12 20V5M6 11l6-6 6 6" />,
  swap: <path d="M8 4v15M4 15l4 4 4-4M16 20V5M12 9l4-4 4 4" />,
};
export type IconName = keyof typeof PATHS;
export function Icon({ name, size = 24, bold }: { name: IconName; size?: number; bold?: boolean }) {
  return <svg aria-hidden="true" width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={bold ? 2.5 : 2} strokeLinecap="round" strokeLinejoin="round" className="shrink-0">{PATHS[name]}</svg>;
}

/** One choice out of a few. */
export function Choice<T extends string | number>({ label, options, value, onChange }: { label: string; options: { value: T; label: string }[]; value: T; onChange: (v: T) => void }) {
  return (
    <div role="group" aria-label={label} className="grid gap-0.5 rounded-xl bg-pale p-1" style={{ gridTemplateColumns: `repeat(${options.length}, minmax(0, 1fr))` }}>
      {options.map((o) => (
        <button key={o.value} type="button" aria-pressed={o.value === value} onClick={() => onChange(o.value)}
          className={`h-11 rounded-[9px] text-[15px] ${o.value === value ? "bg-salmon font-bold text-onsalmon" : "font-medium"}`}>{o.label}</button>
      ))}
    </div>
  );
}
export function Switch({ name, line, on, onChange }: { name: string; line?: string; on: boolean; onChange: (on: boolean) => void }) {
  return (
    <button type="button" role="switch" aria-checked={on} onClick={() => onChange(!on)} className="flex min-h-16 w-full items-center gap-4 border-b border-line py-2 text-left">
      <span className="flex-1"><strong className="block leading-tight">{name}</strong>{line && <span className="text-sm text-soft">{line}</span>}</span>
      <span aria-hidden="true" className="relative h-8 w-[52px] shrink-0 rounded-full" style={{ background: on ? "#c92f40" : "#a98a88" }}>
        <span className="absolute top-[3px] h-[26px] w-[26px] rounded-full bg-white transition-[left]" style={{ left: on ? 23 : 3 }} />
      </span>
    </button>
  );
}
export function Row({ title, line, onClick, href }: { title: string; line?: string; onClick?: () => void; href?: string }) {
  const body = <><span className="min-w-0 flex-1"><strong className="block leading-snug">{title}</strong>{line && <span className="block text-[15px] text-soft">{line}</span>}</span><Icon name="next" size={20} /></>;
  const cls = "flex min-h-[60px] w-full items-center gap-3 border-b border-line py-2 text-left";
  return href ? <a href={href} className={cls} {...(href.startsWith("http") && { target: "_blank", rel: "noreferrer" })}>{body}</a> : <button type="button" onClick={onClick} className={cls}>{body}</button>;
}
export function RoundButton({ icon, label, onClick }: { icon: IconName; label: string; onClick: () => void }) {
  return <button type="button" aria-label={label} onClick={onClick} className="grid h-11 w-11 shrink-0 place-items-center rounded-full bg-pale"><Icon name={icon} size={20} bold /></button>;
}
export function Section({ title, children }: { title: string; children: ReactNode }) {
  const id = useId();
  return <section aria-labelledby={id}><h2 id={id} className="mb-2 text-lg font-bold leading-tight">{title}</h2>{children}</section>;
}
/** Copies text and says so. Falls back to a box to copy from by hand. */
export function CopyButton({ text, label, className = "btn-line w-full" }: { text: () => string; label: string; className?: string }) {
  const [state, setState] = useState<"" | "done" | "manual">("");
  useEffect(() => { if (state !== "done") return; const t = setTimeout(() => setState(""), 2500); return () => clearTimeout(t); }, [state]);
  return (
    <>
      <button type="button" className={className} onClick={() => { Promise.resolve().then(() => navigator.clipboard.writeText(text())).then(() => setState("done")).catch(() => setState("manual")); }}>
        <span aria-live="polite">{state === "done" ? "Copied" : label}</span>
      </button>
      {state === "manual" && <textarea readOnly aria-label="Copy this" value={text()} onFocus={(e) => e.target.select()} className="field mt-2 h-24 py-3 text-sm" />}
    </>
  );
}
