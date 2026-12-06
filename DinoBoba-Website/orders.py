"""SQLite storage, validation and order rules. Money is stored in cents."""

import csv
import hashlib
import io
import json
import re
import secrets
import sqlite3
import time
from collections import Counter, defaultdict
from contextlib import contextmanager
from datetime import date, datetime
from zoneinfo import ZoneInfo

from menu import CATALOG, CATEGORIES, ICE_LEVELS, SUGAR_LEVELS, TOPPINGS

TAX_PER_100000 = 6625
LARGE_PRICE = 100
STORE_ZONE = ZoneInfo("America/New_York")
STATUSES = ["Received", "Preparing", "Ready", "Completed", "Cancelled"]
NEXT_STATUS = dict(zip(STATUSES[:3], STATUSES[1:4]))
PICKUP_OPTIONS = ["ASAP", "In 30 minutes", "In 45 minutes"]
FEEDBACK_TOPICS = ["Menu", "Customization", "Checkout", "Tracking", "Other"]
TRACKING_PATTERN = re.compile(r"[0-9a-f]{32}")
SCHEMA = """
CREATE TABLE IF NOT EXISTS products (
    id INTEGER PRIMARY KEY,
    data TEXT NOT NULL,
    stock INTEGER NOT NULL CHECK(stock >= 0),
    available INTEGER NOT NULL CHECK(available IN (0, 1))
);
CREATE TABLE IF NOT EXISTS orders (
    id INTEGER PRIMARY KEY,
    ticket TEXT NOT NULL UNIQUE,
    first_name TEXT NOT NULL,
    phone TEXT NOT NULL,
    pickup TEXT NOT NULL,
    status TEXT NOT NULL,
    placed_at INTEGER NOT NULL,
    paid_at INTEGER,
    receipt TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS feedback (
    id INTEGER PRIMARY KEY,
    rating INTEGER NOT NULL CHECK(rating BETWEEN 1 AND 5),
    topic TEXT NOT NULL,
    comment TEXT NOT NULL,
    created_at INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS staff_sessions (token TEXT PRIMARY KEY, expires_at INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS rate_limits (
    bucket TEXT PRIMARY KEY,
    expires_at INTEGER NOT NULL,
    requests INTEGER NOT NULL
);
"""


class OrderError(Exception):
    def __init__(self, message, status=400):
        super().__init__(message)
        self.status = status


def hash_token(token):
    return hashlib.sha256(token.encode()).hexdigest()


def amount(value, label, minimum, maximum):
    # In Python, booleans count as integers unless we explicitly reject them.
    if type(value) is not int or not minimum <= value <= maximum:
        raise OrderError(f"{label} must be a whole number between {minimum} and {maximum}.")
    return value


def label(value, field, minimum, maximum):
    if not isinstance(value, str):
        raise OrderError(f"Enter {field.lower()}.")
    cleaned = value.strip()
    if not minimum <= len(cleaned) <= maximum or not all(c.isprintable() or c == "\n" for c in cleaned):
        raise OrderError(f"{field} must be between {minimum} and {maximum} characters.")
    return cleaned


def code_for(value):
    if not isinstance(value, str) or not TRACKING_PATTERN.fullmatch(value.strip().lower()):
        raise OrderError("Enter your full 32-character order access code.")
    return value.strip().lower()


def choice(value, options, field):
    if value not in options:
        raise OrderError(f"Choose a valid {field}.")
    return value


def day_at(epoch):
    return datetime.fromtimestamp(epoch, STORE_ZONE).date().isoformat()


