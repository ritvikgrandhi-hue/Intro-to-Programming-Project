// Run real HTTP requests against a temporary server and SQLite database.
const assert = require("node:assert/strict");
const { randomBytes } = require("node:crypto");
const { once } = require("node:events");
const { mkdtempSync, rmSync } = require("node:fs");
const { tmpdir } = require("node:os");
const { join } = require("node:path");
const { DatabaseSync } = require("node:sqlite");
const { test } = require("node:test");
const { createDinoServer } = require("../server");

// Start a fresh local server for a test and clean it up when that test ends.
async function setup(t, options = {}, directory) {
  const dataDir = directory ?? mkdtempSync(join(tmpdir(), "dinoboba-js-"));
  const server = createDinoServer({ dataDir, ...options });
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  t.after(async function () {
    await new Promise(function (resolve, reject) {
      server.close(function (error) { return error ? reject(error) : resolve(); });
    });

    if (!directory) {
      try {
        rmSync(dataDir, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
      } catch (error) {
        if (error.code !== "EPERM" && error.code !== "EBUSY") throw error;
      }
    }
  });

  async function request(path, body, headers = {}) {
    const requestOptions = { headers };
    if (body !== undefined) {
      requestOptions.method = "POST";
      requestOptions.body = JSON.stringify(body);
      requestOptions.headers = { "Content-Type": "application/json", ...headers };
    }

    const url = `http://127.0.0.1:${server.address().port}${path}`;
    const response = await fetch(url, requestOptions);
    const contentType = response.headers.get("content-type");
    const data = contentType?.startsWith("application/json")
      ? await response.json()
      : await response.text();
    return { status: response.status, headers: response.headers, data };
  }

  // Build an order using a total calculated by the real quote endpoint.
  async function draft(productId = 1, quantity = 1, budget = null, selections = {}) {
    const orderDraft = {
      request_key: randomBytes(16).toString("hex"),
      first_name: "Sample",
      pickup: "ASAP",
      budget,
      items: [{ id: productId, quantity, ...selections }]
    };
    const quote = await request("/api/quote", orderDraft);
    assert.equal(quote.status, 200);
    return { ...orderDraft, expected_total: quote.data.total };
  }

  async function product(productId) {
    const menu = await request("/api/menu");
    return menu.data.products.find(function (menuItem) { return menuItem.id === productId; });
  }
  async function signIn() {
    const result = await request("/api/staff/login", { passphrase: "dino-demo" });
    assert.equal(result.status, 200);
    return { Cookie: result.headers.get("set-cookie").split(";")[0] };
  }
  return {
    request,
    draft,
    product,
    signIn,
    dataDir
  };
}

// Check the public pages first, then menu rules, checkout, and staff tools.
test("home, menu, contact and staff pages load", async function (t) {
  const { request } = await setup(t);
  const home = await request("/");
  assert.equal(home.status, 200);
  assert.match(home.data, /Sip something/);
  assert.match(home.data, /href="\/menu"/);
  assert.doesNotMatch(home.data, /shop\.js/);

  const menu = await request("/menu");
  assert.equal(menu.status, 200);
  assert.match(menu.data, /id="menu-grid"/);
  assert.match(menu.data, /id="open-cart"/);
  assert.match(menu.data, /shop\.js/);

  // Check the staff page and website files.
  for (const [path, type] of [
    ["/contact", "text/html"],
    ["/staff", "text/html"],
    ["/styles.css", "text/css"],
    ["/shop.js", "text/javascript"],
    ["/shared.js", "text/javascript"],
    ["/contact.js", "text/javascript"],
    ["/nav.js", "text/javascript"],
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

test("menu contains the verified 36 products, 25 orderable and six toppings", async function (t) {
  const { request, product } = await setup(t);
  const { data } = await request("/api/menu");
  assert.equal(data.products.length, 36);
  const productNames = data.products.map(function (product) { return product.name; });
  const orderableProducts = data.products.filter(function (product) { return product.available && product.stock > 0; });
  assert.equal(new Set(productNames).size, 36);
  assert.equal(orderableProducts.length, 25);
  assert.equal(Object.keys(data.toppings).length, 6);
  const unavailableNames = data.products
    .filter(function (product) { return !product.available; })
    .map(function (product) { return product.name; })
    .sort();
  const expectedUnavailableNames = [
    "Mango Slush", "Mango Yakult", "Pumpkin Spice Black Milk Tea", "Pumpkin Spice Cream Croffle",
    "Pumpkin Spice Jasmine Milk Tea", "Pumpkin Spice Thai Milk Tea", "Strawberry Lemon Green Tea",
    "Strawberry Slush", "Strawberry Yakult", "Taro Milk Shake", "Watermelon Slush"
  ].sort();
  assert.deepEqual(unavailableNames, expectedUnavailableNames);

  const retiredProducts = [29, 31, 34, 35, 36, 38, 39];
  const retiredProductIsVisible = retiredProducts.map(function (id) {
    return data.products.some(function (product) { return product.id === id; });
  });
  assert.deepEqual(retiredProductIsVisible, Array(7).fill(false));
  assert.equal((await product(1)).price, 595);
  assert.equal((await product(37)).price, 499);
});

test("quote prices, toppings, tax and budget match checkout", async function (t) {
  const { request, draft, product } = await setup(t);
  const selections = {
    size: "Large",
    toppings: ["Brown sugar boba"],
    sugar: "Less",
    ice: "No ice"
  };
  const order = await draft(1, 2, 1500, selections);
  const { data: quote } = await request("/api/quote", order);
  const totals = [quote.subtotal, quote.tax, quote.total, quote.over_budget];
  assert.deepEqual(totals, [1540, 102, 1642, 142]);
  assert.equal((await request("/api/orders", order)).status, 409);
  const confirmed = await request("/api/orders", { ...order, budget: 1700 });
  assert.equal(confirmed.status, 201);
  assert.equal(confirmed.data.total, 1642);
  assert.equal(confirmed.data.items[0].sugar, "Less");
  assert.equal(confirmed.data.first_name, undefined);
  assert.equal((await product(1)).stock, 14);
});

test("invalid input, changed prices and sold-out items are blocked", async function (t) {
  const { request, draft, product } = await setup(t);
  const invalidBags = [
    { items: [{ id: 1, quantity: true }], expectedStatus: 400 },
    { items: [{ id: 1, quantity: 1, ice: [] }], expectedStatus: 400 },
    { items: [{ id: 37, quantity: 1, toppings: ["Oreo"] }], expectedStatus: 400 },
    { items: [{ id: 24, quantity: 1 }], expectedStatus: 409 },
    { items: [{ id: 35, quantity: 1 }], expectedStatus: 409 },
    {
      items: [
        { id: 4, quantity: 1 },
        { id: 4, quantity: 2, toppings: ["Oreo"] }
      ],
      expectedStatus: 409
    }
  ];
  for (const invalidBag of invalidBags) {
    const response = await request("/api/quote", { items: invalidBag.items });
    assert.equal(response.status, invalidBag.expectedStatus);
  }

  const order = await draft();
  assert.equal((await request("/api/orders", { ...order, expected_total: 1 })).status, 409);
  assert.equal((await request("/api/orders", { ...order, first_name: "1234" })).status, 400);
  assert.equal((await product(1)).stock, 16);
});

test("parallel checkouts cannot sell the last two taro teas twice", async function (t) {
  const { request, draft, product } = await setup(t);
  const firstOrder = await draft(4, 2);
  const secondOrder = await draft(4, 2);
  const responses = await Promise.all([
    request("/api/orders", firstOrder),
    request("/api/orders", secondOrder)
  ]);
  const statuses = responses.map(function (response) { return response.status; }).sort();
  assert.deepEqual(statuses, [201, 409]);
  assert.equal((await product(4)).stock, 0);
});

test("checkout retries do not reserve stock twice", async function (t) {
  const { request, draft, product } = await setup(t);

  const order = await draft(4, 2);

  const first = await request("/api/orders", order);
  assert.equal(first.status, 201);

  const duplicate = await request("/api/orders", order);
  assert.equal(duplicate.status, 201);

  assert.equal(duplicate.data.id, first.data.id);
  assert.equal((await product(4)).stock, 0);
});

test("the staff queue and report reflect the same paid order", async function (t) {
  const { request, draft, signIn } = await setup(t);
  assert.equal((await request("/api/staff/orders")).status, 401);

  const staff = await signIn();
  const order = await draft();
  const placed = (await request("/api/orders", order)).data;
  const staffOrders = await request("/api/staff/orders", undefined, staff);
  assert.equal(staffOrders.data.orders[0].first_name, "Sample");

  const skippedStatus = await request(
    "/api/staff/status",
    { id: placed.id, status: "Completed" },
    staff
  );
  assert.equal(skippedStatus.status, 409);

  for (const status of ["Preparing", "Ready", "Completed"]) {
    const result = await request("/api/staff/status", { id: placed.id, status }, staff);
    assert.equal(result.data.status, status);
  }

  const report = (await request("/api/staff/report?group=Category", undefined, staff)).data;
  assert.deepEqual(report.rows, [{ name: "Milk Tea", units: 1, sales: 595 }]);
  const csv = await request("/api/staff/report?group=Category&format=csv", undefined, staff);
  assert.match(csv.data, /,Milk Tea,1,5\.95/);
  await request("/api/staff/logout", {}, staff);
  assert.equal((await request("/api/staff/orders", undefined, staff)).status, 401);
});

test("staff can update menu stock and cannot overwrite a stale stock count", async function (t) {
  const { request, product, signIn } = await setup(t);
  const staff = await signIn();
  const menuItem = await product(4);
  const edited = { ...menuItem, previous_stock: 2, stock: 6 };
  assert.equal((await request("/api/staff/product", edited, staff)).status, 200);
  assert.equal((await product(4)).stock, 6);
  assert.equal((await request("/api/staff/product", edited, staff)).status, 409);
});

test("opening an existing database preserves orders and hides legacy products", async function (t) {
  const { request, draft, signIn, dataDir } = await setup(t);

  const order = await draft();
  const placed = await request("/api/orders", order);

  assert.equal(placed.status, 201);

  const db = new DatabaseSync(join(dataDir, "demo.sqlite3"));

  const insertLegacyProduct = db.prepare(
    "INSERT INTO products (id, data, stock, available) VALUES (?, ?, ?, ?)"
  );
  insertLegacyProduct.run(29, JSON.stringify({ source: "Chowbus", name: "Piña Colada" }), 16, 1);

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

