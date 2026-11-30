"use client";

import { useRouter } from "next/navigation";
import { createContext, useCallback, useContext, useMemo, useState, type ReactNode } from "react";
import { LOCALE_COOKIE, translate, type Locale, type Vars } from "./index";

interface LocaleContext {
  locale: Locale;
  setLocale: (locale: Locale) => void;
  t: (key: string, vars?: Vars) => string;
}

const Context = createContext<LocaleContext>({ locale: "en", setLocale: () => {}, t: (key, vars) => translate("en", key, vars) });

export function LocaleProvider({ initial, children }: { initial: Locale; children: ReactNode }) {
  const [locale, set] = useState(initial);
  const router = useRouter();
  const setLocale = useCallback((next: Locale) => {
    document.cookie = `${LOCALE_COOKIE}=${next}; path=/; max-age=31536000; samesite=lax`;
    document.documentElement.lang = next === "zh" ? "zh-CN" : "en";
    set(next);
    router.refresh(); // Server components (landing page, metadata) read the cookie.
  }, [router]);
  const value = useMemo(() => ({ locale, setLocale, t: (key: string, vars?: Vars) => translate(locale, key, vars) }), [locale, setLocale]);
  return <Context.Provider value={value}>{children}</Context.Provider>;
}

export const useT = () => useContext(Context);