def price_item(item, selections, quantity):
    """Check the choices for one menu item and calculate its price in cents."""
    sizes = ["Regular", "Large"] if item["large"] else ["Regular"]
    size = choice(selections.get("size", "Regular"), sizes, "size")
    toppings = selections.get("toppings", [])
    if not isinstance(toppings, list) or len(toppings) > 3:
        raise OrderError("Choose up to three toppings per drink.")

    unit_price = item["price"]
    if size == "Large":
        unit_price += LARGE_PRICE
    for topping in toppings:
        if not isinstance(topping, str) or topping not in TOPPINGS:
            raise OrderError("Choose a valid topping.")
        unit_price += TOPPINGS[topping]
    if len(set(toppings)) != len(toppings) or (item["modifiers"] == "food" and toppings):
        raise OrderError("The selected toppings are unavailable for this item.")

    sugar = ""
    ice = ""
    if item["modifiers"] == "drink":
        sugar = choice(selections.get("sugar", "Regular"), SUGAR_LEVELS, "sweetness")
        ice = choice(selections.get("ice", "Regular"), ICE_LEVELS, "ice level")
    return {
        "id": item["id"],
        "name": item["name"],
        "category": item["category"],
        "quantity": quantity,
        "size": size,
        "sugar": sugar,
        "ice": ice,
        "toppings": toppings,
        "unit": unit_price,
        "line_total": unit_price * quantity,
    }


