import com.google.gson.JsonElement;
import com.google.gson.JsonObject;
import com.sun.net.httpserver.HttpExchange;
import com.sun.net.httpserver.HttpServer;
import java.io.ByteArrayInputStream;
import java.io.IOException;
import java.io.InputStream;
import java.net.InetSocketAddress;
import java.net.URI;
import java.net.URLDecoder;
import java.nio.ByteBuffer;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;
import java.security.MessageDigest;
import java.util.HashMap;
import java.util.Map;
import java.util.concurrent.Executors;

public final class App {
    private static final Map<String, String> ASSETS = Map.of(
        "/", "index.html", "/staff", "staff.html", "/styles.css", "styles.css",
        "/shared.js", "shared.js", "/shop.js", "shop.js", "/staff.js", "staff.js", "/hero.webp", "hero.webp");
    private static final Map<String, String> STANDARD_HEADERS = Map.of(
        "X-Content-Type-Options", "nosniff", "Referrer-Policy", "no-referrer",
        "Content-Security-Policy", "default-src 'self'; script-src 'self'; style-src 'self'; "
            + "img-src 'self'; base-uri 'none'; frame-ancestors 'none'; form-action 'self'; object-src 'none'",
        "Cache-Control", "no-store");
    private static final int MAX_BODY_BYTES = 16_384;
    private static final String SESSION_COOKIE = "dino_staff";
    private final Path publicFiles;
    private final Store store;
    private final String origin;
    private final String publicHost;
    private final byte[] passphrase;
    private final boolean trustProxy;
    private long lastCleaned;

    record Request(String method, URI url, Map<String, String> headers, InputStream body, String client) {
        String header(String name) {
            return headers.getOrDefault(name, "");
        }
    }

    record Response(int status, byte[] body, Map<String, String> headers) {
        JsonObject json() {
            return Json.parse(new String(body, StandardCharsets.UTF_8)).getAsJsonObject();
        }
    }

    App(Path project, Path directory, String mode, String publicOrigin, String staffPassphrase,
        boolean storeApproved, boolean trustProxy, String sqliteExecutable) throws IOException {
        boolean demo = mode.equals("demo");
        if (!demo && !mode.equals("live")) {
            throw new IllegalArgumentException("DINO_MODE must be demo or live.");
        }
        origin = publicOrigin.replaceAll("/+$", "");
        if (!origin.isEmpty()) {
            URI url = URI.create(origin);
            if (!"https".equals(url.getScheme()) || url.getHost() == null || url.getUserInfo() != null
                    || !url.getPath().isEmpty() || url.getQuery() != null || url.getFragment() != null) {
                throw new IllegalArgumentException("DINO_ORIGIN must be the public HTTPS origin, without a path.");
            }
            publicHost = url.getRawAuthority();
            if (staffPassphrase.codePointCount(0, staffPassphrase.length()) < 16) {
                throw new IllegalArgumentException("Set a strong DINO_STAFF_PASSPHRASE of at least 16 characters on a hosted domain.");
            }
        } else {
            publicHost = "";
        }
        if (!demo && (origin.isEmpty() || !storeApproved)) {
            throw new IllegalArgumentException("Live mode requires the store's approval, an HTTPS origin and a staff passphrase.");
        }
        String secret = staffPassphrase.isEmpty() ? "dino-demo" : staffPassphrase;
        passphrase = secret.getBytes(StandardCharsets.UTF_8);
        this.trustProxy = !origin.isEmpty() && trustProxy;
        Files.createDirectories(directory);
        publicFiles = project.resolve("public");
        store = new Store(directory.resolve(mode + ".sqlite3"), project.resolve("config"), sqliteExecutable, demo);
    }

    private static Response json(int status, JsonObject payload) {
        return json(status, payload, Map.of());
    }

    private static Response json(int status, JsonObject payload, Map<String, String> extra) {
        Map<String, String> headers = new HashMap<>(extra);
        headers.put("Content-Type", "application/json; charset=utf-8");
        return new Response(status, payload.toString().getBytes(StandardCharsets.UTF_8), headers);
    }

    Response handle(Request request) {
        Response response;
        try {
            response = route(request);
        } catch (OrderError error) {
            response = json(error.status, Json.object("error", error.getMessage()));
        } catch (IOException | RuntimeException error) {
            error.printStackTrace(System.err);
            response = json(500, Json.object("error", "Something went wrong. Please try again."));
        }
        Map<String, String> headers = new HashMap<>(STANDARD_HEADERS);
        headers.putAll(response.headers());
        headers.put("Content-Length", Integer.toString(response.body().length));
        byte[] bytes = request.method().equals("HEAD") ? new byte[0] : response.body();
        return new Response(response.status(), bytes, headers);
    }

