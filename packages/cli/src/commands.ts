import { readFileSync } from "node:fs";
import { type ParseArgsOptionsConfig, parseArgs } from "node:util";

import {
  cancelOrderInput,
  commandInvocation,
  type CommandSpec,
  type FlagSpec,
  HTTP_ROUTES,
  type HttpRoute,
  LIMITS,
  misplacedKeyHint,
  misplacedKeys,
  routePath,
  TOOLS,
  unknownFieldsMessage,
} from "@fortrip/agent-contract";

import { z } from "zod";
import { CliError, EXIT, usageError } from "./errors.ts";
import { usageLine } from "./help.ts";

type Body = Record<string, unknown>;
type Values = Record<string, string | boolean | (string | boolean)[] | undefined>;

/** The request a command sends. */
export interface ApiRequest {
  method: "GET" | "POST";
  path: string;
  body?: Body;
}

/** Fields the API takes in upper case, which a user may type in lower. */
const UPPER_CASE = new Set(["currency", "destination.countryCode", "seenTotal.currency", "countries"]);

/** Fields an environment variable sets when neither a flag nor `--body` does. */
const FROM_ENV: Record<string, string> = { currency: "FORTRIP_CURRENCY" };

/** Flags that apply to the preceding --offer in orders create. */
const ORDER_ITEM_FLAGS = new Set(["offer", "guest", "special-requests", "quantity"]);

/** `--guest room:first:last` sets this field of its room, one of these. */
const GUEST_FIELD = "items.hotel.rooms.guests";
const ROOMS_FIELD = "items.hotel.rooms";

/**
 * Flags that a release removed, by the release and the command that took
 * them (or the one that replaced it), each with the way to say the same
 * now. For callers of the earlier version, who would otherwise get the
 * argument parser's advice about an unknown option. A release's can go once
 * no caller of the version before it is left to tell.
 */
const REMOVED_FLAGS: Readonly<Record<string, Readonly<Record<string, Readonly<Record<string, string>>>>>> = {
  "6.0": {
    "fortrip orders create": {
      "--first-name": "give the contact's full name as --name",
      "--last-name": "give the contact's full name as --name",
    },
    "fortrip orders pay": {
      "--method": "an order is paid here with --token and --total only; any other way, the user pays on the order's payment link",
    },
    "fortrip hotels get": { "--rooms": "use --room-types" },
  },
  "8.0": {
    "fortrip orders cancel": {
      "--close": "close an unpaid order with --expected-status awaiting_payment and --max-penalty 0",
    },
  },
};

/**
 * Parses `argv` with the options a command's spec declares. Unknown flags,
 * missing values, a single-value flag given twice (which value would win?)
 * and arguments the command doesn't take all exit 2.
 */
