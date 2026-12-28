import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, it } from "node:test";

import { CURRENCIES, EARNS_STATES } from "@fortrip/agent-contract";

const page = (name: string) => readFileSync(new URL(`../content/docs/${name}.mdx`, import.meta.url), "utf8");

/** The rows of the faq's table of what 100 points take off: "| USD | USD 1 |". */
function takesOffRows(name: string): Map<string, string> {
  const section = page(name).split("[#points]")[1]!.split("\n## ")[0]!;
  return new Map([...section.matchAll(/^\| ([A-Z]{3}) \| (\1 [\d,.]+) \|$/gm)].map((row) => [row[1]!, row[2]!]));
}

describe("points in the docs", () => {
  it("say what points take off in every currency, the same in both languages", () => {
    const rows = takesOffRows("faq");
    assert.deepEqual([...rows.keys()].sort(), [...CURRENCIES].sort());
    assert.deepEqual([...takesOffRows("faq.zh")], [...rows]);
  });

  it("say at the first step which amount the user pays, in both languages", () => {
    for (const name of ["payments", "payments.zh"]) {
      const offer = page(name).split("\n").find((line) => line.startsWith("1. **"))!;
      assert.match(offer, /`points\.total`.*`coupon\.total`.*`total`/, name);
    }
  });

  it("say what each state of the points an item earns means, in both languages", () => {
    for (const name of ["payments", "payments.zh"]) {
      const said = [...page(name).matchAll(/^- \*\*`(\w+)`\*\*[：:]/gm)].map((row) => row[1]);
      assert.deepEqual(said, [...EARNS_STATES], name);
    }
  });
});
