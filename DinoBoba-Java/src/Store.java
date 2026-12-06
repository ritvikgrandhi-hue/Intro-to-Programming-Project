import com.google.gson.JsonArray;
import com.google.gson.JsonElement;
import com.google.gson.JsonObject;
import com.google.gson.JsonPrimitive;
import java.io.IOException;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;
import java.security.MessageDigest;
import java.security.NoSuchAlgorithmException;
import java.security.SecureRandom;
import java.time.Instant;
import java.time.LocalDate;
import java.time.ZoneId;
import java.time.ZonedDateTime;
import java.time.format.DateTimeParseException;
import java.util.ArrayList;
import java.util.Base64;
import java.util.Comparator;
import java.util.HashMap;
import java.util.HashSet;
import java.util.HexFormat;
import java.util.List;
import java.util.Locale;
import java.util.Map;

final class Store {
    static final List<String> STATUSES = List.of("Received", "Preparing", "Ready", "Completed", "Cancelled");
    static final long SESSION_SECONDS = 28_800;
    private static final List<String> PICKUP_OPTIONS = List.of("ASAP", "In 30 minutes", "In 45 minutes");
    private static final List<String> FEEDBACK_TOPICS = List.of("Menu", "Customization", "Checkout", "Tracking", "Other");
    private static final Map<String, String> NEXT_STATUS = Map.of("Received", "Preparing",
        "Preparing", "Ready", "Ready", "Completed");
    private static final ZoneId STORE_ZONE = ZoneId.of("America/New_York");
    private static final SecureRandom RANDOM = new SecureRandom();
    private static final int SALES_TAX = 6625;
    private static final int LARGE_PRICE = 100;

    private final Sqlite sqlite;
    private final boolean demo;
    private final List<String> categories;
    private final List<String> sugarLevels;
    private final List<String> iceLevels;
    private final JsonObject toppings;

    Store(Path file, Path config, String sqliteExecutable, boolean demo) throws IOException {
        this.demo = demo;
        JsonObject catalog = readObject(Files.readString(config.resolve("menu.json")));
        categories = strings(Json.array(catalog, "categories"));
        sugarLevels = strings(Json.array(catalog, "sugar_levels"));
        iceLevels = strings(Json.array(catalog, "ice_levels"));
        toppings = catalog.getAsJsonObject("toppings");
        sqlite = new Sqlite(file, sqliteExecutable);
        sqlite.setup(Files.readString(config.resolve("schema.sql")));
        sqlite.transaction(true, database -> {
            for (JsonElement element : Json.array(catalog, "catalog")) {
                JsonObject item = element.getAsJsonObject();
                int id = Json.number(item, "id");
                boolean available = demo && item.get("available").getAsBoolean();
                int stock = available ? (id == 4 ? 2 : 16) : 0;
                database.command("INSERT OR IGNORE INTO products VALUES (?, ?, ?, ?)",
                    id, item.toString(), stock, available);
            }
            return null;
        });
    }

    private static List<String> strings(JsonArray values) {
        List<String> result = new ArrayList<>();
        for (JsonElement value : values) {
            result.add(value.getAsString());
        }
        return result;
    }

    private static JsonObject readObject(String text) {
        return Json.parse(text).getAsJsonObject();
    }

    private static long now() {
        return Instant.now().getEpochSecond();
    }

    private static String hash(String token) {
        try {
            byte[] bytes = MessageDigest.getInstance("SHA-256").digest(token.getBytes(StandardCharsets.UTF_8));
            return HexFormat.of().formatHex(bytes);
        } catch (NoSuchAlgorithmException error) {
            throw new IllegalStateException("SHA-256 is unavailable.", error);
        }
    }

    private static int amount(JsonElement value, String field, int minimum, int maximum) {
        if (Json.wholeNumber(value)) {
            // A large input must fail validation rather than wrap around Java's int range.
            try {
                int number = Integer.parseInt(value.getAsString());
                if (number >= minimum && number <= maximum) {
                    return number;
                }
            } catch (NumberFormatException ignored) {
                // Use the same range message as an ordinary out-of-range value.
            }
        }
        throw new OrderError(field + " must be a whole number between " + minimum + " and " + maximum + ".");
    }