export function parseOptions(spec: CommandSpec, argv: string[]) {
  const options: ParseArgsOptionsConfig = {};
  const isItemFlag = (name: string) => spec.tool === "create_order" && ORDER_ITEM_FLAGS.has(name);
  for (const option of [...spec.flags, ...(spec.options ?? [])]) {
    options[option.flag] = {
      type: option.type === "boolean" ? "boolean" : "string",
      ...("short" in option && option.short ? { short: option.short } : {}),
      ...(isItemFlag(option.flag) || ("multiple" in option && option.multiple) ? { multiple: true } : {}),
    };
  }
  for (const arg of argv) {
    if (arg === "--") break;
    const flag = arg.split("=")[0] as string;
    for (const [release, removed] of Object.entries(REMOVED_FLAGS)) {
      const now = removed[commandInvocation(spec)]?.[flag];
      if (now) throw usageError(`${flag} is no flag of ${commandInvocation(spec)} since ${release}: ${now}`);
    }
  }
  let parsed;
  try {
    parsed = parseArgs({
      args: argv,
      options,
      allowPositionals: true,
      strict: true,
      tokens: true,
    });
  } catch (error) {
    throw usageError((error as Error).message);
  }
  const seen = new Set<string>();
  for (const token of parsed.tokens) {
    if (token.kind !== "option" || options[token.name]?.multiple) continue;
    if (seen.has(token.name)) {
      throw usageError(`--${token.name} was given more than once`);
    }
    seen.add(token.name);
  }
  if (!spec.positionals && parsed.positionals.length) {
    throw usageError(
      `${commandInvocation(spec)} takes no arguments, got "${parsed.positionals[0]}"`,
    );
  }
  const values: Values = { ...parsed.values };
  const itemFlags: Values[] = [];
  const guestsWithoutOffer: string[] = [];
  for (const token of parsed.tokens) {
    if (token.kind !== "option" || !isItemFlag(token.name) || token.value === undefined) continue;
    const { name, value } = token;
    if (name === "offer") {
      itemFlags.push({ offer: value });
      continue;
    }
    const item = itemFlags.at(-1);
    if (!item) {
      // Preserve guest overrides on a single hotel supplied entirely in --body.
      if (name === "guest" && values.body !== undefined && values.offer === undefined) {
        guestsWithoutOffer.push(value);
        continue;
      }
      throw usageError(`--${name} must come after --offer`);
    }
    if (name === "guest") {
      const guests = (item.guest ??= []) as string[];
      guests.push(value);
    } else {
      if (item[name] !== undefined) throw usageError(`--${name} was given more than once`);
      item[name] = value;
    }
  }
  return { values, positionals: parsed.positionals, itemFlags, guestsWithoutOffer };
}

/**
 * The request a command sends. Its input is built from `--body` (the raw
 * body, for the commands that take one), then the positionals and flags,
 * each setting the field its spec names, then the environment's defaults.
 * The contract's input schema must accept it: otherwise nothing is sent and
 * the command exits 2, listing the issues as the API would, each by the
 * flag it was typed as when it was.
 */
export function parseCommand(
  spec: CommandSpec,
  argv: string[],
  env: NodeJS.ProcessEnv,
): ApiRequest {
  const route = spec.tool ? HTTP_ROUTES[spec.tool] : undefined;
  if (!route) throw new Error(`${commandInvocation(spec)} sends no request`);
  const { values, positionals, itemFlags, guestsWithoutOffer } = parseOptions(spec, argv);
  const input = baseBody(values.body);

  const wanted = spec.positionals ?? [];
  if (positionals.length !== wanted.length) throw usageError(`Usage: ${usageLine(spec)}`);
  wanted.forEach((positional, index) => {
    input[positional.field] = positionals[index];
  });

  const currency = requestCurrency(spec, values, input, env);
  if (spec.tool === "create_order") {
    const overall = Object.fromEntries(Object.entries(values).filter(([flag]) => !ORDER_ITEM_FLAGS.has(flag)));
    setFlags(spec, overall, input, currency);
    itemFlags.forEach((item, index) => setFlags(spec, item, input, currency, index));
    if (guestsWithoutOffer.length) {
      if (!Array.isArray(input.items) || input.items.length !== 1) {
        throw usageError("--guest must come after --offer");
      }
      setFlags(spec, { guest: guestsWithoutOffer }, input, currency, 0);
    }
  } else {
    setFlags(spec, values, input, currency);
  }

  /** Fields the environment set, and the variable that did. */
  const fromEnv = new Map<string, string>();
  for (const [field, name] of Object.entries(FROM_ENV)) {
    // A next page is in the currency of the first, and takes none.
    if (input.cursor !== undefined) continue;
    const fallback = env[name]?.trim().toUpperCase();
    if (fallback && input[field] === undefined && spec.flags.some((flag) => flag.field === field)) {
      input[field] = fallback;
      fromEnv.set(`/${field}`, name);
    }
  }

  const given = new Set(spec.flags.filter((flag) => values[flag.flag] !== undefined).map((flag) => flag.flag));
  check(spec, input, route, { given, body: values.body !== undefined, fromEnv });
  const path = routePath(route, input);
  if (route.method === "GET") return { method: "GET", path };
  const body = Object.fromEntries(Object.entries(input).filter(([field]) => !route.pathFields.includes(field)));
  return { method: "POST", path, body };
}

