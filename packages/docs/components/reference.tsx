import type { ToolName } from "@fortrip/agent-contract";
import { ServerCodeBlock } from "fumadocs-ui/components/codeblock.rsc";
import { Heading } from "fumadocs-ui/components/heading";
import Link from "next/link";
import type { ReactNode } from "react";

import { type Lang, localize } from "@/lib/i18n.ts";
import { COMMAND_WORDS, MODEL_READS } from "@/lib/markdown/pages.ts";
import { FIELD_WORDS, fieldRowsIn, langOf } from "@/lib/markdown/widgets.ts";
import { contentSentence, SURFACE_HEADINGS, toolSentence } from "@/lib/prose/mcp-content.ts";
import { CLI_COMMANDS, type CliCommand, commandIn } from "@/lib/reference/cli-commands.ts";
import { FieldTable, inline } from "@/lib/reference/field-table.tsx";
import { MCP_TOOLS } from "@/lib/reference/mcp-tools.ts";
import { MERCHANT_NOTES } from "@/lib/reference/merchant-notes.ts";

/** A table as Fumadocs renders one from Markdown: scrolls sideways when narrow. */
function Table({ head, children }: { head?: string[]; children: ReactNode }) {
  return (
    <div className="relative my-6 overflow-auto prose-no-margin">
      <table>
        {head && (
          <thead>
            <tr>
              {head.map((cell) => (
                <th key={cell}>{cell}</th>
              ))}
            </tr>
          </thead>
        )}
        <tbody>{children}</tbody>
      </table>
    </div>
  );
}

/** A tool's description, verbatim, under its label (`modelReads` is its Markdown). */
export function ModelReads({ description, lang }: { description: string; lang: Lang }) {
  return (
    <>
      <p>
        <strong>{MODEL_READS[lang]}</strong>
      </p>
      <blockquote>
        <p>{inline(description)}</p>
      </blockquote>
    </>
  );
}

/** A command's usage, how it works, options and output. On a command's own
 *  page each part has its heading; in an operation's CLI section they follow
 *  one another under that section's heading. */
function CommandBody({ command: english, headings, lang }: { command: CliCommand; headings: boolean; lang: Lang }) {
  const command = commandIn(lang, english);
  const words = COMMAND_WORDS[lang];
  const title = (id: string, text: string) =>
    headings && (
      <Heading as="h2" id={id}>
        {text}
      </Heading>
    );
  return (
    <>
      {title("usage", words.usage)}
      {/* Highlighted like a Markdown block (its lines carry the padding), spaced like one. */}
      <ServerCodeBlock lang="text" code={command.usage} codeblock={{ className: "my-4" }} />
      {command.how && (
        <>
          {title("how", words.how)}
          {command.how.map((paragraph) => (
            <p key={paragraph}>{inline(paragraph)}</p>
          ))}
        </>
      )}
      {command.flags && (
        <>
          {title("options", words.options)}
          <Table head={[...words.flags]}>
            {command.flags.map(([flag, field, description]) => (
              <tr key={flag}>
                <td>
                  <code>{flag}</code>
                </td>
                <td>{field ? <code>{field}</code> : "—"}</td>
                <td>{inline(description)}</td>
              </tr>
            ))}
          </Table>
        </>
      )}
      {title("output", words.output)}
      <p>
        {inline(command.output)}
        {command.schema && (
          <>
            {/* An operation's page shows the object above, under its responses. */}
            {headings && (
              <>
                {words.json[0]}
                <Link href={localize(lang, command.schema.href)}>{command.schema.title}</Link>
                {words.json[1]}
              </>
            )}
            {words.errors[0]}
            <Link href={localize(lang, "/errors#exit-codes")}>{words.errors[1]}</Link>
            {words.errors[2]}
          </>
        )}
      </p>
    </>
  );
}

/** The page body of a command that calls no operation: usage, options and
 *  output (its summary is the page's description). `path` is its page slug. */
export function CommandPage({ path, lang }: { path: string; lang: Lang }) {
  const command = CLI_COMMANDS.find((c) => c.slug === path);
  if (!command) throw new Error(`${path} has no docs page`);
  return <CommandBody command={command} headings lang={lang} />;
}

/** A short callout on an operation's page when merchant accounts behave
 *  differently or don't use it, linking to the full guide section. */
export function MerchantNote({ opId, lang }: { opId: string; lang: Lang }) {
  const note = MERCHANT_NOTES[opId];
  if (!note) return null;
  return (
    <div className="my-4 rounded-lg border bg-fd-card px-4 py-3 text-sm text-fd-muted-foreground">
      <strong className="text-fd-foreground">
        {note.label[lang]}
        {lang === "zh" ? "：" : ":"}
      </strong>
      {lang === "zh" ? "" : " "}
      {inline(note.text[lang])}
      {lang === "zh" ? "" : " "}
      <Link href={localize(lang, note.href)} className="font-medium text-fd-foreground underline underline-offset-4">
        {note.linkText[lang]}
      </Link>
      {lang === "zh" ? "。" : "."}
    </div>
  );
}

/** The first line of an operation's page: its MCP tool and its CLI command,
 *  each linking to its section at the end of the page. */
export function SurfaceLinks({ name }: { name: ToolName }) {
  const tool = MCP_TOOLS.find((t) => t.name === name);
  if (!tool) throw new Error(`${name} has no docs page`);
  return (
    <p className="text-sm text-fd-muted-foreground">
      MCP:{" "}
      <Link href="#mcp">
        <code>{tool.name}</code>
      </Link>{" "}
      · CLI:{" "}
      <Link href="#cli">
        <code>{tool.cli}</code>
      </Link>
    </p>
  );
}

/** The sections that end an operation's page, after its HTTP request and
 *  responses: the MCP tool and the CLI command that take the same input. */
export function OperationSurfaces({ name, lang }: { name: ToolName; lang: Lang }) {
  const tool = MCP_TOOLS.find((t) => t.name === name);
  if (!tool) throw new Error(`${name} has no docs page`);
  const command = CLI_COMMANDS.find((c) => c.slug === tool.cliSlug);
  return (
    <>
      <Heading as="h2" id="mcp">
        {SURFACE_HEADINGS[lang].mcp}
      </Heading>
      <p>{inline(toolSentence(tool.name, tool.access, lang))}</p>
      <p>
        {inline(contentSentence(tool.name, lang))}
        {COMMAND_WORDS[lang].mcpErrors[0]}
        <Link href={localize(lang, "/mcp#errors")}>{COMMAND_WORDS[lang].mcpErrors[1]}</Link>
        {COMMAND_WORDS[lang].mcpErrors[2]}
      </p>
      {command && (
        <>
          <Heading as="h2" id="cli">
            {SURFACE_HEADINGS[lang].cli}
          </Heading>
          <CommandBody command={command} headings={false} lang={lang} />
        </>
      )}
    </>
  );
}

/** A field list (`lib/markdown/widgets.ts` names them), which an MDX page
 *  keeps as `<Fields of="…" />`. */
export function Fields({ of, lang }: { of: string; lang?: string }) {
  return <FieldTable rows={fieldRowsIn(langOf(lang), of)} words={FIELD_WORDS[langOf(lang)]} />;
}