    private static boolean printable(int character) {
        if (character == '\n' || character == ' ') {
            return true;
        }
        int kind = Character.getType(character);
        return kind != Character.CONTROL && kind != Character.FORMAT && kind != Character.SURROGATE
            && kind != Character.PRIVATE_USE && kind != Character.UNASSIGNED && kind != Character.SPACE_SEPARATOR
            && kind != Character.LINE_SEPARATOR && kind != Character.PARAGRAPH_SEPARATOR;
    }

    private static String label(JsonElement value, String field, int minimum, int maximum) {
        if (!Json.isString(value)) {
            throw new OrderError("Enter " + field.toLowerCase(Locale.ROOT) + ".");
        }
        String text = value.getAsString().strip();
        int length = text.codePointCount(0, text.length());
        if (length < minimum || length > maximum || !text.codePoints().allMatch(Store::printable)) {
            throw new OrderError(field + " must be between " + minimum + " and " + maximum + " characters.");
        }
        return text;
    }

    private static String choice(JsonElement value, List<String> choices, String field) {
        if (!Json.isString(value) || !choices.contains(value.getAsString())) {
            throw new OrderError("Choose a valid " + field + ".");
        }
        return value.getAsString();
    }

    private static JsonElement setting(JsonObject object, String key, String defaultValue) {
        return object.has(key) ? object.get(key) : new JsonPrimitive(defaultValue);
    }

    private static String codeFor(JsonElement value) {
        if (Json.isString(value)) {
            String code = value.getAsString().strip().toLowerCase(Locale.ROOT);
            if (code.matches("[0-9a-f]{32}")) {
                return code;
            }
        }
        throw new OrderError("Enter your full 32-character order access code.");
    }

    void rateLimit(String scope, String client, int maximum, int window) throws IOException {
        long timestamp = now();
        long bucket = timestamp / window;
        String key = hash(scope + "|" + client + "|" + bucket);
        int count = sqlite.transaction(true, database -> {
            database.command("DELETE FROM rate_limits WHERE expires_at <= ?", timestamp);
            database.command("INSERT INTO rate_limits VALUES (?, ?, 1) "
                + "ON CONFLICT(bucket) DO UPDATE SET requests = requests + 1", key, (bucket + 1) * window);
            return Json.number(database.one("SELECT requests FROM rate_limits WHERE bucket = ?", key), "requests");
        });
        if (count > maximum) {
            throw new OrderError("Too many attempts. Wait a moment and try again.", 429);
        }
    }

    void cleanup() throws IOException {
        long timestamp = now();
        sqlite.transaction(true, database -> {
            database.command("UPDATE orders SET first_name = '', phone = '' "
                + "WHERE placed_at < ? AND (first_name != '' OR phone != '')", timestamp - 30 * 86400);
            database.command("DELETE FROM feedback WHERE created_at < ?", timestamp - 90 * 86400);
            database.command("DELETE FROM staff_sessions WHERE expires_at < ?", timestamp);
            return null;
        });
    }

    private List<JsonObject> catalog(Sqlite.Connection database) throws IOException {
        List<JsonObject> items = new ArrayList<>();
        for (JsonObject row : database.rows("SELECT * FROM products ORDER BY id")) {
            JsonObject item = readObject(Json.text(row, "data"));
            item.addProperty("id", Json.number(row, "id"));
            item.addProperty("stock", Json.number(row, "stock"));
            item.addProperty("available", Json.number(row, "available") != 0);
            items.add(item);
        }
        return items;
    }

    JsonObject menu() throws IOException {
        List<JsonObject> products = sqlite.transaction(false, this::catalog);
        return Json.object("products", products, "categories", categories, "toppings", toppings,
            "sugar", sugarLevels, "ice", iceLevels, "large_price", LARGE_PRICE, "tax", SALES_TAX,
            "pickup", PICKUP_OPTIONS, "demo", demo, "feedback_topics", FEEDBACK_TOPICS);
    }