/**
 * The currency of the amounts a command line gives: its `--currency`, else
 * the `--body`'s, else the environment's, else USD. USD is not sent as the
 * request's own currency: a search without one can be answered in another,
 * its price bound still in USD. Of the commands that take no `--currency`,
 * `orders pay` is paid in USD, and for `orders cancel` it is a placeholder
 * until the CLI has read the order. A `--body` currency is upper-cased in
 * the body, as `--currency` is.
 */
function requestCurrency(spec: CommandSpec, values: Values, input: Body, env: NodeJS.ProcessEnv): string {
  const flag = spec.flags.find((candidate) => candidate.field === "currency");
  if (!flag) return "USD";
  const given = values[flag.flag];
  if (typeof given === "string") return given.trim().toUpperCase();
  if (typeof input.currency === "string") {
    const currency = input.currency.trim().toUpperCase();
    input.currency = currency;
    return currency;
  }
  return env[FROM_ENV.currency as string]?.trim().toUpperCase() || "USD";
}

/**
 * `orders cancel`: the read of the order that comes first (for the
 * penalty's currency) and the request that cancels, the penalty's currency a
 * placeholder until the order is read. `null` for any other command.
 * Without `--max-penalty`, as with a bad order id, the command line is
 * refused as it stands (exit 2): nothing is read and nothing is sent.
 */
export function cancelRequest(
  spec: CommandSpec,
  argv: string[],
  env: NodeJS.ProcessEnv,
): (ApiRequest & { orderId: string; request: ApiRequest }) | null {
  const flag = spec.tool === "cancel_order" ? spec.flags.find((f) => f.field === "maximumPenalty") : undefined;
  if (!flag) return null;
  const { values, positionals } = parseOptions(spec, argv);
  if (positionals.length !== 1) throw usageError(`Usage: ${usageLine(spec)}`);
  const orderId = positionals[0] as string;
  if (values[flag.flag] === undefined) {
    // The order id alone, as the cancel call will check it.
    check(spec, { orderId }, HTTP_ROUTES.cancel_order, { given: new Set() }, z.object({ orderId: cancelOrderInput.shape.orderId }));
    const read = `${commandInvocation({ group: "orders", name: "get" })} ${orderId}`;
    throw usageError(
      `${commandInvocation(spec)} needs --${flag.flag} ${flag.placeholder}, the penalty the user agreed to. Nothing was sent. \`${read}\` shows it, on the order's Cancel line, with the command to run.`,
    );
  }
  const request = parseCommand(spec, argv, env);
  return { method: "GET", path: routePath(HTTP_ROUTES.get_order, { orderId }), orderId, request };
}

/** Where an input's values came from, for the wording of a refusal. */
interface Source {
  /** The flags given on the command line, by name. */
  given: ReadonlySet<string>;
  /** Whether `--body` gave a body. */
  body?: boolean;
  /** Fields the environment set, by pointer, and the variable that did. */
  fromEnv?: ReadonlyMap<string, string>;
}

/** An issue of a refused request, in the API's shape: a `pointer` and a
 *  `message`. The message of a value typed as a flag or an argument starts
 *  with it ("--hotel: …", "--total is required"), which no message of the
 *  contract's does. */
interface Issue {
  pointer: string;
  message: string;
}

/** "--name", "--name and --email", "--name, --email and --phone". */
function listed(names: string[]): string {
  return names.length > 1 ? `${names.slice(0, -1).join(", ")} and ${names.at(-1)}` : names.join("");
}

/** The value at `path` in an input; undefined when it has none. */
function valueAt(input: unknown, path: readonly PropertyKey[]): unknown {
  let at = input;
  for (const key of path) {
    if (typeof at !== "object" || at === null) return undefined;
    at = (at as Record<PropertyKey, unknown>)[key];
  }
  return at;
}

