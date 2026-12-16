import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { pluginVersionProblem } from "./plugin-version.mjs";

describe("the Claude plugin's version against the base branch", () => {
  it("passes when nothing under the plugin changed, whatever the version", () => {
    assert.equal(pluginVersionProblem("1.15.1", { version: "1.15.1", changed: false }), null);
  });

  it("fails a change that doesn't raise the version", () => {
    for (const version of ["1.15.1", "1.15.0", "0.9.9"]) {
      assert.match(
        pluginVersionProblem(version, { version: "1.15.1", changed: true }) ?? "",
        new RegExp(`${version.replaceAll(".", "\\.")} is not greater than 1\\.15\\.1`),
        version,
      );
    }
  });

  it("passes a change with a greater version, compared as numbers", () => {
    for (const [version, main] of [["1.15.2", "1.15.1"], ["1.16.0", "1.15.9"], ["1.10.0", "1.9.0"], ["2.0.0", "1.15.1"]]) {
      assert.equal(pluginVersionProblem(version as string, { version: main as string, changed: true }), null, version);
    }
  });

  it("fails a version that isn't a.b.c", () => {
    assert.match(pluginVersionProblem("1.16", { version: "1.15.1", changed: true }) ?? "", /not a\.b\.c/);
  });

  it("has nothing to compare when the base branch can't be read", () => {
    assert.equal(pluginVersionProblem("1.15.1", undefined), null);
  });
});
