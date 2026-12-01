import { LIMITS } from "../limits.ts";
import type { PriceWatch, PriceWatchList } from "../outputs/price-watch.ts";
import type { RenderSurface } from "../tools.ts";
import { label, money, party, stayLine, when } from "./format.ts";
import { joined, type Ours, ours, theirs, token } from "./third-party.ts";

/*
 * A price watch, as `create_price_watch`, `list_price_watches` and
 * `delete_price_watch` answer it. Every line begins with Fortrip's words.
 * The hotel's name and the partly hidden email are in quotes; ids, dates and
 * amounts are bare.
 */

const STATE_WORDS: Record<string, string> = {
  active: "active",
  ended: "ended",
};

const END_WORDS: Record<string, string> = {
  deleted: "stopped with delete_price_watch",
  unsubscribed: "the user unsubscribed from the drop email",
  checked_in: "check-in day began at the hotel",
  alerts_sent: "every drop email it can send was sent",
};

const END_WORDS_CLI: Record<string, string> = {
  ...END_WORDS,
  deleted: "stopped with `fortrip hotels unwatch`",
};

function stopCall(w: PriceWatch, surface: RenderSurface): Ours {
  return surface === "cli"
    ? ours`run \`fortrip hotels unwatch ${token("id", w.watchId)}\``
    : ours`call delete_price_watch { watchId: ${theirs(w.watchId)} }`;
}

function watchedLine(w: PriceWatch): Ours {
  const rooms =
    w.roomTypeIds === null
      ? ours`every room type`
      : ours`room types ${joined(w.roomTypeIds.map((id) => token("id", id)), ", ")}`;
  const filters = joined(
    [
      w.filters.requireBreakfast && ours`breakfast included`,
      w.filters.requireFreeCancellation && ours`free cancellation`,
    ],
    ", ",
  );
  return ours`Watching: ${rooms} · ${w.filters.requireBreakfast || w.filters.requireFreeCancellation ? filters : ours`no filters`}`;
}

function priceLine(w: PriceWatch): Ours {
  const last =
    w.lastCheckedAt === null
      ? ours`not checked again yet`
      : w.lastTotal === null
        ? ours`last check ${when(w.lastCheckedAt, null)} found no offer`
        : ours`last check ${when(w.lastCheckedAt, null)} found ${money(w.lastTotal)}`;
  return ours`Price to beat: ${money(w.priceToBeat)} · ${last}`;
}

function watchLines(w: PriceWatch, surface: RenderSurface): Ours[] {
  const head = joined(
    [
      ours`Price watch ${token("id", w.watchId)}`,
      label(STATE_WORDS, w.state, ours`state not recognized`),
      ours`hotel ${theirs(w.hotel.name)} ${token("id", w.hotel.hotelId)}`,
    ],
    " · ",
  );
  const lines = [
    head,
    ours`Stay: ${stayLine(w.stay.checkIn, w.stay.checkOut)} · ${party(w.stay.rooms)}`,
    watchedLine(w),
    priceLine(w),
    ours`Drop emails: ${w.alertsSent} of ${w.alertsMax} sent, to ${theirs(w.notifyEmail)}`,
  ];
  if (w.state === "active") {
    lines.push(
      ours`Fortrip prices this stay again about every ${LIMITS.priceWatchEveryHours} hours until check-in. When the lowest total falls below the price to beat and the hotel confirms the room, it emails the user the new price, until when to order it and a button to pay at it; nothing is charged unless the user pays. To stop it, only once the user asks: ${stopCall(w, surface)}.`,
    );
  } else {
    const why =
      w.endedReason === null
        ? ours`not stated`
        : label(surface === "cli" ? END_WORDS_CLI : END_WORDS, w.endedReason, ours`a reason not recognized`);
    lines.push(ours`Ended: ${why}. No more drop emails; an order the user already made from one is not touched.`);
  }
  return lines;
}

export function renderPriceWatch(w: PriceWatch, surface: RenderSurface = "mcp"): string {
  return watchLines(w, surface).join("\n");
}

export function renderPriceWatchList(list: PriceWatchList, surface: RenderSurface = "mcp"): string {
  const lines = [
    list.data.length === 0
      ? ours`No price watches on this page.`
      : ours`Price watches, newest first: ${list.data.length} on this page.`,
  ];
  for (const w of list.data) lines.push(ours``, ...watchLines(w, surface));
  lines.push(
    ours``,
    list.nextCursor === null
      ? ours`Last page.`
      : surface === "cli"
        ? ours`Next page: run again with --cursor ${token("cursor", list.nextCursor)}.`
        : ours`Next page: call again with { cursor: ${theirs(list.nextCursor)} }.`,
  );
  return lines.join("\n");
}