/**
 * Refuses an input the contract's schema doesn't accept, with the issues
 * the API's `invalid_request` would list (pointers into the body, or
 * `/path/<name>`, and `/query/<name>` for a GET). An issue is told as the
 * value was given (`source`): the message of one typed as a flag or an
 * argument starts with it, a required one that is missing says the flag
 * that gives it ("--total is required"), and a value from `--body` is told
 * by its pointer alone. A key of the body the schema doesn't know is told as the API tells
 * it, with where it belongs or what replaced it when the contract knows. An
 * issue with a value an environment variable set names the variable.
 */
export function check(
  spec: CommandSpec,
  input: Body,
  route: HttpRoute,
  source: Source = { given: new Set(spec.flags.map((flag) => flag.flag)) },
  schema: z.ZodType | undefined = TOOLS.find((tool) => tool.name === spec.tool)?.input,
): void {
  const result = schema?.safeParse(input);
  if (!schema || !result || result.success) return;
  const pointer = (path: readonly PropertyKey[]) => {
    const keys = path.map((key) => String(key).replaceAll("~", "~0").replaceAll("/", "~1"));
    const where =
      keys[0] === undefined ? [] : route.pathFields.includes(keys[0]) ? ["path"] : route.method === "GET" ? ["query"] : [];
    return [...where, ...keys].map((key) => `/${key}`).join("");
  };
  const hints = new Map(
    misplacedKeys(schema, result.error.issues, input).map((key) => [pointer(key.path), misplacedKeyHint(key)]),
  );
  /** The flag or argument a field's value was typed as, or the flags that
   *  would give a required one that is missing. */
  const typed = (path: readonly PropertyKey[]): { flag: string; missing: boolean } | undefined => {
    const field = path.filter((key) => typeof key !== "number").join(".");
    const positional = spec.positionals?.find((candidate) => candidate.field === field);
    if (positional) return { flag: `<${positional.name}>`, missing: false };
    const given = spec.flags
      .filter((flag) => source.given.has(flag.flag) && (field === flag.field || field.startsWith(`${flag.field}.`)))
      .sort((a, b) => b.field.length - a.field.length)[0];
    if (given) return { flag: `--${given.flag}`, missing: false };
    if (source.body || valueAt(input, path) !== undefined || field === "contact.phone") return undefined;
    // A flag gives a missing field when it is required, or when another
    // flag made the object the field is missing from (a hotel's rooms,
    // once --special-requests made its hotel).
    const started = path.length > 1 && valueAt(input, path.slice(0, -1)) !== undefined;
    const gives = spec.flags.filter(
      (flag) => flag.field === field || ((flag.required || started) && flag.field.startsWith(`${field}.`)),
    );
    return gives.length > 0 ? { flag: listed(gives.map((flag) => `--${flag.flag}`)), missing: true } : undefined;
  };
  const issues = result.error.issues.flatMap((issue): Issue[] => {
    if (issue.code === "unrecognized_keys") {
      return issue.keys.map((key) => {
        const at = pointer([...issue.path, key]);
        const hint = hints.get(at);
        const message = unknownFieldsMessage([key]);
        return { pointer: at, message: hint ? `${message} (${hint})` : message };
      });
    }
    const at = pointer(issue.path);
    // A value no flag gave: say where it came from.
    const variable = source.fromEnv?.get(at);
    if (variable) return [{ pointer: at, message: `${variable}: ${issue.message}` }];
    const from = typed(issue.path);
    if (!from) return [{ pointer: at, message: issue.message }];
    const message = from.missing
      ? `${from.flag} ${from.flag.includes(" ") ? "are" : "is"} required`
      : `${from.flag}: ${issue.message}`;
    return [{ pointer: at, message }];
  });
  throw new CliError(
    `Not sent: ${commandInvocation(spec)} was given an invalid request.`,
    EXIT.usage,
    { details: { issues } },
  );
}

