// Reads the examples under examples/ and the output of `next build`, which
// the package's test script runs first. The examples are real files; these
// tests hold them to the contract so they can't drift from it.
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, it } from "node:test";

import {
  ACCOUNT_ROUTES,
  HTTP_ROUTES,
  PAY_WAYS,
  PUBLIC_ORIGINS,
  routePath,
  type ToolName,
  TOOLS,
} from "@fortrip/agent-contract";

import { EXAMPLE_LANGUAGES, EXAMPLE_REQUESTS } from "../lib/reference/examples.ts";
import { BLOCKS } from "../lib/markdown/components.ts";
import { EXAMPLE_IDS, RESPONSES } from "../lib/reference/responses.ts";
import { pageHtml, pageMarkdown, pageText } from "./built-page.ts";

const root = new URL("../examples/", import.meta.url).pathname;
const read = (file: string) => readFileSync(join(root, file), "utf8");

// Ids as the service gives them today: a prefix and 20 letters or digits (the contract
// takes any length after the prefix).
const HOTEL = "htl_Qm3xK9vT2pLw7Hn4Rb8Z";
const OFFER = "off_Bz6yN1cD5fGh8JkM2pQs";
const ESIM = "off_JapanEsim03GB0000000";
const ESIM_ITEM = "itm_JapanEsim10000000000";
const ORDER = "ord_Wr4tY7uI0oPa3SdF6gHj";
const CLAIM = "clm_Hk5vN8cR2xTq6Wm9Lp3Z";

interface Example {
  name: string;
  route: { method: "GET" | "POST"; path: string; pathFields: readonly string[]; queryFields: readonly string[] };
  /** The tool whose input schema the request must satisfy; none for the account routes. */
  tool?: ToolName;
  /** Fields the path and query carry, which are not in the body. */
  fromUrl?: Record<string, unknown>;
  /** The shared body, examples/bodies/<name>.json. */
  body?: boolean;
  /** The page that shows it, when not the examples page. */
  page?: "api";
}

const EXAMPLES: Example[] = [
  { name: "device-login", route: ACCOUNT_ROUTES.authConfig },
  { name: "search", route: HTTP_ROUTES.search_hotels, tool: "search_hotels", body: true },
  { name: "offers", route: HTTP_ROUTES.get_hotel_offers, tool: "get_hotel_offers", body: true },
  { name: "search-esims", route: HTTP_ROUTES.search_esims, tool: "search_esims", body: true },
  { name: "manage-esim", route: HTTP_ROUTES.manage_esim, tool: "manage_esim", fromUrl: { itemId: ESIM_ITEM }, body: true },
  { name: "order", route: HTTP_ROUTES.create_order, tool: "create_order", body: true },
  { name: "price-match", route: HTTP_ROUTES.request_price_match, tool: "request_price_match", body: true },
  { name: "get-price-match", route: HTTP_ROUTES.get_price_match, tool: "get_price_match", fromUrl: { priceMatchId: CLAIM } },
  { name: "watch-price", route: HTTP_ROUTES.watch_price, tool: "watch_price", body: true },
  { name: "manage-account", route: HTTP_ROUTES.manage_account, tool: "manage_account", body: true },
  { name: "pay-token", route: HTTP_ROUTES.pay_order, tool: "pay_order", fromUrl: { orderId: ORDER }, body: true },
  { name: "get-order", route: HTTP_ROUTES.get_order, tool: "get_order", fromUrl: { orderId: ORDER } },
  { name: "list-orders", route: HTTP_ROUTES.list_orders, tool: "list_orders", fromUrl: { limit: 10 } },
  { name: "cancel", route: HTTP_ROUTES.cancel_order, tool: "cancel_order", fromUrl: { orderId: ORDER }, body: true },
  { name: "me", route: ACCOUNT_ROUTES.me, page: "api" },
];

/** The examples that order or pay, which can take a couple of minutes. */
const SLOW = new Set(["order", "pay-token"]);

const LANGS = [
  { dir: "curl", ext: "sh" },
  { dir: "ts", ext: "ts" },
  { dir: "py", ext: "py" },
] as const;

const file = (lang: (typeof LANGS)[number], name: string) => `${lang.dir}/${name}.${lang.ext}`;
const bodyOf = (name: string): Record<string, unknown> => JSON.parse(read(`bodies/${name}.json`));

/** The JSON the example sends, as written in its file: the heredoc of a curl
 *  script, or the `body = {…}` literal of a TypeScript or Python one. */
