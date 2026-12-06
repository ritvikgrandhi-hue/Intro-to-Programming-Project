import com.google.gson.JsonObject;
import java.io.ByteArrayInputStream;
import java.io.IOException;
import java.net.URI;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;
import java.time.Instant;
import java.time.ZoneId;
import java.util.ArrayList;
import java.util.Comparator;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import java.util.concurrent.Executors;

public final class AppTest {
    private static final Path PROJECT = Path.of("").toAbsolutePath();

    interface Test {
        void run(AppTest fixture) throws Exception;
    }

    private final Path data;
    private final App app;

    AppTest(Path data) throws IOException {
        this.data = data;
        app = site("", "", "demo", false);
    }

    private App site(String origin, String secret, String mode, boolean approved) throws IOException {
        return new App(PROJECT, data, mode, origin, secret, approved, false,
            System.getenv().getOrDefault("DINO_SQLITE", "sqlite3"));
    }

    private static void equal(Object actual, Object expected) {
        if (!expected.equals(actual)) {
            throw new AssertionError("Expected " + expected + ", got " + actual);
        }
    }

    private static void status(App.Response response, int expected) {
        if (response.status() != expected) {
            throw new AssertionError("Expected HTTP " + expected + ", got " + response.status()
                + " " + new String(response.body(), StandardCharsets.UTF_8));
        }
    }

    static App.Response request(App site, String path, JsonObject body, String cookie, String host, String origin) {
        Map<String, String> headers = new HashMap<>();
        headers.put("Host", host);
        headers.put("Cookie", cookie);
        if (!origin.isEmpty()) {
            headers.put("Origin", origin);
        }
        byte[] bytes = body == null ? new byte[0] : body.toString().getBytes(StandardCharsets.UTF_8);
        if (body != null) {
            headers.put("Content-Type", "application/json");
            headers.put("Content-Length", Integer.toString(bytes.length));
        }
        String method = body == null ? "GET" : "POST";
        return site.handle(new App.Request(method, URI.create(path), headers,
            new ByteArrayInputStream(bytes), "127.0.0.1"));
    }

    private App.Response get(String path) {
        return request(app, path, null, "", "localhost", "");
    }

    private App.Response post(String path, Object... fields) {
        return send(path, Json.object(fields), "");
    }

    private App.Response send(String path, JsonObject body, String cookie) {
        return request(app, path, body, cookie, "localhost", "");
    }

    private String login() {
        App.Response response = post("/api/staff/login", "passphrase", "dino-demo");
        status(response, 200);
        return response.headers().get("Set-Cookie").split(";", 2)[0];
    }

    private JsonObject product(int id) {
        var catalog = Json.array(get("/api/menu").json(), "products");
        for (var item : catalog) {
            JsonObject product = item.getAsJsonObject();
            if (Json.number(product, "id") == id) {
                return product;
            }
        }
        throw new AssertionError("No product " + id);
    }

    private JsonObject draft(int item, int quantity, Integer budget, Object... options) {
        JsonObject line = Json.object("id", item, "quantity", quantity);
        Json.addAll(line, Json.object(options));
        String code = UUID.randomUUID().toString().replace("-", "");
        JsonObject draft = Json.object("items", List.of(line), "budget", budget, "first_name", "Sample",
            "pickup", "ASAP", "code", code);
        App.Response quote = send("/api/quote", draft, "");
        status(quote, 200);
        draft.add("expected_total", quote.json().get("total"));
        return draft;
    }

    private void pagesAndCatalog() {
        for (String path : List.of("/", "/staff", "/styles.css", "/shared.js", "/shop.js", "/staff.js", "/hero.webp")) {
            App.Response response = get(path);
            status(response, 200);
            if (response.body().length == 0 || !response.headers().containsKey("Content-Security-Policy")) {
                throw new AssertionError("Missing asset or response header for " + path);
            }
        }
        status(get("/health"), 200);
        status(get("/src/App.java"), 404);
        equal(Json.array(get("/api/menu").json(), "products").size(), 43);
        equal(get("/api/menu").json().getAsJsonObject("toppings").size(), 6);
        equal(Json.number(product(4), "stock"), 2);
    }

