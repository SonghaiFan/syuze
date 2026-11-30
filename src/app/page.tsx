import LandingActions from "@/components/LandingActions";
import { BrandWordmark } from "@/components/ui/Brand";
import LanguageToggle from "@/lib/i18n/LanguageToggle";
import { translate } from "@/lib/i18n";
import { getLocale } from "@/lib/i18n/server";

export default async function Home() {
  const locale = await getLocale();
  const t = (key: string) => translate(locale, key);
  return (
    <div className="app-canvas landing landing-page">
      <header className="landing-wrap landing-header">
        <BrandWordmark />
        <nav aria-label={t("Language")}>
          <LanguageToggle className="landing-language" />
        </nav>
      </header>

      <main
        className="landing-wrap landing-hero"
        aria-labelledby="landing-title"
      >
        <div className="landing-copy animate-rise">
          <h1 id="landing-title" className="font-serif-display landing-title">
            <span>{t("Life,")}</span>
            <em>{t("told anew.")}</em>
          </h1>
          <p className="landing-lede">
            {t(
              "Keep the voices, photographs, and little moments that make a life.",
            )}
          </p>
          <LandingActions />
        </div>
      </main>

      <footer className="landing-wrap landing-footer">
        <p>{t("A space for the stories we carry.")}</p>
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img className="landing-signature" src="/frank.svg" alt="Frank" width={100} height={40} />
      </footer>
    </div>
  );
}
