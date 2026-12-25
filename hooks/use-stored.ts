import { useCallback, useEffect, useState } from "react";

const listeners = new Set<() => void>();
/** Lets every screen reload its values after an import or a delete. */
export const reloadStored = () => listeners.forEach((f) => f());

/** State that stays on this device. Works as normal state when storage is blocked. */
export function useStored<T extends object>(key: string, initial: T): [T, (next: T | ((old: T) => T)) => void, boolean] {
  const [value, setValue] = useState<T>(initial);
  const [ready, setReady] = useState(false);
  useEffect(() => {
    const load = () => {
      let next = initial;
      try {
        const saved: unknown = JSON.parse(localStorage.getItem(`weezy.${key}`) ?? "null");
        if (saved && typeof saved === "object" && Array.isArray(saved) === Array.isArray(initial)) next = (Array.isArray(initial) ? saved : { ...initial, ...saved }) as T;
      } catch { /* blocked or broken storage: start fresh */ }
      setValue(next);
      setReady(true);
    };
    load();
    listeners.add(load);
    return () => { listeners.delete(load); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);
  const save = useCallback((next: T | ((old: T) => T)) => {
    setValue((old) => {
      const v = typeof next === "function" ? next(old) : next;
      try { localStorage.setItem(`weezy.${key}`, JSON.stringify(v)); } catch { /* keeps working until the page closes */ }
      return v;
    });
  }, [key]);
  return [value, save, ready];
}
