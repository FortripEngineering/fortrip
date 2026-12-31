import assert from "node:assert/strict";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";

import { z } from "zod";

import { COMMAND_GROUPS, COMMANDS, commandInvocation, GLOBAL_FLAGS } from "../src/commands.ts";
import { ERROR_CODES, type ErrorCode } from "../src/errors.ts";
import { type GuideSurface, type GuideTopic, renderGuide } from "../src/guide.ts";
import { renderError, renderToolResult } from "../src/render/index.ts";
import {
  CALLS,
  CANCEL_NEXT_STEP,
  cancelNextStep,
  ORDER_NEXT_STEP,
  PAY_NEXT_STEP,
  payNextStep,
  presentationHint,
  type RenderSurface,
  TOOLS,
  type ToolName,
} from "../src/tools.ts";

/*
 * Every text an agent reads, by source: the tools' titles, descriptions and
 * schemas, the CLI's commands, the next steps, the guide, every result and
 * error as rendered, the generated skills and the plugins. The tests that
 * hold all of it to one rule read it here (no-stale-copy.test.ts,
 * model-text.test.ts).
 */

const ROOT = new URL("../../../", import.meta.url).pathname;
// Every member of each union: a new surface or topic fails the typecheck
// until it is listed here, so none is skipped.
export const SURFACES = Object.keys({
  mcp: true,
  "claude-skill": true,
  cli: true,
} satisfies Record<GuideSurface, true>) as GuideSurface[];
export const TOPICS = Object.keys({ main: true, planning: true } satisfies Record<GuideTopic, true>) as GuideTopic[];
export const RENDER_SURFACES = Object.keys({ mcp: true, cli: true } satisfies Record<RenderSurface, true>) as RenderSurface[];

export type Text = { where: string; text: string; usdAllowed?: boolean };

/** Every description in a JSON schema. */
function schemaTexts(where: string, node: unknown): Text[] {
  if (Array.isArray(node)) return node.flatMap((item, n) => schemaTexts(`${where}[${n}]`, item));
  if (typeof node !== "object" || node === null) return [];
  const record = node as Record<string, unknown>;
  const own: Text[] =
    typeof record.description === "string" ? [{ where, text: record.description, usdAllowed: where.endsWith(".tokenRequest") }] : [];
  return [...own, ...Object.entries(record).flatMap(([key, value]) => schemaTexts(`${where}.${key}`, value))];
}

/** The message every sample error carries: the server's words, which the
 *  text of a known code is complete without. */
export const SERVER_MESSAGE = "The server's own words.";

/** Minimal details for each code that has them; the rest send none. */
const ORDER = "ord_BundAwaiting00000000";
const fixture = (name: string) =>
  JSON.parse(readFileSync(new URL(`fixtures/v1/${name}.json`, import.meta.url), "utf8"));
const errorDetails = (name: string) => fixture(name).envelope.error.details;
const OFFER = fixture("offers-two-hotels-one-unavailable").data.dates[0].hotels[0].offers[0];
const DETAILS: Partial<Record<ErrorCode, unknown>> = {
  invalid_request: { issues: [{ pointer: "/stay", message: "must be a stay" }] },
  cursor_invalid: { reason: "expired" },
  offer_changed: {
    changes: [
      {
        field: "total",
        previous: { amount: "300.00", currency: "USD" },
        current: OFFER.total,
        worse: true,
      },
    ],
    offer: OFFER,
    offerId: "off_Changed0000000000000",
  },
  offer_already_ordered: { orderId: ORDER, reference: "FT-7KQ2MX" },
  cancellation_changed: {
    orderId: "ord_BundTokenPay00000000",
    status: "confirmed",
    cancel: { blockedBy: null, penalty: { amount: "120.00", currency: "USD" }, refund: { amount: "245.00", currency: "USD" }, returnsCoupon: null },
    items: [],
  },
  order_not_cancellable: {
    orderId: "ord_BundTokenPay00000000",
    status: "confirming",
    cancel: { blockedBy: "order_status", penalty: null, refund: null, returnsCoupon: null },
    items: [],
  },
  order_not_payable: { orderId: ORDER, status: "confirmed" },
  esim_not_active: { itemId: "itm_JapanEsim10000000000", state: "ready" },
  payment_in_progress: { orderId: ORDER },
  payment_total_mismatch: { orderId: ORDER, total: { amount: "365.00", currency: "USD" } },
  payment_credential_invalid: { orderId: ORDER, reason: "currency" },
  payment_declined: { orderId: ORDER, declineCode: null },
  payment_action_required: { orderId: ORDER },
  payment_method_unavailable: { orderId: ORDER, reason: "token_not_offered" },
  credit_unavailable: { orderId: ORDER, reason: "limit_reached", available: { amount: "120.00", currency: "USD" } },
  destination_ambiguous: errorDetails("error-destination-ambiguous-suzhou"),
  destination_not_found: errorDetails("error-not-a-locality-patong"),
  search_too_broad: errorDetails("error-search-too-broad-bali"),
  stay_unsupported: { reason: "max_nights", max: 15 },
  stay_in_past: { checkIn: "2026-01-01", timeZone: "Asia/Shanghai" },
  offer_unavailable: { offerId: OFFER.offerId, reason: "sold_out" },
  currency_unavailable: { currency: "CNY" },
  rate_limited: { rateLimit: "hotels_search" },
};

