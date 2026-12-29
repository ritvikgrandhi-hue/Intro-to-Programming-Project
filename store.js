// Apply ordering rules on the server, where stock and prices are saved.
const { createHash } = require("node:crypto");
const { openDatabase } = require("./database");
const {
  categories,
  toppings,
  sugar,
  ice,
  retired
} = require("./menu");

const statuses = ["Received", "Preparing", "Ready", "Completed", "Cancelled"];
const nextStatus = new Map([
  ["Received", "Preparing"],
  ["Preparing", "Ready"],
  ["Ready", "Completed"]
]);
const pickupMinutes = { ASAP: 20, "In 30 minutes": 30, "In 45 minutes": 45 };
// Prices use whole cents. The tax rate is 6,625 parts per 100,000.
const salesTax = 6625;
const largePrice = 100;
const easternDate = new Intl.DateTimeFormat("en-CA", {
  timeZone: "America/New_York",
  year: "numeric",
  month: "2-digit",
  day: "2-digit"
});

// OrderError carries an HTTP status so the server can show a useful message.
class OrderError extends Error {
  constructor(message, status = 400) {
    super(message);
    this.status = status;
  }
}

const now = function () { return Math.floor(Date.now() / 1000); };
const hash = function (token) { return createHash("sha256").update(token).digest("hex"); };

// VALIDATION AND ORDER DISPLAY

