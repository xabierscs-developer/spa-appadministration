import { es } from "./es";

export type Key = keyof typeof es;
type Catalog = Record<Key, string>;

const catalogs: Record<string, Catalog> = { es };
let current = "es";

export const locales = Object.keys(catalogs);
export const getLocale = () => current;
export function setLocale(locale: string) {
  if (catalogs[locale]) { current = locale; document.documentElement.lang = locale; }
}

export function t(key: Key, params?: Record<string, string | number>): string {
  const template = catalogs[current]?.[key] ?? es[key] ?? key;
  if (!params) return template;
  return template.replace(/\{(\w+)\}/g, (_, name: string) => String(params[name] ?? `{${name}}`));
}
