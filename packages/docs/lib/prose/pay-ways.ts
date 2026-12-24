import { HTTP_ROUTES, type PayWay } from "@fortrip/agent-contract";

export interface PayWayDoc {
  title: string;
  /** The way's name inside a sentence. */
  short: string;
  /** When the way is open to an order. */
  when: string;
  /** When the money moves. */
  charge: string;
  /** How to pay this way. */
  body: string;
}

const PAY = `\`${HTTP_ROUTES.pay_order.method} ${HTTP_ROUTES.pay_order.path}\``;

/**
 * The ways an order is paid, keyed by the contract's `PayWay`, so a way the
 * contract gains fails the typecheck until it is described. Checked against
 * the server's behaviour: a token's payment is held, charged once for confirmed items,
 * or released when every item fails.
 */
export const PAY_WAY_DOCS: Record<PayWay, PayWayDoc> = {
  payment_link: {
    title: "Payment link",
    short: "payment link",
    when: "Only share a non-null `payment.url` for an order awaiting payment. While payment is processing, wait and read the order again. Never reuse an earlier link.",
    charge:
      "The user pays on a Fortrip page, which shows the ways to pay for the order's currency. Every order can be paid by card, Apple Pay or Google Pay: a card is entered on that page, in Stripe's form, and the money is held while items confirm, then charged once for the confirmed items. A CNY order can also be paid by Alipay or WeChat Pay. Alipay and WeChat Pay continue to the provider and take the money at once, with failed items refunded to the account paid from. Neither is shown when the stay ends too far ahead for the wallet to refund.",
    body: "Give the user `payment.url` once they have confirmed.",
  },
  stripe_shared_payment_token: {
    title: "Link token",
    short: "Link token",
    when: "Only for agents that can request a shared payment token from the user's Stripe Link wallet (US and Canadian Link accounts). Otherwise use the payment link. A token can pay only while the order's `payment.tokenRequest` is set; that field says when it is `null`. Never ask the user to type or paste a token.",
    charge:
      "The amount is held until all items have an outcome, then charged once for the confirmed items. If all items fail, the hold is released.",
    body: `Request the token from the user's Link wallet with \`payment.tokenRequest.handler.config.business_profile\` and \`payment.tokenRequest.usageLimits\`, copied as they are. Then call ${PAY} (local MCP bridge \`pay_order\`, CLI \`fortrip orders pay --token\`) with \`sharedPaymentToken\` and \`total\`, the order's \`total\`. A token pays one order only.`,
  },
};
