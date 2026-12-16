/*
 * Renders the files that come from the agent contract (`packages/contract`):
 *
 * - the four skills, `plugins/claude/skills/fortrip`,
 *   `plugins/openai/skills/fortrip`, `plugins/workbuddy/skills/fortrip` and
 *   `skills/fortrip-cli`, each a `SKILL.md` (the front matter below plus the
 *   contract's main guide for that surface) and, but for the OpenAI and
 *   WorkBuddy ones, a `references/planning.md` (its planning guide);
 * - the contract's `src/guide-data.generated.ts`, the guide fragments inlined
 *   by `packages/contract/scripts/embed-guide.ts`.
 *
 *     pnpm generate                write them
 *     pnpm generate --check        exit 1 with a unified diff when any of
 *                                  them differs from a fresh render (CI)
 *     --only guide-data            only the contract's embedded guide data,
 *                                  not the skills
 *     --cli-version <version>      render the CLI skill for this version of
 *                                  the CLI instead of the live version (the
 *                                  tests use it)
 *     --root <dir>                 read and write <dir> instead of the
 *                                  repository (the tests use it)
 *
 * The contract is imported from its source, so this needs no build first.
 * To change a skill's wording, edit `packages/contract/guide/*.md`; to change
 * its front matter, edit `SKILLS` here. Never edit a generated file.
 */
import { spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { embeddedGuide } from "../packages/contract/scripts/embed-guide.ts";
import type { GuideOptions, GuideSurface } from "../packages/contract/src/index.ts";

const GUIDE_DATA = "packages/contract/src/guide-data.generated.ts";

const SKILLS: readonly {
  dir: string;
  surface: GuideSurface;
  /** How the guide is rendered, when not as the surface's default. */
  options?: GuideOptions;
  /** False for a skill that is its `SKILL.md` alone. */
  planning?: false;
  name: string;
  description: string;
}[] = [
  // The Claude plugin's skill: Claude and Claude Code are not offered payment
  // by token, so it names none of it.
  {
    dir: "plugins/claude/skills/fortrip",
    surface: "claude-skill",
    options: { tokenPay: false },
    name: "fortrip",
    description:
      "Finds, compares, prices, orders and cancels hotel stays with Fortrip's MCP tools (search_hotels, get_hotel, get_hotel_offers, create_order, get_order, list_orders, cancel_order), from hotel search to an order's payment link. Use when those tools are available and the user wants to find, compare, price, book or cancel a hotel stay, including flexible dates, budgets, split stays or several destinations. Not for flights, activities, changing an existing booking, or coding work.",
  },
  // The OpenAI plugin's skill: the MCP guide as ChatGPT is served it, without
  // payment by token. That guide is the server instructions, which point at
  // no file, and its planning guide names them as where the rules are: the
  // skill is its SKILL.md alone.
  {
    dir: "plugins/openai/skills/fortrip",
    surface: "mcp",
    options: { tokenPay: false },
    planning: false,
    name: "fortrip",
    description:
      "Finds, compares, prices, orders and cancels hotel stays with Fortrip's MCP tools (search_hotels, get_hotel, get_hotel_offers, create_order, get_order, list_orders, cancel_order), from hotel search to an order's payment link. Use when those tools are available and the user wants to find, compare, price, book or cancel a hotel stay, including flexible dates, budgets, split stays or several destinations. Not for flights, activities, changing an existing booking, or coding work.",
  },
  // The WorkBuddy connector's skill: the MCP guide as the hosted server
  // gives it to every client but the Fortrip CLI, without payment by token.
  {
    dir: "plugins/workbuddy/skills/fortrip",
    surface: "mcp",
    options: { tokenPay: false },
    planning: false,
    name: "fortrip",
    description:
      "用 Fortrip 的 MCP 工具（search_hotels、get_hotel_offers、get_order）找酒店、比较实时报价、预订选定的住宿、查单或取消订单。适用于灵活日期、预算和多目的地行程。不用于机票、活动、修改已有预订或写代码。",
  },
  {
    dir: "skills/fortrip-cli",
    surface: "cli",
    name: "fortrip-cli",
    description:
      "Use Fortrip from a shell without MCP to find hotels, compare live offers, book a selected stay, check or cancel orders. Prefer Fortrip MCP tools (search_hotels, get_hotel_offers, get_order) whenever supported. Excludes flights, activities and booking changes.",
  },
];

let check = false;
let guideDataOnly = false;
const repository = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
let root = repository;
let cliVersion = (
  JSON.parse(readFileSync(path.join(repository, "scripts/live-cli.json"), "utf8")) as { version: string }
).version;
const args = process.argv.slice(2);
for (let n = 0; n < args.length; n++) {
  const arg = args[n];
  if (arg === "--check") {
    check = true;
  } else if (arg === "--only" && args[n + 1] === "guide-data") {
    guideDataOnly = true;
    n++;
  } else if (arg === "--root" && args[n + 1] !== undefined) {
    root = path.resolve(args[++n] as string);
  } else if (arg === "--cli-version" && args[n + 1] !== undefined) {
    cliVersion = args[++n] as string;
  } else {
    console.error(
      `Unknown option ${arg}\nUsage: generate.ts [--check] [--only guide-data] [--root <dir>] [--cli-version <version>]`,
    );
    process.exit(2);
  }
}

const stale: string[] = [];

/** Writes `text` to `file` (relative to the root), or with `--check` prints
 *  how the file on disk differs from it. */
async function update(file: string, text: string): Promise<void> {
  const target = path.join(root, file);
  const current = await readFile(target, "utf8").catch((error: unknown) => {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return null;
    throw error;
  });
  if (current === text) return;
  if (check) {
    stale.push(file);
    console.log(await unifiedDiff(file, current ?? "", text));
    return;
  }
  await mkdir(path.dirname(target), { recursive: true });
  await writeFile(target, text);
  console.log(`Wrote ${file}`);
}

/** A unified diff, from git, so it doesn't depend on the `diff` on PATH. */
async function unifiedDiff(file: string, before: string, after: string) {
  const dir = await mkdtemp(path.join(tmpdir(), "fortrip-generate-"));
  try {
    for (const [side, text] of [["a", before], ["b", after]] as const) {
      await mkdir(path.dirname(path.join(dir, side, file)), { recursive: true });
      await writeFile(path.join(dir, side, file), text);
    }
    const run = spawnSync(
      "git",
      [
        "diff",
        "--no-index",
        "--no-color",
        "--no-ext-diff",
        "--src-prefix=",
        "--dst-prefix=",
        `a/${file}`,
        `b/${file}`,
      ],
      { cwd: dir, encoding: "utf8" },
    );
    // git exits 1 when the files differ and 128 or more on trouble.
    if (run.status !== 1) {
      throw new Error(`git diff failed: ${run.error ?? run.stderr}`);
    }
    return run.stdout;
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}

// The installed skill, documentation and local bridge must speak the same
// contract even while npm's default tag still points at the previous major.
function forCliVersion(text: string): string {
  return text.replaceAll("fortrip@latest", `fortrip@${cliVersion}`);
}

// The short plugin skills also run when a host truncates a result or hides
// server instructions. Keep these decisions in the installed file.
const pluginDecisions = `
For comparisons keep dates, currency and occupancy fixed. Ask for missing dates or agree on sample dates. Only live offers establish availability. Stop without guest details or an order.
For an existing order or after payment, read it directly. Without its ID or reference use \`list_orders\`.
Only order an offer the user selected and asked to book. Show the returned total, currency, guests, fees and terms. Wait for explicit confirmation before sharing the current payment link privately. Never reuse an old link during payment.
Before cancelling a paid order, confirm the penalty and refund. Ask again if anything changes. Close an unpaid order only on request. Reread truncated results and stop if terms remain incomplete.
`;

// Hotfix for the stable distribution only. Keep the released contract's
// embedded guide byte-identical. The next release renders these policies
// directly from guide/*.md and no longer needs these overrides.
function liveSkill(text: string, surface: GuideSurface): string {
  if (surface === "mcp") {
    return text.replace(/^Call order: .*$/m,
      "Find hotels with `search_hotels`, check facts with `get_hotel` and prices with `get_hotel_offers`. Use `create_order` only on request and `get_order` for an existing order. Follow the rules that end each result.") + pluginDecisions;
  }
  const workflow = [
    "Stop at search for a list or live offers for a comparison. Keep the stay, currency and party fixed. Only collect guest and contact details when the user picks an offer and asks to book.",
    "For existing orders and after payment, check the order directly. List orders only if the ID or reference is missing. Reread incomplete results and stop if the terms are still unclear.",
    "For a lower price elsewhere, ask for the site and link. If price match is available, follow its check to completion instead of requesting it twice.",
  ].join("\n\n");
  const guide = text.replace("## Workflow", "## Workflow\n\n" + workflow);
  if (surface !== "cli") return guide;
  return guide
    .replace("## Setup", "## Setup\n\nReuse Fortrip tools. Prefer remote MCP with OAuth at `https://mcp.fortrip.ai/`, then local MCP for stdio-only clients. When MCP is supported, skip the CLI steps. For a connection test only, search for three hotels in Kyoto, Japan.\n\n### Shell only")
    .replace(/^Running `fortrip whoami`.*$/m, "Run `fortrip whoami --json` first. For a setup test run `fortrip hotels search --place-name Kyoto --country JP --limit 3` and stop. On exit 5 use the exact version the service recommends. If an environment token is rejected, have the user fix it locally.")
    .replace("An unpaid order for one offer, with its terms and a payment link", "A real order. Merchant API keys reserve credit and book immediately")
    .replace("--room 2 --room 2 [--require-free-cancellation]", "--room 2")
    .replace(" --guest 2:Mary:Smith", "")
    .replace("## Ordering", "## Ordering\n\nCheck `tier` with `fortrip whoami --json` using the same credential for offers and the order. Stop if unknown. For `standard`, follow the payment steps below. For `merchant`, show the stay, guests, contact, total, currency, terms and credit impact. Obtain explicit approval before creating an order. Creation reserves credit and submits a real reservation immediately. There is no payment link or token. Check status after submission.")
    .replace("run it again with the same token: it is never charged twice.", "read the order first. Retry once with the same token only if still awaiting payment with no payment in progress.");
}

// First, so that the contract below renders from the fresh fragments.
await update(GUIDE_DATA, await embeddedGuide());

const { renderGuide } = await import("../packages/contract/src/index.ts");
for (const { dir, surface, options, planning, name, description } of guideDataOnly ? [] : SKILLS) {
  await update(
    `${dir}/SKILL.md`,
    forCliVersion(`---\nname: ${name}\ndescription: ${description}\n---\n\n${liveSkill(renderGuide(surface, "main", options), surface)}`),
  );
  if (planning === false) continue;
  await update(`${dir}/references/planning.md`, forCliVersion(renderGuide(surface, "planning", options)));
}

if (stale.length > 0) {
  console.error(
    `${stale.length} generated file(s) out of date: ${stale.join(", ")}\nRun \`pnpm generate\` and commit the result.`,
  );
  process.exit(1);
}
if (check) console.log("Generated files are up to date.");
