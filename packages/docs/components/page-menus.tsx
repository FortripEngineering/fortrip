"use client";
import { Popover, PopoverContent, PopoverTrigger } from "fumadocs-ui/components/ui/popover";
import { useCopyButton } from "fumadocs-ui/utils/use-copy-button";
import { useState } from "react";

import {
  ChatGPTIcon,
  CheckIcon,
  ChevronDownIcon,
  ClaudeIcon,
  CopyIcon,
  CursorIcon,
  ExternalLinkIcon,
  GitHubIcon,
  MarkdownIcon,
  SciraIcon,
} from "@/components/icons";
import type { UIText } from "@/lib/i18n";

/** One of a page's actions: grey text with its icon, blue under the pointer. */
export const ACTION =
  "inline-flex items-center gap-1.5 whitespace-nowrap transition-colors hover:text-fd-primary disabled:opacity-50 data-[state=open]:text-fd-primary [&_svg]:size-4 [&_svg]:shrink-0";

export const MENU_ITEM =
  "text-sm p-2 rounded-lg inline-flex items-center gap-2 text-start hover:text-fd-accent-foreground hover:bg-fd-accent [&_svg]:size-4";

const cache = new Map<string, string>();

/** Fumadocs' Markdown copy button with the site's icons: the Markdown is
 *  fetched inside the clipboard write, so Safari keeps the user's gesture. */
export function CopyMarkdownButton({ t, markdownUrl }: { t: UIText; markdownUrl: string }) {
  const [loading, setLoading] = useState(false);
  const [checked, onClick] = useCopyButton(async () => {
    const cached = cache.get(markdownUrl);
    if (cached) return navigator.clipboard.writeText(cached);
    setLoading(true);
    try {
      const text = fetch(markdownUrl).then(async (res) => {
        if (!res.ok) throw new Error(`Failed to fetch ${markdownUrl}: ${res.status}`);
        const content = await res.text();
        cache.set(markdownUrl, content);
        return content;
      });
      await navigator.clipboard.write([new ClipboardItem({ "text/plain": text })]);
    } finally {
      setLoading(false);
    }
  });
  return (
    <button type="button" disabled={loading} aria-live="polite" onClick={onClick} className={ACTION}>
      {checked ? <CheckIcon /> : <CopyIcon />}
      {checked ? t.copiedMarkdown : t.copyMarkdown}
    </button>
  );
}

const prompt = (t: UIText, pageUrl: string) => t.askPrompt.replace("{url}", pageUrl);

/** Ask ChatGPT or Claude about the page at `pageUrl`. */
export function AskLinks({ t, pageUrl }: { t: UIText; pageUrl: string }) {
  const q = prompt(t, pageUrl);
  const items = [
    { text: t.askChatGPT, title: t.openInChatGPT, href: `https://chatgpt.com/?${new URLSearchParams({ prompt: q, hints: "search" })}`, Icon: ChatGPTIcon },
    { text: t.askClaude, title: t.openInClaude, href: `https://claude.ai/new?${new URLSearchParams({ q })}`, Icon: ClaudeIcon },
  ];
  return items.map(({ text, title, href, Icon }) => (
    <a key={href} href={href} title={title} rel="noreferrer noopener" target="_blank" className={ACTION}>
      <Icon />
      {text}
    </a>
  ));
}

/** Where else to open the page: its Markdown, its source on GitHub, or
 *  another AI app asked to read `pageUrl`. */
export function MoreMenu({ t, markdownUrl, githubUrl, pageUrl }: { t: UIText; markdownUrl: string; githubUrl?: string; pageUrl: string }) {
  const q = prompt(t, pageUrl);
  const items = [
    { title: t.viewAsMarkdown, href: markdownUrl, Icon: MarkdownIcon },
    ...(githubUrl ? [{ title: t.openInGitHub, href: githubUrl, Icon: GitHubIcon }] : []),
    { title: t.openInCursor, href: `https://cursor.com/link/prompt?${new URLSearchParams({ text: q })}`, Icon: CursorIcon },
    { title: t.openInScira, href: `https://scira.ai/?${new URLSearchParams({ q })}`, Icon: SciraIcon },
  ];
  return (
    <Popover>
      <PopoverTrigger className={ACTION}>
        {t.more}
        <ChevronDownIcon />
      </PopoverTrigger>
      <PopoverContent align="start" className="flex flex-col">
        {items.map(({ title, href, Icon }) => (
          <a key={href} href={href} rel="noreferrer noopener" target="_blank" className={MENU_ITEM}>
            <Icon />
            {title}
            <ExternalLinkIcon className="ms-auto size-3.5! text-fd-muted-foreground" />
          </a>
        ))}
      </PopoverContent>
    </Popover>
  );
}