    private JsonObject priceItem(JsonObject item, JsonObject selections, int quantity) {
        List<String> sizes = item.get("large").getAsBoolean() ? List.of("Regular", "Large") : List.of("Regular");
        String size = choice(setting(selections, "size", "Regular"), sizes, "size");
        JsonElement rawToppings = selections.has("toppings") ? selections.get("toppings") : new JsonArray();
        if (!rawToppings.isJsonArray() || rawToppings.getAsJsonArray().size() > 3) {
            throw new OrderError("Choose up to three toppings per drink.");
        }
        List<String> selectedToppings = new ArrayList<>();
        int unitPrice = Json.number(item, "price");
        if (size.equals("Large")) {
            unitPrice += LARGE_PRICE;
        }
        for (JsonElement topping : rawToppings.getAsJsonArray()) {
            if (!Json.isString(topping) || !toppings.has(topping.getAsString())) {
                throw new OrderError("Choose a valid topping.");
            }
            String name = topping.getAsString();
            selectedToppings.add(name);
            unitPrice += Json.number(toppings, name);
        }
        String modifiers = Json.text(item, "modifiers");
        if (new HashSet<>(selectedToppings).size() != selectedToppings.size()
                || (modifiers.equals("food") && !selectedToppings.isEmpty())) {
            throw new OrderError("The selected toppings are unavailable for this item.");
        }
        String sugar = "";
        String ice = "";
        if (modifiers.equals("drink")) {
            sugar = choice(setting(selections, "sugar", "Regular"), sugarLevels, "sweetness");
            ice = choice(setting(selections, "ice", "Regular"), iceLevels, "ice level");
        }
        return Json.object("id", item.get("id"), "name", item.get("name"), "category", item.get("category"),
            "quantity", quantity, "size", size, "sugar", sugar, "ice", ice, "toppings", selectedToppings,
            "unit", unitPrice, "line_total", unitPrice * quantity);
    }

    JsonObject quote(JsonObject draft) throws IOException {
        return sqlite.transaction(false, database -> quote(draft, database));
    }

    private JsonObject quote(JsonObject draft, Sqlite.Connection database) throws IOException {
        Map<Integer, JsonObject> products = new HashMap<>();
        for (JsonObject item : catalog(database)) {
            products.put(Json.number(item, "id"), item);
        }
        JsonElement items = draft.get("items");
        if (items == null || !items.isJsonArray() || items.getAsJsonArray().isEmpty()
                || items.getAsJsonArray().size() > 20) {
            throw new OrderError("Add between 1 and 20 lines to your bag.");
        }
        JsonElement rawBudget = draft.get("budget");
        Integer budget = Json.blank(rawBudget) ? null : amount(rawBudget, "Budget in cents", 1, 100000);
        Map<Integer, Integer> requested = new HashMap<>();
        JsonArray lines = new JsonArray();
        int subtotal = 0;
        int itemCount = 0;
        for (JsonElement element : items.getAsJsonArray()) {
            if (!element.isJsonObject()) {
                throw new OrderError("One of the bag items is invalid.");
            }
            JsonObject selections = element.getAsJsonObject();
            int id = amount(selections.get("id"), "Item number", 1, 1000000);
            JsonObject item = products.get(id);
            if (item == null || !item.get("available").getAsBoolean() || Json.number(item, "stock") == 0) {
                String name = item == null ? "An item" : Json.text(item, "name");
                throw new OrderError(name + " is unavailable. Update your bag.", 409);
            }
            int quantity = amount(selections.get("quantity"), "Quantity", 1, 20);
            int stock = Json.number(item, "stock");
            int totalRequested = requested.getOrDefault(id, 0) + quantity;
            requested.put(id, totalRequested);
            if (totalRequested > stock) {
                throw new OrderError("Only " + stock + " left of " + Json.text(item, "name") + ". Update your bag.", 409);
            }
            JsonObject line = priceItem(item, selections, quantity);
            lines.add(line);
            itemCount += quantity;
            subtotal += Json.number(line, "line_total");
        }
        if (itemCount > 30) {
            throw new OrderError("Orders can include up to 30 items.");
        }
        // Use a long for the intermediate value before rounding to cents.
        int tax = (int) ((subtotal * (long) SALES_TAX + 50000) / 100000);
        int total = subtotal + tax;
        int overBudget = budget == null ? 0 : Math.max(0, total - budget);
        return Json.object("items", lines, "subtotal", subtotal, "tax", tax, "total", total,
            "budget", budget, "over_budget", overBudget);
    }

