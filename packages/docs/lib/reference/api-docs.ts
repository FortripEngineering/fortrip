import {
  ACCOUNT_ROUTES,
  HTTP_ROUTES,
  type HttpRoute,
  PUBLIC_ORIGINS,
  type ToolName,
} from "@fortrip/agent-contract";

/** `https://api.fortrip.ai/v1`: the contract's paths all start with `/v1`. */
export const API_BASE_URL = `${PUBLIC_ORIGINS.api}/v1`;

export type EndpointGroup = "hotels" | "esims" | "orders" | "price_match" | "price_watch" | "account";

export interface Endpoint {
  method: HttpRoute["method"];
  /** From the contract's routes, `{name}` for a path parameter. */
  path: string;
  title: string;
  /** Sidebar group under APIs (`Hotels`, `Orders`, `Price match`, `Price watch`, `Account`). */
  group: EndpointGroup;
  /** The MCP tool that takes the same input, if any. */
  tool: ToolName | null;
  /** The page slug of the CLI command that calls it. */
  cliSlug: string;
  /** Where the input is read. */
  input: "body" | "query" | "none";
  /** Sign-in needed: every endpoint but the OAuth sign-in settings. */
  auth: boolean;
}

type Docs = Pick<Endpoint, "title" | "group" | "cliSlug" | "input" | "auth">;

/** What the routes don't say, by tool, in docs order; a tool the contract
 *  routes fails the typecheck until it is listed. */
const TOOL_ENDPOINTS: Record<ToolName, Docs> = {
  search_hotels: { title: "Search hotels", group: "hotels", cliSlug: "hotels-search", input: "body", auth: true },
  get_hotel: { title: "Hotel details", group: "hotels", cliSlug: "hotels-get", input: "query", auth: true },
  get_hotel_offers: { title: "Live offers", group: "hotels", cliSlug: "hotels-offers", input: "body", auth: true },
  search_esims: { title: "Search eSIMs", group: "esims", cliSlug: "esims-search", input: "body", auth: true },
  manage_esim: { title: "Manage eSIM", group: "esims", cliSlug: "esims-manage", input: "body", auth: true },
  create_order: { title: "Create order", group: "orders", cliSlug: "orders-create", input: "body", auth: true },
  get_order: { title: "Get order", group: "orders", cliSlug: "orders-get", input: "query", auth: true },
  list_orders: { title: "List orders", group: "orders", cliSlug: "orders-list", input: "query", auth: true },
  cancel_order: { title: "Cancel order", group: "orders", cliSlug: "orders-cancel", input: "body", auth: true },
  pay_order: { title: "Pay order", group: "orders", cliSlug: "orders-pay", input: "body", auth: true },
  request_price_match: { title: "Request price match", group: "price_match", cliSlug: "hotels-price-match", input: "body", auth: true },
  get_price_match: { title: "Get price match", group: "price_match", cliSlug: "hotels-price-match-status", input: "query", auth: true },
  watch_price: { title: "Watch a price", group: "price_watch", cliSlug: "prices-watch", input: "body", auth: true },
  manage_account: { title: "Coupons, points and notes", group: "account", cliSlug: "account", input: "body", auth: true },
};

const ACCOUNT_ENDPOINTS: Record<keyof typeof ACCOUNT_ROUTES, Omit<Docs, "group">> = {
  me: { title: "Account", cliSlug: "whoami", input: "none", auth: true },
  authConfig: { title: "OAuth sign-in settings", cliSlug: "login", input: "none", auth: false },
};

/** The v1 endpoints (spec §6), in docs order. */
export const ENDPOINTS: Endpoint[] = [
  ...(Object.keys(TOOL_ENDPOINTS) as ToolName[]).map((tool) => ({
    method: HTTP_ROUTES[tool].method,
    path: HTTP_ROUTES[tool].path,
    tool,
    ...TOOL_ENDPOINTS[tool],
  })),
  ...(Object.keys(ACCOUNT_ENDPOINTS) as Array<keyof typeof ACCOUNT_ROUTES>).map((name) => ({
    method: ACCOUNT_ROUTES[name].method,
    path: ACCOUNT_ROUTES[name].path,
    group: "account" as const,
    tool: null,
    ...ACCOUNT_ENDPOINTS[name],
  })),
];

/** The page of an operation with a tool: `/reference/<tool>`. */
export const referenceHref = (tool: ToolName) => `/reference/${tool}`;

/** Where the reference page's input starts, as Fumadocs OpenAPI names its
 *  sections: the JSON body of a POST, else the path or query parameters. */
export function inputAnchor(route: HttpRoute): string {
  if (route.method === "POST") return "request-body";
  return route.pathFields.length > 0 ? "parameters-path" : "parameters-query";
}
