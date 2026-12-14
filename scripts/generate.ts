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
 *                                  the CLI instead of the package's own (the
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
      "Finds, compares, prices, orders and cancels hotel stays and travel eSIMs with Fortrip's MCP tools (search_hotels, get_hotel, get_hotel_offers, search_esims, create_order, get_order, list_orders, cancel_order), from search to one order's payment link. Use when those tools are available and the user wants to find, compare, price, book or cancel a hotel stay or mobile data for a trip, including flexible dates, budgets, split stays or several destinations. Not for flights, activities, changing an existing booking, or coding work.",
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
      "Finds, compares, prices, orders and cancels hotel stays and travel eSIMs with Fortrip's MCP tools (search_hotels, get_hotel, get_hotel_offers, search_esims, create_order, get_order, list_orders, cancel_order), from search to one order's payment link. Use when those tools are available and the user wants to find, compare, price, book or cancel a hotel stay or mobile data for a trip, including flexible dates, budgets, split stays or several destinations. Not for flights, activities, changing an existing booking, or coding work.",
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
      "用 Fortrip 的 MCP 工具（search_hotels、get_hotel、get_hotel_offers、search_esims、create_order、get_order、list_orders、cancel_order）搜索、比较、预订和取消酒店住宿与旅行 eSIM，从搜索到拿到订单的付款链接。用户想找酒店、买出行流量、比价、下单或取消订单时使用，包括日期灵活、有预算或有多个目的地的情况。不用于机票、活动、修改已有订单或写代码。",
  },
  {
    dir: "skills/fortrip-cli",
    surface: "cli",
    name: "fortrip-cli",
    description:
      "Searches hotels and travel eSIMs, compares live offers, creates an order with a payment link and cancels an order through the Fortrip command-line tool (npx fortrip). Use when the user wants to find, compare, price, book or cancel a hotel stay or mobile data for a trip through Fortrip, you can run shell commands, and Fortrip's MCP tools (search_hotels, search_esims, create_order) aren't available. Not for flights, activities or changing an existing booking.",
  },
];

let check = false;
let guideDataOnly = false;
const repository = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
let root = repository;
let cliVersion = (
  JSON.parse(readFileSync(path.join(repository, "packages/cli/package.json"), "utf8")) as { version: string }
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

/**
 * A skill's text for the CLI it is published with. The guide names the
 * package as `fortrip@latest`. While the CLI is a prerelease of a new major
 * (`6.0.0-rc.0`), npm's `latest` is still the major before it, which does not
 * speak this contract, so the skill names the exact version instead. A
 * prerelease of a minor or a patch (`6.5.0-rc.0`) only adds to what `latest`
 * speaks, and its exact version is not on npm between the merge to `main`,
 * where the skill is read from, and the publish: it keeps `latest`, as a
 * release does.
 */
const pinsExactCli = (version: string) => /^\d+\.0\.0-/.test(version);

function forCliVersion(text: string): string {
  return pinsExactCli(cliVersion) ? text.replaceAll("fortrip@latest", `fortrip@${cliVersion}`) : text;
}

// First, so that the contract below renders from the fresh fragments.
await update(GUIDE_DATA, await embeddedGuide());

const { renderGuide } = await import("../packages/contract/src/index.ts");
for (const { dir, surface, options, planning, name, description } of guideDataOnly ? [] : SKILLS) {
  await update(
    `${dir}/SKILL.md`,
    forCliVersion(`---\nname: ${name}\ndescription: ${description}\n---\n\n${renderGuide(surface, "main", options)}`),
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