    private String phoneFor(JsonObject draft) {
        if (demo) {
            return "";
        }
        String raw = label(draft.get("phone"), "Phone number", 10, 20);
        if (!raw.matches("[0-9()+. -]+")) {
            throw new OrderError("Enter a valid US phone number.");
        }
        String phone = raw.replaceAll("[^0-9]", "");
        if (phone.length() == 11 && phone.startsWith("1")) {
            phone = phone.substring(1);
        }
        if (!phone.matches("[2-9][0-9]{2}[2-9][0-9]{6}")) {
            throw new OrderError("Enter a valid 10-digit US phone number.");
        }
        return phone;
    }

    JsonObject placeOrder(JsonObject draft) throws IOException {
        String ticket = hash(codeFor(draft.get("code")));
        return sqlite.transaction(true, database -> {
            JsonObject prior = database.one("SELECT * FROM orders WHERE ticket = ?", ticket);
            if (prior != null) {
                return orderSummary(prior, false);
            }
            String name = label(draft.get("first_name"), "First name", 1, 40);
            if (!name.codePoints().anyMatch(Character::isLetter)
                    || !name.codePoints().allMatch(c -> Character.isLetter(c) || " -'’".indexOf(c) >= 0)) {
                throw new OrderError("Use letters, spaces, apostrophes or hyphens in the pickup name.");
            }
            String phone = phoneFor(draft);
            String pickup = choice(draft.get("pickup"), PICKUP_OPTIONS, "pickup time");
            ZonedDateTime eastern = ZonedDateTime.now(STORE_ZONE);
            int minutes = eastern.getHour() * 60 + eastern.getMinute();
            int lead = switch (pickup) {
                case "In 30 minutes" -> 30;
                case "In 45 minutes" -> 45;
                default -> 20;
            };
            if (!demo && (minutes < 660 || minutes + lead >= 1260)) {
                throw new OrderError("Choose a pickup time during ordering hours, 11 AM–9 PM Eastern.", 409);
            }
            JsonObject receipt = quote(draft, database);
            int over = Json.number(receipt, "over_budget");
            if (over > 0) {
                throw new OrderError("This bag exceeds your budget by $" + decimalPrice(over) + ".", 409);
            }
            JsonElement expected = draft.get("expected_total");
            if (!Json.wholeNumber(expected) || !expected.getAsString().equals(Json.text(receipt, "total"))) {
                throw new OrderError("Your total changed. Review the updated price and try again.", 409);
            }
            // Checking stock, reserving items and saving the receipt share one write transaction.
            for (JsonElement element : Json.array(receipt, "items")) {
                JsonObject line = element.getAsJsonObject();
                database.command("UPDATE products SET stock = stock - ? WHERE id = ?",
                    Json.number(line, "quantity"), Json.number(line, "id"));
            }
            database.command("INSERT INTO orders(ticket, first_name, phone, pickup, status, placed_at, receipt) "
                + "VALUES (?, ?, ?, ?, 'Received', ?, ?)", ticket, name, phone, pickup, now(), receipt.toString());
            return orderSummary(database.one("SELECT * FROM orders WHERE ticket = ?", ticket), false);
        });
    }

    private JsonObject orderSummary(JsonObject row, boolean staff) {
        JsonObject receipt = readObject(Json.text(row, "receipt"));
        receipt.remove("budget");
        receipt.remove("over_budget");
        JsonObject order = Json.object("id", row.get("id"), "status", row.get("status"), "pickup", row.get("pickup"),
            "placed_at", row.get("placed_at"), "paid", !Json.blank(row.get("paid_at")));
        Json.addAll(order, receipt);
        if (staff) {
            order.add("first_name", row.get("first_name"));
            order.add("phone", row.get("phone"));
        }
        return order;
    }

