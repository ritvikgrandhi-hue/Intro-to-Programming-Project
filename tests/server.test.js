// Run real HTTP requests against a temporary server and SQLite database.
const assert = require("node:assert/strict");
const { randomBytes } = require("node:crypto");
const { once } = require("node:events");
const { mkdtempSync, rmSync } = require("node:fs");
const http = require("node:http");
const { tmpdir } = require("node:os");
const { join } = require("node:path");
const { DatabaseSync } = require("node:sqlite");
const { test } = require("node:test");
const { createDinoServer } = require("../server");

async function setup(t, options = {}, directory) {
  const dataDir = directory ?? mkdtempSync(join(tmpdir(), "dinoboba-js-"));
  const server = createDinoServer({ mode: "demo", origin: "", passphrase: "", dataDir, ...options });
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  t.after(async () => {
    await new Promise((resolve, reject) => server.close(error => error ? reject(error) : resolve()));
    if (!directory) {
      try {
        rmSync(dataDir, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
      } catch (error) {
        if (error.code !== "EPERM" && error.code !== "EBUSY") throw error;
      }
    }
  });

  async function request(path, body, headers = {}) {
    const options = { headers };
    if (body !== undefined) {
      options.method = "POST";
      options.body = JSON.stringify(body);
      options.headers = { "Content-Type": "application/json", ...headers };
    }
    const url = `http://127.0.0.1:${server.address().port}${path}`;
    // For a hosted request, send the original Host header just as a reverse proxy would.
    if (headers.Host) {
      return new Promise((resolve, reject) => {
        if (options.body) options.headers["Content-Length"] = Buffer.byteLength(options.body);
        const outgoing = http.request(url, options, response => {
          const chunks = [];
          response.on("data", chunk => chunks.push(chunk));
          response.on("error", reject);
          response.on("end", () => resolve({
            status: response.statusCode,
            headers: new Headers(response.headers),
            data: JSON.parse(Buffer.concat(chunks).toString())
          }));
        });
        outgoing.on("error", reject);
        outgoing.end(options.body);
      });
    }
    const response = await fetch(url, options);
    const type = response.headers.get("content-type");
    const data = type?.startsWith("application/json") ? await response.json() : await response.text();
    return { status: response.status, headers: response.headers, data };
  }

  async function signIn() {
    const result = await request("/api/staff/login", { passphrase: "dino-demo" });
    assert.equal(result.status, 200);
    return { Cookie: result.headers.get("set-cookie").split(";")[0] };
  }

  async function draft(item = 1, quantity = 1, budget = null, extras = {}) {
    const data = {
      request_key: randomBytes(16).toString("hex"),
      first_name: "Sample",
      pickup: "ASAP",
      budget,
      items: [{ id: item, quantity, ...extras }]
    };
    const quote = await request("/api/quote", data);
    assert.equal(quote.status, 200);
    return { ...data, expected_total: quote.data.total };
  }

  async function product(id) {
    return (await request("/api/menu")).data.products.find(item => item.id === id);
  }
  return { request, draft, signIn, product, dataDir };
}

test("introduction, menu and staff pages load", async t => {
  const { request } = await setup(t);

  // Check the introduction page.
  const home = await request("/");
  assert.equal(home.status, 200);
  assert.match(home.data, /Sip something/);
  assert.match(home.data, /href="\/menu"/);
  assert.doesNotMatch(home.data, /shop\.js/);

  // Check the customer menu.
  const menu = await request("/menu");
  assert.equal(menu.status, 200);
  assert.match(menu.data, /id="menu-grid"/);
  assert.match(menu.data, /id="open-cart"/);
  assert.match(menu.data, /shop\.js/);

  // Check the staff page and website files.
  for (const [path, type] of [
    ["/staff", "text/html"],
    ["/styles.css", "text/css"],
    ["/shop.js", "text/javascript"],
    ["/shared.js", "text/javascript"],
    ["/staff.js", "text/javascript"],
    ["/hero.webp", "image/webp"]
  ]) {
    const file = await request(path);
    assert.equal(file.status, 200);
    assert.ok(file.headers.get("content-type").startsWith(type));
  }

  // Make sure private server code cannot be accessed.
  assert.equal((await request("/server.js")).status, 404);
});

test("menu contains the verified 36 products, 25 orderable and six toppings", async t => {
  const { request, product } = await setup(t);
  const { data } = await request("/api/menu");
  assert.equal(data.products.length, 36);
  assert.equal(new Set(data.products.map(item => item.name)).size, 36);
  assert.equal(data.products.filter(item => item.available && item.stock > 0).length, 25);
  assert.equal(Object.keys(data.toppings).length, 6);
  assert.deepEqual(data.products.filter(item => !item.available).map(item => item.name).sort(), [
    "Mango Slush", "Mango Yakult", "Pumpkin Spice Black Milk Tea", "Pumpkin Spice Cream Croffle",
    "Pumpkin Spice Jasmine Milk Tea", "Pumpkin Spice Thai Milk Tea", "Strawberry Lemon Green Tea",
    "Strawberry Slush", "Strawberry Yakult", "Taro Milk Shake", "Watermelon Slush"
  ].sort());
  assert.deepEqual(Array.from([29, 31, 34, 35, 36, 38, 39], id => data.products.some(item => item.id === id)),
    Array(7).fill(false));
  assert.equal((await product(1)).price, 595);
  assert.equal((await product(37)).price, 499);
});

test("quote prices, toppings, tax and budget match checkout", async t => {
  const { request, draft, product } = await setup(t);
  const order = await draft(1, 2, 1500, { size: "Large", toppings: ["Brown sugar boba"], sugar: "Less", ice: "No ice" });
  const { data: quote } = await request("/api/quote", order);
  assert.deepEqual([quote.subtotal, quote.tax, quote.total, quote.over_budget], [1540, 102, 1642, 142]);
  assert.equal((await request("/api/orders", order)).status, 409);
  const confirmed = await request("/api/orders", { ...order, budget: 1700 });
  assert.equal(confirmed.status, 201);
  assert.equal(confirmed.data.total, 1642);
  assert.equal(confirmed.data.items[0].sugar, "Less");
  assert.equal(confirmed.data.first_name, undefined);
  assert.equal((await product(1)).stock, 14);
});

test("invalid input, changed prices and sold-out items are blocked", async t => {
  const { request, draft, product } = await setup(t);
  for (const [items, status] of [
    [[{ id: 1, quantity: true }], 400],
    [[{ id: 1, quantity: 1, ice: [] }], 400],
    [[{ id: 37, quantity: 1, toppings: ["Oreo"] }], 400],
    [[{ id: 24, quantity: 1 }], 409],
    [[{ id: 35, quantity: 1 }], 409],
    [[{ id: 4, quantity: 1 }, { id: 4, quantity: 2, toppings: ["Oreo"] }], 409]
  ]) assert.equal((await request("/api/quote", { items })).status, status);
  const order = await draft();
  assert.equal((await request("/api/orders", { ...order, expected_total: 1 })).status, 409);
  assert.equal((await request("/api/orders", { ...order, first_name: "1234" })).status, 400);
  assert.equal((await product(1)).stock, 16);
});

test("parallel checkouts cannot sell the last two taro teas twice", async t => {
  const { request, draft, product } = await setup(t);
  const one = await draft(4, 2);
  const two = await draft(4, 2);
  const responses = await Promise.all([request("/api/orders", one), request("/api/orders", two)]);
  assert.deepEqual(responses.map(response => response.status).sort(), [201, 409]);
  assert.equal((await product(4)).stock, 0);
});

test("checkout retries do not reserve stock twice", async t => {
  const { request, draft, product } = await setup(t);

  const order = await draft(4, 2);

  const first = await request("/api/orders", order);
  assert.equal(first.status, 201);

  const duplicate = await request("/api/orders", order);
  assert.equal(duplicate.status, 201);

  assert.equal(duplicate.data.id, first.data.id);
  assert.equal((await product(4)).stock, 0);
});

test("the staff queue, feedback and reports reflect the same paid order", async t => {
  const { request, draft, signIn } = await setup(t);
  assert.equal((await request("/api/staff/orders")).status, 401);
  const staff = await signIn();
  const order = await draft();
  const placed = (await request("/api/orders", order)).data;
  assert.equal((await request("/api/staff/orders", undefined, staff)).data.orders[0].first_name, "Sample");
  assert.equal((await request("/api/staff/status", { id: placed.id, status: "Completed" }, staff)).status, 409);
  for (const status of ["Preparing", "Ready", "Completed"]) {
    assert.equal((await request("/api/staff/status", { id: placed.id, status }, staff)).data.status, status);
  }
  assert.equal((await request("/api/feedback", { rating: 5, topic: "Menu", comment: "Easy to read" })).status, 201);
  const report = (await request("/api/staff/report?group=Category", undefined, staff)).data;
  assert.deepEqual(report.rows, [{ name: "Milk Tea", units: 1, sales: 595 }]);
  assert.deepEqual(report.ratings, { 5: 1 });
  const csv = await request("/api/staff/report?group=Category&format=csv", undefined, staff);
  assert.match(csv.data, /,Milk Tea,1,5\.95/);
  await request("/api/staff/logout", {}, staff);
  assert.equal((await request("/api/staff/orders", undefined, staff)).status, 401);
});

test("staff can add menu products and cannot overwrite a stale stock count", async t => {
  const { request, product, signIn } = await setup(t);
  const staff = await signIn();
  const item = await product(4);
  const edited = { ...item, previous_stock: 2, stock: 6 };
  assert.equal((await request("/api/staff/product", edited, staff)).status, 200);
  assert.equal((await product(4)).stock, 6);
  assert.equal((await request("/api/staff/product", edited, staff)).status, 409);
  const created = await request("/api/staff/product", { ...edited, id: 0, name: "Charlie's latte", category: "Coffee" }, staff);
  assert.equal(created.status, 200);
  assert.equal((await product(created.data.id)).name, "Charlie's latte");
});

test("opening an existing database preserves orders and hides legacy products", async t => {
  const { request, draft, dataDir } = await setup(t);

  const order = await draft();
  const placed = await request("/api/orders", order);

  assert.equal(placed.status, 201);

  const db = new DatabaseSync(join(dataDir, "demo.sqlite3"));

  db.prepare("INSERT INTO products (id, data, stock, available) VALUES (?, ?, ?, ?)")
    .run(29, JSON.stringify({ source: "Chowbus", name: "Piña Colada" }), 16, 1);

  db.close();

  const reopened = await setup(t, {}, dataDir);

  assert.equal((await reopened.request("/api/menu")).data.products.length, 36);

  const staff = await reopened.signIn();
  const orders = (await reopened.request("/api/staff/orders", undefined, staff)).data.orders;

  assert.equal(orders.length, 1);
  assert.equal(orders[0].id, placed.data.id);
  assert.equal(orders[0].status, "Received");

  assert.equal((await reopened.product(1)).stock, 15);
});

test("hosted mode checks the public host and origin, and local sign-in is rate limited", async t => {
  const origin = "https://orders.example.test";
  const passphrase = "hosting-test-passphrase";
  assert.throws(() => createDinoServer({ origin, passphrase: "dino-demo" }), /16 characters/);
  assert.throws(() => createDinoServer({ origin, passphrase, mode: "live", storeApproved: false }), /approval/);
  const hosted = await setup(t, { origin, passphrase });
  const correct = await hosted.request("/api/staff/login", { passphrase }, { Host: "orders.example.test", Origin: origin });
  assert.equal(correct.status, 200);
  assert.match(correct.headers.get("set-cookie"), /HttpOnly.*Secure/);
  assert.equal((await hosted.request("/api/staff/login", { passphrase }, { Host: "orders.example.test" })).status, 403);

  const { request } = await setup(t);
  for (let i = 0; i < 8; i += 1) {
    assert.equal((await request("/api/staff/login", { passphrase: "incorrect" })).status, 401);
  }
  assert.equal((await request("/api/staff/login", { passphrase: "incorrect" })).status, 429);
});
