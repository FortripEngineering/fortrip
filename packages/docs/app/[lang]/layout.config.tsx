import { REPOSITORY_URL } from "@fortrip/agent-contract";
import type { BaseLayoutProps } from "fumadocs-ui/layouts/shared";

import { GitHubIcon } from "@/components/icons";
import { type Lang, localize, UI } from "@/lib/i18n";

/** The theme switch as one track: the knob is a sun, and slides across to be
 *  a moon in dark mode. */
const THEME_SWITCH =
  "h-5.5 w-10 shrink-0 cursor-pointer bg-fd-muted p-px [&>svg]:size-4.5 [&>svg]:bg-fd-background [&>svg]:fill-none [&>svg]:p-[3px] [&>svg]:text-fd-muted-foreground [&>svg]:transition-[translate,opacity] [&>svg:last-child]:-ms-4.5 [&>svg:last-child]:opacity-0 dark:[&>svg:last-child]:opacity-100 dark:[&>svg]:translate-x-4.5 rtl:dark:[&>svg]:-translate-x-4.5";

export function baseOptions(lang: Lang): BaseLayoutProps {
  const t = UI[lang];
  return {
    nav: {
      title: (
        // The logo is black (currentColor in an <img>), so dark mode inverts it.
        <img src="/fortrip-logo.svg" alt="Fortrip" width={152} height={16} className="h-4 w-auto dark:invert" />
      ),
      url: localize(lang, "/"),
    },
    themeSwitch: { className: THEME_SWITCH },
    links: [
      { text: t.forAgents, url: "https://fortrip.ai/agents", external: true, on: "menu" },
      { type: "icon", text: "GitHub", label: "GitHub", url: REPOSITORY_URL, icon: <GitHubIcon />, external: true },
    ],
  };
}
