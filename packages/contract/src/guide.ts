import { COMMANDS, type CommandSpec, commandInvocation } from "./commands.ts";
import { FRAGMENTS } from "./guide-data.generated.ts";
import { CHINA_IPHONES, LIMITS, SUPPORT_EMAIL } from "./limits.ts";
import { CONTRACT_VERSION } from "./version.ts";

/*
 * The guide for AI agents, written once as Markdown fragments in `guide/`
 * (inlined into `guide-data.generated.ts` by `scripts/embed-guide.ts`) and
 * rendered for each surface that states the rules:
 *
 * - `mcp`: the hosted MCP server. Its `main` is the server instructions, a
 *   condensed form.
 * - `claude-skill`: the Claude plugin's skill and its planning reference.
 * - `cli`: the CLI skill and its planning reference.
 *
 * In a fragment:
 *
 * - `{{tool:<command>}}` names a command's tool, the command as typed after
 *   `fortrip` (`{{tool:hotels search}}`): `search_hotels` (mcp),
 *   `fortrip:search_hotels` (claude-skill), `fortrip hotels search` (cli).
 *   It throws on a surface without that tool: MCP has no `whoami`.
 * - `{{arg:<field>}}` names an input field: `text`, or the CLI's `--text`.
 * - `{{limit:<key>}}` is a number from `LIMITS`, and `{{km:<key>}}` a
 *   distance of `LIMITS` in meters, read in kilometres ("8 km");
 *   `{{support}}` is the support address, `{{version}}` the contract version.
 * - `{{#if <surface> …}}…{{/if}}` keeps its text only on the surfaces it
 *   names, and nests. A tag alone on its line takes the line with it.
 * - `{{#if token-pay}}…{{/if}}` keeps its text only for a client that is
 *   offered payment by token (`GuideOptions.tokenPay`, the default), on any
 *   surface.
 * - `{{#if esim}}…{{/if}}` keeps its text only while eSIMs are sold
 *   (`GuideOptions.esim`, the default), and `{{#if no-esim}}…{{/if}}` only
 *   while they are not. Like `token-pay`, each stands alone in its tag.
 *
 * Any other `{{…}}` throws, so a typo fails the tests instead of shipping.
 */

export type GuideSurface = "mcp" | "claude-skill" | "cli";
export type GuideTopic = "main" | "planning";

/** What the client the guide is rendered for is offered. */
export interface GuideOptions {
  /** Paying by a shared payment token (`pay_order`). False for a host whose
   *  rules leave payment to the payment link alone: the MCP instructions
   *  and the Claude plugin's skill then never name the tool. Default true.
   *  The `cli` surface doesn't take false: the CLI has `orders pay` whoever
   *  runs it, and its skill's "Paying without the link" section stays. */
  tokenPay?: boolean;
  /** Signing the user in. False for a client whose server knows who the user
   *  is: its guide has no word of how they sign in. Default true. */
  signIn?: boolean;
  /** Selling eSIMs. False while eSIM sales are off: the MCP instructions
   *  then keep their hotel-only lines. Default true. */
  esim?: boolean;
}

/** The conditions that are not surfaces. */
const TOKEN_PAY = "token-pay";
const ESIM = "esim";
const NO_ESIM = "no-esim";

const SURFACES: readonly GuideSurface[] = ["mcp", "claude-skill", "cli"];

/** The fragments of each topic, in order. */
const TOPICS: Record<GuideTopic, readonly string[]> = {
  main: [
    "scope",
    "setup",
    "order",
    "occupancy",
    "prices",
    "meals",
    "booking",
    "payment-link",
    "errors",
    "support",
  ],
  planning: ["planning"],
};

/** The guide on `topic` as `surface` states it, in Markdown. */
export function renderGuide(surface: GuideSurface, topic: GuideTopic, options: GuideOptions = {}): string {
  if (!Object.hasOwn(TOPICS, topic)) {
    throw new Error(`Unknown guide topic "${topic}"`);
  }
  const names = TOPICS[topic].filter((name) => name !== "setup" || options.signIn !== false);
  const parts = names.map((name) => {
    const fragment = FRAGMENTS[name];
    if (fragment === undefined) {
      throw new Error(`Missing guide fragment "${name}"`);
    }
    return renderText(fragment, surface, options).trim();
  });
  const text = parts.filter(Boolean).join("\n\n");
  return `${text.replace(/\n{3,}/g, "\n\n")}\n`;
}

