import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { guestNameRe, normalizeGuestName } from "../src/guest-name.ts";

describe("guest name character set", () => {
  it("accepts the plain Latin names the old rule already allowed", () => {
    for (const name of ["Wei", "Zhang", "HUI HSIU", "Anne-Marie", "van Dijk"]) {
      assert.ok(guestNameRe.test(name), name);
    }
  });

  // The regression this module exists for: these are ordinary passport
  // spellings the old `[A-Za-z\s-]+` rejected before the supplier ever saw them.
  it("accepts apostrophes and periods", () => {
    for (const name of ["O'Brien", "D'Angelo", "St. John", "Jr.", "O'Neill"]) {
      assert.ok(guestNameRe.test(name), name);
    }
  });

  it("accepts a curly apostrophe typed on a phone keyboard", () => {
    assert.ok(guestNameRe.test("O’Brien"));
  });

  it("still refuses CJK and accented Latin — transliteration is the rule", () => {
    for (const name of ["张", "伟", "José", "Müller", "Nguyễn"]) {
      assert.equal(guestNameRe.test(name), false, name);
    }
  });

  it("refuses names that are punctuation only or start with punctuation", () => {
    for (const name of ["", " ", "...", "-Wei", "'", ".Zhang"]) {
      assert.equal(guestNameRe.test(name), false, JSON.stringify(name));
    }
  });

  it("refuses digits and separators that aren't name punctuation", () => {
    for (const name of ["Wei2", "Zhang_Wei", "a@b", "Wei/Li"]) {
      assert.equal(guestNameRe.test(name), false, name);
    }
  });
});

describe("normalizeGuestName", () => {
  it("straightens curly apostrophes", () => {
    assert.equal(normalizeGuestName("O’Brien"), "O'Brien");
    assert.equal(normalizeGuestName("O‘Brien"), "O'Brien");
  });

  it("collapses whitespace and trims", () => {
    assert.equal(normalizeGuestName("  HUI   HSIU  "), "HUI HSIU");
  });

  it("leaves an already-clean name untouched", () => {
    assert.equal(normalizeGuestName("Anne-Marie"), "Anne-Marie");
  });

  // Normalization runs BEFORE the pattern check, so a phone-typed name has to
  // survive the round trip — otherwise the fix only works on desktop.
  it("produces a value the pattern accepts", () => {
    assert.ok(guestNameRe.test(normalizeGuestName(" O’Brien ")));
  });
});
