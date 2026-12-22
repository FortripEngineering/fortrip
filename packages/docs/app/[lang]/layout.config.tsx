import { REPOSITORY_URL } from "@fortrip/agent-contract";
import type { BaseLayoutProps } from "fumadocs-ui/layouts/shared";

import { GitHubIcon } from "@/components/icons";
import { type Lang, localize, UI } from "@/lib/i18n";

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
    links: [
      { text: t.forAgents, url: "https://fortrip.ai/agents", external: true, on: "menu" },
      { type: "icon", text: "GitHub", label: "GitHub", url: REPOSITORY_URL, icon: <GitHubIcon />, external: true },
    ],
  };
}
