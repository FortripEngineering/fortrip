import { z } from "zod";

import { unknownFieldsMessage } from "../fields.ts";
import { CURRENCIES } from "../limits.ts";

/*
 * Money is `{ amount: "132.40", currency: "USD" }`: a decimal string (never a
 * number) and an uppercase ISO 4217 code. A response Money is open (extra
 * fields pass); a request Money is strict and in one of `CURRENCIES`, except
 * one that echoes a returned Money, which is checked as a response Money. A
 * request Money's input type is `Money` too, so a caller's `z.input` is typed.
 */

export type Money = { amount: string; currency: string };

const amountError = "amount must be a decimal string such as 132.40";
const currencyError = "currency must be a 3-letter uppercase ISO 4217 code";

export const money: z.ZodType<Money> = z.looseObject({
  amount: z.string({ error: amountError }).regex(/^\d+(\.\d+)?$/, {
    error: amountError,
  }),
  currency: z.string({ error: currencyError }).regex(/^[A-Z]{3}$/, {
    error: currencyError,
  }),
});

/** "USD", "USD or CNY", "USD, EUR or CNY". */
export const either = (names: readonly string[]) => names.join(", ").replace(/, ([^,]*)$/, " or $1");

/**
 * A Money a caller sends: in one of `currencies` (`CURRENCIES` unless the
 * field takes fewer), no unknown fields. `name` is the field it is the value
 * of, which the refusal names. `otherCurrency` replaces what a currency
 * outside `currencies` is told, where "send one of these" is the wrong
 * advice.
 */
export function requestMoney(
  name: string,
  currencies: readonly [string, ...string[]] = CURRENCIES,
  otherCurrency?: string,
): z.ZodType<Money, Money> {
  const allowed = either(currencies);
  return z.strictObject(
    {
      amount: z
        .string({ error: amountError })
        .regex(/^\d+(\.\d+)?$/, { error: amountError })
        .describe("Decimal string such as 132.40, never a number."),
      currency: z
        .enum(currencies, { error: otherCurrency ?? `currency must be ${allowed}` })
        .describe(`${allowed}.`),
    },
    {
      error: (issue) =>
        issue.code === "unrecognized_keys"
          ? unknownFieldsMessage(issue.keys)
          : `${name} must be Money: { amount: "132.40", currency: ${either(currencies.map((c) => `"${c}"`))} }`,
    },
  );
}

const STATED_AMOUNT_MAX = 16;
const statedAmountError = `amount must be a decimal string such as 132.40, of at most ${STATED_AMOUNT_MAX} characters`;

/**
 * A Money a caller states from elsewhere, such as a price the user saw on
 * another site: no unknown fields, in any currency, its code upper case.
 * `name` is the field it is the value of, which the refusal names.
 */
export function statedMoney(name: string): z.ZodType<Money, Money> {
  return z.strictObject(
    {
      amount: z
        .string({ error: statedAmountError })
        .max(STATED_AMOUNT_MAX, { error: statedAmountError })
        .regex(/^\d+(\.\d+)?$/, { error: statedAmountError })
        .describe(`Decimal string such as 132.40, never a number; at most ${STATED_AMOUNT_MAX} characters.`),
      currency: z
        .string({ error: currencyError })
        .regex(/^[A-Z]{3}$/, { error: currencyError })
        .describe("3-letter uppercase ISO 4217 code, such as USD or EUR."),
    },
    {
      error: (issue) =>
        issue.code === "unrecognized_keys"
          ? unknownFieldsMessage(issue.keys)
          : `${name} must be Money: { amount: "132.40", currency: "EUR" }`,
    },
  );
}

/**
 * A Money a caller sends back exactly as it was returned: checked as a
 * response Money, so in any currency. `name` is the field it is the value
 * of, which the refusal names, and `from` is where its value comes from,
 * which the refusal says in place of a sample: a caller told to fix and
 * resend could send a sample amount as it is.
 */
export function echoedMoney(name: string, from: string): z.ZodType<Money, Money> {
  return z.looseObject(
    {
      amount: z
        .string({ error: amountError })
        .regex(/^\d+(\.\d+)?$/, { error: amountError })
        .describe("Decimal string such as 132.40, never a number."),
      currency: z
        .string({ error: currencyError })
        .regex(/^[A-Z]{3}$/, { error: currencyError })
        .describe("3-letter uppercase ISO 4217 code, as returned."),
    },
    {
      error: (issue) =>
        issue.input === undefined
          ? `${name} is required: ${from}.`
          : `${name} must be Money, { amount, currency }: ${from}.`,
    },
  );
}
