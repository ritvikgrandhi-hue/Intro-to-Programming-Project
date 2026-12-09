// Serve the two browser pages and route order, inventory and reporting requests.
const http = require("node:http");
const { createHash, timingSafeEqual } = require("node:crypto");
const { mkdirSync } = require("node:fs");
const { readFile } = require("node:fs/promises");
const path = require("node:path");
const { Store, OrderError, exportCsv, sessionSeconds } = require("./store");

// Only these files can be requested directly from the browser.
const publicFiles = new Map([
  ["/", ["index.html", "text/html"]],
  ["/staff", ["staff.html", "text/html"]],
  ["/styles.css", ["styles.css", "text/css"]],
  ["/shared.js", ["shared.js", "text/javascript"]],
  ["/shop.js", ["shop.js", "text/javascript"]],
  ["/staff.js", ["staff.js", "text/javascript"]],
  ["/hero.webp", ["hero.webp", "image/webp"]]
]);
const standardHeaders = {
  "X-Content-Type-Options": "nosniff",
  "Referrer-Policy": "no-referrer",
  "Content-Security-Policy": "default-src 'self'; script-src 'self'; style-src 'self'; "
    + "img-src 'self'; base-uri 'none'; frame-ancestors 'none'; form-action 'self'; object-src 'none'",
  "Cache-Control": "no-store"
};
const maxBodySize = 16 * 1024;
const utf8 = new TextDecoder("utf-8", { fatal: true });

function send(request, response, status, body, headers) {
  const bytes = Buffer.isBuffer(body) ? body : Buffer.from(body);
  response.writeHead(status, { ...standardHeaders, ...headers, "Content-Length": bytes.length });
  response.end(request.method === "HEAD" ? undefined : bytes);
}

function json(request, response, status, payload, headers = {}) {
  send(request, response, status, JSON.stringify(payload),
    { "Content-Type": "application/json; charset=utf-8", ...headers });
}

// Check where a write request came from, then check its size and JSON format.
async function readJson(request, origin) {
  const requestOrigin = request.headers.origin;
  if (requestOrigin && requestOrigin !== (origin || "http://" + request.headers.host)) {
    throw new OrderError("Use the website directly to perform this action.", 403);
  }
  if (origin && !requestOrigin) throw new OrderError("Missing request origin.", 403);
  if (request.headers["content-type"]?.split(";")[0] !== "application/json") {
    throw new OrderError("Submit a JSON request.", 415);
  }
  const length = request.headers["content-length"];
  if (!/^\d+$/.test(length ?? "") || Number(length) > maxBodySize) {
    throw new OrderError("This request is too large or missing a body.", 413);
  }

  const chunks = [];
  let read = 0;
  for await (const chunk of request) {
    read += chunk.length;
    if (read > maxBodySize) throw new OrderError("This request is too large.", 413);
    chunks.push(chunk);
  }
  let body;
  try {
    body = JSON.parse(utf8.decode(Buffer.concat(chunks)));
  } catch {
    throw new OrderError("That request could not be read. Please try again.");
  }
  if (!body || typeof body !== "object" || Array.isArray(body)) {
    throw new OrderError("Submit a JSON object.");
  }
  return body;
}

function readStaffToken(request) {
  const cookies = (request.headers.cookie ?? "").split(";");
  for (const cookie of cookies) {
    const match = /^dino_staff=([A-Za-z0-9_-]{43})$/.exec(cookie.trim());
    if (match) return match[1];
  }
  return "";
}

function checkOrigin(value) {
  if (!value) return "";
  let url;
  try {
    url = new URL(value);
  } catch {
    throw new Error("DINO_ORIGIN must be the public HTTPS origin, without a path.");
  }
  if (url.protocol !== "https:" || url.username || url.password || url.pathname !== "/"
      || url.search || url.hash) {
    throw new Error("DINO_ORIGIN must be the public HTTPS origin, without a path.");
  }
  return url.origin;
}