    private void serve(HttpExchange exchange) throws IOException {
        try (exchange) {
            var headers = new java.util.TreeMap<String, String>(String.CASE_INSENSITIVE_ORDER);
            for (String key : exchange.getRequestHeaders().keySet()) {
                headers.put(key, exchange.getRequestHeaders().getFirst(key));
            }
            var request = new Request(exchange.getRequestMethod(), exchange.getRequestURI(), headers,
                exchange.getRequestBody(), exchange.getRemoteAddress().getAddress().getHostAddress());
            Response response = handle(request);
            response.headers().forEach((key, value) -> exchange.getResponseHeaders().set(key, value));
            long length = request.method().equals("HEAD") ? -1 : response.body().length;
            exchange.sendResponseHeaders(response.status(), length);
            if (length > 0) {
                exchange.getResponseBody().write(response.body());
            }
        }
    }

    private synchronized void maintainData() throws IOException {
        long clock = System.nanoTime();
        if (lastCleaned == 0 || clock - lastCleaned > 3_600_000_000_000L) {
            store.cleanup();
            lastCleaned = clock;
        }
    }

    private Response route(Request request) throws IOException {
        String path = request.url().getPath();
        String method = request.method();
        if (path.equals("/health") && method.equals("GET")) {
            return json(200, Json.object("status", "ok"));
        }
        if (!origin.isEmpty() && !request.header("Host").equals(publicHost)) {
            throw new OrderError("Use the configured website address.", 403);
        }
        if ((method.equals("GET") || method.equals("HEAD")) && ASSETS.containsKey(path)) {
            return staticFile(ASSETS.get(path));
        }
        if (!path.startsWith("/api/")) {
            throw new OrderError("Page not found.", 404);
        }
        maintainData();

        String forwarded = request.header("X-Real-IP");
        String client = trustProxy && forwarded.matches("[a-fA-F0-9.:]{3,45}") ? forwarded : request.client();
        JsonObject body = method.equals("POST") ? parseInput(request) : new JsonObject();
        if (path.startsWith("/api/staff/")) {
            return staff(request, path, method, body, client);
        }
        if (path.equals("/api/menu") && method.equals("GET")) {
            return json(200, store.menu());
        }
        if (!method.equals("POST")) {
            throw new OrderError("Page not found.", 404);
        }

        return switch (path) {
            case "/api/quote" -> {
                store.rateLimit("quote", client, 90, 60);
                yield json(200, store.quote(body));
            }
            case "/api/orders" -> {
                store.rateLimit("order", client, 12, 600);
                yield json(201, store.placeOrder(body));
            }
            case "/api/track", "/api/cancel" -> {
                store.rateLimit("track", client, 40, 60);
                yield json(200, store.lookup(body.get("code"), path.equals("/api/cancel")));
            }
            case "/api/feedback" -> {
                store.rateLimit("feedback", client, 10, 3600);
                yield json(201, store.addFeedback(body));
            }
            default -> throw new OrderError("Page not found.", 404);
        };
    }

    private Response staticFile(String name) throws IOException {
        Path filename = publicFiles.resolve(name);
        if (!Files.isRegularFile(filename)) {
            throw new OrderError("Page not found.", 404);
        }
        String type = switch (name.substring(name.lastIndexOf('.') + 1)) {
            case "js" -> "text/javascript; charset=utf-8";
            case "css" -> "text/css; charset=utf-8";
            case "html" -> "text/html; charset=utf-8";
            case "webp" -> "image/webp";
            default -> "application/octet-stream";
        };
        return new Response(200, Files.readAllBytes(filename), Map.of("Content-Type", type));
    }

    private JsonObject parseInput(Request request) throws IOException {
        String requestOrigin = request.header("Origin");
        String allowed = origin.isEmpty() ? "http://" + request.header("Host") : origin;
        if (!requestOrigin.isEmpty() && !requestOrigin.equals(allowed)) {
            throw new OrderError("Use the website directly to perform this action.", 403);
        }
        if (requestOrigin.isEmpty() && !origin.isEmpty()) {
            throw new OrderError("Missing request origin.", 403);
        }
        if (!request.header("Content-Type").split(";", 2)[0].equals("application/json")) {
            throw new OrderError("Submit a JSON request.", 415);
        }
        String header = request.header("Content-Length");
        int length;
        try {
            if (!header.matches("[0-9]+")) {
                throw new NumberFormatException();
            }
            length = Integer.parseInt(header);
            if (length > MAX_BODY_BYTES) {
                throw new NumberFormatException();
            }
        } catch (NumberFormatException error) {
            throw new OrderError("This request is too large or missing a body.", 413);
        }

        JsonElement value;
        try {
            byte[] bytes = request.body().readNBytes(length);
            if (bytes.length != length) {
                throw new IllegalArgumentException("Incomplete body.");
            }
            String text = StandardCharsets.UTF_8.newDecoder().decode(ByteBuffer.wrap(bytes)).toString();
            value = Json.parse(text);
        } catch (RuntimeException | StackOverflowError | java.nio.charset.CharacterCodingException error) {
            throw new OrderError("That request could not be read. Please try again.");
        }
        if (!value.isJsonObject()) {
            throw new OrderError("Submit a JSON object.");
        }
        return value.getAsJsonObject();
    }

