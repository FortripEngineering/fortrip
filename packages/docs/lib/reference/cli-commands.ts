import {
  COMMANDS,
  type CommandSpec,
  commandInvocation,
  type FlagSpec,
  type OptionSpec,
  type PositionalSpec,
  TOOLS,
  type ToolName,
} from "@fortrip/agent-contract";
import type { Lang } from "../i18n.ts";
import { referenceHref } from "./api-docs.ts";
import { responseDocForCommand, schemaHref, schemaTitle } from "./response-docs.ts";
import { toJsonSchema } from "./schema-rows.ts";
import { translate } from "./translate.ts";

/** A table row: how the flag is typed, the input field it sets (empty for
 *  an option of the CLI itself), what it does. */
export type CliFlag = [flag: string, field: string, description: string];

export interface CliCommand {
  /** The group and name, `hotels-search`, or the name alone: the anchor on
   *  the CLI page of a command that calls no operation. */
  slug: string;
  /** Where the command is documented: its section on its operation's page,
   *  or on the CLI page when it calls no operation. */
  href: string;
  /** The command as typed, `fortrip hotels search`, without its arguments. */
  invocation: string;
  title: string;
  group: string;
  usage: string;
  summary: string;
  /** Paragraphs for a command that needs more than its summary. */
  how?: string[];
  flags?: CliFlag[];
  /** What it prints. */
  output: string;
  /** The response it prints with `--json`: its title and schemas anchor. */
  schema?: { title: string; href: string };
  /** The operation it calls, if any: the contract tool of the same input. */
  tool?: ToolName;
}

/** What a command that calls the API prints. */
const DATA_OUTPUT =
  "Compact text on stdout: one line per hotel, offer or order, with its ids, and every note. With `--json`, the response as JSON on one line.";

/** What the contract doesn't say about a command: where the docs list it,
 *  and what a command without a response prints. Keyed by slug and in
 *  docs order; `docs-data.test.ts` fails when the contract gains a command
 *  that isn't listed. */
const DOCS: Record<string, { title: string; group: string; output?: string; how?: string[] }> =
  {
    "hotels-search": { title: "Search hotels", group: "Hotels" },
    "hotels-get": { title: "Hotel details", group: "Hotels" },
    "hotels-offers": { title: "Live offers", group: "Hotels" },
    "hotels-price-match": { title: "Request price match", group: "Hotels" },
    "hotels-price-match-status": { title: "Get price match", group: "Hotels" },
    "esims-search": { title: "Search eSIMs", group: "eSIMs" },
    "esims-manage": { title: "Manage eSIM", group: "eSIMs" },
    "prices-watch": { title: "Watch a price", group: "Prices" },
    "orders-create": { title: "Create order", group: "Orders" },
    "orders-get": { title: "Get order", group: "Orders" },
    "orders-list": { title: "List orders", group: "Orders" },
    "orders-cancel": {
      title: "Cancel order",
      group: "Orders",
      how: [
        "`--expected-status` and `--max-penalty` are required. If either is missing, the command is refused with exit 2: nothing is read and nothing is sent. `fortrip orders get <orderId>` shows the penalty on the order or item Cancel line, with the command to run.",
        "The CLI reads the order once, for the penalty's currency, then sends the cancellation, and the service answers for the order: one that can't be cancelled now answers `order_not_cancellable` and the command exits 1; one already `cancelled`, `closed` or `expired` is printed as it is, and the command exits 0.",
        "`--max-penalty` takes the amount alone: the CLI sends it in the order's currency. Repeat `--item` to cancel selected items of a paid order and give the sum of their penalties.",
      ],
    },
    "orders-pay": { title: "Pay order", group: "Orders" },
    account: { title: "Coupons, points and notes", group: "Account" },
    login: {
      title: "Sign in",
      group: "Account",
      output:
        "Prints a sign-in link and a code, opens the browser, and waits until you approve. The sign-in is saved for later commands.",
    },
    logout: {
      title: "Sign out",
      group: "Account",
      output:
        "Revokes the saved sign-in on this machine and forgets it. When Fortrip can't be reached, or no longer takes this version of the CLI, the sign-in is forgotten all the same, and a `warning` says it was not revoked.",
    },
    whoami: {
      title: "Account",
      group: "Account",
      output:
        "The signed-in account on stdout. With `--json`, the response as JSON on one line.",
    },
    mcp: {
      title: "Local MCP server",
      group: "Local MCP",
      output:
        "Speaks MCP over stdin and stdout, forwarding every call to the hosted server with the saved sign-in.",
    },
  };

