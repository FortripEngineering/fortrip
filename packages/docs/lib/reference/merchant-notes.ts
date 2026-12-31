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
  search_hotels: {
    href: "/merchants/integration#quote",
    label: { en: "Merchant accounts", zh: "商户账户" },
    text: {
      en: "Returns your own billed rates (USD only); the other `currency` values answer `422 currency_unavailable`.",
      zh: "返回账户自己的价格，仅支持 USD；`currency` 的其他可选值会返回 `422 currency_unavailable`。",
    },
    linkText: { en: "Merchant prices", zh: "查看商户价格说明" },
  },
  get_hotel_offers: {
    href: "/merchants/integration#quote",
    label: { en: "Merchant accounts", zh: "商户账户" },
    text: {
      en: "Returns your own billed rates (USD only); the other `currency` values answer `422 currency_unavailable`.",
      zh: "返回账户自己的价格，仅支持 USD；`currency` 的其他可选值会返回 `422 currency_unavailable`。",
    },
    linkText: { en: "Merchant prices", zh: "查看商户价格说明" },
  },
  search_esims: {
    href: "/merchants/integration#not-available",
    label: { en: "Merchant accounts", zh: "商户账户" },
    text: {
      en: "Not available: a merchant account's API key finds no eSIM offers.",
      zh: "没有 eSIM：用商户账户的 API key 搜索，不会返回报价。",
    },
    linkText: { en: "What merchant accounts don't use", zh: "查看商户不使用的功能" },
  },
  create_order: {
    href: "/merchants/integration#create",
    label: { en: "Merchant accounts", zh: "商户账户" },
    text: {
      en: "Reserves the order's total on your credit line (billed on confirmation) and books with the hotel in the same call, with no payment link and no coupon. An order holds one hotel stay.",
      zh: "在同一次调用中预占授信额度（酒店确认后出账）并向酒店提交预订，不生成支付链接，也不使用优惠券。一张订单只放一次酒店入住。",
    },
    linkText: { en: "Create a merchant order", zh: "查看商户下单说明" },
  },
  get_order: {
    href: "/merchants/integration#follow",
    label: { en: "Merchant accounts", zh: "商户账户" },
    text: {
      en: "Merchant orders carry `billing: \"merchant\"` with `payment.url: null`, and `payment.status` reflects your credit line.",
      zh: "商户订单返回 `billing: \"merchant\"` 且 `payment.url` 为 `null`，`payment.status` 表示授信额度状态。",
    },
    linkText: { en: "Follow a merchant order", zh: "查看商户订单状态说明" },
  },
  cancel_order: {
    href: "/merchants/integration#cancel",
    label: { en: "Merchant accounts", zh: "商户账户" },
    text: {
      en: "Refunds from a cancellation return to your credit line (`payment.status: \"refunded\"`), never to your customer.",
      zh: "取消订单产生的退款会退回授信额度（`payment.status: \"refunded\"`），不会退给你的客户。",
    },
    linkText: { en: "Cancel a merchant order", zh: "查看商户取消说明" },
  },
  pay_order: {
    href: "/merchants/integration#not-available",
    label: { en: "Merchant accounts", zh: "商户账户" },
    text: {
      en: "Not used: merchant orders use your credit line on creation and answer `409 order_not_payable`.",
      zh: "不使用此接口：商户订单在创建时已走授信额度，调用会返回 `409 order_not_payable`。",
    },
    linkText: { en: "What merchant accounts don't use", zh: "查看商户不使用的功能" },
  },
  request_price_match: {
    href: "/merchants/integration#not-available",
    label: { en: "Merchant accounts", zh: "商户账户" },
    text: {
      en: "Not available: merchant offers are declined with `reason: \"unsupported\"`.",
      zh: "不支持比价：商户报价的比价请求会被拒绝并返回 `reason: \"unsupported\"`。",
    },
    linkText: { en: "What merchant accounts don't use", zh: "查看商户不使用的功能" },
  },
  watch_price: {
    href: "/merchants/integration#not-available",
    label: { en: "Merchant accounts", zh: "商户账户" },
    text: {
      en: "Not available: a merchant offer's price is not watched, and the answer is `refused` with `reason: \"unsupported\"`.",
      zh: "不支持降价提醒：商户报价会返回 `refused` 和 `reason: \"unsupported\"`。",
    },
    linkText: { en: "What merchant accounts don't use", zh: "查看商户不使用的功能" },
  },
  manage_account: {
    href: "/merchants/integration#not-available",
    label: { en: "Merchant accounts", zh: "商户账户" },
    text: {
      en: "Not available: a merchant account has no coupons, points, invite link or history, a note does nothing, and a code is `refused` with `reason: \"merchant_account\"`.",
      zh: "不使用此接口：商户账户没有优惠券、积分、邀请链接和历史记录，笔记不起作用，兑换码会返回 `refused` 和 `reason: \"merchant_account\"`。",
    },
    linkText: { en: "What merchant accounts don't use", zh: "查看商户不使用的功能" },
  },
  me: {
    href: "/merchants/integration#check",
    label: { en: "Merchant accounts", zh: "商户账户" },
    text: {
      en: "Returns `tier: \"merchant\"` and `merchant` with the credit line (`limit`, `used`, `available`).",
      zh: "返回 `tier: \"merchant\"` 以及包含授信额度（`limit`、`used`、`available`）的 `merchant` 对象。",
    },
    linkText: { en: "Check a merchant account", zh: "查看商户账户说明" },
  },
};
