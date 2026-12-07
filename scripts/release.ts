/**
 * `pnpm release X.Y.Z` or `pnpm release X.Y.Z-rc.N`: sets every version a
 * release moves, in the release PR (MAINTAINING.md, Releasing):
 *
 * - both packages' `version`;
 * - the MCP Registry entry's npm package, and the entry's own `version`,
 *   raised once over origin/main's (the Registry takes only a greater one);
 * - for X.Y.Z, its changelog entry's date, in place of "Not released yet.".
 *
 * Then it runs `pnpm generate`. The plugins' own versions follow their own
 * changes, not a release: validate.mjs checks the Claude plugin's.
 */
import { execFileSync } from "node:child_process";
import { readFileSync, writeFileSync } from "node:fs";
import { pathToFileURL } from "node:url";
import { changelogVersions } from "./changelog-gate.ts";
import { isGreater, parseVersion } from "./registry-entry.mjs";

export interface ReleaseFiles {
  contract: string;
  cli: string;
  registry: string;
  changelog: string;
}

const PATHS: Record<keyof ReleaseFiles, string> = {
  contract: "packages/contract/package.json",
  cli: "packages/cli/package.json",
  registry: "plugins/registry/server.json",
  changelog: "packages/docs/content/docs/changelog.mdx",
};

const VERSION = /^\d+\.\d+\.\d+(?:-rc\.\d+)?$/;

const json = (text: string) => JSON.parse(text) as Record<string, unknown>;
const written = (value: unknown) => `${JSON.stringify(value, null, 2)}\n`;

/** The files with `version` released: what `pnpm release` writes. */
export function releaseFiles(
  files: ReleaseFiles,
  version: string,
  { today, registryOnMain }: { today: string; registryOnMain: string | null },
): ReleaseFiles {
  if (!VERSION.test(version)) throw new Error(`${version} is not X.Y.Z or X.Y.Z-rc.N`);
  const stable = version.replace(/-rc\.\d+$/, "");
  if (!changelogVersions(files.changelog).includes(stable)) {
    throw new Error(`${PATHS.changelog} has no "## ${stable}" entry: write it first`);
  }

  const registry = json(files.registry) as {
    version: string;
    packages?: { registryType?: string; identifier?: string; version?: string }[];
  };
  const entry = registry.packages?.find((p) => p.registryType === "npm" && p.identifier === "fortrip");
  if (!entry) throw new Error(`${PATHS.registry} lists no npm package fortrip`);
  const own = parseVersion(registry.version);
  if (!own) throw new Error(`${PATHS.registry} version ${registry.version} is not a.b.c`);
  const main = registryOnMain ? parseVersion(registryOnMain) : null;
  // Over main's, whenever it isn't already; with main unknown, only when the
  // listed version moves, so running it twice raises it once.
  if (main ? !isGreater(own, main) : entry.version !== version) {
    const [major, minor, patch] = main ?? own;
    registry.version = `${major}.${minor}.${(patch as number) + 1}`;
  }
  entry.version = version;

  let changelog = files.changelog;
  if (version === stable) {
    const heading = new RegExp(`^## ${stable.replaceAll(".", "\\.")}\\b.*\\n\\nNot released yet\\.$`, "m");
    changelog = changelog.replace(heading, (match) => match.replace("Not released yet.", `Released ${today}.`));
  }

  return {
    contract: written({ ...json(files.contract), version }),
    cli: written({ ...json(files.cli), version }),
    registry: written(registry),
    changelog,
  };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const root = new URL("../", import.meta.url);
  const version = process.argv[2] ?? "";
  const read = (key: keyof ReleaseFiles) => readFileSync(new URL(PATHS[key], root), "utf8");
  let registryOnMain: string | null = null;
  try {
    registryOnMain = json(
      execFileSync("git", ["show", `origin/main:${PATHS.registry}`], { encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] }),
    ).version as string;
  } catch {
    console.warn(`origin/main:${PATHS.registry} isn't readable: the entry's version is raised over its own. Run git fetch first to compare with main.`);
  }
  try {
    const before = { contract: read("contract"), cli: read("cli"), registry: read("registry"), changelog: read("changelog") };
    const after = releaseFiles(before, version, { today: new Date().toISOString().slice(0, 10), registryOnMain });
    for (const key of Object.keys(PATHS) as (keyof ReleaseFiles)[]) {
      if (after[key] !== before[key]) {
        writeFileSync(new URL(PATHS[key], root), after[key]);
        console.log(`updated ${PATHS[key]}`);
      }
    }
  } catch (error) {
    console.error((error as Error).message);
    process.exit(1);
  }
  execFileSync("pnpm", ["generate"], { stdio: "inherit", cwd: root });
  console.log(`\nCommit, open the release PR and merge it once CI passes; then tag the merge commit v${version} on main.`);
}