function embeddedBodyText(lang: (typeof LANGS)[number], text: string): string {
  const pattern =
    lang.dir === "curl"
      ? /<<'JSON'\n([\s\S]*?)\nJSON\n/
      : /^(?:const )?body = (\{[\s\S]*?\n\})(?:;)?$/m;
  const match = text.match(pattern);
  assert.ok(match?.[1], `${lang.dir}: no embedded body`);
  return match[1];
}

const hasPython = !spawnSync("python3", ["--version"]).error;

/** The body as the language reads it: JSON for curl and TypeScript, and for
 *  Python what `ast.literal_eval` makes of the dict (JSON's `true` is a
 *  NameError there, which `JSON.parse` would accept). */
function embeddedBody(lang: (typeof LANGS)[number], text: string): unknown {
  const body = embeddedBodyText(lang, text);
  if (lang.dir !== "py") return JSON.parse(body);
  const run = spawnSync("python3", ["-I", "-c", "import ast, json, sys; print(json.dumps(ast.literal_eval(sys.argv[1])))", body]);
  assert.equal(run.status, 0, String(run.stderr));
  return JSON.parse(String(run.stdout));
}

describe("examples", () => {
  it("every example has a file in each language, and nothing else is there", () => {
    for (const lang of LANGS) {
      const have = readdirSync(join(root, lang.dir)).sort();
      const want = EXAMPLES.map((e) => `${e.name}.${lang.ext}`).sort();
      assert.deepEqual(have, want, lang.dir);
    }
    const bodies = readdirSync(join(root, "bodies")).sort();
    assert.deepEqual(
      bodies,
      EXAMPLES.filter((e) => e.body).map((e) => `${e.name}.json`).sort(),
    );
  });

  it("each body is valid input for its tool, with the path fields added", () => {
    for (const example of EXAMPLES.filter((e) => e.body)) {
      const input = { ...example.fromUrl, ...bodyOf(example.name) };
      const schema = TOOLS.find((tool) => tool.name === example.tool)?.input;
      assert.ok(schema, example.name);
      const result = schema.safeParse(input);
      assert.ok(result.success, `${example.name}: ${JSON.stringify(result.error?.issues)}`);
      // No field is sent that the route carries in its path.
      for (const field of example.route.pathFields) assert.ok(!(field in bodyOf(example.name)), field);
    }
  });

  it("every stay an example asks for begins at least 30 days from today, so a reader can still run it", () => {
    const soonest = new Date(Date.now() + 30 * 86_400_000).toISOString().slice(0, 10);
    const dates = EXAMPLE_LANGUAGES.flatMap((language) =>
      readdirSync(join(root, language.dir)).flatMap((file) => [
        ...read(join(language.dir, file)).matchAll(/"checkIn": "(\d{4}-\d{2}-\d{2})"/g),
      ]),
    ).map(([, date]) => date as string);
    assert.ok(dates.length >= 6, `${dates.length} check-in dates`);
    for (const date of dates) assert.ok(date >= soonest, `checkIn ${date} is before ${soonest}: move the examples' dates later`);
  });

  it("the API reference sends the same requests", () => {
    for (const example of EXAMPLES) {
      const sent = Object.values(EXAMPLE_REQUESTS)
        .flat()
        .find((request) => request.name === example.name);
      assert.ok(sent, example.name);
      assert.deepEqual(sent.params ?? {}, example.fromUrl ?? {}, example.name);
      assert.deepEqual(sent.body, example.body ? bodyOf(example.name) : undefined, example.name);
    }
    assert.deepEqual(Object.values(EXAMPLE_IDS).sort(), [HOTEL, OFFER, ESIM, ESIM_ITEM, ORDER, CLAIM].sort());
  });

  it("the requests without a body are valid input too", () => {
    for (const example of EXAMPLES.filter((e) => !e.body && e.tool)) {
      const schema = TOOLS.find((tool) => tool.name === example.tool)?.input;
      const result = schema?.safeParse(example.fromUrl);
      assert.ok(result?.success, `${example.name}: ${JSON.stringify(result?.error?.issues)}`);
    }
  });

  it("the sample ids are the ones in the contract's formats", () => {
    const text = LANGS.flatMap((lang) => EXAMPLES.map((e) => read(file(lang, e.name)))).join("\n");
    for (const [prefix, id] of [["htl", HOTEL], ["off", OFFER], ["ord", ORDER], ["clm", CLAIM]] as const) {
      assert.match(id, new RegExp(`^${prefix}_[0-9A-Za-z]{20}$`));
    }
    // Every id-shaped string in an example is one of the four samples.
    const used = new Set(text.match(/\b(?:htl|off|ord|clm)_[0-9A-Za-z]+/g));
    assert.deepEqual([...used].sort(), [HOTEL, OFFER, ESIM, ORDER, CLAIM].sort());
  });

  it("the pay example covers the one way that has a pay request, and payment_link has none", () => {
    assert.deepEqual(PAY_WAYS.filter((way) => way !== "payment_link"), ["stripe_shared_payment_token"]);
    assert.deepEqual(Object.keys(bodyOf("pay-token")).sort(), ["sharedPaymentToken", "total"]);
    // payment_link: the order's link, read from get_order.
    for (const lang of LANGS) assert.match(read(file(lang, "get-order")), /payment\.url|get\("url"\)/);
  });

  for (const lang of LANGS) {
    describe(lang.dir, () => {
      for (const example of EXAMPLES) {
        it(`${example.name}: method, path and token`, () => {
          const text = read(file(lang, example.name));
          const url = `${PUBLIC_ORIGINS.api}${routePath(example.route, example.fromUrl ?? {})}`;
          assert.ok(text.includes(`"${url}"`), `${file(lang, example.name)} lacks "${url}"`);
          // The device flow posts to the sign-in server; its Fortrip call is a GET.
          if (example.name === "device-login") return;
          // The token is sent as a bearer header, from FORTRIP_TOKEN.
          assert.match(
            text,
            lang.dir === "curl"
              ? /-H "Authorization: Bearer \$FORTRIP_TOKEN"/
              : lang.dir === "ts"
                ? /process\.env\.FORTRIP_TOKEN[\s\S]*Authorization: `Bearer \$\{token\}`/
                : /os\.environ\["FORTRIP_TOKEN"\][\s\S]*"Authorization": f"Bearer \{token\}"/,
          );
          // A body is sent as JSON (httpx's json= sets the header itself).
          if (example.body) {
            assert.match(
              text,
              lang.dir === "curl" ? /-H "Content-Type: application\/json"/ : lang.dir === "ts" ? /"Content-Type": "application\/json"/ : /json=body/,
            );
          }
          // A slow answer is waited for, and an HTTP error is not mistaken for success.
          // Ordering and paying can take a couple of minutes, so they wait three.
          const seconds = SLOW.has(example.name) ? 180 : 60;
          assert.match(
            text,
            new RegExp(
              lang.dir === "curl"
                ? `--max-time ${seconds}\\b`
                : lang.dir === "ts"
                  ? `AbortSignal\\.timeout\\(${seconds}_000\\)`
                  : `timeout=${seconds}\\b`,
            ),
          );
          assert.match(
            text,
            lang.dir === "curl" ? /--fail-with-body/ : lang.dir === "ts" ? /if \(!response\.ok\)[\s\S]*response\.status[\s\S]*await response\.json\(\)/ : /if response\.is_error:[\s\S]*status_code[\s\S]*response\.json\(\)/,
          );
          if (example.route.method === "POST") {
            assert.match(text, lang.dir === "curl" ? /-X POST/ : lang.dir === "ts" ? /method: "POST"/ : /httpx\.post\(/);
          } else {
            assert.doesNotMatch(text, /-X POST|method: "POST"|httpx\.post\(/);
          }
          assert.doesNotMatch(text, /Bearer [A-Za-z0-9_-]{10,}/);
        });

        if (example.body) {
          it(`${example.name}: sends exactly the shared body`, (t) => {
            if (lang.dir === "py" && !hasPython) return t.skip("python3 is not installed");
            assert.deepEqual(embeddedBody(lang, read(file(lang, example.name))), bodyOf(example.name));
          });
        }
      }
    });
  }

  for (const lang of LANGS) {
    it(`${lang.dir}/device-login follows the device flow: checks the grant, backs off, stops at expiry`, () => {
      const text = read(file(lang, "device-login"));
      assert.ok(text.includes("urn:ietf:params:oauth:grant-type:device_code"));
      assert.ok(text.includes("device_code"));
      assert.ok(text.includes("authorization_pending"));
      // It prints the refresh token too, to get a new access token with.
      assert.match(text, /refresh_token/);
      assert.ok(text.includes("slow_down"));
      assert.match(text, /expires_in/);
      // The interval grows on slow_down (RFC 8628: by 5 seconds).
      assert.match(text, /interval( \+= 5|=\$\(\(interval \+ 5\)\))/);
      // The device-authorization answer is checked before polling.
      assert.match(text, lang.dir === "curl" ? /-z "\$device_code"/ : lang.dir === "ts" ? /!deviceResponse\.ok \|\| !device\?\.device_code/ : /device_response\.is_error[\s\S]*"device_code" not in device/);
    });
  }

  it("the standalone order scripts check the same credential and refuse non-standard tiers", (t) => {
    if (!hasPython || spawnSync("jq", ["--version"]).error) return t.skip("requires python3 and jq");
    for (const tier of ["standard", "merchant", "unknown"]) {
      const env: NodeJS.ProcessEnv = { NODE_ENV: "test", PATH: process.env.PATH, FORTRIP_TOKEN: "example", TIER: tier };
      // Use local stubs for every transport. A successful POST prints a marker.
      const runs = [
        spawnSync("bash", [], { env, input: `
curl() {
  [[ "$*" == *"Authorization: Bearer example"* ]] || exit 96
  case "$*" in
    *"/v1/me "*) echo '{"tier":"${tier}"}' ;;
    *"/v1/orders "*) echo ordered ;;
    *) exit 97 ;;
  esac
}
${read("curl/order.sh")}` }),
        spawnSync(process.execPath, ["--input-type=module"], { env, input: `
globalThis.fetch = async (url, { headers }) => {
  if (headers.Authorization !== "Bearer example") throw Error("credential");
  return Response.json(url.endsWith("/me") ? { tier: process.env.TIER } : "ordered");
};
${read("ts/order.ts")}` }),
        spawnSync("python3", ["-I", "-"], { env, input: `
import os, sys, types
def call(url, headers, **kwargs):
    assert headers["Authorization"] == "Bearer example"
    value = {"tier": os.environ["TIER"]} if url.endswith("/me") else "ordered"
    return types.SimpleNamespace(is_error=False, raise_for_status=lambda: None, json=lambda: value)
sys.modules["httpx"] = types.SimpleNamespace(get=call, post=call)
${read("py/order.py")}` }),
      ];
      for (const result of runs) {
        assert.equal(result.status, tier === "standard" ? 0 : 1, String(result.stderr));
        assert.equal(String(result.stdout).includes("ordered"), tier === "standard");
        if (tier !== "standard") assert.match(String(result.stderr), /standard credential/);
      }
    }
  });

  it("prints a payment link only for an unpaid order with a current URL", (t) => {
    if (spawnSync("jq", ["--version"]).error) return t.skip("requires jq");
    const url = "https://example.com/pay";
    for (const [status, payment, expected] of [
      ["awaiting_payment", { status: "unpaid", url }, url],
      ["awaiting_payment", { status: "unpaid", url: null }, ""],
      ["awaiting_payment", { status: "authorized", url }, ""],
      ["confirmed", { status: "unpaid", url }, ""],
      ["confirmed", null, ""],
    ] as const) {
      const run = spawnSync("bash", [], {
        encoding: "utf8",
        env: { NODE_ENV: "test", PATH: process.env.PATH, FORTRIP_TOKEN: "example" },
        input: `curl() { echo '${JSON.stringify({ status, payment })}'; }\n${read("curl/get-order.sh")}`,
      });
      assert.equal(run.status, expected ? 0 : 1, run.stderr);
      assert.equal(run.stdout.trim(), expected);
    }
  });

  it("the Python examples compile", (t) => {
    const probe = spawnSync("python3", ["--version"]);
    if (probe.error) return t.skip("python3 is not installed");
    for (const example of EXAMPLES) {
      const run = spawnSync("python3", ["-I", "-c", "import sys; compile(open(sys.argv[1]).read(), sys.argv[1], 'exec')", join(root, file(LANGS[2], example.name))]);
      assert.equal(run.status, 0, `${example.name}: ${run.stderr}`);
    }
  });

  it("the shell examples parse", (t) => {
    const probe = spawnSync("bash", ["--version"]);
    if (probe.error) return t.skip("bash is not installed");
    for (const example of EXAMPLES) {
      const run = spawnSync("bash", ["-n", join(root, file(LANGS[0], example.name))]);
      assert.equal(run.status, 0, `${example.name}: ${run.stderr}`);
    }
  });
});

describe("the API quickstart", () => {
  const mdxOf = (page: string) => readFileSync(new URL(`../content/docs/${page}.mdx`, import.meta.url), "utf8");
  const pageOf = (example: Example) => example.page ?? "examples";

  it("shows every example on its examples or reference page", () => {
    for (const example of EXAMPLES) {
      for (const page of ["examples", "api-quickstart", "api", "payments"]) {
        const count = mdxOf(page).split(`<Example name="${example.name}" />`).length - 1;
        assert.equal(count, page === pageOf(example) || (page === "payments" && example.name === "order") ? 1 : 0, `${example.name} on ${page}`);
      }
    }
    assert.ok(existsSync(new URL("../components/example.tsx", import.meta.url)));
  });

  // A list leaves out old expired and closed orders; reading one by id still works.
  it("says which orders a list leaves out, and that get_order still returns them, in both languages and on the operation's page", () => {
    assert.match(pageText("/examples"), /Orders come newest first\. expired and closed orders older than 7 days are left out; get_order still returns them\./);
    assert.match(pageText("/zh/examples"), /超过 7 天的 expired 和 closed 订单不在列表中； ?get_order 仍会返回它们。/);
    assert.match(pageText("/reference/list_orders"), /Expired and closed orders older than 7 days are left out; get_order still returns them\./);
  });

  it("keeps token files private", () => {
    assert.match(BLOCKS.RefreshTokenExample?.({})?.flatMap((node) => (node.type === "code" ? [node.value] : []))[0] ?? "", /^umask 077\b/);
  });

  it("renders each example's curl and links to /payments", () => {
    for (const example of EXAMPLES) {
      const url = `${PUBLIC_ORIGINS.api}${routePath(example.route, example.fromUrl ?? {})}`;
      assert.ok(pageText(`/${pageOf(example)}`).includes(url), `${example.name}: ${url}`);
    }
    assert.match(pageHtml("/api-quickstart"), /href="\/payments/);
  });

  for (const prefix of ["", "/zh"]) {
    it(`${prefix}/api-quickstart executes only identity, search and offers, with the same stay`, (t) => {
      const markdown = pageMarkdown(`${prefix}/api-quickstart`);
      const scripts = [...markdown.matchAll(/\x60{3}sh\n([\s\S]*?)\n\x60{3}/g)].map((m) => m[1]);
      assert.equal(scripts.length, 3);
      assert.doesNotMatch(markdown, /\/v1\/orders|create_order|\.payment\.url/);
      assert.match(markdown, /merchant/);
      for (const script of scripts) assert.equal(spawnSync("bash", ["-n"], { input: script }).status, 0);
      if (spawnSync("jq", ["--version"]).error) return t.skip("jq is not installed");

      // Intercept curl in the shell. Reject any unlisted route and record actual JSON bodies.
      const run = (tier: string, search: unknown = RESPONSES.search_hotels, offers: unknown = RESPONSES.get_hotel_offers) =>
        spawnSync("bash", ["-e"], {
          encoding: "utf8",
          env: { NODE_ENV: "test", PATH: process.env.PATH, FORTRIP_TOKEN: "example" },
          input: `set -o pipefail
curl() {
  [[ "$*" == *"Authorization: Bearer example"* ]] || exit 98
  case "$*" in
    *"${PUBLIC_ORIGINS.api}${ACCOUNT_ROUTES.me.path} "*) echo '{"tier":"${tier}"}' ;;
    *"${PUBLIC_ORIGINS.api}${HTTP_ROUTES.search_hotels.path} "*) echo "\${!#}" >&2; echo '${JSON.stringify(search)}' ;;
    *"${PUBLIC_ORIGINS.api}${HTTP_ROUTES.get_hotel_offers.path} "*) echo "\${!#}" >&2; echo '${JSON.stringify(offers)}' ;;
    *) exit 99 ;;
  esac
}
${scripts.join("\n")}`,
        });
      for (const tier of ["standard", "merchant"]) {
        const result = run(tier);
        assert.equal(result.status, 0, result.stderr);
        const requests = result.stderr.trim().split("\n").map((line) => JSON.parse(line));
        assert.equal(requests.length, 2);
        for (const [i, name] of (["search_hotels", "get_hotel_offers"] as const).entries()) {
          const tool = TOOLS.find((tool) => tool.name === name);
          assert.ok(tool);
          tool.input.parse(requests[i]);
        }
        const { rooms, ...dates } = requests[0].stay;
        assert.deepEqual(requests[1].dates, [dates]);
        assert.deepEqual(requests[1].rooms, rooms);
        assert.deepEqual(requests[1].hotelIds, [HOTEL]);
        assert.ok(result.stdout.includes(OFFER));
      }
      const unknown = run("unknown");
      assert.notEqual(unknown.status, 0);
      assert.equal(unknown.stderr, "");
      assert.notEqual(run("standard", { data: [] }).status, 0);
      assert.notEqual(run("standard", undefined, { dates: [{ hotels: [] }] }).status, 0);
    });
  }
});
