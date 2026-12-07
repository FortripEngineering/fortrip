import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, it } from "node:test";

import { checkChangelog } from "./changelog-gate.ts";
import { releaseFiles, type ReleaseFiles } from "./release.ts";

const pkg = (version: string) => `${JSON.stringify({ name: "x", version, private: false }, null, 2)}\n`;
const registry = (version: string, cli: string) =>
  `${JSON.stringify({ name: "n", version, packages: [{ registryType: "npm", identifier: "fortrip", version: cli }] }, null, 2)}\n`;
const CHANGELOG = "# Changelog\n\n## 8.1.0\n\nNot released yet.\n\n### Offers\n\n- New.\n\n## 8.0.0\n\nReleased 2026-12-04.\n";
const files = (over: Partial<ReleaseFiles> = {}): ReleaseFiles => ({
  contract: pkg("8.0.0"),
  cli: pkg("8.0.0"),
  registry: registry("1.4.39", "8.0.0"),
  changelog: CHANGELOG,
  ...over,
});
const version = (json: string) => (JSON.parse(json) as { version: string }).version;
const listed = (json: string) => (JSON.parse(json) as { packages: { version: string }[] }).packages[0]?.version;

describe("pnpm release", () => {
  it("an rc sets both packages and the Registry's package, raises the entry once, and leaves the changelog undated", () => {
    const out = releaseFiles(files(), "8.1.0-rc.0", { today: "2026-12-08", registryOnMain: "1.4.39" });
    assert.equal(version(out.contract), "8.1.0-rc.0");
    assert.equal(version(out.cli), "8.1.0-rc.0");
    assert.equal(listed(out.registry), "8.1.0-rc.0");
    assert.equal(version(out.registry), "1.4.40");
    assert.equal(out.changelog, CHANGELOG);
    assert.deepEqual(checkChangelog("8.1.0-rc.0", out.changelog), { ok: true });
    // A second rc on the same branch doesn't raise the entry again.
    const again = releaseFiles(out, "8.1.0-rc.1", { today: "2026-12-09", registryOnMain: "1.4.39" });
    assert.equal(version(again.registry), "1.4.40");
    assert.equal(listed(again.registry), "8.1.0-rc.1");
  });

  it("a release dates its changelog entry, which the changelog gate then passes", () => {
    const out = releaseFiles(files(), "8.1.0", { today: "2026-12-20", registryOnMain: "1.4.39" });
    assert.equal(version(out.contract), "8.1.0");
    assert.match(out.changelog, /## 8\.1\.0\n\nReleased 2026-12-20\.\n\n### Offers/);
    assert.doesNotMatch(out.changelog, /Not released yet/);
    assert.deepEqual(checkChangelog("8.1.0", out.changelog), { ok: true });
  });

  it("keeps each file's formatting: only the versions change", () => {
    const real = (path: string) => readFileSync(new URL(`../${path}`, import.meta.url), "utf8");
    const before = files({
      contract: real("packages/contract/package.json"),
      cli: real("packages/cli/package.json"),
      registry: real("plugins/registry/server.json"),
      changelog: "## 99.0.0\n\nNot released yet.\n",
    });
    // A version the packages never have, so every version line moves.
    const out = releaseFiles(before, "99.0.0-rc.0", { today: "2026-12-08", registryOnMain: "99.0.0" });
    for (const key of ["contract", "cli", "registry"] as const) {
      const [was, now] = [before[key].split("\n"), out[key].split("\n")];
      assert.equal(now.length, was.length, key);
      const changed = now.filter((line, i) => line !== was[i]);
      assert.ok(changed.length > 0 && changed.every((line) => /^\s*"version": "/.test(line)), `${key}: ${changed.join(" | ")}`);
    }
  });

  it("dates its own version's entry, not a newer one above it", () => {
    const changelog = CHANGELOG.replace("## 8.1.0", "## 8.2.0\n\nNot released yet.\n\n### Orders\n\n- Later.\n\n## 8.1.0");
    const out = releaseFiles(files({ changelog }), "8.1.0", { today: "2026-12-20", registryOnMain: "1.4.39" });
    assert.match(out.changelog, /## 8\.2\.0\n\nNot released yet\./);
    assert.match(out.changelog, /## 8\.1\.0\n\nReleased 2026-12-20\./);
  });

  it("raises the entry over main's when the branch is behind it, and again once main caught up", () => {
    const behind = releaseFiles(files({ registry: registry("1.4.30", "8.0.0") }), "8.1.0-rc.0", {
      today: "2026-12-08",
      registryOnMain: "1.4.39",
    });
    assert.equal(version(behind.registry), "1.4.40");
    // main took 1.4.40 for another change while this branch waited.
    const again = releaseFiles(behind, "8.1.0-rc.0", { today: "2026-12-09", registryOnMain: "1.4.40" });
    assert.equal(version(again.registry), "1.4.41");
  });

  it("refuses a version that isn't X.Y.Z or X.Y.Z-rc.N, or that has no changelog entry", () => {
    for (const bad of ["8.1", "v8.1.0", "8.1.0-beta.1", "8.1.0-rc"]) {
      assert.throws(() => releaseFiles(files(), bad, { today: "2026-12-08", registryOnMain: "1.4.39" }), /X\.Y\.Z/, bad);
    }
    assert.throws(
      () => releaseFiles(files(), "8.2.0", { today: "2026-12-08", registryOnMain: "1.4.39" }),
      /no "## 8\.2\.0" entry/,
    );
  });

  it("keeps an entry version already raised over main's, by hand too", () => {
    const out = releaseFiles(files({ registry: registry("1.5.0", "8.0.0") }), "8.1.0-rc.0", {
      today: "2026-12-08",
      registryOnMain: "1.4.39",
    });
    assert.equal(version(out.registry), "1.5.0");
  });

  it("without origin/main, raises the entry over its own version", () => {
    const out = releaseFiles(files(), "8.1.0-rc.0", { today: "2026-12-08", registryOnMain: null });
    assert.equal(version(out.registry), "1.4.40");
  });
});
