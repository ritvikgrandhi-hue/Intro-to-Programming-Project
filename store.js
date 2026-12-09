// Apply ordering rules on the server, where stock and prices are saved.
const { createHash, randomBytes } = require("node:crypto");
const { openDatabase } = require("./database");
const { categories, toppings, sugar, ice, retired } = require("./menu");

const statuses = ["Received", "Preparing", "Ready", "Completed", "Cancelled"];
const nextStatus = new Map([
  ["Received", "Preparing"], ["Preparing", "Ready"], ["Ready", "Completed"]
]);
const pickupMinutes = { ASAP: 20, "In 30 minutes": 30, "In 45 minutes": 45 };
const feedbackTopics = ["Menu", "Customization", "Checkout", "Tracking", "Other"];
const sessionSeconds = 8 * 3600;
// Prices use whole cents. The tax rate is 6,625 parts per 100,000.
const salesTax = 6625;
const largePrice = 100;
const easternDate = new Intl.DateTimeFormat("en-CA", {
  timeZone: "America/New_York", year: "numeric", month: "2-digit", day: "2-digit"
});
const easternClock = new Intl.DateTimeFormat("en-GB", {
  timeZone: "America/New_York", hour: "2-digit", minute: "2-digit", hourCycle: "h23"
});

class OrderError extends Error {
  constructor(message, status = 400) {
    super(message);
    this.status = status;
  }
}

const now = () => Math.floor(Date.now() / 1000);
const hash = token => createHash("sha256").update(token).digest("hex");

// Format an Eastern calendar date as YYYY-MM-DD for report comparisons.
function dayAt(timestamp) {
  const parts = Object.fromEntries(
    easternDate.formatToParts(timestamp * 1000).map(part => [part.type, part.value])
  );
  return `${parts.year}-${parts.month}-${parts.day}`;
}

function amount(value, field, minimum, maximum) {
  if (!Number.isInteger(value) || value < minimum || value > maximum) {
    throw new OrderError(`${field} must be a whole number between ${minimum} and ${maximum}.`);
  }
  return value;
}

function label(value, field, minimum, maximum) {
  if (typeof value !== "string") throw new OrderError(`Enter ${field.toLowerCase()}.`);
  const text = value.trim();
  const length = Array.from(text).length;
  if (length < minimum || length > maximum || /[\p{C}\p{Z}]/u.test(text.replace(/[ \n]/g, ""))) {
    throw new OrderError(`${field} must be between ${minimum} and ${maximum} characters.`);
  }
  return text;
}

function choice(value, choices, field) {
  if (!choices.includes(value)) throw new OrderError(`Choose a valid ${field}.`);
  return value;
}

// Store a hash of the access code. Customers keep the original code on their receipt.
function ticketFor(code) {
  const normalized = typeof code === "string" ? code.trim().toLowerCase() : "";
  if (!/^[0-9a-f]{32}$/.test(normalized)) {
    throw new OrderError("Enter your full 32-character order access code.");
  }
  return hash(normalized);
}

function productFromRow(row) {
  return { ...JSON.parse(row.data), id: row.id, stock: row.stock, available: Boolean(row.available) };
}

// Keep legacy product records available to old receipts while hiding them from the current catalog.
function isCurrentProduct(item) {
  const legacyName = retired[item.id];
  const fromOldCatalog = item.source === "Chowbus" || item.source === "Delivery menu";
  return !fromOldCatalog || item.name !== legacyName;
}

function orderSummary(row, staff = false) {
  const { items, subtotal, tax, total } = JSON.parse(row.receipt);
  const order = { id: row.id, status: row.status, pickup: row.pickup, placed_at: row.placed_at,
    paid: row.paid_at !== null, items, subtotal, tax, total };
  if (staff) {
    order.first_name = row.first_name;
    order.phone = row.phone;
  }
  return order;
}

