import { rehypeCodeDefaultOptions } from "fumadocs-core/mdx-plugins";
import { defineConfig } from "fumadocs-mdx/config";

import { remarkComponents } from "./lib/remark-components.ts";
import { remarkFacts } from "./lib/remark-facts.ts";
import { remarkPackageNotes } from "./lib/remark-package-notes.ts";

export default defineConfig({
  mdxOptions: {
    // All run before Fumadocs' structure and Markdown plugins, so the search
    // index and each page's Markdown see the values and the expanded
    // components, and not the changelog's notes on the contract package.
    rehypeCodeOptions: {
      ...rehypeCodeDefaultOptions,
      transformers: [
        ...(rehypeCodeDefaultOptions.transformers ?? []),
        // The language, which a code block shows in its corner (`global.css`).
        {
          name: "data-lang",
          pre(node) {
            node.properties["data-lang"] = this.options.lang;
          },
        },
      ],
    },
    remarkPlugins: [remarkPackageNotes, remarkFacts, remarkComponents],
  },
});
