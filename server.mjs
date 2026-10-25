import { createHash } from "node:crypto";
import { existsSync } from "node:fs";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { createServer as createHttpServer } from "node:http";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { createServer as createViteServer } from "vite";
import { safeSourcePath } from "./api/page.js";

const ROOT = path.dirname(fileURLToPath(import.meta.url));
const CACHE_DIR = path.join(ROOT, ".clean-cache");
const SOURCE_ORIGIN = "https://www.accordiespartiti.it";
const CACHE_TTL_MS = 1000 * 60 * 60 * 24 * 7;

function cacheName(prefix, value) {
  return path.join(CACHE_DIR, `${prefix}-${createHash("sha256").update(value).digest("hex")}`);
}

async function cachedText(key, sourcePath) {
  const bodyFile = `${cacheName("page", key)}.html`;
  const metaFile = `${cacheName("page", key)}.json`;
  let existingMeta = null;
  if (existsSync(bodyFile) && existsSync(metaFile)) {
    try {
      existingMeta = JSON.parse(await readFile(metaFile, "utf8"));
      if (Date.now() - existingMeta.savedAt < CACHE_TTL_MS) {
        return { html: await readFile(bodyFile, "utf8"), cached: true, savedAt: existingMeta.savedAt };
      }
    } catch {}
  }
  try {
    const response = await fetch(`${SOURCE_ORIGIN}${sourcePath}`, {
      headers: { "User-Agent": "AccordiESpartitiClean/1.0 local-reader", Accept: "text/html" },
      signal: AbortSignal.timeout(10000),
    });
    if (!response.ok) throw new Error(`Origine ha risposto ${response.status}`);
    const html = await response.text();
    await mkdir(CACHE_DIR, { recursive: true });
    await writeFile(bodyFile, html);
    await writeFile(metaFile, JSON.stringify({ savedAt: Date.now(), sourcePath }, null, 2));
    return { html, cached: false, savedAt: Date.now() };
  } catch (error) {
    if (existsSync(bodyFile)) {
      return { html: await readFile(bodyFile, "utf8"), cached: true, stale: true, savedAt: existingMeta?.savedAt || Date.now() };
    }
    throw error;
  }
}

const server = createHttpServer();
const vite = await createViteServer({ server: { middlewareMode: true, hmr: { server } }, appType: "spa" });
server.on("request", async (request, response) => {
  const url = new URL(request.url || "/", "http://localhost");
  try {
    if (url.pathname === "/api/page") {
      if (request.method !== "GET") {
        response.writeHead(405, { "content-type": "application/json; charset=utf-8", Allow: "GET" });
        response.end(JSON.stringify({ error: "Metodo non consentito" }));
        return;
      }
      const sourcePath = safeSourcePath(url.searchParams.get("path"));
      if (!sourcePath) {
        response.writeHead(400, { "content-type": "application/json; charset=utf-8" });
        response.end(JSON.stringify({ error: "Percorso non consentito" }));
        return;
      }
      const page = await cachedText(sourcePath, sourcePath);
      response.writeHead(200, { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" });
      response.end(JSON.stringify({ ...page, sourcePath }));
      return;
    }
  } catch (error) {
    response.writeHead(502, { "content-type": "application/json; charset=utf-8" });
    response.end(JSON.stringify({ error: error instanceof Error ? error.message : "Errore di recupero" }));
    return;
  }
  vite.middlewares(request, response);
});

const port = Number(process.env.PORT || 4174);
server.listen(port, "127.0.0.1", () => {
  console.log(`Accordi e Spartiti Clean: http://127.0.0.1:${port}`);
});