    private void checkoutBudgetAndTax() {
        JsonObject draft = draft(1, 2, 1500, "size", "Large", "sugar", "Less", "ice", "No ice",
            "toppings", List.of("Brown sugar boba"));
        JsonObject quote = send("/api/quote", draft, "").json();
        equal(Json.number(quote, "subtotal"), 1540);
        equal(Json.number(quote, "tax"), 102);
        equal(Json.number(quote, "total"), 1642);
        equal(Json.number(quote, "over_budget"), 142);
        status(send("/api/orders", draft, ""), 409);
        draft.addProperty("budget", 1700);
        App.Response order = send("/api/orders", draft, "");
        status(order, 201);
        equal(Json.number(order.json(), "total"), 1642);
        equal(Json.text(Json.array(order.json(), "items").get(0).getAsJsonObject(), "sugar"), "Less");
        equal(order.json().has("first_name"), false);
        equal(Json.number(product(1), "stock"), 14);
    }

    private void validationAndStockAggregation() {
        status(post("/api/quote", "items", List.of(Json.object("id", 1, "quantity", true))), 400);
        status(post("/api/quote", "items", List.of(Json.object("id", 1, "quantity", 1.0))), 400);
        status(post("/api/quote", "items", List.of(Json.object("id", 1, "quantity", 1, "ice", Map.of()))), 400);
        status(post("/api/quote", "items", List.of(Json.object("id", 37, "quantity", 1, "toppings", List.of("Oreo")))), 400);
        status(post("/api/quote", "items", List.of(Json.object("id", 26, "quantity", 1))), 409);
        status(post("/api/quote", "items", List.of(Json.object("id", 4, "quantity", 1),
            Json.object("id", 4, "quantity", 2))), 409);
        JsonObject draft = draft(1, 1, null);
        draft.addProperty("first_name", "1234");
        status(send("/api/orders", draft, ""), 400);
        draft.addProperty("first_name", "Alex");
        draft.addProperty("expected_total", 1);
        status(send("/api/orders", draft, ""), 409);
        equal(Json.number(product(1), "stock"), 16);
    }

    private void duplicateCheckoutAndCancellation() throws IOException {
        JsonObject draft = draft(4, 2, null);
        App.Response first = send("/api/orders", draft, "");
        status(first, 201);
        App other = site("", "", "demo", false);
        App.Response repeat = request(other, "/api/orders", draft, "", "localhost", "");
        status(repeat, 201);
        equal(Json.number(first.json(), "id"), Json.number(repeat.json(), "id"));
        equal(Json.number(product(4), "stock"), 0);
        status(post("/api/track", "code", "00000000000000000000000000000000"), 404);
        for (int i = 0; i < 2; i++) {
            App.Response cancelled = post("/api/cancel", "code", draft.get("code"));
            status(cancelled, 200);
            equal(Json.text(cancelled.json(), "status"), "Cancelled");
        }
        equal(Json.number(product(4), "stock"), 2);
    }

    private void concurrentCheckout() throws Exception {
        List<JsonObject> drafts = List.of(draft(4, 2, null), draft(4, 2, null));
        var executor = Executors.newFixedThreadPool(2);
        try {
            var first = executor.submit(() -> send("/api/orders", drafts.get(0), ""));
            var second = executor.submit(() -> send("/api/orders", drafts.get(1), ""));
            List<Integer> statuses = new ArrayList<>(List.of(first.get().status(), second.get().status()));
            statuses.sort(Integer::compare);
            equal(statuses, List.of(201, 409));
            equal(Json.number(product(4), "stock"), 0);
        } finally {
            executor.shutdownNow();
        }
    }

    private void staffReportsAndFeedback() {
        status(get("/api/staff/orders"), 401);
        String cookie = login();
        JsonObject draft = draft(1, 1, null);
        App.Response order = send("/api/orders", draft, "");
        status(order, 201);
        int id = Json.number(order.json(), "id");
        String today = Instant.ofEpochSecond(order.json().get("placed_at").getAsLong())
            .atZone(ZoneId.of("America/New_York")).toLocalDate().toString();
        String report = "/api/staff/report?start=" + today + "&end=" + today + "&group=Category";
        equal(Json.number(send(report, null, cookie).json(), "orders"), 0);
        status(send("/api/staff/status", Json.object("id", id, "status", "Completed"), cookie), 409);
        for (String stage : List.of("Preparing", "Ready", "Completed")) {
            App.Response response = send("/api/staff/status", Json.object("id", id, "status", stage), cookie);
            status(response, 200);
            equal(Json.text(response.json(), "status"), stage);
            status(post("/api/cancel", "code", draft.get("code")), 409);
        }
        equal(Json.text(post("/api/track", "code", draft.get("code")).json(), "status"), "Completed");
        status(post("/api/feedback", "rating", 0, "topic", "Menu"), 400);
        status(post("/api/feedback", "rating", 5, "topic", "Menu", "comment", "Loved it!\nTry more matcha."), 201);
        JsonObject totals = send(report, null, cookie).json();
        equal(Json.number(totals, "orders"), 1);
        equal(Json.number(totals, "items"), 1);
        equal(Json.number(totals, "sales"), 595);
        equal(Json.number(totals.getAsJsonObject("ratings"), "5"), 1);
        equal(Json.number(send(report + "&category=Coffee", null, cookie).json(), "sales"), 0);
        App.Response csv = send(report + "&format=csv", null, cookie);
        equal(csv.headers().get("Content-Type"), "text/csv; charset=utf-8");
        equal(new String(csv.body(), StandardCharsets.UTF_8).contains(",Milk Tea,1,5.95"), true);
        status(send("/api/staff/logout", Json.object(), cookie), 200);
        status(send("/api/staff/orders", null, cookie), 401);
    }

