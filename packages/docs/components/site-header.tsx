"use client";
import { usePathname } from "fumadocs-core/framework";
import Link from "fumadocs-core/link";
import { Popover, PopoverContent, PopoverTrigger } from "fumadocs-ui/components/ui/popover";
import { useNotebookLayout } from "fumadocs-ui/layouts/notebook";
import { useParams } from "next/navigation";

import { ChevronDownIcon, LanguagesIcon, MenuIcon } from "@/components/icons";
import { MENU_ITEM } from "@/components/page-menus";
import { isLang, type Lang, localize, UI, type UIText } from "@/lib/i18n";

type Section = "guide" | "api" | "mcp" | "cli" | "resources";

/** The top links, each to its section's first page. */
const SECTIONS = [
  { id: "guide", text: "guide", url: "/" },
  { id: "mcp", text: "mcp", url: "/mcp" },
  { id: "cli", text: "cli", url: "/cli" },
  { id: "api", text: "api", url: "/api" },
] as const satisfies readonly { id: Section; text: keyof UIText; url: string }[];

/** The section a page is in, by the first part of its path; the rest is the guide. */
const SECTION_OF: Record<string, Section> = {
  api: "api",
  examples: "api",
  reference: "api",
  schemas: "api",
  errors: "api",
  regions: "api",
  mcp: "mcp",
  cli: "cli",
  faq: "resources",
  changelog: "resources",
};

function sectionOf(pathname: string): Section {
  const [first = "", second = ""] = pathname.split("/").filter(Boolean);
  return SECTION_OF[isLang(first) ? second : first] ?? "guide";
}

const TAB = "transition-colors hover:text-fd-primary data-[active=true]:text-fd-primary";
const ICON = "inline-flex size-8 items-center justify-center rounded-md text-fd-muted-foreground transition-colors hover:text-fd-primary [&_svg]:size-4.5 [&_svg]:text-current";

/** The bar across the top: the logo, the sections, then search, the theme,
 *  the language and the repository. Below `lg` the sidebar's drawer holds
 *  what doesn't fit. */
export function SiteHeader() {
  const { slots, navItems } = useNotebookLayout();
  const { lang: param } = useParams<{ lang: string }>();
  const lang: Lang = isLang(param) ? param : "en";
  const t = UI[lang];
  const section = sectionOf(usePathname());
  const { navTitle: Title, searchTrigger: Search, languageSelect: Language, themeSwitch: Theme, sidebar } = slots;
  return (
    <header
      id="nd-subnav"
      className="line-ticks line-ticks-bottom sticky top-(--fd-docs-row-1) z-30 flex h-(--fd-header-height) items-center gap-8 border-b bg-fd-background px-5 [grid-area:header] layout:[--fd-header-height:--spacing(16)] md:px-6 md:layout:[--fd-header-height:--spacing(20)] xl:px-8"
    >
      {Title && <Title className="inline-flex shrink-0 items-center" />}
      <nav aria-label={t.sections} className="flex items-center gap-6 text-sm font-medium max-lg:hidden">
        {SECTIONS.map(({ id, text, url }) => (
          <Link key={id} href={localize(lang, url)} data-active={id === section} className={TAB}>
            {t[text]}
          </Link>
        ))}
        <Popover>
          <PopoverTrigger data-active={section === "resources"} className={`${TAB} inline-flex items-center gap-1 data-[state=open]:text-fd-primary`}>
            {t.resources}
            <ChevronDownIcon className="size-3.5" />
          </PopoverTrigger>
          <PopoverContent align="start" className="flex w-auto min-w-48 flex-col">
            <Link href={localize(lang, "/faq")} className={MENU_ITEM}>
              {t.faq}
            </Link>
            <Link href={localize(lang, "/changelog")} className={MENU_ITEM}>
              {t.changelog}
            </Link>
            <a href="https://fortrip.ai/agents" target="_blank" rel="noreferrer noopener" className={MENU_ITEM}>
              {t.forAgents}
            </a>
          </PopoverContent>
        </Popover>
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