// Validate choices for one bag line, then price its size and toppings per unit.
function priceItem(item, options, quantity) {
  const size = choice(Object.hasOwn(options, "size") ? options.size : "Regular",
    item.large ? ["Regular", "Large"] : ["Regular"], "size");
  const extras = Object.hasOwn(options, "toppings") ? options.toppings : [];
  if (!Array.isArray(extras) || extras.length > 3) {
    throw new OrderError("Choose up to three toppings per drink.");
  }

  let unit = item.price;
  if (size === "Large") unit += largePrice;
  for (const topping of extras) {
    if (typeof topping !== "string" || !Object.hasOwn(toppings, topping)) {
      throw new OrderError("Choose a valid topping.");
    }
    unit += toppings[topping];
  }
  if (new Set(extras).size !== extras.length || (item.modifiers === "food" && extras.length)) {
    throw new OrderError("The selected toppings are unavailable for this item.");
  }

  let sweetness = "";
  let iceLevel = "";
  if (item.modifiers === "drink") {
    sweetness = choice(Object.hasOwn(options, "sugar") ? options.sugar : "Regular", sugar, "sweetness");
    iceLevel = choice(Object.hasOwn(options, "ice") ? options.ice : "Regular", ice, "ice level");
  }

  return { id: item.id, name: item.name, category: item.category, quantity, size,
    sugar: sweetness, ice: iceLevel, toppings: extras, unit, line_total: unit * quantity };
}

class Store {
  constructor(filename, demo) {
    this.demo = demo;
    const database = openDatabase(filename, demo);
    this.sql = database.sql;
    this.transaction = database.transaction;
    this.close = database.close;
  }

  getCatalog() {
    return this.sql("SELECT * FROM products ORDER BY id").all().map(productFromRow).filter(isCurrentProduct);
  }

  menu() {
    return { products: this.getCatalog(), categories, toppings, sugar, ice, large_price: largePrice,
      tax: salesTax, pickup: Object.keys(pickupMinutes), demo: this.demo, feedback_topics: feedbackTopics };
  }

  // Calculate a preview without reserving inventory or creating an order.
  quote(draft) {
    const { items, budget = null } = draft;
    if (!Array.isArray(items) || items.length < 1 || items.length > 20) {
      throw new OrderError("Add between 1 and 20 lines to your bag.");
    }
    if (budget !== null) amount(budget, "Budget in cents", 1, 100000);

    const catalog = new Map(this.getCatalog().map(item => [item.id, item]));
    const requested = new Map();
    const lines = [];
    let subtotal = 0;
    let itemCount = 0;
    for (const options of items) {
      if (!options || typeof options !== "object" || Array.isArray(options)) {
        throw new OrderError("One of the bag items is invalid.");
      }
      const id = amount(options.id, "Item number", 1, 1000000);
      const item = catalog.get(id);
      if (!item || !item.available || item.stock === 0) {
        throw new OrderError(`${item?.name ?? "An item"} is unavailable. Update your bag.`, 409);
      }
      const quantity = amount(options.quantity, "Quantity", 1, 20);
      // A drink reserves the same stock even if another bag line has different toppings.
      const totalRequested = (requested.get(id) ?? 0) + quantity;
      if (totalRequested > item.stock) {
        throw new OrderError(`Only ${item.stock} left of ${item.name}. Update your bag.`, 409);
      }
      requested.set(id, totalRequested);
      const line = priceItem(item, options, quantity);
      subtotal += line.line_total;
      itemCount += quantity;
      lines.push(line);
    }
    if (itemCount > 30) throw new OrderError("Orders can include up to 30 items.");

    // Round tax to the nearest cent once, after adding every bag line.
    const tax = Math.floor((subtotal * salesTax + 50000) / 100000);
    const total = subtotal + tax;
    return { items: lines, subtotal, tax, total, budget,
      over_budget: budget === null ? 0 : Math.max(0, total - budget) };
  }