const TOKEN = /{{([^{}]*)}}/g;
const CONDITION = /{{#if ([^{}]*)}}|{{\/if}}/g;
/** A condition tag with nothing else on its line. */
const LONE_CONDITION = /^[ \t]*({{#if [^{}\n]*}}|{{\/if}})[ \t]*\n/gm;

/** One fragment's text as `surface` states it. */
export function renderText(text: string, surface: GuideSurface, options: GuideOptions = {}): string {
  if (!SURFACES.includes(surface)) {
    throw new Error(`Unknown guide surface "${surface}"`);
  }
  // Every token must mean something, whether `surface` shows it or not.
  for (const [token, body] of text.matchAll(TOKEN)) {
    if (!/^(#if |\/if$)/.test(body ?? "")) resolve(token, surface, false);
  }
  if (options.tokenPay === false && surface === "cli") {
    throw new Error("The CLI's guide always has payment by token: the CLI has the command whoever runs it");
  }
  const shown = select(text, surface, options.tokenPay !== false, options.esim !== false).replace(TOKEN, (token) =>
    resolve(token, surface, true),
  );
  if (/{{|}}/.test(shown)) {
    throw new Error(`Unclosed guide token in: ${shown.slice(0, 200)}`);
  }
  return shown;
}

/** The text without the conditions that don't name `surface`, without the
 *  token-pay ones for a client not offered payment by token, and with the
 *  esim or the no-esim ones, as eSIMs are sold or not. */
function select(text: string, surface: GuideSurface, tokenPay: boolean, esim: boolean): string {
  const tagged = text.replace(LONE_CONDITION, "$1");
  const open: boolean[] = [];
  let out = "";
  let from = 0;
  for (const tag of tagged.matchAll(CONDITION)) {
    if (open.every(Boolean)) out += tagged.slice(from, tag.index);
    from = tag.index + tag[0].length;
    if (tag[1] === undefined) {
      if (open.pop() === undefined) {
        throw new Error("Guide has {{/if}} without {{#if}}");
      }
      continue;
    }
    const names = tag[1].trim().split(/\s+/);
    if (names.length === 1 && names[0] === TOKEN_PAY) {
      open.push(tokenPay);
      continue;
    }
    if (names.length === 1 && (names[0] === ESIM || names[0] === NO_ESIM)) {
      open.push(names[0] === ESIM ? esim : !esim);
      continue;
    }
    for (const name of names) {
      if (!SURFACES.includes(name as GuideSurface)) {
        throw new Error(`Unknown guide surface "${name}" in ${tag[0]}`);
      }
    }
    open.push(names.includes(surface));
  }
  if (open.length > 0) throw new Error("Guide has {{#if}} without {{/if}}");
  return out + tagged.slice(from);
}

/** What `token` reads as on `surface`. A token only being checked
 *  (`shown` false) may stand in a condition `surface` doesn't show. */
function resolve(token: string, surface: GuideSurface, shown: boolean): string {
  const body = token.slice(2, -2);
  if (body === "support") return SUPPORT_EMAIL;
  if (body === "china-iphones") return CHINA_IPHONES;
  if (body === "version") return CONTRACT_VERSION;
  const [kind, name, ...rest] = body.split(":");
  if (name !== undefined && rest.length === 0) {
    if (kind === "limit" && Object.hasOwn(LIMITS, name)) {
      return String(LIMITS[name as keyof typeof LIMITS]);
    }
    if (kind === "km" && /Meters/.test(name) && Object.hasOwn(LIMITS, name)) {
      return `${Number(LIMITS[name as keyof typeof LIMITS]) / 1000} km`;
    }
    if (kind === "tool") {
      const spec = COMMANDS.find(
        (command) => commandInvocation(command) === `fortrip ${name}`,
      );
      if (spec) return shown ? toolName(spec, surface, token) : token;
    }
    if (kind === "arg") {
      const flags = new Set(
        COMMANDS.flatMap((command) => command.flags)
          .filter((flag) => flag.field === name)
          .map((flag) => flag.flag),
      );
      const [flag, ...others] = flags;
      if (flag !== undefined && others.length === 0) {
        return surface === "cli" ? `--${flag}` : name;
      }
    }
  }
  throw new Error(`Unknown guide token ${token}`);
}

function toolName(
  spec: CommandSpec,
  surface: GuideSurface,
  token: string,
): string {
  if (surface === "cli") return commandInvocation(spec);
  if (spec.tool === null) {
    throw new Error(`Guide token ${token} has no tool on ${surface}`);
  }
  return surface === "mcp" ? spec.tool : `fortrip:${spec.tool}`;
}
