import { REPOSITORY_URL } from "@fortrip/agent-contract";
import { PageFooter } from "fumadocs-ui/layouts/notebook/page";
import type { ComponentProps } from "react";

import { EditIcon } from "@/components/icons";
import { type Lang, localize, UI } from "@/lib/i18n";
import { contentOnGitHub, FOOTER_LINKS } from "@/lib/site";

/** What ends an article: a link to its source, when it has one, then the
 *  previous and next pages. */
export function PageEnd({ lang, source, ...props }: ComponentProps<typeof PageFooter> & { lang: Lang; source?: string }) {
  return (
    <div className="mt-4 flex w-full flex-col gap-5">
      {source && (
        <a
          href={contentOnGitHub(REPOSITORY_URL, source)}
          target="_blank"
          rel="noreferrer noopener"
          className="inline-flex items-center gap-2 self-start text-sm font-medium text-fd-primary underline-offset-4 hover:underline"
        >
          <EditIcon className="size-4" />
          {UI[lang].suggestChanges}
        </a>
      )}
      <PageFooter {...props} />
    </div>
  );
}

/** The bar across the bottom of the frame: the links every page ends with, in
 *  the page's language. */
export function SiteFooter({ lang }: { lang: Lang }) {
  return (
    <footer className="line-ticks line-ticks-top relative z-10 flex flex-wrap items-center justify-between gap-x-8 gap-y-3 border-t bg-fd-background px-5 py-7 text-[13px] text-fd-muted-foreground md:px-6 xl:px-8">
      <span>© FortripAI, Inc.</span>
      <div className="flex flex-wrap gap-x-6 gap-y-1.5">
        <a href="https://fortrip.ai" className="hover:text-fd-primary">
          fortrip.ai
        </a>
        {FOOTER_LINKS.map((link) => (
          <a key={link.key} href={link.url.startsWith("/") ? localize(lang, link.url) : link.url} className="hover:text-fd-primary">
            {UI[lang][link.key]}
          </a>
        ))}
      </div>
    </footer>
  );
}
