import { ServerCodeBlock } from "fumadocs-ui/components/codeblock.rsc";
import { Tab, Tabs } from "fumadocs-ui/components/tabs";

import { EXAMPLE_LANGUAGES, exampleCode } from "@/lib/reference/examples.ts";

/** The attribute a code block shows its language from, which the block's props
 *  type doesn't know. */
const langOf = (lang: string): object => ({ "data-lang": lang });

/** One example in three languages. */
export function Example({ name }: { name: string }) {
  return (
    <Tabs
      groupId="example-language"
      persist
      items={EXAMPLE_LANGUAGES.map((l) => l.label)}
      className="code-tabs rounded-lg border-0 bg-fd-muted"
    >
      {EXAMPLE_LANGUAGES.map((language) => (
        <Tab key={language.label} value={language.label}>
          <ServerCodeBlock lang={language.lang} code={exampleCode(name, language)} codeblock={langOf(language.lang)} />
        </Tab>
      ))}
    </Tabs>
  );
}