    private static String staffToken(Request request) {
        for (String cookie : request.header("Cookie").split(";")) {
            String[] pair = cookie.strip().split("=", 2);
            if (pair.length == 2 && pair[0].equals(SESSION_COOKIE) && pair[1].matches("[A-Za-z0-9_-]{43}")) {
                return pair[1];
            }
        }
        return "";
    }

    private Map<String, String> cookie(String token, long age) {
        String value = SESSION_COOKIE + "=" + token + "; Path=/; HttpOnly; SameSite=Strict; Max-Age=" + age;
        if (!origin.isEmpty()) {
            value += "; Secure";
        }
        return Map.of("Set-Cookie", value);
    }

    private Response staff(Request request, String path, String method, JsonObject body, String client) throws IOException {
        String token = staffToken(request);
        if (path.equals("/api/staff/login") && method.equals("POST")) {
            store.rateLimit("login", client, 8, 900);
            JsonElement entered = body.get("passphrase");
            if (!Json.isString(entered)
                    || !MessageDigest.isEqual(entered.getAsString().getBytes(StandardCharsets.UTF_8), passphrase)) {
                throw new OrderError("Staff passphrase is incorrect.", 401);
            }
            if (!token.isEmpty()) {
                store.removeSession(token);
            }
            return json(200, Json.object("signed_in", true), cookie(store.newSession(), Store.SESSION_SECONDS));
        }
        if (token.isEmpty() || !store.sessionOk(token)) {
            throw new OrderError("Sign in to open the staff dashboard.", 401);
        }
        return switch (method + " " + path) {
            case "POST /api/staff/logout" -> {
                store.removeSession(token);
                yield json(200, Json.object("signed_in", false), cookie("", 0));
            }
            case "GET /api/staff/orders" -> json(200, store.staffOrders());
            case "POST /api/staff/status" -> json(200, store.staffAction(body));
            case "POST /api/staff/product" -> json(200, store.saveProduct(body));
            case "GET /api/staff/report" -> {
                Map<String, String> filters = queryParameters(request.url().getRawQuery());
                JsonObject report = store.report(filters);
                if ("csv".equals(filters.get("format"))) {
                    byte[] csv = store.export(report).getBytes(StandardCharsets.UTF_8);
                    yield new Response(200, csv, Map.of("Content-Type", "text/csv; charset=utf-8",
                        "Content-Disposition", "attachment; filename=\"dino-boba-sales.csv\""));
                }
                yield json(200, report);
            }
            default -> throw new OrderError("Page not found.", 404);
        };
    }

    private static Map<String, String> queryParameters(String query) {
        Map<String, String> result = new HashMap<>();
        if (query == null || query.isEmpty()) {
            return result;
        }
        String[] fields = query.split("&", -1);
        if (fields.length > 10) {
            throw new OrderError("Too many report filters.");
        }
        for (String field : fields) {
            String[] pair = field.split("=", 2);
            if (pair.length == 2 && !pair[1].isEmpty()) {
                result.putIfAbsent(URLDecoder.decode(pair[0], StandardCharsets.UTF_8),
                    URLDecoder.decode(pair[1], StandardCharsets.UTF_8));
            }
        }
        return result;
    }

    public static void main(String[] args) throws IOException {
        Path project = Path.of("").toAbsolutePath();
        Map<String, String> env = System.getenv();
        String origin = env.getOrDefault("DINO_ORIGIN", "");
        App app = new App(project, Path.of(env.getOrDefault("DINO_DATA_DIR", "data")),
            env.getOrDefault("DINO_MODE", "demo"), origin, env.getOrDefault("DINO_STAFF_PASSPHRASE", ""),
            "yes".equals(env.get("DINO_STORE_APPROVED")), "yes".equals(env.get("DINO_TRUST_PROXY")),
            env.getOrDefault("DINO_SQLITE", "sqlite3"));
        int port = Integer.parseInt(env.getOrDefault("PORT", "8000"));
        String address = origin.isEmpty() ? "127.0.0.1" : env.getOrDefault("DINO_BIND", "0.0.0.0");
        HttpServer server = HttpServer.create(new InetSocketAddress(address, port), 32);
        server.createContext("/", app::serve);
        server.setExecutor(Executors.newFixedThreadPool(4));
        server.start();
        System.out.println("DinoBoba Go is running at " + (origin.isEmpty() ? "http://localhost:" + port : origin));
    }
}