    JsonObject lookup(JsonElement code, boolean cancel) throws IOException {
        String ticket = hash(codeFor(code));
        return sqlite.transaction(cancel, database -> {
            JsonObject row = database.one("SELECT * FROM orders WHERE ticket = ?", ticket);
            if (row == null) {
                throw new OrderError("Order not found. Double-check the access code.", 404);
            }
            String status = Json.text(row, "status");
            if (cancel && !status.equals("Cancelled")) {
                if (!status.equals("Received")) {
                    throw new OrderError("This order has already started. Please contact the shop.", 409);
                }
                row = changeStatus(database, row, "Cancelled");
            }
            return orderSummary(row, false);
        });
    }

    private JsonObject changeStatus(Sqlite.Connection database, JsonObject row, String target) throws IOException {
        String current = Json.text(row, "status");
        if (target.equals("Cancelled") && NEXT_STATUS.containsKey(current)) {
            for (JsonElement element : Json.array(readObject(Json.text(row, "receipt")), "items")) {
                JsonObject line = element.getAsJsonObject();
                database.command("UPDATE products SET stock = stock + ? WHERE id = ?",
                    Json.number(line, "quantity"), Json.number(line, "id"));
            }
        } else if (!target.equals(NEXT_STATUS.get(current))) {
            throw new OrderError("This order changed. Refresh the queue before continuing.", 409);
        }
        Long paidAt = target.equals("Completed") ? now() : null;
        int orderId = Json.number(row, "id");
        database.command("UPDATE orders SET status = ?, paid_at = ? WHERE id = ?", target, paidAt, orderId);
        return database.one("SELECT * FROM orders WHERE id = ?", orderId);
    }

    JsonObject staffOrders() throws IOException {
        return sqlite.transaction(false, database -> {
            JsonArray orders = new JsonArray();
            List<JsonObject> rows = database.rows("SELECT * FROM orders ORDER BY "
                + "CASE WHEN status IN ('Received','Preparing','Ready') THEN 0 ELSE 1 END, "
                + "CASE WHEN status IN ('Received','Preparing','Ready') THEN id END ASC, id DESC LIMIT 150");
            for (JsonObject row : rows) {
                orders.add(orderSummary(row, true));
            }
            return Json.object("orders", orders, "statuses", STATUSES);
        });
    }

    JsonObject staffAction(JsonObject payload) throws IOException {
        int id = amount(payload.get("id"), "Order number", 1, 1000000000);
        String target = choice(payload.get("status"), STATUSES.subList(1, STATUSES.size()), "status");
        return sqlite.transaction(true, database -> {
            JsonObject row = database.one("SELECT * FROM orders WHERE id = ?", id);
            if (row == null) {
                throw new OrderError("Order not found.", 404);
            }
            if (!Json.text(row, "status").equals(target)) {
                row = changeStatus(database, row, target);
            }
            return orderSummary(row, true);
        });
    }

    JsonObject saveProduct(JsonObject payload) throws IOException {
        int id = amount(payload.get("id"), "Item number", 0, 1000000);
        String name = label(payload.get("name"), "Item name", 1, 80);
        String category = choice(payload.get("category"), categories, "category");
        String description = label(setting(payload, "description", ""), "Description", 0, 160);
        int price = amount(payload.get("price"), "Price in cents", 1, 99999);
        return sqlite.transaction(true, database -> {
            JsonObject row = database.one("SELECT * FROM products WHERE id = ?", id);
            if (id != 0 && row == null) {
                throw new OrderError("Menu item not found.", 404);
            }
            JsonObject item = row == null ? Json.object("source", "Store staff") : readObject(Json.text(row, "data"));
            JsonElement previousStock = payload.get("previous_stock");
            if (row != null && (previousStock == null || !previousStock.equals(row.get("stock")))) {
                throw new OrderError("Stock changed while you were editing. Refresh inventory and try again.", 409);
            }
            int stock = amount(payload.get("stock"), "Stock", 0, 10000);
            JsonElement available = payload.get("available");
            if (!Json.isBoolean(available)) {
                throw new OrderError("Specify whether the item can be ordered.");
            }
            boolean pastry = category.equals("Croffles") || name.toLowerCase(Locale.ROOT).contains("croffle");
            String modifiers = pastry ? "food" : category.equals("Slushes") ? "frozen" : "drink";
            boolean large = !pastry && (category.equals("Milk Tea") || category.equals("Brown Sugar & Milk"));
            Json.addAll(item, Json.object("name", name, "description", description, "category", category, "price", price,
                "modifiers", modifiers, "large", large));
            int savedId = id;
            if (row == null) {
                database.command("INSERT INTO products(data, stock, available) VALUES (?, ?, ?)",
                    item.toString(), stock, available.getAsBoolean());
                savedId = Json.number(database.one("SELECT last_insert_rowid() AS id"), "id");
            } else {
                database.command("UPDATE products SET data = ?, stock = ?, available = ? WHERE id = ?",
                    item.toString(), stock, available.getAsBoolean(), id);
            }
            return Json.object("id", savedId);
        });
    }

