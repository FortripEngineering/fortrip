import { TOOLS, type ToolName } from "@fortrip/agent-contract";
import type { z } from "zod";

function inputOf(name: ToolName): z.ZodType {
  const schema = TOOLS.find((tool) => tool.name === name)?.input;
  if (!schema) throw new Error(`${name} has no input schema in the contract`);
  return schema;
}

/** Input schemas the docs render; each field's text is its `.describe()`,
 *  and `schema-rows.test.ts` fails when the contract gains a field without
 *  one. */
export const TOOL_INPUTS: Record<ToolName, z.ZodType> = {
  search_hotels: inputOf("search_hotels"),
  get_hotel: inputOf("get_hotel"),
  get_hotel_offers: inputOf("get_hotel_offers"),
  request_price_match: inputOf("request_price_match"),
  get_price_match: inputOf("get_price_match"),
  create_order: inputOf("create_order"),
  get_order: inputOf("get_order"),
  list_orders: inputOf("list_orders"),
  cancel_order: inputOf("cancel_order"),
  pay_order: inputOf("pay_order"),
  create_price_watch: inputOf("create_price_watch"),
  list_price_watches: inputOf("list_price_watches"),
  delete_price_watch: inputOf("delete_price_watch"),
};
