import assert from "node:assert/strict";
import { it, type TestContext } from "node:test";
import { liveCliTarget } from "./live-cli.ts";

const rc = "9.0.0-rc.1";

function registry(t: TestContext, versions: string[], live?: string, missing?: string) {
  const checked: string[] = [];
  t.mock.method(globalThis, "fetch", async (url: string, init: RequestInit) => {
    assert.equal(init.redirect, "error");
    assert.equal(new Headers(init.headers).has("Authorization"), false);
    if (url === "https://api.fortrip.ai/v1/me") {
      const version = versions.shift();
      const headers = new Headers();
      if (version) headers.set("Fortrip-Contract-Version", version);
      return Response.json({ error: { code: "unauthenticated", message: "fortrip@99.0.0" } }, { status: 401, headers });
    }
    assert.equal(new URL(url).origin, "https://registry.npmjs.org");
    if (url.endsWith("/-/package/fortrip/dist-tags")) {
      return Response.json({ latest: "8.3.0", next: "9.0.0-rc.2", live });
    }
    const [, encoded, version] = new URL(url).pathname.split("/");
    const name = decodeURIComponent(encoded!);
    checked.push(`${name}@${version}`);
    return name === missing ? new Response(null, { status: 404 }) : Response.json({ name, version });
  });
  return checked;
}

it("leaves a matching live tag alone even if latest and next differ", async (t) => {
  const checked = registry(t, [rc], rc);
  assert.equal(await liveCliTarget(), null);
  assert.deepEqual(checked, []);
});

for (const [current, version] of [[undefined, rc], [rc, "9.0.0"], ["9.0.0-rc.2", rc]] as const) {
  it(`selects the published production CLI from ${current ?? "no tag"} to ${version}`, async (t) => {
    const checked = registry(t, [version, version], current);
    assert.deepEqual(await liveCliTarget(), { version, current });
    assert.deepEqual(checked, [`fortrip@${version}`, `@fortrip/agent-contract@${version}`]);
  });
}

it("refuses a missing or malformed header and ignores version hints in prose", async (t) => {
  const invalid = ["", "latest", "9.0.0-rc.01", "9.0.0;echo", "9.0.0-beta.1"];
  const checked = registry(t, [...invalid]);
  for (const _ of invalid) await assert.rejects(liveCliTarget, /Fortrip-Contract-Version/);
  assert.deepEqual(checked, []);
});

for (const missing of ["fortrip", "@fortrip/agent-contract"]) {
  it(`refuses an unpublished ${missing} version`, async (t) => {
    registry(t, [rc], "8.3.0", missing);
    await assert.rejects(liveCliTarget, /404/);
  });
}

it("refuses a stale target if production changes during the npm checks", async (t) => {
  registry(t, [rc, "9.0.0-rc.2"], "8.3.0");
  await assert.rejects(liveCliTarget, /Production changed/);
});
