import { useCallback, useEffect, useState } from "react";
import { flushSync } from "react-dom";

export type ThemePref = "system" | "light" | "dark";
const KEY = "console.theme";

export const readTheme = (): ThemePref => {
  try {
    const value = localStorage.getItem(KEY);
    return value === "light" || value === "dark" ? value : "system";
  } catch { return "system"; }
};

export function applyTheme(pref: ThemePref) {
  const root = document.documentElement;
  if (pref === "system") delete root.dataset.theme;
  else root.dataset.theme = pref;
  try {
    if (pref === "system") localStorage.removeItem(KEY);
    else localStorage.setItem(KEY, pref);
  } catch { /* sin almacenamiento: el tema no persiste */ }
}

export const prefersReducedMotion = () => typeof matchMedia === "function" && matchMedia("(prefers-reduced-motion: reduce)").matches;

/** Ejecuta una actualización de DOM/estado dentro de una View Transition si el navegador la soporta. */
export function withViewTransition(update: () => void) {
  const start = (document as Document & { startViewTransition?: (cb: () => void) => unknown }).startViewTransition;
  if (typeof start !== "function" || prefersReducedMotion()) { update(); return; }
  start.call(document, () => flushSync(update));
}

export function useTheme(): [ThemePref, (pref: ThemePref) => void] {
  const [pref, setPrefState] = useState<ThemePref>(readTheme);
  useEffect(() => applyTheme(pref), [pref]);
  const setPref = useCallback((next: ThemePref) => withViewTransition(() => { applyTheme(next); setPrefState(next); }), []);
  return [pref, setPref];
}
