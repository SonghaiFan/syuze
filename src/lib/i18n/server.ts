import { cookies, headers } from "next/headers";
import { LOCALE_COOKIE, normalizeLocale, type Locale } from "./index";

/** The visitor's locale: saved choice first, then the browser's Accept-Language, else English. */
export async function getLocale(): Promise<Locale> {
  const saved = normalizeLocale((await cookies()).get(LOCALE_COOKIE)?.value);
  if (saved) return saved;
  return normalizeLocale((await headers()).get("accept-language")?.split(",")[0]) ?? "en";
}
