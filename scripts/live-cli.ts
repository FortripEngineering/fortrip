// Read-only even in --target mode. Only the protected workflow can move live.
import assert from "node:assert/strict";
import { pathToFileURL } from "node:url";

const registry = "https://registry.npmjs.org";
const release = /^(?:0|[1-9]\d*)\.(?:0|[1-9]\d*)\.(?:0|[1-9]\d*)(?:-rc\.(?:0|[1-9]\d*))?$/;

async function request(url: string, status = 200) {
  const res = await fetch(url, {
    headers: { "Cache-Control": "no-cache" },
    redirect: "error",
    signal: AbortSignal.timeout(15_000),
  });
  assert.equal(res.status, status, `${url} returned ${res.status}, expected ${status}`);
  return res;
}

async function productionVersion() {
  const res = await request("https://api.fortrip.ai/v1/me", 401);
  const body = (await res.json()) as { error?: { code?: string } };
  assert.equal(body.error?.code, "unauthenticated");
  const version = res.headers.get("Fortrip-Contract-Version");
  assert.ok(version && release.test(version), `Invalid or missing Fortrip-Contract-Version: ${version}`);
  return version;
}

/** A missing tag needs the same action as a stale tag. Never infer a target
 *  from latest, next, the local branch, or the human-readable 426 message. */
export async function liveCliTarget() {
  const version = await productionVersion();
  const res = await request(`${registry}/-/package/fortrip/dist-tags`);
  const tags = (await res.json()) as Record<string, string>;
  assert.ok(tags.latest, "Invalid npm dist-tags response for fortrip");
  if (tags.live === version) return null;

  for (const name of ["fortrip", "@fortrip/agent-contract"]) {
    const pkg = await request(`${registry}/${name.replace("/", "%2f")}/${version}`);
    const metadata = (await pkg.json()) as { name: string; version: string };
    assert.equal(metadata.name, name);
    assert.equal(metadata.version, version);
  }
  assert.equal(await productionVersion(), version, "Production changed during the check");
  return { version, current: tags.live };
}

if (process.argv[1] && pathToFileURL(process.argv[1]).href === import.meta.url) {
  const target = await liveCliTarget();
  if (process.argv[2] === "--target") {
    if (target) console.log(target.version);
  } else if (target) {
    throw new Error(`fortrip@live is ${target.current ?? "missing"}, production requires ${target.version}`);
  } else {
    console.log("fortrip@live matches the deployed contract.");
  }
}
