import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { agentSources } from "./agent-texts.ts";
import { RETIRED } from "./retired.ts";

/*
 * What is in retired.ts stays out of every text an agent reads: the tool
 * descriptions and schemas, the CLI's commands, the next steps, the guide,
 * every result and error as rendered, the generated skills and the plugins.
 */

/** Only the token is USD-only: "in USD" is said of it alone. */
const IN_USD = /\bin USD\b/;

describe("no stale copy in what agents read", () => {
  const sources = agentSources();
  const texts = Object.values(sources).flat();

  it("collects the tools, commands, next steps, guide, results, errors, skills and plugins", () => {
    for (const [name, source] of Object.entries(sources)) {
      assert.ok(source.length > 0 && source.every((t) => t.text.trim()), name);
    }
    assert.ok(texts.length > 300, String(texts.length));
    // The exemptions are not vacuous: each holds a statement in USD.
    for (const where of ["PAY_NEXT_STEP", "payNextStep(mcp)", "payNextStep(cli)"]) {
      assert.match(texts.find((t) => t.where === where)?.text ?? "", IN_USD, where);
    }
  });

  it("states none of the old facts", () => {
    const found = texts.flatMap(({ where, text }) =>
      RETIRED.filter((pattern) => pattern.test(text)).map((pattern) => `${where}: ${pattern}`),
    );
    assert.deepEqual(found, []);
  });

  it('says "in USD" only of the token', () => {
    const found = texts
      .filter(({ text, usdAllowed }) => !usdAllowed && IN_USD.test(text))
      .map(({ where, text }) => `${where}: …${text.slice(Math.max(0, text.search(IN_USD) - 60), text.search(IN_USD) + 20)}…`);
    assert.deepEqual(found, []);
  });
});