// Tests supply their own data directory so test orders stay out of the demo database.
function createDinoServer({
  dataDir = process.env.DINO_DATA_DIR ?? path.join(__dirname, "data"),
  mode = process.env.DINO_MODE ?? "demo",
  origin = process.env.DINO_ORIGIN ?? "",
  passphrase = process.env.DINO_STAFF_PASSPHRASE ?? "",
  storeApproved = process.env.DINO_STORE_APPROVED === "yes",
  trustProxy = process.env.DINO_TRUST_PROXY === "yes"
} = {}) {
  origin = checkOrigin(origin);
  const publicHost = origin ? new URL(origin).host : "";
  if (!["demo", "live"].includes(mode)) throw new Error("DINO_MODE must be demo or live.");
  if (origin && Array.from(passphrase).length < 16) {
    throw new Error("Set a strong DINO_STAFF_PASSPHRASE of at least 16 characters on a hosted domain.");
  }
  if (mode === "live" && (!origin || !storeApproved)) {
    throw new Error("Live mode requires the store's approval, an HTTPS origin and a staff passphrase.");
  }

  mkdirSync(dataDir, { recursive: true });
  const store = new Store(path.join(dataDir, `${mode}.sqlite3`), mode === "demo");
  const secret = createHash("sha256").update(passphrase || "dino-demo").digest();
  let lastCleanup = 0;

  function sessionCookie(token, age) {
    return { "Set-Cookie": `dino_staff=${token}; Path=/; HttpOnly; SameSite=Strict; Max-Age=${age}`
      + (origin ? "; Secure" : "") };
  }

  // Signing in creates a session. All other staff actions require that session.
  function staff(request, response, route, client, body, filters) {
    const reply = (status, payload, headers) => json(request, response, status, payload, headers);
    const token = readStaffToken(request);
    if (route === "POST /api/staff/login") {
      store.rateLimit("login", client, 8, 900);
      if (typeof body.passphrase !== "string"
          || !timingSafeEqual(createHash("sha256").update(body.passphrase).digest(), secret)) {
        throw new OrderError("Staff passphrase is incorrect.", 401);
      }
      if (token) store.removeSession(token);
      return reply(200, { signed_in: true }, sessionCookie(store.newSession(), sessionSeconds));
    }
    if (!store.sessionOk(token)) throw new OrderError("Sign in to open the staff dashboard.", 401);
    switch (route) {
      case "POST /api/staff/logout":
        store.removeSession(token);
        return reply(200, { signed_in: false }, sessionCookie("", 0));
      case "GET /api/staff/orders":
        return reply(200, store.staffOrders());
      case "POST /api/staff/status":
        return reply(200, store.staffAction(body));
      case "POST /api/staff/product":
        return reply(200, store.saveProduct(body));
      case "GET /api/staff/report": {
        if (filters.size > 10) throw new OrderError("Too many report filters.");
        const report = store.report(filters);
        if (filters.get("format") === "csv") {
          return send(request, response, 200, exportCsv(report), {
            "Content-Type": "text/csv; charset=utf-8",
            "Content-Disposition": 'attachment; filename="dino-boba-sales.csv"'
          });
        }
        return reply(200, report);
      }
      default:
        throw new OrderError("Page not found.", 404);
    }
  }

  // Read-only pages are served from public/. API routes delegate to Store.
  async function handle(request, response) {
    const reply = (status, payload) => json(request, response, status, payload);
    const url = new URL(request.url, "http://localhost");
    const route = `${request.method} ${url.pathname}`;
    if (route === "GET /health") return reply(200, { status: "ok" });
    if (origin && request.headers.host !== publicHost) {
      throw new OrderError("Use the configured website address.", 403);
    }

    const asset = publicFiles.get(url.pathname);
    if (asset && (request.method === "GET" || request.method === "HEAD")) {
      const [filename, type] = asset;
      const content = await readFile(path.join(__dirname, "public", filename));
      return send(request, response, 200, content,
        { "Content-Type": type.startsWith("text/") ? type + "; charset=utf-8" : type });
    }
    if (!url.pathname.startsWith("/api/")) throw new OrderError("Page not found.", 404);
    // Run housekeeping at most once an hour when the API is used.
    if (Date.now() - lastCleanup > 3600000) {
      store.cleanup();
      lastCleanup = Date.now();
    }

    let client = request.socket?.remoteAddress || "local";
    const proxyIp = request.headers["x-real-ip"];
    if (origin && trustProxy && typeof proxyIp === "string" && /^[a-fA-F0-9.:]{3,45}$/.test(proxyIp)) {
      client = proxyIp;
    }
    const body = request.method === "POST" ? await readJson(request, origin) : null;
    if (url.pathname.startsWith("/api/staff/")) {
      return staff(request, response, route, client, body, url.searchParams);
    }
    switch (route) {
      case "GET /api/menu":
        return reply(200, store.menu());
      case "POST /api/quote":
        store.rateLimit("quote", client, 90, 60);
        return reply(200, store.quote(body));
      case "POST /api/orders":
        store.rateLimit("order", client, 12, 600);
        return reply(201, store.placeOrder(body));
      case "POST /api/track":
      case "POST /api/cancel":
        store.rateLimit("track", client, 40, 60);
        return reply(200, store.lookup(body.code, route === "POST /api/cancel"));
      case "POST /api/feedback":
        store.rateLimit("feedback", client, 10, 3600);
        return reply(201, store.addFeedback(body));
      default:
        throw new OrderError("Page not found.", 404);
    }
  }

  const server = http.createServer({ headersTimeout: 15000, requestTimeout: 30000 }, (request, response) => {
    handle(request, response).catch(error => {
      if (response.destroyed) return;
      if (error instanceof OrderError) {
        json(request, response, error.status, { error: error.message });
      } else {
        console.error(error);
        json(request, response, 500, { error: "Something went wrong. Please try again." });
      }
    });
  });
  server.on("close", () => store.close());
  return server;
}

if (require.main === module) {
  const origin = process.env.DINO_ORIGIN ?? "";
  const port = Number(process.env.PORT ?? 8000);
  const host = origin ? process.env.DINO_BIND ?? "0.0.0.0" : "127.0.0.1";
  const server = createDinoServer();
  server.listen(port, host, () => {
    console.log("DinoBoba Go is running at " + (origin || `http://localhost:${server.address().port}`));
  });
}

module.exports = { createDinoServer };
