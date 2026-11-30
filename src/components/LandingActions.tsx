"use client";

import Link from "next/link";
import { useSyncExternalStore } from "react";
import { useT } from "@/lib/i18n/LocaleProvider";

const mobileQuery = "(max-width: 680px), (hover: none) and (pointer: coarse)";
const subscribe = (update: () => void) => {
  const query = window.matchMedia(mobileQuery);
  query.addEventListener("change", update);
  return () => query.removeEventListener("change", update);
};
const isMobile = () => window.matchMedia(mobileQuery).matches;
const serverSnapshot = () => false;

export default function LandingActions() {
  const { t } = useT();
  const mobile = useSyncExternalStore(subscribe, isMobile, serverSnapshot);
  return (
    <div className="landing-actions">
      <Link
        href={mobile ? "/mobile" : "/desktop"}
        className="btn btn-primary btn-lg landing-start"
      >
        {t("Get Started")} <span aria-hidden="true">→</span>
      </Link>
      <Link href="/desktop?demo=start" className="landing-watch">
        {t("Watch the demo")}{" "}
        <svg
          viewBox="0 0 16 16"
          width="12"
          height="12"
          fill="none"
          stroke="currentColor"
          strokeWidth="1.2"
          aria-hidden="true"
        >
          <path d="M4 12 12 4M4 4h8v8" />
        </svg>
      </Link>
    </div>
  );
}