class Store:
    def __init__(self, path, demo):
        self.path = path
        self.demo = demo

    @contextmanager
    def connection(self, write=False):
        database = sqlite3.connect(self.path, timeout=8, isolation_level=None)
        database.row_factory = sqlite3.Row
        try:
            database.execute("BEGIN IMMEDIATE" if write else "BEGIN")
            yield database
            database.commit()
        except BaseException:
            database.rollback()
            raise
        finally:
            database.close()

    def setup(self):
        database = sqlite3.connect(self.path, timeout=8)
        try:
            database.execute("PRAGMA journal_mode=WAL")
            database.executescript(SCHEMA)
            for item in CATALOG:
                stock = 2 if item["id"] == 4 else 16
                active = self.demo and item["available"]
                database.execute("INSERT OR IGNORE INTO products VALUES (?, ?, ?, ?)",
                                 (item["id"], json.dumps(item), stock if active else 0, active))
            database.commit()
        finally:
            database.close()

    def rate_limit(self, scope, client, maximum, window):
        now = int(time.time())
        key = hash_token(f"{scope}|{client}|{now // window}")
        expires = (now // window + 1) * window
        with self.connection(write=True) as database:
            database.execute("DELETE FROM rate_limits WHERE expires_at <= ?", (now,))
            database.execute("INSERT INTO rate_limits VALUES (?, ?, 1) "
                             "ON CONFLICT(bucket) DO UPDATE SET requests = requests + 1", (key, expires))
            count = database.execute("SELECT requests FROM rate_limits WHERE bucket = ?", (key,)).fetchone()[0]
        if count > maximum:
            raise OrderError("Too many attempts. Wait a moment and try again.", 429)

    def cleanup(self):
        now = int(time.time())
        cutoff = now - 30 * 86400
        with self.connection(write=True) as database:
            database.execute("UPDATE orders SET first_name = '', phone = '' "
                             "WHERE placed_at < ? AND (first_name != '' OR phone != '')", (cutoff,))
            database.execute("DELETE FROM feedback WHERE created_at < ?", (now - 90 * 86400,))
            database.execute("DELETE FROM staff_sessions WHERE expires_at < ?", (now,))

    def catalog(self, database=None):
        if database is None:
            with self.connection() as read_database:
                return self.catalog(read_database)
        items = []
        for row in database.execute("SELECT * FROM products ORDER BY id"):
            item = json.loads(row["data"])
            item.update(id=row["id"], stock=row["stock"], available=bool(row["available"]))
            items.append(item)
        return items

    def quote(self, payload, database=None):
        if database is None:
            with self.connection() as read_database:
                return self.quote(payload, read_database)
        products = {item["id"]: item for item in self.catalog(database)}
        raw_lines = payload.get("items")
        if not isinstance(raw_lines, list) or not 1 <= len(raw_lines) <= 20:
            raise OrderError("Add between 1 and 20 lines to your bag.")
        budget = payload.get("budget")
        if budget is not None:
            amount(budget, "Budget in cents", 1, 100000)
        lines = []
        requested_quantities = {}
        for selections in raw_lines:
            if not isinstance(selections, dict):
                raise OrderError("One of the bag items is invalid.")
            item_id = amount(selections.get("id"), "Item number", 1, 1000000)
            item = products.get(item_id)
            if not item or not item["available"] or item["stock"] == 0:
                raise OrderError(f"{item['name'] if item else 'An item'} is unavailable. Update your bag.", 409)
            quantity = amount(selections.get("quantity"), "Quantity", 1, 20)
            # Count all copies of an item together, even with different toppings.
            requested_quantities[item_id] = requested_quantities.get(item_id, 0) + quantity
            if requested_quantities[item_id] > item["stock"]:
                raise OrderError(f"Only {item['stock']} left of {item['name']}. Update your bag.", 409)
            lines.append(price_item(item, selections, quantity))
        if sum(requested_quantities.values()) > 30:
            raise OrderError("Orders can include up to 30 items.")
        subtotal = sum(line["line_total"] for line in lines)
        # Adding half the divisor before integer division rounds tax to the nearest cent.
        tax = (subtotal * TAX_PER_100000 + 50000) // 100000
        total = subtotal + tax
        over_budget = 0
        if budget is not None:
            over_budget = max(0, total - budget)
        return {"items": lines, "subtotal": subtotal, "tax": tax, "total": total,
                "budget": budget, "over_budget": over_budget}

    def place_order(self, payload):
        code = code_for(payload.get("code"))
        with self.connection(write=True) as database:
            prior = database.execute("SELECT * FROM orders WHERE ticket = ?", (hash_token(code),)).fetchone()
            if prior:
                return self.order_summary(prior)
            name = label(payload.get("first_name"), "First name", 1, 40)
            if not any(c.isalpha() for c in name) or not all(c.isalpha() or c in " -'’" for c in name):
                raise OrderError("Use letters, spaces, apostrophes or hyphens in the pickup name.")
            phone = ""
            if not self.demo:
                raw_phone = label(payload.get("phone"), "Phone number", 10, 20)
                if not re.fullmatch(r"[0-9()+. -]+", raw_phone):
                    raise OrderError("Enter a valid US phone number.")
                phone = re.sub(r"[^0-9]", "", raw_phone)
                if len(phone) == 11 and phone.startswith("1"):
                    phone = phone[1:]
                if not re.fullmatch(r"[2-9][0-9]{2}[2-9][0-9]{6}", phone):
                    raise OrderError("Enter a valid 10-digit US phone number.")
            pickup = choice(payload.get("pickup"), PICKUP_OPTIONS, "pickup time")
            now = datetime.now(STORE_ZONE)
            minutes = now.hour * 60 + now.minute
            lead = {"ASAP": 20, "In 30 minutes": 30, "In 45 minutes": 45}[pickup]
            if not self.demo and not (660 <= minutes and minutes + lead < 1260):
                raise OrderError("Choose a pickup time during ordering hours, 11 AM–9 PM Eastern.", 409)
            receipt = self.quote(payload, database)
            if receipt["over_budget"]:
                raise OrderError(f"This bag exceeds your budget by ${receipt['over_budget'] / 100:.2f}.", 409)
            if type(payload.get("expected_total")) is not int or receipt["total"] != payload["expected_total"]:
                raise OrderError("Your total changed. Review the updated price and try again.", 409)
            # Recheck inventory and reserve stock inside one write transaction.
            for line in receipt["items"]:
                database.execute("UPDATE products SET stock = stock - ? WHERE id = ?", (line["quantity"], line["id"]))
            database.execute("INSERT INTO orders(ticket, first_name, phone, pickup, status, placed_at, receipt) "
                             "VALUES (?, ?, ?, ?, 'Received', ?, ?)",
                             (hash_token(code), name, phone, pickup, int(time.time()), json.dumps(receipt)))
            row = database.execute("SELECT * FROM orders WHERE ticket = ?", (hash_token(code),)).fetchone()
            return self.order_summary(row)

    def order_summary(self, row, staff=False):
        receipt = json.loads(row["receipt"])
        receipt.pop("budget", None)
        receipt.pop("over_budget", None)
        order = {"id": row["id"], "status": row["status"], "pickup": row["pickup"],
                 "placed_at": row["placed_at"], "paid": row["paid_at"] is not None, **receipt}
        if staff:
            order.update(first_name=row["first_name"], phone=row["phone"])
        return order

    def lookup(self, code, cancel=False):
        with self.connection(write=cancel) as database:
            row = database.execute("SELECT * FROM orders WHERE ticket = ?",
                                   (hash_token(code_for(code)),)).fetchone()
            if not row:
                raise OrderError("Order not found. Double-check the access code.", 404)
            if cancel and row["status"] != "Cancelled":
                if row["status"] != "Received":
                    raise OrderError("This order has already started. Please contact the shop.", 409)
                row = self.change_status(database, row, "Cancelled")
            return self.order_summary(row)

    def change_status(self, database, row, target):
        if target == "Cancelled" and row["status"] in STATUSES[:3]:
            for line in json.loads(row["receipt"])["items"]:
                database.execute("UPDATE products SET stock = stock + ? WHERE id = ?", (line["quantity"], line["id"]))
        elif NEXT_STATUS.get(row["status"]) != target:
            raise OrderError("This order changed. Refresh the queue before continuing.", 409)
        paid_at = int(time.time()) if target == "Completed" else None
        database.execute("UPDATE orders SET status = ?, paid_at = ? WHERE id = ?", (target, paid_at, row["id"]))
        return database.execute("SELECT * FROM orders WHERE id = ?", (row["id"],)).fetchone()

    def staff_orders(self):
        with self.connection() as database:
            rows = database.execute("SELECT * FROM orders ORDER BY "
                                    "CASE WHEN status IN ('Received','Preparing','Ready') THEN 0 ELSE 1 END, "
                                    "CASE WHEN status IN ('Received','Preparing','Ready') THEN id END ASC, id DESC LIMIT 150")
            return [self.order_summary(row, staff=True) for row in rows]

    def staff_action(self, payload):
        order_id = amount(payload.get("id"), "Order number", 1, 1000000000)
        target = choice(payload.get("status"), STATUSES[1:], "status")
        with self.connection(write=True) as database:
            row = database.execute("SELECT * FROM orders WHERE id = ?", (order_id,)).fetchone()
            if not row:
                raise OrderError("Order not found.", 404)
            if row["status"] != target:
                row = self.change_status(database, row, target)
            return self.order_summary(row, staff=True)

    def save_product(self, payload):
        item_id = amount(payload.get("id"), "Item number", 0, 1000000)
        name = label(payload.get("name"), "Item name", 1, 80)
        category = choice(payload.get("category"), CATEGORIES, "category")
        description = label(payload.get("description", ""), "Description", 0, 160)
        price = amount(payload.get("price"), "Price in cents", 1, 99999)
        with self.connection(write=True) as database:
            row = database.execute("SELECT * FROM products WHERE id = ?", (item_id,)).fetchone()
            if item_id and not row:
                raise OrderError("Menu item not found.", 404)
            item = json.loads(row["data"]) if row else {"source": "Store staff"}
            # Reopening an inventory editor must never overwrite a newer stock count after a sale.
            if row and payload.get("previous_stock") != row["stock"]:
                raise OrderError("Stock changed while you were editing. Refresh inventory and try again.", 409)
            stock = amount(payload.get("stock"), "Stock", 0, 10000)
            available = payload.get("available")
            if type(available) is not bool:
                raise OrderError("Specify whether the item can be ordered.")
            pastry = category == "Croffles" or "croffle" in name.lower()
            item.update(name=name, description=description, category=category, price=price,
                        modifiers="food" if pastry else "frozen" if category == "Slushes" else "drink",
                        large=category in ["Milk Tea", "Brown Sugar & Milk"] and not pastry)
            if row:
                database.execute("UPDATE products SET data = ?, stock = ?, available = ? WHERE id = ?",
                                 (json.dumps(item), stock, available, item_id))
            else:
                item_id = database.execute(
                    "INSERT INTO products(data, stock, available) VALUES (?, ?, ?)",
                    (json.dumps(item), stock, available)).lastrowid
        return {"id": item_id}

    def add_feedback(self, payload):
        rating = amount(payload.get("rating"), "Rating", 1, 5)
        topic = choice(payload.get("topic"), FEEDBACK_TOPICS, "feedback topic")
        comment = label(payload.get("comment", ""), "Feedback", 0, 350)
        with self.connection(write=True) as database:
            database.execute("INSERT INTO feedback(rating, topic, comment, created_at) VALUES (?, ?, ?, ?)",
                             (rating, topic, comment, int(time.time())))
        return {"saved": True}

    def new_session(self):
        token = secrets.token_urlsafe(32)
        with self.connection(write=True) as database:
            database.execute("INSERT INTO staff_sessions VALUES (?, ?)", (hash_token(token), int(time.time()) + 28800))
        return token

    def session_ok(self, token):
        with self.connection() as database:
            row = database.execute("SELECT * FROM staff_sessions WHERE token = ? AND expires_at > ?",
                                   (hash_token(token), int(time.time()))).fetchone()
        return bool(row)

    def remove_session(self, token):
        with self.connection(write=True) as database:
            database.execute("DELETE FROM staff_sessions WHERE token = ?", (hash_token(token),))

    def report(self, filters):
        today = datetime.now(STORE_ZONE).date()
        start = filters.get("start") or today.replace(day=1).isoformat()
        end = filters.get("end") or today.isoformat()
        try:
            start = date.fromisoformat(start).isoformat()
            end = date.fromisoformat(end).isoformat()
        except (ValueError, TypeError):
            raise OrderError("Enter a valid start and end date.") from None
        if start > end:
            raise OrderError("The start date must be on or before the end date.")
        category = choice(filters.get("category", "All"), ["All", *CATEGORIES], "report category")
        group = choice(filters.get("group", "Product"), ["Product", "Category", "Day"], "report grouping")
        metrics = defaultdict(lambda: [0, 0])
        sale_count, feedback = 0, []
        with self.connection() as database:
            for row in database.execute("SELECT paid_at, receipt FROM orders WHERE status = 'Completed'"):
                day = day_at(row["paid_at"])
                if not start <= day <= end:
                    continue
                matching = [line for line in json.loads(row["receipt"])["items"]
                            if category in ("All", line["category"])]
                if matching:
                    sale_count += 1
                for line in matching:
                    group_name = {"Day": day, "Category": line["category"], "Product": line["name"]}[group]
                    metrics[group_name][0] += line["quantity"]
                    metrics[group_name][1] += line["line_total"]
            for row in database.execute("SELECT * FROM feedback ORDER BY id DESC"):
                day = day_at(row["created_at"])
                if start <= day <= end:
                    feedback.append({"date": day, "rating": row["rating"], "topic": row["topic"], "comment": row["comment"]})
        rows = [{"name": name, "units": values[0], "sales": values[1]} for name, values in metrics.items()]
        rows.sort(key=lambda row: row["name"] if group == "Day" else (-row["sales"], row["name"]))
        return {"start": start, "end": end, "category": category, "group": group,
                "orders": sale_count, "items": sum(row["units"] for row in rows),
                "sales": sum(row["sales"] for row in rows), "rows": rows, "feedback_count": len(feedback),
                "feedback": feedback[:100], "ratings": dict(Counter(row["rating"] for row in feedback))}

    def export(self, report):
        buffer = io.StringIO()
        writer = csv.writer(buffer)
        writer.writerow(["Start (Eastern)", "End (Eastern)", "Category filter", report["group"], "Units", "Sales before tax"])
        for row in report["rows"]:
            name = row["name"]
            # Force spreadsheet applications to treat formula-like item names as text.
            if name.startswith(("=", "+", "-", "@")):
                name = "'" + name
            writer.writerow([report["start"], report["end"], report["category"], name, row["units"],
                             f"{row['sales'] / 100:.2f}"])
        return buffer.getvalue()