    JsonObject addFeedback(JsonObject payload) throws IOException {
        int rating = amount(payload.get("rating"), "Rating", 1, 5);
        String topic = choice(payload.get("topic"), FEEDBACK_TOPICS, "feedback topic");
        String comment = label(setting(payload, "comment", ""), "Feedback", 0, 350);
        return sqlite.transaction(true, database -> {
            database.command("INSERT INTO feedback(rating, topic, comment, created_at) VALUES (?, ?, ?, ?)",
                rating, topic, comment, now());
            return Json.object("saved", true);
        });
    }

    String newSession() throws IOException {
        byte[] bytes = new byte[32];
        RANDOM.nextBytes(bytes);
        String token = Base64.getUrlEncoder().withoutPadding().encodeToString(bytes);
        sqlite.transaction(true, database -> {
            database.command("INSERT INTO staff_sessions VALUES (?, ?)", hash(token), now() + SESSION_SECONDS);
            return null;
        });
        return token;
    }

    boolean sessionOk(String token) throws IOException {
        return sqlite.transaction(false, database -> database.one(
            "SELECT * FROM staff_sessions WHERE token = ? AND expires_at > ?", hash(token), now()) != null);
    }

    void removeSession(String token) throws IOException {
        sqlite.transaction(true, database -> {
            database.command("DELETE FROM staff_sessions WHERE token = ?", hash(token));
            return null;
        });
    }

    private static LocalDate dayAt(JsonObject row, String field) {
        return Instant.ofEpochSecond(row.get(field).getAsLong()).atZone(STORE_ZONE).toLocalDate();
    }

    private static boolean inRange(LocalDate value, LocalDate start, LocalDate end) {
        return !value.isBefore(start) && !value.isAfter(end);
    }

    private static LocalDate readDate(String value) {
        // The UI uses ISO dates. The original backend also accepted basic ISO dates without hyphens.
        if (value.matches("[0-9]{8}")) {
            value = value.substring(0, 4) + "-" + value.substring(4, 6) + "-" + value.substring(6);
        }
        if (!value.matches("[0-9]{4}-[0-9]{2}-[0-9]{2}") || value.startsWith("0000")) {
            throw new OrderError("Enter a valid start and end date.");
        }
        try {
            return LocalDate.parse(value);
        } catch (DateTimeParseException error) {
            throw new OrderError("Enter a valid start and end date.");
        }
    }

