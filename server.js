// Serve the site and connect browser requests to the ordering functions.
const http = require("node:http");
const { createHash, randomBytes, timingSafeEqual } = require("node:crypto");
const { mkdirSync } = require("node:fs");
const { readFile } = require("node:fs/promises");
const path = require("node:path");
const { Store, OrderError, exportCsv } = require("./store");

// These are the web pages and scripts the small server is allowed to serve.
const pages = new Map([
  ["/", ["index.html", "text/html"]],
  ["/menu", ["menu.html", "text/html"]],
  ["/contact", ["contact.html", "text/html"]],
  ["/staff", ["staff.html", "text/html"]],
  ["/styles.css", ["styles.css", "text/css"]],
  ["/shared.js", ["shared.js", "text/javascript"]],
  ["/contact.js", ["contact.js", "text/javascript"]],
  ["/nav.js", ["nav.js", "text/javascript"]],
  ["/shop.js", ["shop.js", "text/javascript"]],
  ["/staff.js", ["staff.js", "text/javascript"]],
  ["/hero.webp", ["hero.webp", "image/webp"]],
  ["/dino-boba-logo.png", ["dino-boba-logo.png", "image/png"]]
]);
const menuImageIds = [
  1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17, 18,
  19, 20, 21, 22, 23, 24, 25, 26, 27, 28, 30, 32, 33, 37, 40, 41, 42, 43
];
// A few menu photos are PNG files; the rest use JPG files.
const pngImageIds = new Set([5, 16, 25, 26, 42]);
for (const id of menuImageIds) {
  const extension = pngImageIds.has(id) ? "png" : "jpg";
  const contentType = extension === "png" ? "image/png" : "image/jpeg";
  const filename = `menu-images/${id}.${extension}`;
  pages.set(`/${filename}`, [filename, contentType]);
}
const maxBodySize = 16 * 1024;
const utf8 = new TextDecoder("utf-8", { fatal: true });

function send(request, response, status, body, type, headers = {}) {
  const bytes = Buffer.isBuffer(body) ? body : Buffer.from(body);
  response.writeHead(status, {
    "Content-Type": type,
    "Content-Length": bytes.length,
    "X-Content-Type-Options": "nosniff",
    "Referrer-Policy": "no-referrer",
    "Content-Security-Policy": "default-src 'self'; script-src 'self'; style-src 'self'; img-src 'self'; base-uri 'none'; frame-ancestors 'none'; form-action 'self'; object-src 'none'",
    "Cache-Control": "no-store",
    ...headers
  });
  response.end(request.method === "HEAD" ? undefined : bytes);
}

// API responses use the same headers and status handling as page responses.
function json(request, response, status, data, headers = {}) {
  const body = JSON.stringify(data);
  send(request, response, status, body, "application/json; charset=utf-8", headers);
}

// Check the request size and JSON before the ordering code sees it.
async function readJson(request) {
  if (request.headers["content-type"]?.split(";")[0] !== "application/json") {
    throw new OrderError("Submit a JSON request.", 415);
  }
  const chunks = [];
  let size = 0;
  for await (const chunk of request) {
    size += chunk.length;
    if (size > maxBodySize) throw new OrderError("This request is too large.", 413);
    chunks.push(chunk);
  }
  let data;
  try {
    data = JSON.parse(utf8.decode(Buffer.concat(chunks)));
  } catch {
    throw new OrderError("That request could not be read. Please try again.");
  }
  if (!data || typeof data !== "object" || Array.isArray(data)) {
    throw new OrderError("Submit a JSON object.");
  }
  return data;
}

