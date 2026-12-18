// Route checks for index.js under plain node: Workers-only imports are stubbed.
import assert from "node:assert/strict";
import { register } from "node:module";
import { test } from "node:test";

const hooks = `
export async function resolve(spec, ctx, next) {
  if (spec === "cloudflare:workers") return { url: "stub:do", shortCircuit: true };
  if (spec === "qrcode/lib/browser.js") return { url: "stub:qr", shortCircuit: true };
  return next(spec, ctx);
}
export async function load(url, ctx, next) {
  if (url === "stub:do") return { format: "module", shortCircuit: true,
    source: "export class DurableObject { constructor(ctx, env) { this.ctx = ctx; this.env = env; } }" };
  if (url === "stub:qr") return { format: "module", shortCircuit: true,
    source: "export default { toString: async () => '<svg/>' };" };
  if (url.endsWith(".json")) {
    const r = await next(url, { ...ctx, importAttributes: { type: "json" } });
    return { format: "module", shortCircuit: true,
      source: "export default " + String(r.source) };
  }
  return next(url, ctx);
}`;
register("data:text/javascript," + encodeURIComponent(hooks));
const { default: worker, CityCacheDO } = await import("../src/index.js");

const KEY = "TESTKEY1234567890";
function env() {
  const store = new Map();
  const kv = { get: (k) => store.get(k), put: (k, v) => store.set(k, v) };
  const ctx = { storage: { kv }, waitUntil() {} };
  const env = { NIGHT_SEOUL_KEY: KEY };
  const city = new CityCacheDO(ctx, env);
  env.CITY_CACHE_DO = { getByName: () => city };
  env.ASSETS = { fetch: async () => new Response("asset") };
  return env;
}
const call = (e, path) =>
  worker.fetch(new Request("http://local" + path), e);

test("/api/places returns all 121 places", async () => {
  const r = await call(env(), "/api/places");
  assert.equal(r.status, 200);
  const body = await r.json();
  assert.equal(Object.keys(body).length, 121);
  assert.equal(body.POI001, "강남 MICE 관광특구");
});

test("/api/city/<bad> is 404 before any upstream call", async () => {
  let calls = 0;
  globalThis.fetch = async () => (calls++, new Response("{}"));
  const e = env();
  for (const p of ["POI999", "poi004", "POI004x", "%2e%2e", "__proto__"]) {
    const r = await call(e, "/api/city/" + p);
    assert.equal(r.status, 404, p);
  }
  assert.equal(calls, 0);
});

test("/api/city/POI004 failure answers unavailable without leaking", async () => {
  globalThis.fetch = async () => new Response("err " + KEY, { status: 500 });
  const r = await call(env(), "/api/city/POI004");
  assert.equal(r.status, 200);
  assert.equal(r.headers.get("Cache-Control"), "no-store");
  const text = await r.text();
  assert.ok(!text.includes(KEY));
  assert.equal(JSON.parse(text).status, "unavailable");
});

test("existing /api/city and unknown routes keep their shape", async () => {
  globalThis.fetch = async () => new Response("x", { status: 500 });
  const r = await call(env(), "/api/city?refresh=0");
  const body = await r.json();
  assert.equal(body.configured, true);
  assert.ok(Array.isArray(body.places));
  assert.equal((await call(env(), "/api/nope")).status, 404);
  assert.equal(await (await call(env(), "/")).text(), "asset");
});
