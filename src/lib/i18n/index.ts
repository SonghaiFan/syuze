import { enOverrides, zh } from "./catalog";

export type Locale = "en" | "zh";
export type Vars = Record<string, string | number>;
export const LOCALES: Locale[] = ["en", "zh"];
export const LOCALE_COOKIE = "syuze-locale";

export function normalizeLocale(value?: string | null): Locale | null {
  const v = value?.toLowerCase();
  return v?.startsWith("zh") ? "zh" : v?.startsWith("en") ? "en" : null;
}

// English is the key. `zh` maps English -> Chinese; `en` is its inverse so strings that are
// rendered in either language (vendored canvas chrome) can be flipped to the active locale.
const en: Record<string, string> = { ...Object.fromEntries(Object.entries(zh).map(([k, v]) => [v, k])), ...enOverrides };

// Entries containing {name} act as patterns, so "Revision 3" matches "Revision {n}".
const compile = (map: Record<string, string>) => Object.keys(map).filter(k => k.includes("{")).map(key => {
  const names: string[] = [];
  const source = key.split(/\{(\w+)\}/).map((part, i) => i % 2 ? (names.push(part), part === "n" || part === "total" ? "(\\d+)" : "(.+?)") : part.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")).join("");
  return { key, names, re: new RegExp(`^${source}$`, "s") };
});
const patterns = { zh: compile(zh), en: compile(en) };

const fill = (template: string, vars?: Vars) => vars ? template.replace(/\{(\w+)\}/g, (m, name) => name in vars ? String(vars[name]) : m) : template;

/** Translate `key` (English source text, or a rendered string) into `locale`; unknown text is returned as is. */
export function translate(locale: Locale, key: string, vars?: Vars): string {
  const map = locale === "zh" ? zh : en;
  const exact = map[key];
  if (exact !== undefined) return fill(exact, vars);
  if (!vars) for (const { key: template, names, re } of patterns[locale]) {
    const match = re.exec(key);
    if (match) return fill(map[template], Object.fromEntries(names.map((name, i) => [name, translate(locale, match[i + 1])])));
  }
  if (!vars) {
    // "3. Trials" and "陈远舟 · Trials": translate the parts that are catalog entries.
    const numbered = /^(\d+\.\s+)(.+)$/.exec(key);
    if (numbered) return numbered[1] + translate(locale, numbered[2]);
    if (key.includes(" · ")) {
      const parts = key.split(" · ").map(part => translate(locale, part));
      return parts.join(" · ");
    }
  }
  return fill(key, vars);
}
