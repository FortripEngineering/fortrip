import { z } from "zod";

import { money } from "../conventions/money.ts";
import { openEnum, openObject } from "../conventions/open.ts";

/* `GET /v1/me` and `GET /v1/auth/config` (spec §6, Auth). */

/** `standard`: the guest pays each order. `merchant`: the account collects
 *  from its own guests, and its orders are billed to its credit line with
 *  Fortrip, paid against a monthly statement. */
export const ACCOUNT_TIERS = ["standard", "merchant"] as const;

export type AccountTier = (typeof ACCOUNT_TIERS)[number];

/** `active`: orders are billed to the credit line. `suspended`: no new order
 *  can be billed to it. */
export const MERCHANT_STATUSES = ["active", "suspended"] as const;

export type MerchantStatus = (typeof MERCHANT_STATUSES)[number];

/** A merchant account's credit line with Fortrip. */
export const merchantAccount = openObject({
  status: openEnum(MERCHANT_STATUSES).describe(
    "active: orders are billed to the credit line. suspended: no new order can be billed to it.",
  ),
  credit: openObject({
    limit: money.describe("The credit line: the most that can be reserved and owed at once."),
    used: money.describe(
      "What is reserved for orders the hotel has not confirmed yet, plus what is owed: billed, less what Fortrip has received. Never below 0.",
    ),
    available: money.describe(
      "The most a new order's total can be: limit less reserved and owed, never below 0. It can be more than limit when the account has paid ahead.",
    ),
  }),
});

export type MerchantAccount = z.infer<typeof merchantAccount>;

/** The signed-in user. `tier` and `merchant` are absent from a server
 *  before 8.2. */
export const meResult = openObject({
  userId: z.string(),
  email: z.string().nullable(),
  name: z.string().nullable(),
  tier: openEnum(ACCOUNT_TIERS)
    .optional()
    .describe(
      "standard: the guest pays each order. merchant: the account collects from its own guests, and its orders are billed to its credit line with Fortrip. Absent from a server before 8.2.",
    ),
  merchant: merchantAccount
    .nullable()
    .optional()
    .describe("The credit line of a merchant account; null for a standard one. Absent from a server before 8.2."),
});

export type MeResult = z.infer<typeof meResult>;

/**
 * Public: where and how the CLI signs in with the device flow. `scopes` is
 * one space-separated string.
 */
export const authConfig = openObject({
  issuer: z.string(),
  clientId: z.string(),
  scopes: z.string(),
  deviceAuthorizationEndpoint: z.string(),
  tokenEndpoint: z.string(),
  revocationEndpoint: z.string(),
});

export type AuthConfig = z.infer<typeof authConfig>;
