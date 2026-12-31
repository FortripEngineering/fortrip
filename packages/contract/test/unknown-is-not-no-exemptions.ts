/*
 * Spec §6, "Unknown is not no": every array or boolean in a response is
 * nullable or has a sibling flag (`known`, `disclosure`, `status`)
 * saying whether the source stated it. These fields are exempt because they
 * are always fully known. A key names a field by its property path, matched
 * whole or as a dotted suffix (`localities.items` covers
 * `coverage.localities.items`).
 */

const RESULT_LIST = "A result list: the API built it, so an empty list means none, not unknown";
const REQUEST_ECHO = "An echo of the request: it says what the caller sent";
const API_DECIDES = "A flag the API itself decides, so it is never unknown";
const THE_FLAG = "The flag that says whether the source stated its siblings";

export const UNKNOWN_IS_NOT_NO_EXEMPTIONS: Readonly<Record<string, string>> = {
  data: `${RESULT_LIST} (a page of hotels or orders).`,
  notes: `${RESULT_LIST} (the notes the search added).`,
  "notes.details.places": `${RESULT_LIST} (the same-name places an area holds; a note without them has no details).`,
  offers: `${RESULT_LIST} (the offers left after selection).`,
  items: `${RESULT_LIST} (an order's items).`,
  issues: `${RESULT_LIST} (what was wrong with the request).`,
  changes: `${RESULT_LIST} (every change between the offer and the verify).`,
  dates: `${REQUEST_ECHO} (each date has an answer, even when no hotel has offers).`,
  hotels: `${RESULT_LIST} (the hotels that have offers).`,
  unavailable: `${RESULT_LIST} (the hotels without offers, each with a reason).`,
  candidates: `${RESULT_LIST} (the places a name could mean).`,
  "localities.items": `${RESULT_LIST} (the top localities of the scope).`,
  "localities.items.includes": `${RESULT_LIST} (other places a locality includes).`,
  rooms: `${REQUEST_ECHO} (the rooms of the stay).`,
  childrenAges: `${REQUEST_ECHO} (each child's age; empty means no children).`,
  retryable: `${API_DECIDES} (whether retrying can help).`,
  mandatory: `${API_DECIDES} (whether a fee is charged whatever the guest chooses).`,
  worse: `${API_DECIDES} (whether a change is worse for the guest).`,
  available_instruments: `${RESULT_LIST} (the instruments a payment handler takes).`,
  bookable: `${API_DECIDES} (whether the hotel is still in the index).`,
  cityLike: `${API_DECIDES} (frozen per gazetteer release; null where not computed).`,
  known: `${THE_FLAG} (meals).`,
  canAdd: `${RESULT_LIST} (what an unpaid order can still take; absent when nothing).`,
  "canAdd.countries": `${RESULT_LIST} (the countries an addition covers).`,
  "details.items": `${RESULT_LIST} (each item of an order that still stands).`,
  "offers.countries": `${RESULT_LIST} (the countries an eSIM offer covers).`,
  "offers.refundable": `${API_DECIDES} (an eSIM the supplier doesn't say it takes back is offered as one it doesn't).`,
  "offers.tracksUsage": `${API_DECIDES} (whether an eSIM's order will say how much data is left).`,
  "indicativePrice.forBeds": `${API_DECIDES} (whether the estimate is worked out for beds).`,
  "coupons.categories": `${RESULT_LIST} (the item types a coupon covers: its own rule, never empty).`,
  "coupons.firstOrderOnly": `${API_DECIDES} (whether a coupon is for a first order: its own rule).`,
  "friendGets.categories": `${RESULT_LIST} (as a coupon's own, of the one a friend gets).`,
  "friendGets.firstOrderOnly": `${API_DECIDES} (as a coupon's own, of the one a friend gets).`,
  watches: `${RESULT_LIST} (the user's price watches).`,
  "history.calls": `${RESULT_LIST} (recent calls selected for this answer).`,
  "history.calls.places": `${RESULT_LIST} (places recorded for the call).`,
  "history.calls.hotels": `${RESULT_LIST} (hotels recorded for the call).`,
  "history.notes": `${RESULT_LIST} (notes selected for this answer).`,
  "history.notes.places": `${RESULT_LIST} (places recorded for the note).`,
  "compared.inPersonFeesCounted": `${API_DECIDES} (whether both prices count what is paid in person).`,
};
