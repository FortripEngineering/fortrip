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

  it("refuses other scripts and accents: names are tested once normalized", () => {
    for (const name of ["张", "伟", "Мария", "José", "Müller", "Nguyễn"]) {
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

  it("reads the Hawaiian ʻ and the letter ʼ as an apostrophe", () => {
    for (const [typed, booked] of [
      ["Kaʻiulani", "Ka'iulani"],
      ["Kaʼiulani", "Ka'iulani"],
      // The mark is no letter of the word it stands before.
      ["ʻLü", "Lyu"],
    ] as const) {
      assert.equal(normalizeGuestName(typed), booked);
      assert.ok(guestNameRe.test(booked), booked);
    }
  });

  it("drops the apostrophe a name begins with, as a passport's machine-readable line does", () => {
    for (const typed of ["'t Hooft", "’t Hooft", "‘t Hooft", "ʼt Hooft", "  't  Hooft "]) {
      assert.equal(normalizeGuestName(typed), "t Hooft", typed);
      assert.ok(guestNameRe.test(normalizeGuestName(typed)), typed);
    }
    assert.equal(normalizeGuestName("ʻOkina"), "Okina");
    // One mark and no more: the rest is no name.
    for (const typed of ["''t Hooft", "' t Hooft", "'-Wei", "'...", "'", "-Wei", "..."]) {
      assert.equal(guestNameRe.test(normalizeGuestName(typed)), false, typed);
    }
  });

  it("collapses whitespace and trims", () => {
    assert.equal(normalizeGuestName("  HUI   HSIU  "), "HUI HSIU");
  });

  it("leaves an already-clean name untouched", () => {
    assert.equal(normalizeGuestName("Anne-Marie"), "Anne-Marie");
  });

  it("writes accented letters as a passport's machine-readable line does", () => {
    for (const [typed, booked] of [
      ["Müller", "Mueller"],
      ["MÜLLER", "MUELLER"],
      ["MÜLLER von Berg", "MUELLER von Berg"],
      ["Özil", "Oezil"],
      ["Ö", "OE"],
      ["Weiß", "Weiss"],
      ["GROßMANN", "GROSSMANN"],
      // A Chinese passport's LYU and NYU; a longer name is no such syllable.
      ["Lü", "Lyu"],
      ["LÜ", "LYU"],
      ["Lǚ", "Lyu"],
      ["Nüe", "Nyue"],
      ["Lüders", "Lueders"],
      ["Åberg", "Aaberg"],
      ["Søren", "Soeren"],
      ["Łukasz", "Lukasz"],
      ["Þór", "Thor"],
      ["Đặng", "Dang"],
      ["José", "Jose"],
      ["Núñez", "Nunez"],
      ["Agüero", "Aguero"],
      ["Raül", "Raul"],
      ["Zoë", "Zoe"],
      ["François", "Francois"],
      ["Nguyễn", "Nguyen"],
      ["Yılmaz", "Yilmaz"],
      ["İpek", "Ipek"],
      ["Dvořák", "Dvorak"],
      ["Əliyev", "Eliyev"],
      // Typed as a letter and a combining mark.
      ["Mu\u0308ller", "Mueller"],
    ] as const) {
      assert.equal(normalizeGuestName(typed), booked, typed);
      assert.ok(guestNameRe.test(booked), booked);
    }
  });

  it("leaves another script for the pattern to refuse", () => {
    for (const name of ["张伟", "Мария", "محمد", "田中がく", "प्रिया", "สมชาย", "김민수"]) {
      assert.equal(normalizeGuestName(name), name);
      assert.equal(guestNameRe.test(name), false, name);
    }
  });

  // Normalization runs BEFORE the pattern check, so a phone-typed name has to
  // survive the round trip — otherwise the fix only works on desktop.
  it("produces a value the pattern accepts", () => {
    assert.ok(guestNameRe.test(normalizeGuestName(" O’Brien ")));
  });
});
