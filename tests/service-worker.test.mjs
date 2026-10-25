import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import vm from "node:vm";

const source = await readFile(new URL("../public/sw.js", import.meta.url), "utf8");
const jsonResponse = (html = "song") => new Response(JSON.stringify({ html }), {
  headers: { "content-type": "application/json" },
});

function worker({ fetch, cached, cacheError = false } = {}) {
  const handlers = {};
  const deleted = [];
  const entries = new Map();
  const context = vm.createContext({
    self: { location: { origin: "https://app.test" }, addEventListener: (name, fn) => { handlers[name] = fn; }, clients: { claim() {} }, skipWaiting() {} },
    caches: {
      open: async () => {
        if (cacheError) throw new Error("Storage disabled");
        return { match: async () => cached?.clone(), put: async (key, response) => entries.set(key, await response.json()) };
      },
      keys: async () => ["accordi-shell-old", "accordi-pages-v0", "accordi-pages-v1", "other-app-cache"],
      delete: async (key) => { deleted.push(key); },
    },
    fetch, Response, Headers, URL,
    // Scale the old 3.5s timer so this regression stays fast.
    setTimeout: (fn, ms) => setTimeout(fn, ms === 3500 ? 5 : ms), clearTimeout,
  });
  vm.runInContext(source, context);
  return { context, handlers, deleted, entries, request: () => vm.runInContext('networkFirst("/api/page?path=song", "accordi-pages-v1")', context) };
}

test("a slow successful response uses one network request", async () => {
  let requests = 0;
  const app = worker({ fetch: async () => { requests++; await new Promise((resolve) => setTimeout(resolve, 25)); return jsonResponse(); } });
  assert.equal((await app.request()).status, 200);
  assert.equal(requests, 1);
});

test("preserves HTTP errors instead of replacing them with an offline error", async () => {
  let requests = 0;
  const app = worker({ fetch: async () => { requests++; return new Response('{"error":"Origine ha risposto 404"}', { status: 502, headers: { "content-type": "application/json" } }); } });
  const response = await app.request();
  assert.equal(response.status, 502);
  assert.match((await response.json()).error, /404/);
  assert.equal(requests, 1);
});

test("falls back to a labelled saved copy when the network fails", async () => {
  const app = worker({ fetch: async () => { throw new Error("Offline"); }, cached: jsonResponse("saved song") });
  const response = await app.request();
  assert.equal(response.headers.get("X-Accordi-Cache"), "saved");
  assert.equal((await response.json()).html, "saved song");
});

test("cache storage failure does not prevent online reading", async () => {
  const app = worker({ fetch: async () => jsonResponse(), cacheError: true });
  assert.equal((await app.request()).status, 200);
});

test("activation removes only outdated caches belonging to this app", async () => {
  const app = worker();
  let done;
  app.handlers.activate({ waitUntil: (promise) => { done = promise; } });
  await done;
  assert.deepEqual(app.deleted, ["accordi-shell-old", "accordi-pages-v0"]);
});
