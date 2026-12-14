// Reads the examples under examples/ and the output of `next build`, which
// the package's test script runs first. The examples are real files; these
// tests hold them to the contract so they can't drift from it.
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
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
import { BLOCKS, END_TO_END_IDS } from "../lib/markdown/components.ts";
import { EXAMPLE_IDS, RESPONSES } from "../lib/reference/responses.ts";
import { pageHtml, pageText } from "./built-page.ts";

const root = new URL("../examples/", import.meta.url).pathname;
const read = (file: string) => readFileSync(join(root, file), "utf8");

// Ids as the service gives them today: a prefix and 20 letters or digits (the contract
// takes any length after the prefix).
const HOTEL = "htl_Qm3xK9vT2pLw7Hn4Rb8Z";
const OFFER = "off_Bz6yN1cD5fGh8JkM2pQs";
const ESIM = "off_JapanEsim03GB0000000";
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
  /** The page that shows it, when not the API quickstart. */
  page?: "api";
}

const EXAMPLES: Example[] = [
  { name: "device-login", route: ACCOUNT_ROUTES.authConfig },
  { name: "search", route: HTTP_ROUTES.search_hotels, tool: "search_hotels", body: true },
  { name: "offers", route: HTTP_ROUTES.get_hotel_offers, tool: "get_hotel_offers", body: true },
  { name: "search-esims", route: HTTP_ROUTES.search_esims, tool: "search_esims", body: true },
  { name: "order", route: HTTP_ROUTES.create_order, tool: "create_order", body: true },
  { name: "price-match", route: HTTP_ROUTES.request_price_match, tool: "request_price_match", body: true },
  { name: "get-price-match", route: HTTP_ROUTES.get_price_match, tool: "get_price_match", fromUrl: { priceMatchId: CLAIM } },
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
    assert.deepEqual(Object.values(EXAMPLE_IDS).sort(), [HOTEL, OFFER, ESIM, ORDER, CLAIM].sort());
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
  const pageOf = (example: Example) => example.page ?? "api-quickstart";

  it("shows every example once on its quickstart or reference page", () => {
    for (const example of EXAMPLES) {
      for (const page of ["api-quickstart", "api", "payments"]) {
        const count = mdxOf(page).split(`<Example name="${example.name}" />`).length - 1;
        assert.equal(count, page === pageOf(example) || (page === "payments" && example.name === "order") ? 1 : 0, `${example.name} on ${page}`);
      }
    }
    assert.ok(existsSync(new URL("../components/example.tsx", import.meta.url)));
  });

  // A list leaves out old expired and closed orders; reading one by id still works.
  it("says which orders a list leaves out, and that get_order still returns them, in both languages and on the operation's page", () => {
    assert.match(pageText("/api-quickstart"), /Orders come newest first\. expired and closed orders older than 7 days are left out; get_order still returns them\./);
    assert.match(pageText("/zh/api-quickstart"), /超过 7 天的 expired 和 closed 订单不在列表中； ?get_order 仍会返回它们。/);
    assert.match(pageText("/reference/list_orders"), /Expired and closed orders older than 7 days are left out; get_order still returns them\./);
  });

  it("renders each example's curl and links to /payments", () => {
    for (const example of EXAMPLES) {
      const url = `${PUBLIC_ORIGINS.api}${routePath(example.route, example.fromUrl ?? {})}`;
      assert.ok(pageText(`/${pageOf(example)}`).includes(url), `${example.name}: ${url}`);
    }
    assert.match(pageHtml("/api-quickstart"), /href="\/payments/);
  });

  it("runs end to end in curl: each call parses, sends its example body, and takes the next id where the answer has it", (t) => {
    const block = BLOCKS.EndToEnd?.({}) ?? [];
    const scripts = block.flatMap((node) => (node.type === "code" && node.lang === "sh" ? [node.value] : []));
    assert.equal(scripts.length, 6);
    for (const [name, script] of [["search", scripts[1]], ["offers", scripts[2]], ["search-esims", scripts[3]], ["order", scripts[4]]] as const) {
      const body = /<<JSON\n([\s\S]*?)\nJSON/.exec(script ?? "")?.[1] ?? "";
      const sent = JSON.parse(body.replace(/"\$\{hotel:\?[^}]*\}"/g, `"${HOTEL}"`).replace(/"\$\{offer:\?[^}]*\}"/g, `"${OFFER}"`).replace(/"\$\{esim:\?[^}]*\}"/g, `"${ESIM}"`));
      assert.deepEqual(sent, bodyOf(name), name);
      assert.ok(script?.includes(`--max-time ${SLOW.has(name) ? 180 : 60} `), name);
    }
    // The first step sets an API key, and the quickstart's sign-in is the way without one.
    assert.match(scripts[0] ?? "", /^export FORTRIP_TOKEN='ak_…'/m);
    assert.match(pageText("/api-quickstart"), /Without a key, sign in instead/);
    const probe = spawnSync("bash", ["--version"]);
    if (probe.error) return t.skip("bash is not installed");
    for (const script of scripts) {
      const run = spawnSync("bash", ["-n"], { input: script });
      assert.equal(run.status, 0, `${script}: ${run.stderr}`);
    }
    // The files holding tokens and the order are created readable by their owner only.
    assert.match(scripts[0] ?? "", /^umask 077\b/);
    assert.match(BLOCKS.RefreshTokenExample?.({})?.flatMap((node) => (node.type === "code" ? [node.value] : []))[0] ?? "", /^umask 077\b/);
    // A call whose id an earlier step didn't find sends nothing.
    const cwd = mkdtempSync(join(tmpdir(), "end-to-end-"));
    try {
      for (const script of [scripts[2], scripts[4]]) {
        const run = spawnSync("bash", ["-c", `curl() { echo sent; }\nunset hotel offer esim\n${script}`], { cwd, encoding: "utf8" });
        assert.notEqual(run.status, 0, script);
        assert.doesNotMatch(run.stdout, /sent/, script);
      }
    } finally {
      rmSync(cwd, { recursive: true, force: true });
    }
    // jq's filters read the ids the next calls send, and fail on an answer with none.
    if (spawnSync("jq", ["--version"]).error) return t.skip("jq is not installed");
    const jq = (filter: string, value: unknown) => spawnSync("jq", ["-re", filter], { input: JSON.stringify(value), encoding: "utf8" });
    assert.equal(jq(END_TO_END_IDS.hotel.path, RESPONSES.search_hotels).stdout.trim(), HOTEL);
    assert.equal(jq(END_TO_END_IDS.offer.path, RESPONSES.get_hotel_offers).stdout.trim(), OFFER);
    assert.equal(jq(END_TO_END_IDS.esim.path, RESPONSES.search_esims).stdout.trim(), ESIM);
    assert.notEqual(jq(END_TO_END_IDS.esim.path, { offers: [] }).status, 0);
    assert.notEqual(jq(END_TO_END_IDS.offer.path, { ...RESPONSES.get_hotel_offers, hotels: [] }).status, 0);
  });
});
