// Facts the docs prose states; the docs site and the server both read them here.

/**
 * How a search resolved and ranked places as of 8.3.0.
 *
 * @deprecated The service owns these thresholds and changes them without a
 * release of this package, so the values here are not kept current. The next
 * major version removes the export.
 */
export const SEARCH_RULES = {
  /** Population at which a same-name city stays a candidate alongside an area that isn't city-like. */
  largeSettlementPopulation: 50_000,
  /** Minimum population for the most populous candidate to be picked. */
  dominanceMinPopulation: 10_000,
  /** Minimum multiple of the next candidate's population needed to pick the most populous. */
  dominanceRatio: 20,
  /** The most hotels another candidate may have, as a multiple of the most populous candidate's hotel count. */
  dominanceHotelRatio: 50,
  /** Maximum distance in meters at which same-name places can count as near-duplicates. */
  nearDuplicateMeters: 5_000,
  /** Maximum number of included places a locality lists. */
  localityIncludes: 3,
} as const;

/** How `POST /v1/orders` answers a success: `201` for a new order, `200` with the header for a replay. */
export const ORDER_HTTP = {
  createdStatus: 201,
  replayedStatus: 200,
  replayedHeader: "Idempotent-Replayed",
} as const;

/** The scope each identity field of `GET /v1/me` needs; without it the field is null. */
export const ME_SCOPES = { email: "email", name: "profile" } as const;
