import "../global.css";

import { DOCS_ORIGIN } from "@fortrip/agent-contract";
import { Analytics } from "@vercel/analytics/next";
import { Banner } from "fumadocs-ui/components/banner";
import { DocsLayout } from "fumadocs-ui/layouts/notebook";
import { defineI18nUI } from "fumadocs-ui/i18n";
import { GeistMono } from "geist/font/mono";
import { GeistSans } from "geist/font/sans";
import type { Metadata } from "next";
import { notFound } from "next/navigation";
import type { ReactNode } from "react";

import { Provider } from "@/components/provider";
import { SiteFooter } from "@/components/site-footer";
import { SiteHeader } from "@/components/site-header";
import { FUMADOCS_ZH, i18n, isLang, UI } from "@/lib/i18n";
import { SITE, UNRELEASED } from "@/lib/site";
import { source } from "@/lib/source";

import { baseOptions } from "./layout.config.tsx";

const i18nUI = defineI18nUI(i18n, { en: { displayName: UI.en.languageName }, zh: FUMADOCS_ZH });

export async function generateMetadata(props: LayoutProps<"/[lang]">): Promise<Metadata> {
  const { lang } = await props.params;
  return {
    metadataBase: new URL(DOCS_ORIGIN),
    title: { default: SITE.name, template: `%s | ${SITE.name}` },
    description: isLang(lang) ? UI[lang].siteDescription : SITE.description,
    icons: { icon: "/favicon.svg" },
  };
}

export function generateStaticParams() {
  return i18n.languages.map((lang) => ({ lang }));
}

export default async function Layout({ params, children }: LayoutProps<"/[lang]">) {
  const { lang } = await params;
  if (!isLang(lang)) notFound();
  const options = baseOptions(lang);
  return (
    <html lang={UI[lang].htmlLang} className={`${GeistSans.variable} ${GeistMono.variable}`} suppressHydrationWarning>
      <body className="flex min-h-screen flex-col">
        <Provider i18n={i18nUI.provider(lang)}>
          {/* Scrolls away with the page: a heading's scroll margin leaves room for the header alone. */}
          {UNRELEASED && (
            <Banner changeLayout={false} height="2.5rem" className="static">
              {UI[lang].unreleased.replace("{version}", UNRELEASED)}
            </Banner>
          )}
          {/* The frame: a line down each side, from the header to the footer. */}
          <div className="mx-auto flex w-full max-w-[1440px] flex-1 flex-col [--fd-layout-width:1440px] md:w-[calc(100%-2rem)] md:border-x">
            <DocsLayout
              tree={source.getPageTree(lang)}
              {...options}
              nav={{ ...options.nav, mode: "top" }}
              tabMode="navbar"
              slots={{ header: SiteHeader }}
              sidebar={{ collapsible: false, className: "border-e" }}
            >
              {children}
            </DocsLayout>
            <SiteFooter lang={lang} />
          </div>
        </Provider>
        <Analytics />
      </body>
    </html>
  );
}
