"use client";

import { useT } from "./LocaleProvider";

/** Shows the language you would switch to, in that language. */
export default function LanguageToggle({ className = "" }: { className?: string }) {
  const { locale, setLocale } = useT();
  const next = locale === "zh" ? "en" : "zh";
  return <button type="button" lang={next} onClick={() => setLocale(next)} className={className}>{next === "zh" ? "中文" : "English"}</button>;
}
