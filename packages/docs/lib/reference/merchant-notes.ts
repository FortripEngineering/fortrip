import type { Lang } from "../i18n.ts";

export interface MerchantNoteSpec {
  href: string;
  label: Record<Lang, string>;
  text: Record<Lang, string>;
  linkText: Record<Lang, string>;
}

/** Short callouts shown on the operation pages whose behavior changes or is
 *  disabled for merchant accounts, linking to the full guide section. */
export const MERCHANT_NOTES: Record<string, MerchantNoteSpec> = {
  create_order: {
    href: "/merchants#create",
    label: { en: "Merchant accounts", zh: "商户账户" },
    text: {
      en: "Bills the order's total to the credit line and books with the hotel in the same call, with no payment link.",
      zh: "在同一次调用中将订单总额计入授信额度并向酒店提交预订，不生成支付链接。",
    },
    linkText: { en: "Create a merchant order", zh: "查看商户下单说明" },
  },
  pay_order: {
    href: "/merchants#not-available",
    label: { en: "Merchant accounts", zh: "商户账户" },
    text: {
      en: "Not used: merchant orders are billed to a credit line on creation and answer `409 order_not_payable`.",
      zh: "不使用此接口：商户订单在创建时已计入授信额度，调用会返回 `409 order_not_payable`。",
    },
    linkText: { en: "What merchant accounts don't use", zh: "查看商户不使用的功能" },
  },
  request_price_match: {
    href: "/merchants#not-available",
    label: { en: "Merchant accounts", zh: "商户账户" },
    text: {
      en: "Not available: merchant offers are declined with `reason: \"unsupported\"`.",
      zh: "不支持比价：商户报价的比价请求会被拒绝并返回 `reason: \"unsupported\"`。",
    },
    linkText: { en: "What merchant accounts don't use", zh: "查看商户不使用的功能" },
  },
  me: {
    href: "/merchants#check",
    label: { en: "Merchant accounts", zh: "商户账户" },
    text: {
      en: "Returns `tier: \"merchant\"` and `merchant` with the credit line (`limit`, `used`, `available`).",
      zh: "返回 `tier: \"merchant\"` 以及包含授信额度（`limit`、`used`、`available`）的 `merchant` 对象。",
    },
    linkText: { en: "Check a merchant account", zh: "查看商户账户说明" },
  },
};