/**
 * Sets each given flag's field. A flag with `sets` also picks a union
 * variant (`--place` sends `destination.kind: "place"`): flags that pick
 * different variants of one union can't be given together, and a variant
 * from `--body` other than the one picked is replaced, not merged into.
 */
function setFlags(spec: CommandSpec, values: Values, input: Body, currency: string, itemIndex = 0): void {
  const given = spec.flags.filter((flag) => values[flag.flag] !== undefined);
  const picked = new Map<string, { value: string; flag: string }>();
  for (const flag of given) {
    for (const [field, value] of Object.entries(flag.sets ?? {})) {
      const earlier = picked.get(field);
      if (earlier && earlier.value !== value) {
        throw usageError(
          `--${earlier.flag} and --${flag.flag} can't be given together: they set ${field} to "${earlier.value}" and "${value}"`,
        );
      }
      if (!earlier) picked.set(field, { value, flag: flag.flag });
    }
  }
  for (const [field, { value }] of picked) {
    const parent = field.split(".").slice(0, -1).join(".");
    const key = field.split(".").at(-1) as string;
    const existing = parent ? getField(input, parent) : input;
    if (isObject(existing) && existing[key] !== undefined && existing[key] !== value) {
      setField(input, parent, {});
    }
    setField(input, field, value);
  }
  for (const flag of given) {
    const raw = values[flag.flag] as NonNullable<Values[string]>;
    if (flag.field === GUEST_FIELD) {
      setField(input, ROOMS_FIELD, withGuests(getField(input, ROOMS_FIELD, itemIndex), parseGuests(raw as string[])), itemIndex);
    } else {
      setField(input, flag.field, readFlag(flag, raw, currency), itemIndex);
    }
  }
}

/** `--body '<json>'` or `--body @file.json`: the raw request body. */
function baseBody(raw: Values[string]): Body {
  if (typeof raw !== "string") return {};
  let text = raw;
  if (raw.startsWith("@")) {
    try {
      text = readFileSync(raw.slice(1), "utf8");
    } catch (error) {
      throw usageError(`Cannot read --body file: ${(error as Error).message}`);
    }
  }
  try {
    const parsed: unknown = JSON.parse(text);
    if (isObject(parsed)) return parsed;
  } catch {}
  throw usageError("--body must be a JSON object");
}

