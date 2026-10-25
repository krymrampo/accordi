import assert from 'node:assert/strict';
import test from 'node:test';
import { fetchPage, readCachedPage } from '../src/pageCache.js';

function withCache(t, cache) {
  const previous = globalThis.caches;
  globalThis.caches = { open: async () => cache };
  t.after(() => { if (previous === undefined) delete globalThis.caches; else globalThis.caches = previous; });
}

test('cached pages tolerate unavailable storage and reject malformed payloads', async (t) => {
  withCache(t, { match: async () => new Response('{"html":42}') });
  assert.equal(await readCachedPage('/api/page?path=x'), null);
  globalThis.caches.open = async () => { throw new Error('Unavailable'); };
  assert.equal(await readCachedPage('/api/page?path=x'), null);
});

test('successful pages remain readable when saving to cache fails', async (t) => {
  withCache(t, { put: async () => { throw new Error('Quota'); } });
  t.mock.method(globalThis, 'fetch', async () => new Response('{"html":"song"}'));
  assert.deepEqual(await fetchPage('/api/page?path=x'), { html: 'song', fromCache: false });
});

test('stores a reusable body and exposes fallback provenance', async (t) => {
  let saved;
  withCache(t, { put: async (_key, response) => { saved = await response.json(); } });
  t.mock.method(globalThis, 'fetch', async () => new Response('{"html":"saved song"}', { headers: { 'X-Accordi-Cache': 'saved' } }));
  assert.equal((await fetchPage('/api/page?path=x')).fromCache, true);
  assert.equal(saved.html, 'saved song');
});

test('preserves useful API errors', async (t) => {
  t.mock.method(globalThis, 'fetch', async () => new Response('{"error":"Origine ha risposto 404"}', { status: 502 }));
  await assert.rejects(fetchPage('/api/page?path=x'), /Origine ha risposto 404/);
});
