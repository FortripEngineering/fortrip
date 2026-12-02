/**
 * What a guest name may contain: Latin letters as on the passport, the spelling a
 * hotel's front desk matches. The rule is Fortrip's own.
 */

/** Straight and curly apostrophes, both accepted; curly ones normalize away. */
const CURLY_APOSTROPHES = /[‘’]/g;

/** A name once normalized (`normalizeGuestName`): a letter, then letters and
 *  name punctuation. Leading punctuation is refused so `...` or `-Wei` can't
 *  pass as a name. */
export const guestNameRe = /^[A-Za-z][A-Za-z '‘’.\-]*$/;

/** The answer to a name `guestNameRe` refuses: what to send instead. */
export const GUEST_NAME_MESSAGE =
  "Guest names must use Latin letters as on the passport (e.g. ZHANG, Wei; Müller → Mueller).";

/** Collapses whitespace and straightens curly apostrophes, so one name is
 *  stored in one spelling. Applied before `guestNameRe`. */
export function normalizeGuestName(value: string): string {
  return value.replace(CURLY_APOSTROPHES, "'").replace(/\s+/g, " ").trim();
}