    private void inventoryAndSqlText() {
        String cookie = login();
        JsonObject item = product(4);
        item.addProperty("previous_stock", 2);
        item.addProperty("stock", 6);
        status(send("/api/staff/product", item, cookie), 200);
        equal(Json.number(product(4), "stock"), 6);
        status(send("/api/staff/product", item, cookie), 409);
        item.addProperty("id", 0);
        item.addProperty("name", "Charlie's latte ☕");
        item.addProperty("category", "Coffee");
        App.Response created = send("/api/staff/product", item, cookie);
        status(created, 200);
        equal(Json.text(product(Json.number(created.json(), "id")), "name"), "Charlie's latte ☕");
    }

    private void hostedConfigAndCookies() throws IOException {
        String origin = "https://orders.example.test";
        String host = "orders.example.test";
        String secret = "unique-test-phrase-123";
        App hosted = site(origin, secret, "demo", false);
        JsonObject login = Json.object("passphrase", secret);
        App.Response correct = request(hosted, "/api/staff/login", login, "", host, origin);
        status(correct, 200);
        equal(correct.headers().get("Set-Cookie").contains("HttpOnly; SameSite=Strict; Max-Age=28800; Secure"), true);
        status(request(hosted, "/api/staff/login", login, "", host, "https://different.example.test"), 403);
        status(request(hosted, "/api/staff/login", login, "", host, ""), 403);
        status(request(hosted, "/api/menu", null, "", "localhost", ""), 403);
        for (String mode : List.of("demo", "live")) {
            try {
                site(origin, mode.equals("demo") ? "dino-demo" : secret, mode, false);
                throw new AssertionError("Unsafe hosted settings were accepted.");
            } catch (IllegalArgumentException expected) {
                // Invalid hosted configuration should fail before opening a database.
            }
        }
        App live = site(origin, secret, "live", true);
        JsonObject menu = request(live, "/api/menu", null, "", host, "").json();
        equal(menu.get("demo").getAsBoolean(), false);
        equal(Json.number(Json.array(menu, "products").get(0).getAsJsonObject(), "stock"), 0);
    }

    private void rateLimiting() {
        for (int i = 0; i < 8; i++) {
            status(post("/api/staff/login", "passphrase", "incorrect"), 401);
        }
        status(post("/api/staff/login", "passphrase", "incorrect"), 429);
    }

    private static void run(String label, Test test) throws Exception {
        Path folder = Files.createTempDirectory("dinoboba-test-");
        try {
            test.run(new AppTest(folder));
            System.out.println("Pass — " + label);
        } finally {
            try (var paths = Files.walk(folder)) {
                for (Path path : paths.sorted(Comparator.reverseOrder()).toList()) {
                    Files.delete(path);
                }
            }
        }
    }

    public static void main(String[] args) throws Exception {
        run("Pages, assets and full menu", AppTest::pagesAndCatalog);
        run("Checkout customizations, sales tax and budgets", AppTest::checkoutBudgetAndTax);
        run("Input validation and stock across bag lines", AppTest::validationAndStockAggregation);
        run("Saved orders, retry and cancellation", AppTest::duplicateCheckoutAndCancellation);
        run("Two simultaneous customers cannot oversell stock", AppTest::concurrentCheckout);
        run("Staff queue, sales reports, CSV and feedback", AppTest::staffReportsAndFeedback);
        run("Staff inventory editing and text handling", AppTest::inventoryAndSqlText);
        run("Hosted origin checks, sessions and separate live inventory", AppTest::hostedConfigAndCookies);
        run("Login rate limiting", AppTest::rateLimiting);
        System.out.println("All 9 Java integration tests passed.");
    }
}
