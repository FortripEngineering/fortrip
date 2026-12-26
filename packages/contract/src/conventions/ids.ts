import { z } from "zod";

/** Opaque prefixed ids: a prefix, then letters or digits. The prefix says
 *  which kind of id it is; the length is not pinned, so the service can
 *  change it. */
function prefixed(prefix: string, name: string) {
  const error = `${name} must be ${prefix}_ followed by letters or digits`;
  return z
    .string({ error })
    .regex(new RegExp(`^${prefix}_[0-9A-Za-z]+$`), { error });
}

export const hotelId = prefixed("htl", "hotelId");
export const offerId = prefixed("off", "offerId");
/** A room type of one hotel, from its offers answer. */
export const roomTypeId = prefixed("rmt", "roomTypeId");
export const orderId = prefixed("ord", "orderId");
/** One item of an order. `get_order` takes it in place of the order's id. */
export const itemId = prefixed("itm", "itemId");
/** The order's Fortrip reference, for support. Opaque: its format may
 *  change, and orders keep the reference they were made with. */
export const orderReference = z
  .string()
  .describe(
    "The order's Fortrip reference, which the user quotes to support, such as FT-7KQ2MX9P. Its format may change: treat it as opaque, and don't parse or validate it.",
  );

/** An orderId, or the order's Fortrip reference as the user quotes it: `FT-`
 *  then letters or digits, in either case. */
export const orderIdOrReference = z
  .string({ error: "orderId must be ord_ followed by letters or digits, or an order's reference, FT- followed by letters or digits" })
  .regex(/^(?:ord_[0-9A-Za-z]+|[Ff][Tt]-[0-9A-Za-z]+)$/, {
    error: "orderId must be ord_ followed by letters or digits, or an order's reference, FT- followed by letters or digits",
  });
/** An orderId, an itemId (it answers the item's whole order), or the
 *  order's reference, `FT-` then letters or digits, in either case. */
export const orderIdOrItemOrReference = z
  .string({ error: "orderId must be ord_ or itm_ followed by letters or digits, or an order's reference, FT- followed by letters or digits" })
  .regex(/^(?:ord_[0-9A-Za-z]+|itm_[0-9A-Za-z]+|[Ff][Tt]-[0-9A-Za-z]+)$/, {
    error: "orderId must be ord_ or itm_ followed by letters or digits, or an order's reference, FT- followed by letters or digits",
  });
/** A price-match check, from the moment it starts. */
export const priceMatchId = prefixed("clm", "priceMatchId");
/** A price watch: Fortrip looks at one price until it drops or the watch ends. */
export const priceWatchId = prefixed("pwt", "watchId");

/** `plc_` plus letters or digits: opaque, like the other ids, so a place
 *  from another source parses too. */
export const placeId = z
  .string({ error: "placeId must be plc_ followed by letters or digits" })
  .regex(/^plc_[0-9A-Za-z]+$/, {
    error: "placeId must be plc_ followed by letters or digits",
  });
