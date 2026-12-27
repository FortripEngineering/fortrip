import { z } from "zod";

import * as account from "../src/outputs/account.ts";
import * as accountSummary from "../src/outputs/account-summary.ts";
import * as errorDetails from "../src/outputs/error-details.ts";
import * as esim from "../src/outputs/esim.ts";
import * as history from "../src/outputs/history.ts";
import * as hotel from "../src/outputs/hotel.ts";
import * as offer from "../src/outputs/offer.ts";
import * as order from "../src/outputs/order.ts";
import * as place from "../src/outputs/place.ts";
import * as points from "../src/outputs/points.ts";
import * as priceMatch from "../src/outputs/price-match.ts";
import * as priceWatch from "../src/outputs/price-watch.ts";
import * as search from "../src/outputs/search.ts";

/*
 * Every published v1 output schema, found by module export so a new schema
 * cannot be left out of the openness, unknown-is-not-no and snapshot checks.
 * Keyed `module.export`. An MCP result is text only, so there are
 * no MCP output schemas beside them.
 */

const MODULES: Record<string, Record<string, unknown>> = {
  account,
  "account-summary": accountSummary,
  "error-details": errorDetails,
  esim,
  history,
  hotel,
  offer,
  order,
  place,
  points,
  "price-match": priceMatch,
  "price-watch": priceWatch,
  search,
};

function isSchema(value: unknown): value is z.ZodType {
  return (
    typeof value === "object" &&
    value !== null &&
    "_zod" in value &&
    typeof (value as { _zod: { def?: unknown } })._zod.def === "object"
  );
}

export const OUTPUT_SCHEMAS: Readonly<Record<string, z.ZodType>> =
  Object.fromEntries(
    Object.entries(MODULES).flatMap(([module, exports]) =>
      Object.entries(exports)
        .filter(([, value]) => isSchema(value))
        .map(([name, value]) => [`${module}.${name}`, value as z.ZodType]),
    ),
  );

/**
 * The response schemas the API publishes, by name: the snapshot and the
 * unknown-is-not-no walk cover these (their components are inside them).
 */
export const PUBLISHED_SCHEMAS: Readonly<Record<string, z.ZodType>> = {
  searchResult: search.searchResult,
  hotel: hotel.hotel,
  hotelOffersResult: offer.hotelOffersResult,
  esimSearchResult: esim.esimSearchResult,
  order: order.order,
  orderList: order.orderList,
  priceMatch: priceMatch.priceMatch,
  priceWatches: priceWatch.priceWatches,
  accountSummary: accountSummary.accountSummary,
  meResult: account.meResult,
  authConfig: account.authConfig,
  errorEnvelope: errorDetails.errorEnvelope,
};

export type JsonSchema = Record<string, unknown>;

/** The published JSON Schema of an output schema. */
export function jsonSchemaOf(schema: z.ZodType): JsonSchema {
  return z.toJSONSchema(schema, { io: "output" }) as JsonSchema;
}
