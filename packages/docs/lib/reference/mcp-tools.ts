import {
  COMMANDS,
  commandInvocation,
  TOOLS,
  type ToolName,
} from "@fortrip/agent-contract";
import { referenceHref } from "./api-docs.ts";
import { commandSlug } from "./cli-commands.ts";
import { responseDocFor, schemaHref, schemaTitle } from "./response-docs.ts";

export interface McpTool {
  name: ToolName;
  /** The tool's section on its operation's page. */
  href: string;
  title: string;
  group: string;
  /** The contract's description of the tool, as the model reads it. */
  summary: string;
  /** What the tool does for a person, and what it changes, in plain text:
   *  the description of its operation's page (meta, header, cards,
   *  llms.txt), before the description the model reads. */
  human: string;
  readOnly: boolean;
  /** What a call does: "Read-only", or what it writes. */
  access: string;
  /** The matching CLI command as typed: `fortrip hotels offers`. */
  cli: string;
  /** That command's slug, as `CLI_COMMANDS` names it. */
  cliSlug: string;
  /** The response schema. */
  returns: { title: string; href: string };
}

/** What the contract doesn't say about a tool: where the docs list it. The
 *  keys are in docs order, and a tool added to the contract fails the
 *  typecheck until it is listed. */
const DOCS: Record<
  ToolName,
  { group: string; access: string; human: string }
> = {
  search_hotels: {
    group: "Hotels",
    access: "Read-only",
    human:
      "Finds hotels in a place, around a point, in a country or by name, with an indicative price when you give dates. It only reads: nothing is booked or held.",
  },
  get_hotel: {
    group: "Hotels",
    access: "Read-only",
    human:
      "Shows one hotel's details: address, check-in and check-out times, description, policies, amenities and, on request, its room types. It only reads, and has no prices.",
  },
  get_hotel_offers: {
    group: "Hotels",
    access: "Read-only",
    human:
      "Gets the live, bookable offers of the hotels you name, for one date or several to compare: the total, meals, cancellation terms and confirmation of each. It only reads: nothing is booked or held.",
  },
  request_price_match: {
    group: "Hotels",
    access: "Starts a price-match check",
    human:
      "Checks the site where the user saw a lower price, which can take up to ten minutes. A match lowers the price of this booking only, up to Fortrip's limit, and books nothing.",
  },
  get_price_match: {
    group: "Hotels",
    access: "Read-only",
    human:
      "Shows where a price-match check stands: still checking, matched, partly matched or declined, with what comes off this booking when it is matched. It only reads.",
  },
  watch_price: {
    group: "Prices",
    access: "Starts or stops a price watch",
    human:
      "Watches the price of an offer the user has seen and emails them once if it drops, or lists or stops their watches. It books and holds nothing.",
  },
  search_esims: {
    group: "eSIMs",
    access: "Read-only",
    human: "Finds eSIM offers that cover every country named and last at least the number of days given, or offers that add data and days to an eSIM the user has.",
  },
  manage_esim: {
    group: "eSIMs",
    access: "Pauses or resumes an eSIM",
    human: "Stops the data of an eSIM that is on a phone, or starts it again. Its days keep running while it is paused.",
  },
  create_order: {
    group: "Orders",
    access: "Creates an unpaid order",
    human:
      "Creates an unpaid order for hotel stays and eSIMs with one payment link.",
  },
  get_order: {
    group: "Orders",
    access: "Read-only",
    human:
      "Shows one of the user's orders: its status, payment, items and terms, and what can be paid or cancelled now. It only reads.",
  },
  list_orders: {
    group: "Orders",
    access: "Read-only",
    human: "Lists the user's orders, newest first, a page at a time. It only reads.",
  },
  cancel_order: {
    group: "Orders",
    access: "Cancels an order",
    human:
      "Cancels selected items or all remaining items of a paid order under their terms. An unpaid order is closed whole with no charge.",
  },
  pay_order: {
    group: "Orders",
    access: "Pays an order",
    human:
      "Pays a USD order with a Link token, a shared payment token the user approves in their Stripe Link wallet. Paying by the order's payment link needs no call.",
  },
  manage_account: {
    group: "Account",
    access: "Redeems a code or keeps a note",
    human:
      "Shows the coupons and points the user can use now, their invite link and what their assistants did and noted. It puts what a code gives into their account, and keeps a note for their next assistant.",
  },
};

export const MCP_TOOLS: McpTool[] = (Object.keys(DOCS) as ToolName[]).map(
  (name) => {
    const tool = TOOLS.find((spec) => spec.name === name);
    const command = COMMANDS.find((spec) => spec.tool === name);
    if (!tool || !command) {
      throw new Error(`${name} is not in the contract's TOOLS and COMMANDS`);
    }
    const { group, access, human } = DOCS[name];
    const response = responseDocFor(name);
    if (!response) throw new Error(`${name}: what does it return?`);
    return {
      name,
      href: `${referenceHref(name)}#mcp`,
      title: tool.title,
      group,
      summary: tool.description,
      human,
      readOnly: tool.annotations.readOnlyHint,
      access,
      cli: commandInvocation(command),
      cliSlug: commandSlug(command),
      returns: { title: schemaTitle(response), href: schemaHref(response) },
    };
  },
);
