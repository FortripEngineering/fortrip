import defaultMdxComponents from "fumadocs-ui/mdx";
import type { MDXComponents } from "mdx/types";
import type { ComponentProps, FC, ReactNode } from "react";

import { InfoIcon } from "@/components/icons";
import { type Lang, localizeHref } from "@/lib/i18n";

import { Example } from "./example.tsx";
import { CommandPage, Fields } from "./reference.tsx";

/** An aside in the text, on a tinted block. */
function Note({ children }: { children: ReactNode }) {
  return (
    <div className="my-6 flex gap-3 rounded-lg bg-fd-muted px-5 py-4 text-[15px] leading-[26px]">
      <InfoIcon className="mt-1 size-4.5 shrink-0 text-fd-primary" />
      <div className="prose-no-margin min-w-0">{children}</div>
    </div>
  );
}

/** The components a page renders. The data components an MDX page names
 *  (`<PayWays />`, `<EndpointTable />` …) are expanded into Markdown at
 *  compile time by `lib/remark-components.ts`; what stays JSX is here. */
export function getMDXComponents(components?: MDXComponents) {
  return {
    ...defaultMdxComponents,
    CommandPage,
    Example,
    Fields,
    Note,
    ...components,
  } satisfies MDXComponents;
}

/** A page's components in its language: the links it writes to other pages
 *  (`/payments`, a card's `href`) go to those pages in the same language. */
export function localizedComponents(lang: Lang, Link: FC<ComponentProps<"a">>) {
  const { Card } = defaultMdxComponents;
  return getMDXComponents({
    a: (props: ComponentProps<"a">) => <Link {...props} href={localizeHref(lang, props.href)} />,
    Card: (props: ComponentProps<typeof Card>) => <Card {...props} href={localizeHref(lang, props.href)} />,
  });
}

export const useMDXComponents = getMDXComponents;

declare global {
  type MDXProvidedComponents = ReturnType<typeof getMDXComponents>;
}