export function errorTexts(): Text[] {
  return RENDER_SURFACES.flatMap((surface) =>
    (Object.keys(ERROR_CODES) as ErrorCode[]).map((code) => {
      const details = DETAILS[code];
      const error = {
        code,
        message: SERVER_MESSAGE,
        retryable: ERROR_CODES[code].retryable,
        requestId: "req_1",
        ...(details === undefined ? {} : { details }),
      };
      const text = renderError({ error }, ERROR_CODES[code].status[0], surface);
      // The details parsed: none fell back to raw JSON.
      assert.doesNotMatch(text, /^Details: /m, `${code}: ${text}`);
      return { where: `renderError ${code} (${surface})`, text };
    }),
  );
}

/** Files under `dir` that hold text, from the repository root. */
function textFiles(dir: string): string[] {
  return readdirSync(join(ROOT, dir), { recursive: true, encoding: "utf8" })
    .map((file) => join(dir, file))
    .filter((file) => /\.(?:md|json)$/.test(file));
}

/*
 * The plugin texts. Exempt, by name: the OpenAI plugin's example prompts and
 * its review cases' `prompt` and `expected_behavior` (what a user types and
 * what a reviewer checks, which may name USD), and the Claude plugin
 * README's example prompts.
 */
function pluginText(file: string): string {
  const source = readFileSync(join(ROOT, file), "utf8");
  if (file === "plugins/openai/plugin.json") {
    const manifest = JSON.parse(source);
    const openai = manifest.extensions["com.openai"];
    delete openai.interface.defaultPrompt;
    for (const cases of Object.values(openai.review.test_cases) as Record<string, unknown>[][]) {
      for (const entry of cases) {
        delete entry.prompt;
        delete entry.expected_behavior;
      }
    }
    return JSON.stringify(manifest, null, 2);
  }
  if (file === "plugins/claude/README.md") {
    return source.replace(/^## Example prompts$[\s\S]*?(?=^## )/m, "");
  }
  return source;
}

/** Every fixture's result or error, rendered on both surfaces. The rule for
 *  paying by token is left out of a result: it is checked on its own, as a
 *  next step. */
function resultTexts(): Text[] {
  const dir = new URL("fixtures/v1/", import.meta.url);
  const names = readdirSync(dir).filter((f) => f.endsWith(".json")).map((f) => f.slice(0, -".json".length));
  return names.flatMap((name) =>
    RENDER_SURFACES.map((surface) => {
      const f = fixture(name) as
        | { tool: ToolName; data: unknown }
        | { status: number; envelope: unknown };
      const text =
        "tool" in f ? renderToolResult(f.tool, f.data, surface) : renderError(f.envelope, f.status, surface);
      return { where: `${name} (${surface})`, text: text.replace(payNextStep(surface), "") };
    }),
  );
}

/** What the CLI says of its commands: `--help`, and the docs. */
function commandTexts(): Text[] {
  return [
    ...COMMAND_GROUPS.map((group) => ({ where: `fortrip ${group.name}`, text: group.summary })),
    ...COMMANDS.flatMap((spec) => [
      { where: commandInvocation(spec), text: spec.summary },
      ...[...spec.flags, ...(spec.options ?? [])].map((flag) => ({
        where: `${commandInvocation(spec)} --${flag.flag}`,
        text: flag.description,
      })),
      ...(spec.positionals ?? []).map((p) => ({ where: `${commandInvocation(spec)} ${p.name}`, text: p.description })),
    ]),
    ...GLOBAL_FLAGS.map((flag) => ({ where: `--${flag.flag}`, text: flag.description })),
  ];
}

/** The code of the app for Rokid glasses: of its files, only AGENTS.md is read
 *  by an agent. */
const isAppCode = (file: string) => file.startsWith(join("plugins", "rokid", "/")) && file !== join("plugins", "rokid", "AGENTS.md");

/** Each source of agent texts, by name. */
export function agentSources(): Record<string, Text[]> {
  const pluginFiles = textFiles("plugins").filter((file) => !isAppCode(file));
  const skillFiles = textFiles("skills");
  // Every other file under plugins/ is text or an image.
  for (const file of readdirSync(join(ROOT, "plugins"), { recursive: true, encoding: "utf8" })) {
    if (!isAppCode(join("plugins", file)) && statSync(join(ROOT, "plugins", file)).isFile()) assert.match(file, /\.(?:md|json|png)$/, file);
  }
  assert.ok(skillFiles.includes("skills/fortrip-cli/SKILL.md"), skillFiles.join(", "));
  assert.ok(pluginFiles.includes("plugins/claude/skills/fortrip/SKILL.md"), pluginFiles.join(", "));
  return {
    descriptions: TOOLS.flatMap((spec) => [
      { where: `${spec.name} title`, text: spec.title },
      { where: `${spec.name} description`, text: spec.description },
    ]),
    inputs: TOOLS.flatMap((spec) => schemaTexts(`${spec.name} input`, z.toJSONSchema(spec.input, { io: "input" }))),
    // What a reader of the JSON reads: the docs and the HTTP API, not a model.
    outputs: TOOLS.flatMap((spec) => schemaTexts(`${spec.name} output`, z.toJSONSchema(spec.output, { io: "output" }))),
    commands: commandTexts(),
    calls: RENDER_SURFACES.flatMap((surface) =>
      Object.entries(CALLS[surface]).map(([key, text]) => ({ where: `CALLS.${surface}.${key}`, text })),
    ),
    nextSteps: [
      { where: "ORDER_NEXT_STEP", text: ORDER_NEXT_STEP },
      { where: "CANCEL_NEXT_STEP", text: CANCEL_NEXT_STEP },
      { where: "PAY_NEXT_STEP", text: PAY_NEXT_STEP, usdAllowed: true },
      { where: "presentationHint(get_hotel_offers, several dates)", text: presentationHint("get_hotel_offers", { severalDates: true }) },
      ...(["search_hotels", "get_hotel", "get_hotel_offers"] as const).flatMap((tool) =>
        [false, true].map((onCard) => ({ where: `presentationHint(${tool}, onCard ${onCard})`, text: presentationHint(tool, { onCard }) })),
      ),
      ...RENDER_SURFACES.flatMap((surface) => [
        { where: `cancelNextStep(${surface})`, text: cancelNextStep(surface) },
        { where: `payNextStep(${surface})`, text: payNextStep(surface), usdAllowed: true },
      ]),
    ],
    guide: SURFACES.flatMap((surface) =>
      TOPICS.map((topic) => ({ where: `renderGuide ${surface} ${topic}`, text: renderGuide(surface, topic) })),
    ),
    errors: errorTexts(),
    results: resultTexts(),
    skills: skillFiles.map((file) => ({ where: file, text: readFileSync(join(ROOT, file), "utf8") })),
    plugins: pluginFiles.map((file) => ({ where: file, text: pluginText(file) })),
  };
}

