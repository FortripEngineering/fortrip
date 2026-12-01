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
      "Gets the live, bookable offers for one stay at the hotels you name: the total, meals, cancellation terms and confirmation of each. It only reads: nothing is booked or held.",
  },
  request_price_match: {
    group: "Hotels",
    access: "Starts a price-match check",
    human:
      "Checks the one other site where the user saw this stay cheaper, which can take up to ten minutes, and offers a lower price within limits when that site is lower. It is no guarantee and books nothing.",
  },
  get_price_match: {
    group: "Hotels",
    access: "Read-only",
    human:
      "Shows where a price-match check stands: still checking, matched, partly matched or declined, with the new offer when there is one. It only reads.",
  },
  create_order: {
    group: "Orders",
    access: "Creates an unpaid order",
    human:
      "Creates an unpaid order from one offer, with the guests and a contact. Nothing is charged: the order waits for the user to pay it, on the page its payment link opens.",
  },
  get_order: {
    group: "Orders",
    access: "Read-only",
    human:
      "Shows one of the user's orders: its status, payment, stay and terms, and what can be done to it now: pay, cancel or close. It only reads.",
  },
  list_orders: {
    group: "Orders",
    access: "Read-only",
    human: "Lists the user's orders, newest first, a page at a time. It only reads.",
  },
  cancel_order: {
    group: "Orders",
    access: "Cancels or closes an order",
    human:
      "Cancels a paid order under its cancellation terms, once the user agrees to the penalty and the refund. Or closes an unpaid order the user no longer wants, with nothing charged.",
  },
  pay_order: {
    group: "Orders",
    access: "Pays an order",
    human:
      "Pays a USD order with a Link token, a shared payment token the user approves in their Stripe Link wallet. Paying by the order's payment link needs no call.",
  },
  create_price_watch: {
    group: "Hotels",
    access: "Stores a price watch",
    human:
      "Watches a stay's price until check-in and, when it drops and the hotel confirms the room, emails the user the new price and a button to pay at it. Nothing is charged until they pay.",
  },
  list_price_watches: {
    group: "Hotels",
    access: "Read-only",
    human: "Lists the user's price watches, newest first, with each one's price to beat and the drop emails sent. It only reads.",
  },
  delete_price_watch: {
    group: "Hotels",
    access: "Stops a price watch",
    human: "Stops watching a stay's price and deletes the guests and contact stored for it. An order already made from a drop email is not touched.",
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