    JsonObject report(Map<String, String> filters) throws IOException {
        LocalDate today = LocalDate.now(STORE_ZONE);
        LocalDate start = readDate(filters.getOrDefault("start", today.withDayOfMonth(1).toString()));
        LocalDate end = readDate(filters.getOrDefault("end", today.toString()));
        if (start.isAfter(end)) {
            throw new OrderError("The start date must be on or before the end date.");
        }
        String category = filters.getOrDefault("category", "All");
        if (!category.equals("All") && !categories.contains(category)) {
            throw new OrderError("Choose a valid report category.");
        }
        String group = filters.getOrDefault("group", "Product");
        if (!List.of("Product", "Category", "Day").contains(group)) {
            throw new OrderError("Choose a valid report grouping.");
        }

        return sqlite.transaction(false, database -> {
            Map<String, long[]> salesByGroup = new HashMap<>();
            int paidOrders = 0;
            for (JsonObject order : database.rows("SELECT paid_at, receipt FROM orders WHERE status = 'Completed'")) {
                LocalDate day = dayAt(order, "paid_at");
                if (!inRange(day, start, end)) {
                    continue;
                }
                boolean included = false;
                for (JsonElement element : Json.array(readObject(Json.text(order, "receipt")), "items")) {
                    JsonObject line = element.getAsJsonObject();
                    String itemCategory = Json.text(line, "category");
                    if (!category.equals("All") && !category.equals(itemCategory)) {
                        continue;
                    }
                    included = true;
                    String label = switch (group) {
                        case "Day" -> day.toString();
                        case "Category" -> itemCategory;
                        default -> Json.text(line, "name");
                    };
                    long[] totals = salesByGroup.computeIfAbsent(label, key -> new long[2]);
                    totals[0] += Json.number(line, "quantity");
                    totals[1] += Json.number(line, "line_total");
                }
                if (included) {
                    paidOrders++;
                }
            }

            List<JsonObject> salesRows = new ArrayList<>();
            long totalItems = 0;
            long totalSales = 0;
            for (var entry : salesByGroup.entrySet()) {
                long[] totals = entry.getValue();
                salesRows.add(Json.object("name", entry.getKey(), "units", totals[0], "sales", totals[1]));
                totalItems += totals[0];
                totalSales += totals[1];
            }
            Comparator<JsonObject> byName = Comparator.comparing(row -> Json.text(row, "name"));
            Comparator<JsonObject> bySales = Comparator.comparingLong(row -> row.get("sales").getAsLong());
            salesRows.sort(group.equals("Day") ? byName : bySales.reversed().thenComparing(byName));

            JsonArray feedback = new JsonArray();
            Map<Integer, Integer> ratings = new HashMap<>();
            int feedbackCount = 0;
            for (JsonObject row : database.rows("SELECT * FROM feedback ORDER BY id DESC")) {
                LocalDate day = dayAt(row, "created_at");
                if (!inRange(day, start, end)) {
                    continue;
                }
                feedbackCount++;
                ratings.merge(Json.number(row, "rating"), 1, Integer::sum);
                if (feedback.size() < 100) {
                    feedback.add(Json.object("date", day.toString(), "rating", row.get("rating"),
                        "topic", row.get("topic"), "comment", row.get("comment")));
                }
            }
            return Json.object("start", start.toString(), "end", end.toString(), "category", category,
                "group", group, "orders", paidOrders, "items", totalItems, "sales", totalSales,
                "rows", salesRows, "feedback_count", feedbackCount, "feedback", feedback, "ratings", ratings);
        });
    }

    private static String decimalPrice(long cents) {
        return String.format(Locale.ROOT, "%d.%02d", cents / 100, cents % 100);
    }

    private static String csvLine(String... fields) {
        List<String> columns = new ArrayList<>();
        for (String field : fields) {
            if (field.indexOf(',') >= 0 || field.indexOf('"') >= 0 || field.indexOf('\r') >= 0 || field.indexOf('\n') >= 0) {
                field = "\"" + field.replace("\"", "\"\"") + "\"";
            }
            columns.add(field);
        }
        return String.join(",", columns) + "\r\n";
    }

    String export(JsonObject report) {
        StringBuilder csv = new StringBuilder("\uFEFF");
        csv.append(csvLine("Start (Eastern)", "End (Eastern)", "Category filter",
            Json.text(report, "group"), "Units", "Sales before tax"));
        for (JsonElement element : Json.array(report, "rows")) {
            JsonObject row = element.getAsJsonObject();
            String name = Json.text(row, "name");
            // Spreadsheet apps should display formula-like menu names as plain text.
            if ("=+-@".indexOf(name.charAt(0)) >= 0) {
                name = "'" + name;
            }
            csv.append(csvLine(Json.text(report, "start"), Json.text(report, "end"), Json.text(report, "category"), name,
                Json.text(row, "units"), decimalPrice(row.get("sales").getAsLong())));
        }
        return csv.toString();
    }
}