  // Live orders check a contact number and leave enough time before closing.
  pickupDetails(draft) {
    const firstName = label(draft.first_name, "First name", 1, 40);
    if (!/\p{L}/u.test(firstName) || !/^[\p{L} '’\-]+$/u.test(firstName)) {
      throw new OrderError("Use letters, spaces, apostrophes or hyphens in the pickup name.");
    }
    const pickup = choice(draft.pickup, Object.keys(pickupMinutes), "pickup time");
    if (this.demo) return { firstName, pickup, phone: "" };

    const input = label(draft.phone, "Phone number", 10, 20);
    if (!/^[0-9()+. -]+$/.test(input)) throw new OrderError("Enter a valid US phone number.");
    let phone = input.replace(/\D/g, "");
    if (phone.length === 11 && phone.startsWith("1")) phone = phone.slice(1);
    if (!/^[2-9][0-9]{2}[2-9][0-9]{6}$/.test(phone)) {
      throw new OrderError("Enter a valid 10-digit US phone number.");
    }
    const [hour, minute] = easternClock.format(Date.now()).split(":").map(Number);
    const minutes = hour * 60 + minute;
    if (minutes < 660 || minutes + pickupMinutes[pickup] >= 1260) {
      throw new OrderError("Choose a pickup time during ordering hours, 11 AM–9 PM Eastern.", 409);
    }
    return { firstName, pickup, phone };
  }

  // Recheck the quote inside the same transaction that reserves stock and saves the receipt.
  placeOrder(draft) {
    const ticket = ticketFor(draft.code);
    return this.transaction(() => {
      const orderByTicket = this.sql("SELECT * FROM orders WHERE ticket = ?");
      const previous = orderByTicket.get(ticket);
      // A retry using the same access code returns the existing receipt.
      if (previous) return orderSummary(previous);

      const { firstName, phone, pickup } = this.pickupDetails(draft);
      const receipt = this.quote(draft);
      if (receipt.over_budget) {
        throw new OrderError(`This bag exceeds your budget by $${(receipt.over_budget / 100).toFixed(2)}.`, 409);
      }
      if (draft.expected_total !== receipt.total) {
        throw new OrderError("Your total changed. Review the updated price and try again.", 409);
      }

      const reserve = this.sql("UPDATE products SET stock = stock - ? WHERE id = ?");
      for (const line of receipt.items) reserve.run(line.quantity, line.id);
      this.sql(`INSERT INTO orders (ticket, first_name, phone, pickup, status, placed_at, receipt)
        VALUES (?, ?, ?, ?, 'Received', ?, ?)`).run(ticket, firstName, phone, pickup, now(), JSON.stringify(receipt));
      return orderSummary(orderByTicket.get(ticket));
    });
  }

  // Customers track by access code and can cancel while the order is still Received.
  lookup(code, cancel) {
    const ticket = ticketFor(code);
    const findOrder = () => {
      const order = this.sql("SELECT * FROM orders WHERE ticket = ?").get(ticket);
      if (!order) throw new OrderError("Order not found. Double-check the access code.", 404);
      return order;
    };
    if (!cancel) return orderSummary(findOrder());

    return this.transaction(() => {
      const order = findOrder();
      if (order.status === "Cancelled") return orderSummary(order);
      if (order.status !== "Received") {
        throw new OrderError("This order has already started. Please contact the shop.", 409);
      }
      return orderSummary(this.changeStatus(order, "Cancelled"));
    });
  }

  // Return reserved stock on cancellation or record payment when staff complete an order.
  changeStatus(order, status) {
    if (status === "Cancelled" && nextStatus.has(order.status)) {
      const restock = this.sql("UPDATE products SET stock = stock + ? WHERE id = ?");
      for (const line of JSON.parse(order.receipt).items) restock.run(line.quantity, line.id);
    } else if (nextStatus.get(order.status) !== status) {
      throw new OrderError("This order changed. Refresh the queue before continuing.", 409);
    }
    const paidAt = status === "Completed" ? now() : null;
    this.sql("UPDATE orders SET status = ?, paid_at = ? WHERE id = ?").run(status, paidAt, order.id);
    return { ...order, status, paid_at: paidAt };
  }

  staffOrders() {
    const orders = this.sql(`SELECT * FROM orders ORDER BY
      CASE WHEN status IN ('Received','Preparing','Ready') THEN 0 ELSE 1 END,
      CASE WHEN status IN ('Received','Preparing','Ready') THEN id END ASC, id DESC LIMIT 150`).all();
    return { orders: orders.map(row => orderSummary(row, true)), statuses };
  }

  staffAction(payload) {
    const id = amount(payload.id, "Order number", 1, 1000000000);
    const status = choice(payload.status, statuses.slice(1), "status");
    return this.transaction(() => {
      const order = this.sql("SELECT * FROM orders WHERE id = ?").get(id);
      if (!order) throw new OrderError("Order not found.", 404);
      return orderSummary(order.status === status ? order : this.changeStatus(order, status), true);
    });
  }

  saveProduct(payload) {
    const id = amount(payload.id, "Item number", 0, 1000000);
    const name = label(payload.name, "Item name", 1, 80);
    const category = choice(payload.category, categories, "category");
    const description = label(payload.description === undefined ? "" : payload.description, "Description", 0, 160);
    const price = amount(payload.price, "Price in cents", 1, 99999);
    const stock = amount(payload.stock, "Stock", 0, 10000);
    if (typeof payload.available !== "boolean") throw new OrderError("Specify whether the item can be ordered.");
    const pastry = category === "Croffles" || name.toLowerCase().includes("croffle");
    let modifiers = "drink";
    if (pastry) modifiers = "food";
    else if (category === "Slushes") modifiers = "frozen";
    const large = !pastry && ["Milk Tea", "Brown Sugar & Milk"].includes(category);

    return this.transaction(() => {
      const row = this.sql("SELECT * FROM products WHERE id = ?").get(id);
      if (id && (!row || !isCurrentProduct(productFromRow(row)))) throw new OrderError("Menu item not found.", 404);
      // Detect a sale or another stock edit made after staff opened the item.
      if (row && payload.previous_stock !== row.stock) {
        throw new OrderError("Stock changed while you were editing. Refresh inventory and try again.", 409);
      }
      const previous = row ? JSON.parse(row.data) : { source: "Store staff" };
      const data = JSON.stringify({ ...previous, name, category, description, price, modifiers, large });
      if (row) {
        this.sql("UPDATE products SET data = ?, stock = ?, available = ? WHERE id = ?")
          .run(data, stock, Number(payload.available), id);
        return { id };
      }
      const result = this.sql("INSERT INTO products (data, stock, available) VALUES (?, ?, ?)")
        .run(data, stock, Number(payload.available));
      return { id: result.lastInsertRowid };
    });
  }

  addFeedback(payload) {
    const rating = amount(payload.rating, "Rating", 1, 5);
    const topic = choice(payload.topic, feedbackTopics, "feedback topic");
    const comment = label(payload.comment === undefined ? "" : payload.comment, "Feedback", 0, 350);
    this.sql("INSERT INTO feedback (rating, topic, comment, created_at) VALUES (?, ?, ?, ?)")
      .run(rating, topic, comment, now());
    return { saved: true };
  }

  newSession() {
    const token = randomBytes(32).toString("base64url");
    this.sql("INSERT INTO staff_sessions VALUES (?, ?)").run(hash(token), now() + sessionSeconds);
    return token;
  }

  sessionOk(token) {
    return Boolean(token && this.sql("SELECT 1 FROM staff_sessions WHERE token = ? AND expires_at > ?")
      .get(hash(token), now()));
  }

  removeSession(token) {
    this.sql("DELETE FROM staff_sessions WHERE token = ?").run(hash(token));
  }

  // Count repeated requests separately for each action, client and time window.
  rateLimit(scope, client, maximum, window) {
    const time = now();
    const period = Math.floor(time / window);
    const key = hash(`${scope}|${client}|${period}`);
    const row = this.sql(`INSERT INTO rate_limits VALUES (?, ?, 1)
      ON CONFLICT (bucket) DO UPDATE SET requests = requests + 1 RETURNING requests`)
      .get(key, (period + 1) * window);
    if (row.requests > maximum) throw new OrderError("Too many attempts. Wait a moment and try again.", 429);
  }

  cleanup() {
    const time = now();
    this.transaction(() => {
      this.sql(`UPDATE orders SET first_name = '', phone = ''
        WHERE placed_at < ? AND (first_name != '' OR phone != '')`).run(time - 30 * 86400);
      this.sql("DELETE FROM feedback WHERE created_at < ?").run(time - 90 * 86400);
      this.sql("DELETE FROM staff_sessions WHERE expires_at < ?").run(time);
      this.sql("DELETE FROM rate_limits WHERE expires_at <= ?").run(time);
    });
  }

  // Group receipt line totals by the selected field. Sales use completed orders and exclude tax.
  report(filters) {
    const today = dayAt(now());
    const start = validDate(filters.get("start") || today.slice(0, 8) + "01");
    const end = validDate(filters.get("end") || today);
    if (start > end) throw new OrderError("The start date must be on or before the end date.");
    const category = choice(filters.get("category") || "All", ["All", ...categories], "report category");
    const group = choice(filters.get("group") || "Product", ["Day", "Category", "Product"], "report grouping");
    const grouped = new Map();
    const ratings = {};
    const feedback = [];
    let orders = 0;
    let sales = 0;
    let items = 0;
    let feedbackCount = 0;

    // Process receipts one at a time so reports don't have to load every order into memory.
    for (const row of this.sql("SELECT paid_at, receipt FROM orders WHERE status = 'Completed'").iterate()) {
      const day = dayAt(row.paid_at);
      if (day < start || day > end) continue;
      let matches = false;
      for (const line of JSON.parse(row.receipt).items) {
        if (category !== "All" && category !== line.category) continue;
        matches = true;
        const name = group === "Day" ? day : group === "Category" ? line.category : line.name;
        if (!grouped.has(name)) grouped.set(name, { name, units: 0, sales: 0 });
        const entry = grouped.get(name);
        entry.units += line.quantity;
        entry.sales += line.line_total;
        items += line.quantity;
        sales += line.line_total;
      }
      if (matches) orders += 1;
    }
    // Feedback follows the same date range and is independent of the sales category filter.
    for (const row of this.sql("SELECT rating, topic, comment, created_at FROM feedback ORDER BY id DESC").iterate()) {
      const day = dayAt(row.created_at);
      if (day < start || day > end) continue;
      feedbackCount += 1;
      ratings[row.rating] = (ratings[row.rating] ?? 0) + 1;
      if (feedback.length < 100) feedback.push({ date: day, rating: row.rating, topic: row.topic, comment: row.comment });
    }
    const rows = Array.from(grouped.values()).sort((a, b) =>
      (group === "Day" ? 0 : b.sales - a.sales) || (a.name > b.name ? 1 : a.name < b.name ? -1 : 0));
    return { start, end, category, group, orders, items, sales, rows, feedback_count: feedbackCount, feedback, ratings };
  }
}

function validDate(value) {
  const iso = value.replace(/^(\d{4})(\d{2})(\d{2})$/, "$1-$2-$3");
  const date = new Date(`${iso}T00:00:00Z`);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(iso) || iso.startsWith("0000")
      || Number.isNaN(date.valueOf()) || date.toISOString().slice(0, 10) !== iso) {
    throw new OrderError("Enter a valid start and end date.");
  }
  return iso;
}

function csvLine(fields) {
  return fields.map(value => {
    const text = String(value);
    return /[",\r\n]/.test(text) ? `"${text.replaceAll('"', '""')}"` : text;
  }).join(",");
}

function exportCsv(report) {
  const lines = [csvLine(["Start (Eastern)", "End (Eastern)", "Category filter",
    report.group, "Units", "Sales before tax"])];
  for (const row of report.rows) {
    // Spreadsheet programs should display formula-like menu names as plain text.
    const name = /^[=+\-@]/.test(row.name) ? "'" + row.name : row.name;
    lines.push(csvLine([report.start, report.end, report.category, name, row.units, (row.sales / 100).toFixed(2)]));
  }
  return "\uFEFF" + lines.join("\r\n") + "\r\n";
}

module.exports = { Store, OrderError, exportCsv, sessionSeconds };
