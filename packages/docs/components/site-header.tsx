"use client";
import { usePathname } from "fumadocs-core/framework";
import Link from "fumadocs-core/link";
import { useNotebookLayout } from "fumadocs-ui/layouts/notebook";
import { isLayoutTabActive } from "fumadocs-ui/layouts/shared";
import { useParams } from "next/navigation";

import { LanguagesIcon, MenuIcon } from "@/components/icons";
import { isLang, type Lang, localize, UI } from "@/lib/i18n";

const TAB = "transition-colors hover:text-fd-primary data-[active=true]:text-fd-primary";
const ICON = "inline-flex size-8 items-center justify-center rounded-md text-fd-muted-foreground transition-colors hover:text-fd-primary [&_svg]:size-4.5 [&_svg]:text-current";

/** The bar across the top: the logo, the tabs the sidebar changes with, the
 *  changelog, then search, the theme, the language and the repository. Below
 *  `lg` the sidebar has the tabs, and its drawer what else doesn't fit. */
export function SiteHeader() {
  const { slots, navItems, props } = useNotebookLayout();
  const { lang: param } = useParams<{ lang: string }>();
  const lang: Lang = isLang(param) ? param : "en";
  const t = UI[lang];
  const pathname = usePathname();
  const changelog = localize(lang, "/changelog");
  const { navTitle: Title, searchTrigger: Search, languageSelect: Language, themeSwitch: Theme, sidebar } = slots;
  return (
    <header
      id="nd-subnav"
      className="line-ticks line-ticks-bottom sticky top-(--fd-docs-row-1) z-30 flex h-(--fd-header-height) items-center gap-8 border-b bg-fd-background px-5 [grid-area:header] layout:[--fd-header-height:--spacing(16)] md:px-6 md:layout:[--fd-header-height:--spacing(20)] xl:px-8"
    >
      {Title && <Title className="inline-flex shrink-0 items-center" />}
      <nav aria-label={t.sections} className="flex items-center gap-6 text-sm font-medium max-lg:hidden">
        {props.tabs.map((tab) => (
          <Link key={tab.url} href={tab.url} data-active={pathname !== changelog && isLayoutTabActive(tab, pathname)} className={TAB}>
            {tab.title}
          </Link>
        ))}
        <Link href={changelog} data-active={pathname === changelog} className={TAB}>
          {t.changelog}
        </Link>
      </nav>
      <div className="ms-auto flex items-center gap-2 md:gap-3">
        {Search && <Search.full hideIfDisabled className="h-9 gap-2 border-transparent bg-fd-muted px-3 max-md:hidden [&>div]:ms-3" />}
        {Search && <Search.sm hideIfDisabled className="p-2 md:hidden" />}
        {Theme && (
          <div className="flex max-md:hidden">
            <Theme />
          </div>
        )}
        {Language && (
          <Language.root className={`${ICON} p-0 max-md:hidden`}>
            <LanguagesIcon />
          </Language.root>
        )}
        {navItems.map(
          (item) =>
            item.type === "icon" && (
              <a key={item.url} href={item.url} target="_blank" rel="noreferrer noopener" aria-label={item.label} title={item.label} className={`${ICON} max-lg:hidden`}>
                {item.icon}
              </a>
            ),
        )}
        {sidebar && (
          <sidebar.trigger className={`${ICON} md:hidden`}>
            <MenuIcon />
          </sidebar.trigger>
        )}
      </div>
    </header>
  );
}
