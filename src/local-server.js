import { createServer } from "node:http";
import { mkdir } from "node:fs/promises";
import { readFile } from "node:fs/promises";
import { dirname, extname, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";
import { handleApiRequest } from "./index.js";
import { LocalD1 } from "./local-d1.js";

const PROJECT_DIR = resolve(fileURLToPath(new URL("..", import.meta.url)));
const PUBLIC_DIR = resolve(PROJECT_DIR, "public");
const DATA_DIR = resolve(PROJECT_DIR, ".local");
const DATABASE_PATH = resolve(PROJECT_DIR, process.env.BUDDY_LOCAL_DB_PATH || ".local/buddy-local.sqlite");
const MAX_BODY_BYTES = 16_000;
const PORT = Number(process.env.PORT || 8789);

await mkdir(dirname(DATABASE_PATH), { recursive: true });
const DB = new LocalD1(DATABASE_PATH);
const env = {
  DB,
  BUDDY_LOCAL_AI_URL: process.env.BUDDY_LOCAL_AI_URL || "http://127.0.0.1:11434/api/chat",
  BUDDY_LOCAL_AI_MODEL: process.env.BUDDY_LOCAL_AI_MODEL || "qwen3.5:9b",
  BUDDY_STORAGE_LABEL: "Local SQLite",
};

const contentTypes = new Map([
  [".html", "text/html; charset=utf-8"],
  [".css", "text/css; charset=utf-8"],
  [".js", "text/javascript; charset=utf-8"],
  [".svg", "image/svg+xml"],
  [".png", "image/png"],
  [".ico", "image/x-icon"],
]);

async function requestBody(incoming) {
  const chunks = [];
  let size = 0;
  for await (const chunk of incoming) {
    size += chunk.byteLength;
    if (size > MAX_BODY_BYTES) throw new Error("Request is too large.");
    chunks.push(chunk);
  }
  return Buffer.concat(chunks);
}

function webHeaders(incoming) {
  const headers = new Headers();
  for (const [name, value] of Object.entries(incoming.headers)) {
    if (Array.isArray(value)) value.forEach((item) => headers.append(name, item));
    else if (value !== undefined) headers.set(name, value);
  }
  return headers;
}

async function serveAsset(url, outgoing) {
  if (url.pathname === "/favicon.ico") {
    outgoing.writeHead(204, { "cache-control": "no-store" });
    outgoing.end();
    return;
  }
  let relative;
  try { relative = decodeURIComponent(url.pathname.slice(1)) || "index.html"; } catch {
    outgoing.writeHead(400);
    outgoing.end("Invalid asset path.");
    return;
  }
  const filePath = resolve(PUBLIC_DIR, relative);
  if (filePath !== PUBLIC_DIR && !filePath.startsWith(`${PUBLIC_DIR}${sep}`)) {
    outgoing.writeHead(404);
    outgoing.end("Not found.");
    return;
  }
  try {
    const bytes = await readFile(filePath);
    outgoing.writeHead(200, {
      "content-type": contentTypes.get(extname(filePath)) || "application/octet-stream",
      "cache-control": "no-store",
      "x-content-type-options": "nosniff",
      "referrer-policy": "same-origin",
    });
    outgoing.end(bytes);
  } catch {
    outgoing.writeHead(404, { "cache-control": "no-store" });
    outgoing.end("Not found.");
  }
}

const server = createServer(async (incoming, outgoing) => {
  const url = new URL(incoming.url || "/", `http://${incoming.headers.host || `127.0.0.1:${PORT}`}`);
  if (!url.pathname.startsWith("/api/")) {
    await serveAsset(url, outgoing);
    return;
  }

  try {
    const method = incoming.method || "GET";
    const headers = webHeaders(incoming);
    const body = ["GET", "HEAD"].includes(method) ? undefined : await requestBody(incoming);
    const request = new Request(url, { method, headers, ...(body === undefined ? {} : { body }) });
    const response = await handleApiRequest(request, env, fetch);
    const responseHeaders = Object.fromEntries(response.headers.entries());
    const responseBody = Buffer.from(await response.arrayBuffer());
    outgoing.writeHead(response.status, responseHeaders);
    outgoing.end(responseBody);
  } catch (error) {
    const status = error?.message === "Request is too large." ? 413 : 500;
    outgoing.writeHead(status, { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" });
    outgoing.end(JSON.stringify({ error: status === 413 ? error.message : "The local app could not complete that request." }));
  }
});

server.listen(PORT, "127.0.0.1", () => {
  console.log(`Buddy local preview: http://127.0.0.1:${PORT}`);
  console.log(`Local AI: ${env.BUDDY_LOCAL_AI_MODEL} via loopback Ollama; task history: ${DATABASE_PATH}`);
});

function shutdown() {
  server.close(() => {
    DB.close();
    process.exit(0);
  });
}

process.once("SIGINT", shutdown);
process.once("SIGTERM", shutdown);
