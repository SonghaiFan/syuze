import type { Metadata, Viewport } from "next";
import "./globals.css";
import LocalDataBoundary from "@/components/LocalDataBoundary";
import { LocaleProvider } from "@/lib/i18n/LocaleProvider";
import { getLocale } from "@/lib/i18n/server";
import { translate } from "@/lib/i18n";

export async function generateMetadata(): Promise<Metadata> {
  return {
    title: "syuze 叙仄 — Life, told anew.",
    applicationName: "syuze 叙仄",
    appleWebApp: { capable: true, title: "syuze" },
    description: translate(
      await getLocale(),
      "A quiet workspace for gathering voices, photos, and notes into a story.",
    ),
  };
}

export const viewport: Viewport = {
  themeColor: "#f4f1ea",
  width: "device-width",
  initialScale: 1,
  maximumScale: 1,
  userScalable: false,
};

export default async function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  const locale = await getLocale();
  let epoch: string | null = null;
  try {
    if (
      ["localhost", "127.0.0.1", "[::1]"].includes(
        new URL(process.env.SUPABASE_UPSTREAM_URL || " ").hostname,
      )
    )
      epoch = process.env.FABULA_LOCAL_RESET_EPOCH || null;
  } catch {}
  return (
    // iOS Chrome adds __gcrremoteframetoken before hydration; this applies only to html attributes.
    <html lang={locale === "zh" ? "zh-CN" : "en"} suppressHydrationWarning>
      <body className="antialiased">
        <LocaleProvider initial={locale}>
          <LocalDataBoundary epoch={epoch}>{children}</LocalDataBoundary>
        </LocaleProvider>
      </body>
    </html>
  );
}