// Format an Eastern calendar date as YYYY-MM-DD for report comparisons.
function dayAt(timestamp) {
  const parts = Object.fromEntries(
    easternDate.formatToParts(timestamp * 1000).map(function (part) { return [part.type, part.value]; })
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
function ticketFor(requestKey) {
  const normalized = typeof requestKey === "string"
    ? requestKey.trim().toLowerCase()
    : "";

  if (!/^[0-9a-f]{32}$/.test(normalized)) {
    throw new OrderError("Invalid checkout request. Please try again.");
  }

  return hash(normalized);
}

function productFromRow(row) {
  return {
    ...JSON.parse(row.data),
    id: row.id,
    stock: row.stock,
    available: Boolean(row.available)
  };
}

// Keep legacy product records available to old receipts while hiding them from the current catalog.
function isCurrentProduct(item) {
  const legacyName = retired[item.id];
  const fromOldCatalog = item.source === "Chowbus" || item.source === "Delivery menu";
  return !fromOldCatalog || item.name !== legacyName;
}

function orderSummary(row, staff = false) {
  const { items, subtotal, tax, total } = JSON.parse(row.receipt);
  const order = {
    id: row.id,
    status: row.status,
    pickup: row.pickup,
    placed_at: row.placed_at,
    paid: row.paid_at !== null,
    items,
    subtotal,
    tax,
    total
  };
  if (staff) {
    order.first_name = row.first_name;
  }
  return order;
}

// Check one bag line's choices and calculate its price.
function priceItem(item, selections, quantity) {
  const requestedSize = Object.hasOwn(selections, "size") ? selections.size : "Regular";
  const allowedSizes = item.large ? ["Regular", "Large"] : ["Regular"];
  const size = choice(requestedSize, allowedSizes, "size");
  const extras = Object.hasOwn(selections, "toppings") ? selections.toppings : [];
  if (!Array.isArray(extras) || extras.length > 3) {
    throw new OrderError("Choose up to three toppings per drink.");
  }

  let unitPrice = item.price;
  if (size === "Large") unitPrice += largePrice;
  for (const topping of extras) {
    if (typeof topping !== "string" || !Object.hasOwn(toppings, topping)) {
      throw new OrderError("Choose a valid topping.");
    }
    unitPrice += toppings[topping];
  }
  if (new Set(extras).size !== extras.length || (item.modifiers === "food" && extras.length)) {
    throw new OrderError("The selected toppings are unavailable for this item.");
  }

  let sweetness = "";
  let iceLevel = "";
  if (item.modifiers === "drink") {
    const requestedSweetness = Object.hasOwn(selections, "sugar") ? selections.sugar : "Regular";
    const requestedIce = Object.hasOwn(selections, "ice") ? selections.ice : "Regular";
    sweetness = choice(requestedSweetness, sugar, "sweetness");
    iceLevel = choice(requestedIce, ice, "ice level");
  }

  return {
    id: item.id,
    name: item.name,
    category: item.category,
    quantity,
    size,
    sugar: sweetness,
    ice: iceLevel,
    toppings: extras,
    unit: unitPrice,
    line_total: unitPrice * quantity
  };
}

class Store {
  constructor(filename) {
    const database = openDatabase(filename);
    this.sql = database.sql;
    this.transaction = database.transaction;
    this.close = database.close;
  }

  getCatalog() {
    return this.sql("SELECT * FROM products ORDER BY id")
      .all()
      .map(productFromRow)
      .filter(isCurrentProduct);
  }

  menu() {
    return {
      products: this.getCatalog(),
      categories,
      toppings,
      sugar,
      ice,
      large_price: largePrice,
      tax: salesTax,
      pickup: Object.keys(pickupMinutes)
    };
  }

  // Calculate a preview without saving an order or reserving stock.
  quote(draft) {
    const { items, budget = null } = draft;
    if (!Array.isArray(items) || items.length < 1 || items.length > 20) {
      throw new OrderError("Add between 1 and 20 lines to your bag.");
    }
    if (budget !== null) amount(budget, "Budget in cents", 1, 100000);
    const catalog = new Map(this.getCatalog().map(function (product) { return [product.id, product]; }));
    const requested = new Map();
    const lines = [];
    let subtotal = 0;
    let itemCount = 0;
    for (const selections of items) {
      if (!selections || typeof selections !== "object" || Array.isArray(selections)) {
        throw new OrderError("One of the bag items is invalid.");
      }
      const productId = amount(selections.id, "Item number", 1, 1000000);
      const product = catalog.get(productId);
      if (!product || !product.available || product.stock === 0) {
        throw new OrderError(`${product?.name ?? "An item"} is unavailable. Update your bag.`, 409);
      }
      const quantity = amount(selections.quantity, "Quantity", 1, 20);
      // A drink reserves the same stock even if another bag line has different toppings.
      const totalRequested = (requested.get(productId) ?? 0) + quantity;
      if (totalRequested > product.stock) {
        throw new OrderError(`Only ${product.stock} left of ${product.name}. Update your bag.`, 409);
      }
      requested.set(productId, totalRequested);
      const line = priceItem(product, selections, quantity);
      subtotal += line.line_total;
      itemCount += quantity;
      lines.push(line);
    }
    if (itemCount > 30) throw new OrderError("Orders can include up to 30 items.");

    // Round tax to the nearest cent once, after adding every bag line.
    const tax = Math.floor((subtotal * salesTax + 50000) / 100000);
    const total = subtotal + tax;
    return {
      items: lines,
      subtotal,
      tax,
      total,
      budget,
      over_budget: budget === null ? 0 : Math.max(0, total - budget)
    };
  }

  pickupDetails(draft) {
    const firstName = label(draft.first_name, "First name", 1, 40);
    if (!/\p{L}/u.test(firstName) || !/^[\p{L} '’\-]+$/u.test(firstName)) {
      throw new OrderError("Use letters, spaces, apostrophes or hyphens in the pickup name.");
    }
    const pickup = choice(draft.pickup, Object.keys(pickupMinutes), "pickup time");
    return { firstName, pickup };
  }

  // Recheck the quote inside the same transaction that reserves stock and saves the receipt.
  placeOrder(draft) {
    const ticket = ticketFor(draft.request_key);
    return this.transaction(function () {
      const orderByTicket = this.sql("SELECT * FROM orders WHERE ticket = ?");
      const previous = orderByTicket.get(ticket);
      // A retry using the same private key returns the existing order.
      if (previous) return orderSummary(previous);

      const { firstName, pickup } = this.pickupDetails(draft);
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
        VALUES (?, ?, '', ?, 'Received', ?, ?)`)
        .run(ticket, firstName, pickup, now(), JSON.stringify(receipt));
      return orderSummary(orderByTicket.get(ticket));
    }.bind(this));
  }

  // Customers use their private checkout key to retrieve a saved order.
  customerOrder(requestKey) {
    const ticket = ticketFor(requestKey);
    const order = this.sql("SELECT * FROM orders WHERE ticket = ?").get(ticket);
    if (!order) throw new OrderError("Order not found.", 404);
    return orderSummary(order);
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
    return {
      orders: orders.map(function (row) { return orderSummary(row, true); }),
      statuses,
      next_status: Object.fromEntries(nextStatus)
    };
  }

  // Staff actions are kept separate from customer checkout.
  staffAction(payload) {
    const id = amount(payload.id, "Order number", 1, 1000000000);
    const status = choice(payload.status, statuses.slice(1), "status");
    return this.transaction(function () {
      const order = this.sql("SELECT * FROM orders WHERE id = ?").get(id);
      if (!order) throw new OrderError("Order not found.", 404);
      const updatedOrder = order.status === status ? order : this.changeStatus(order, status);
      return orderSummary(updatedOrder, true);
    }.bind(this));
  }

  saveProduct(payload) {
    const id = amount(payload.id, "Item number", 1, 1000000);
    const name = label(payload.name, "Item name", 1, 80);
    const category = choice(payload.category, categories, "category");
    const descriptionText = payload.description === undefined ? "" : payload.description;
    const description = label(descriptionText, "Description", 0, 160);
    const price = amount(payload.price, "Price in cents", 1, 99999);
    const stock = amount(payload.stock, "Stock", 0, 10000);
    if (typeof payload.available !== "boolean") {
      throw new OrderError("Specify whether the item can be ordered.");
    }

    const isPastry = category === "Croffles" || name.toLowerCase().includes("croffle");
    let modifiers = "drink";
    if (isPastry) {
      modifiers = "food";
    } else if (category === "Slushes") {
      modifiers = "frozen";
    }

    const large = !isPastry && ["Milk Tea", "Brown Sugar & Milk"].includes(category);

    return this.transaction(function () {
      const row = this.sql("SELECT * FROM products WHERE id = ?").get(id);
      if (!row || !isCurrentProduct(productFromRow(row))) throw new OrderError("Menu item not found.", 404);
      // Detect a sale or another stock edit made after staff opened the item.
      if (payload.previous_stock !== row.stock) {
        throw new OrderError("Stock changed while you were editing. Refresh inventory and try again.", 409);
      }
      const previous = JSON.parse(row.data);
      const updatedProduct = { ...previous, name, category, description, price, modifiers, large };
      const data = JSON.stringify(updatedProduct);
      this.sql("UPDATE products SET data = ?, stock = ?, available = ? WHERE id = ?")
        .run(data, stock, Number(payload.available), id);
      return { id };
    }.bind(this));
  }

  // Group receipt line totals by the selected field. Sales use completed orders and exclude tax.
  report(filters) {
    const today = dayAt(now());
    const start = validDate(filters.get("start") || `${today.slice(0, 8)}01`);
    const end = validDate(filters.get("end") || today);
    if (start > end) throw new OrderError("The start date must be on or before the end date.");
    const requestedCategory = filters.get("category") || "All";
    const requestedGroup = filters.get("group") || "Product";
    const category = choice(requestedCategory, ["All", ...categories], "report category");
    const group = choice(requestedGroup, ["Day", "Category", "Product"], "report grouping");
    const grouped = new Map();
    let orders = 0;
    let sales = 0;
    let items = 0;

    // Process receipts one at a time so reports don't have to load every order into memory.
    for (const row of this.sql("SELECT paid_at, receipt FROM orders WHERE status = 'Completed'").iterate()) {
      const day = dayAt(row.paid_at);
      if (day < start || day > end) continue;
      let matches = false;
      for (const line of JSON.parse(row.receipt).items) {
        if (category !== "All" && category !== line.category) continue;
        matches = true;
        let rowName = line.name;
        if (group === "Day") rowName = day;
        if (group === "Category") rowName = line.category;

        if (!grouped.has(rowName)) {
          grouped.set(rowName, { name: rowName, units: 0, sales: 0 });
        }
        const entry = grouped.get(rowName);
        entry.units += line.quantity;
        entry.sales += line.line_total;
        items += line.quantity;
        sales += line.line_total;
      }
      if (matches) orders += 1;
    }
    const rows = Array.from(grouped.values()).sort(function (first, second) {
      const bySales = group === "Day" ? 0 : second.sales - first.sales;
      const byName = first.name > second.name ? 1 : first.name < second.name ? -1 : 0;
      return bySales || byName;
    });
    return { start, end, category, group, orders, items, sales, rows };
  }
}

// REPORT FORMATTING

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
  return fields.map(function (value) {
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

module.exports = { Store, OrderError, exportCsv };