function createDinoServer({ dataDir = path.join(__dirname, "data") } = {}) {
  mkdirSync(dataDir, { recursive: true });
  const store = new Store(path.join(dataDir, "demo.sqlite3"));
  const sessions = new Map();
  const passphrase = createHash("sha256").update("dino-demo").digest();

  // Staff login puts a random token in a private browser cookie.
  function sessionToken(request) {
    const cookie = request.headers.cookie ?? "";
    return cookie.match(/(?:^|;\s*)dino_staff=([A-Za-z0-9_-]{43})(?:;|$)/)?.[1] ?? "";
  }

  function staffSignedIn(request) {
    const token = sessionToken(request);
    return token && sessions.get(token) > Date.now();
  }

  async function handle(request, response) {
    const url = new URL(request.url, "http://localhost");
    const route = `${request.method} ${url.pathname}`;
    const asset = pages.get(url.pathname);
    if (asset && (request.method === "GET" || request.method === "HEAD")) {
      const [filename, type] = asset;
      return send(request, response, 200, await readFile(path.join(__dirname, "public", filename)), type);
    }

    // Public menu and customer order routes do not need staff sign-in.
    if (route === "GET /api/menu") return json(request, response, 200, store.menu());
    if (route === "POST /api/staff/login") {
      const body = await readJson(request);
      const enteredPassphrase = typeof body.passphrase === "string" ? body.passphrase : "";
      const entered = createHash("sha256").update(enteredPassphrase).digest();
      if (!timingSafeEqual(entered, passphrase)) throw new OrderError("Staff passphrase is incorrect.", 401);
      const token = randomBytes(32).toString("base64url");
      const sessionDuration = 8 * 60 * 60 * 1000;
      sessions.set(token, Date.now() + sessionDuration);
      return json(request, response, 200, { signed_in: true }, {
        "Set-Cookie": `dino_staff=${token}; Path=/; HttpOnly; SameSite=Strict; Max-Age=${sessionDuration / 1000}`
      });
    }
    // Check staff access before opening staff-only data or making changes.
    if (route.startsWith("POST /api/staff/") && route !== "POST /api/staff/login") {
      const token = sessionToken(request);
      if (!staffSignedIn(request)) throw new OrderError("Sign in to open the staff dashboard.", 401);
      if (route === "POST /api/staff/logout") {
        sessions.delete(token);
        return json(request, response, 200, { signed_in: false }, {
          "Set-Cookie": "dino_staff=; Path=/; HttpOnly; SameSite=Strict; Max-Age=0"
        });
      }
    }
    if (route.startsWith("GET /api/staff/") && !staffSignedIn(request)) {
      throw new OrderError("Sign in to open the staff dashboard.", 401);
    }
    if (route === "GET /api/staff/orders") return json(request, response, 200, store.staffOrders());
    if (route === "GET /api/staff/report") {
      if (!staffSignedIn(request)) throw new OrderError("Sign in to open the staff dashboard.", 401);
      const report = store.report(url.searchParams);
      if (url.searchParams.get("format") === "csv") {
        return send(request, response, 200, exportCsv(report), "text/csv; charset=utf-8");
      }
      return json(request, response, 200, report);
    }
    if (request.method !== "POST") throw new OrderError("Page not found.", 404);
    const body = await readJson(request);

    switch (route) {
      case "POST /api/quote":
        return json(request, response, 200, store.quote(body));
      case "POST /api/orders":
        return json(request, response, 201, store.placeOrder(body));
      case "POST /api/order/track":
        return json(request, response, 200, store.customerOrder(body.request_key));
      case "POST /api/staff/status":
        return json(request, response, 200, store.staffAction(body));
      case "POST /api/staff/product":
        return json(request, response, 200, store.saveProduct(body));
      default:
        throw new OrderError("Page not found.", 404);
    }
  }

  const server = http.createServer(function (request, response) {
    handle(request, response).catch(function (error) {
      if (response.destroyed) return;
      if (error instanceof OrderError) return json(request, response, error.status, { error: error.message });
      console.error(error);
      json(request, response, 500, { error: "Something went wrong. Please try again." });
    });
  });
  server.on("close", function () {
    store.close();
  });
  return server;
}

if (require.main === module) {
  const port = 8000;
  const server = createDinoServer();
  server.listen(port, "127.0.0.1", function () {
    console.log(`DinoBoba Go is running at http://localhost:${server.address().port}`);
  });
}

module.exports = { createDinoServer };
