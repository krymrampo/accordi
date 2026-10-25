export const PAGE_CACHE = "accordi-pages-v1";

export async function readCachedPage(requestUrl) {
  try {
    const cache = await caches.open(PAGE_CACHE);
    const response = await cache.match(requestUrl);
    if (!response?.ok) return null;
    const data = await response.json();
    return typeof data.html === "string" ? data : null;
  } catch {
    return null;
  }
}

export async function fetchPage(requestUrl, signal) {
  // Cache Storage owns offline copies; revalidation must reach the network
  // rather than silently reusing a stale response from the browser HTTP cache.
  const response = await fetch(requestUrl, { signal, cache: "no-store" });
  const cacheResponse = response.clone();
  const data = await response.json();
  if (!response.ok) throw new Error(data.error || "Pagina non disponibile");
  if (typeof data.html !== "string") throw new Error("Risposta della pagina non valida");
  // Storage failures must never prevent an otherwise valid page from opening.
  try {
    const cache = await caches.open(PAGE_CACHE);
    await cache.put(requestUrl, cacheResponse);
  } catch {}
  return { ...data, fromCache: response.headers.get("X-Accordi-Cache") === "saved" || Boolean(data.stale) };
}