function isObject(value: unknown): value is Body {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/** Follow a dotted field into an object or the indexed order item. */
function step(node: Body, part: string, create: boolean, itemIndex: number): Body | undefined {
  if (part === "items") {
    let list = node[part];
    if (!Array.isArray(list)) {
      if (!create) return undefined;
      list = node[part] = [];
    }
    const items = list as unknown[];
    if (!isObject(items[itemIndex])) {
      if (!create) return undefined;
      items[itemIndex] = {};
    }
    return items[itemIndex] as Body;
  }
  if (!isObject(node[part])) {
    if (!create) return undefined;
    node[part] = {};
  }
  return node[part] as Body;
}

function getField(body: Body, field: string, itemIndex = 0): unknown {
  let node: Body | undefined = body;
  const path = field.split(".");
  const last = path.pop() as string;
  for (const part of path) {
    node = node && step(node, part, false, itemIndex);
  }
  return node?.[last];
}

/** Sets a field; dots step into objects and the indexed order item. */
function setField(body: Body, field: string, value: unknown, itemIndex = 0): void {
  const path = field.split(".");
  const last = path.pop() as string;
  let node = body;
  for (const part of path) node = step(node, part, true, itemIndex) as Body;
  node[last] = value;
}

/** What a flag's value means for its field. */
function readFlag(flag: FlagSpec, raw: NonNullable<Values[string]>, currency: string): unknown {
  if (flag.type === "boolean") return flag.value ?? true;
  const given = (Array.isArray(raw) ? raw : [raw]) as string[];
  switch (flag.field) {
    case "destination.location":
      return parsePoint(given[0] as string);
    case "dates":
      return given.map((value) => {
        const [checkIn, checkOut, extra] = value.split(":");
        if (!checkIn || !checkOut || extra !== undefined) {
          throw usageError("--dates takes <check-in>:<check-out>, such as 2027-05-11:2027-05-14");
        }
        return { checkIn, checkOut };
      });
    case "rooms":
    case "stay.rooms":
      return given.map(parseRoom);
    case "filters.price.minPerRoomNight":
    case "filters.price.maxPerRoomNight":
    case "total":
    case "maximumPenalty":
      return { amount: (given[0] as string).trim(), currency };
    // The total the user saw elsewhere: in USD (the currency of a command
    // without `--currency`) unless `--seen-currency`, set after it, says
    // otherwise.
    case "seenTotal":
      return { amount: (given[0] as string).trim(), currency };
  }
  const parsed = given.map((value) => {
    if (flag.type === "number") return num(flag.flag, value);
    return UPPER_CASE.has(flag.field) ? value.trim().toUpperCase() : value;
  });
  return flag.multiple ? parsed : parsed[0];
}

/** A decimal number: `Number` would also read "0x10" as 16 or "1e3" as 1000. */
function num(flag: string, value: string): number {
  const text = value.trim();
  if (!/^[+-]?\d+(\.\d+)?$/.test(text)) {
    throw usageError(`--${flag} must be a number, got "${value}"`);
  }
  return Number(text);
}

/** `--point lat,lng`. */
function parsePoint(value: string): Body {
  const parts = value.split(",").map((part) => part.trim());
  if (parts.length !== 2 || parts.some((part) => !/^[+-]?\d+(\.\d+)?$/.test(part))) {
    throw usageError(`--point must be lat,lng (e.g. 13.75,100.5), got "${value}"`);
  }
  const [lat, lng] = parts.map(Number);
  return { lat, lng };
}

/** `--room 2` or `--room 2:6,9`: the adults, and each child's age. */
function parseRoom(value: string): Body {
  const match = value.replace(/\s+/g, "").match(/^(\d+)(?::(\d+(?:,\d+)*))?$/);
  if (!match) {
    throw usageError(
      `--room must be adults or adults:age,age with each child's age (e.g. 2 or 2:6,9), got "${value}"`,
    );
  }
  return {
    adults: Number(match[1]),
    childrenAges: match[2] ? match[2].split(",").map(Number) : [],
  };
}

/** `--guest room:first:last`, once per guest: each room's guests, by room
 *  number, in the order given. */
function parseGuests(values: string[]): Map<number, Body[]> {
  const rooms = new Map<number, Body[]>();
  for (const value of values) {
    const parts = value.split(":").map((part) => part.trim());
    const [room, firstName, lastName] = parts;
    const number = Number(room);
    if (parts.length !== 3 || !/^\d+$/.test(room ?? "")) {
      throw usageError(`--guest must be room:first:last (e.g. 1:John:Smith), got "${value}"`);
    }
    if (number < 1 || number > LIMITS.rooms) {
      throw usageError(`--guest room must be 1 to ${LIMITS.rooms}, got "${value}"`);
    }
    rooms.set(number, [...(rooms.get(number) ?? []), { firstName, lastName }]);
  }
  return rooms;
}

/** The order's rooms with the flags' guests: a room the flags name gets
 *  their guests in place of `--body`'s, and the other rooms are kept.
 *  Rooms are numbered from 1, none skipped. */
function withGuests(fromBody: unknown, guests: Map<number, Body[]>): unknown[] {
  const rooms = Array.isArray(fromBody) ? [...fromBody] : [];
  for (const [number, list] of guests) {
    const room = rooms[number - 1];
    rooms[number - 1] = { ...(isObject(room) ? room : {}), guests: list };
  }
  for (let index = 0; index < rooms.length; index++) {
    if (rooms[index] === undefined) {
      throw usageError(
        `--guest rooms are numbered from 1 with none skipped: no guest for room ${index + 1}`,
      );
    }
  }
  return rooms;
}