/** The `--body` example on the CLI overview; a test parses it with the
 *  contract's search input. */
export const RAW_BODY_EXAMPLE = {
  destination: { kind: "place_name", name: "Bangkok", countryCode: "TH" },
  filters: { stars: { min: 5 } },
  sort: "stars_desc",
};

/** The name the docs know a command by: `hotels-search`, `login`. */
export function commandSlug(spec: Pick<CommandSpec, "group" | "name">): string {
  return spec.group === null ? spec.name : `${spec.group}-${spec.name}`;
}

/** What follows the flag name: `<n>`, `YYYY-MM-DD`, `"First Last[:roomNo]"`;
 *  `...` when it can be repeated. */
function flagSyntax(option: FlagSpec | OptionSpec): string {
  const placeholder = option.placeholder ? ` ${option.placeholder}` : "";
  const repeats = "multiple" in option && option.multiple ? "..." : "";
  return `--${option.flag}${placeholder}${repeats}`;
}

function positional({ name }: PositionalSpec): string {
  return `<${name}>`;
}

/** `fortrip hotels offers --hotel <htl_>... --dates <check-in>:<check-out>... [options]`: the
 *  positionals and the flags of required fields, then `[options]` when more
 *  can be given. */
function usageOf(spec: CommandSpec): string {
  const tool = TOOLS.find((candidate) => candidate.name === spec.tool);
  const required = new Set(
    tool?.input ? (toJsonSchema(tool.input).required ?? []) : [],
  );
  const mandatory = spec.flags.filter((flag) => required.has(flag.field));
  const more =
    spec.flags.length + (spec.options?.length ?? 0) > mandatory.length;
  return [
    commandInvocation(spec),
    ...(spec.positionals ?? []).map(positional),
    ...mandatory.map(flagSyntax),
    ...(more ? ["[options]"] : []),
  ].join(" ");
}

function flagRows(spec: CommandSpec): CliFlag[] {
  return [
    ...(spec.positionals ?? []).map(
      (item): CliFlag => [positional(item), item.field, item.description],
    ),
    ...spec.flags.map(
      (flag): CliFlag => [flagSyntax(flag), flag.field, flag.description],
    ),
    ...(spec.options ?? []).map(
      (option): CliFlag => [
        `${option.short ? `-${option.short}, ` : ""}${flagSyntax(option)}`,
        "",
        option.description,
      ],
    ),
  ];
}

const sentence = (text: string) => (/[.!?]$/.test(text) ? text : `${text}.`);

export const CLI_COMMANDS: CliCommand[] = Object.entries(DOCS).map(
  ([slug, { title, group, output = DATA_OUTPUT, how }]) => {
    const spec = COMMANDS.find((candidate) => commandSlug(candidate) === slug);
    if (!spec) throw new Error(`${slug} is not in the contract's COMMANDS`);
    const flags = flagRows(spec);
    const response = responseDocForCommand(slug);
    return {
      slug,
      href: spec.tool ? `${referenceHref(spec.tool)}#cli` : `/cli#${slug}`,
      invocation: commandInvocation(spec),
      title,
      group,
      usage: usageOf(spec),
      summary: sentence(spec.summary),
      how,
      flags: flags.length > 0 ? flags : undefined,
      output,
      schema: response
        ? { title: schemaTitle(response), href: schemaHref(response) }
        : undefined,
      tool: spec.tool ?? undefined,
    };
  },
);

/** A command with its words in a language; what is typed stays as it is. */
export function commandIn(lang: Lang, command: CliCommand): CliCommand {
  const t = (text: string) => translate(lang, text);
  return {
    ...command,
    title: t(command.title),
    group: t(command.group),
    summary: t(command.summary),
    how: command.how?.map(t),
    flags: command.flags?.map(([flag, field, description]) => [flag, field, t(description)]),
    output: t(command.output),
    schema: command.schema && { ...command.schema, title: t(command.schema.title) },
  };
}
