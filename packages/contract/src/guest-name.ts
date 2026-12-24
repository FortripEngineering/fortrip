/**
 * What a guest name may contain: Latin letters as on the passport, the spelling a
 * hotel's front desk matches. The rule is Fortrip's own.
 */

/** What is typed for an apostrophe: the curly ones, the Hawaiian ʻ and the
 *  letter ʼ. All become the straight one. */
const APOSTROPHES = /[‘’ʻʼ]/g;

/** A name once normalized (`normalizeGuestName`): a letter, then letters and
 *  name punctuation. Leading punctuation is refused so `...` or `-Wei` can't
 *  pass as a name. */
export const guestNameRe = /^[A-Za-z][A-Za-z '‘’.\-]*$/;

/** The answer to a name `guestNameRe` refuses: what to send instead. */
export const GUEST_NAME_MESSAGE =
  "Guest names must use Latin letters as on the passport (e.g. ZHANG, Wei).";

/** Letters written as others, as the machine-readable line of German and
 *  Nordic passports does (ICAO Doc 9303). Turkish ones print Ö and Ü as O and
 *  U, and nothing in a name tells which it is. Any other accented letter loses
 *  its accent. */
const SPELLED: Record<string, string> = {
  ä: "ae",
  ö: "oe",
  ü: "ue",
  å: "aa",
  æ: "ae",
  ø: "oe",
  œ: "oe",
  ß: "ss",
  þ: "th",
  ð: "d",
  đ: "d",
  ħ: "h",
  ı: "i",
  ł: "l",
  ə: "e",
};

/** `name` without accents: José → Jose, Müller → Mueller. Only Latin letters
 *  change: a name in another script stays as it is, for `guestNameRe` to
 *  refuse. */
function withoutAccents(name: string): string {
  return name
    .normalize("NFC")
    .replace(/[\p{L}\p{M}]+/gu, spellWord)
    .normalize("NFD")
    .replace(/(\p{Script=Latin})\p{M}+/gu, "$1")
    .normalize("NFC");
}

/** The letters of `SPELLED` in one word written out, in its capitals. */
function spellWord(word: string): string {
  // ß is written in capitals too (GROßMANN).
  const capitals = !/\p{Ll}/u.test(word.replaceAll("ß", ""));
  const plain = word.replace(/[ǖǘǚǜ]/g, "ü").replace(/[ǕǗǙǛ]/g, "Ü");
  // Chinese: a passport prints 吕 (Lü) as LYU.
  const spelled = /^[ln]üe?$/i.test(plain)
    ? { ...SPELLED, ü: "yu" }
    : SPELLED;
  return (
    plain
      // A ü said on its own (Raül, Agüero) is a u.
      .replace(/(?<=[aeio])ü|(?<=g)ü(?=[eéií])/gi, (u) => (u === "ü" ? "u" : "U"))
      .replace(/[äöüåæøœßþðđħıłəÄÖÜÅÆØŒẞÞÐĐĦŁƏ]/g, (letter) => {
        const letters = spelled[letter.toLowerCase()]!;
        if (capitals) return letters.toUpperCase();
        if (letter === letter.toLowerCase()) return letters;
        return letters[0]!.toUpperCase() + letters.slice(1);
      })
  );
}

/** One spelling of a name, the one it is booked under: without accents, with
 *  straight apostrophes and single spaces. An apostrophe it begins with goes,
 *  as in a passport's machine-readable line: 't Hooft → t Hooft. Applied
 *  before `guestNameRe`. */
export function normalizeGuestName(value: string): string {
  return withoutAccents(value.replace(APOSTROPHES, "'"))
    .replace(/\s+/g, " ")
    .trim()
    .replace(/^'/, "");
}
