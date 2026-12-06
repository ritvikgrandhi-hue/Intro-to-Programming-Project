"""Runs the website locally or behind a production HTTPS reverse proxy."""

import hmac
import json
import mimetypes
import os
import re
import time
import traceback
from http import HTTPStatus
from http.cookies import CookieError, SimpleCookie
from pathlib import Path
from threading import Lock
from urllib.parse import parse_qs, urlsplit
from wsgiref.simple_server import make_server

from menu import CATEGORIES, ICE_LEVELS, SUGAR_LEVELS, TOPPINGS
from orders import FEEDBACK_TOPICS, LARGE_PRICE, PICKUP_OPTIONS, STATUSES, TAX_PER_100000, OrderError, Store

ROOT = Path(__file__).resolve().parent
ASSETS = {"/styles.css", "/shared.js", "/shop.js", "/staff.js", "/hero.webp"}
SESSION_COOKIE = "dino_staff"


class Site:
    def __init__(self, data_dir=None, mode=None, origin=None, passphrase=None):
        self.mode = mode or os.getenv("DINO_MODE", "demo")
        if self.mode not in {"demo", "live"}:
            raise RuntimeError("DINO_MODE must be demo or live.")
        self.demo = self.mode == "demo"
        self.origin = (origin if origin is not None else os.getenv("DINO_ORIGIN", "")).rstrip("/")
        if self.origin:
            address = urlsplit(self.origin)
            if address.scheme != "https" or not address.hostname or address.username or address.path or address.query or address.fragment:
                raise RuntimeError("DINO_ORIGIN must be the public HTTPS origin, without a path.")
        self.passphrase = passphrase or os.getenv("DINO_STAFF_PASSPHRASE", "")
        if self.origin and len(self.passphrase) < 16:
            raise RuntimeError("Set a strong DINO_STAFF_PASSPHRASE of at least 16 characters on a hosted domain.")
        if not self.origin:
            self.passphrase = self.passphrase or "dino-demo"
        if not self.demo and (not self.origin or os.getenv("DINO_STORE_APPROVED") != "yes"):
            raise RuntimeError("Live mode requires the store's approval, an HTTPS origin and a staff passphrase.")
        directory = Path(data_dir or os.getenv("DINO_DATA_DIR", ROOT / "data"))
        directory.mkdir(parents=True, exist_ok=True)
        self.store = Store(directory / f"{self.mode}.sqlite3", demo=self.demo)
        self.store.setup()
        self.last_cleaned = 0

    def __call__(self, request, start_response):
        try:
            status, payload, extra_headers = self.route(request)
        except OrderError as error:
            status, payload, extra_headers = error.status, {"error": str(error)}, []
        except Exception:
            traceback.print_exc()
            status, payload, extra_headers = 500, {"error": "Something went wrong. Please try again."}, []
        standard_headers = [
            ("X-Content-Type-Options", "nosniff"),
            ("Referrer-Policy", "no-referrer"),
            ("Content-Security-Policy", "default-src 'self'; script-src 'self'; style-src 'self'; "
             "img-src 'self'; base-uri 'none'; frame-ancestors 'none'; form-action 'self'; object-src 'none'"),
            ("Cache-Control", "no-store"),
        ]
        if not isinstance(payload, bytes):
            payload = json.dumps(payload, ensure_ascii=False).encode()
            extra_headers.append(("Content-Type", "application/json; charset=utf-8"))
        start_response(f"{status} {HTTPStatus(status).phrase}",
                       standard_headers + extra_headers + [("Content-Length", str(len(payload)))])
        return [b"" if request["REQUEST_METHOD"] == "HEAD" else payload]

    def parse_input(self, request):
        origin = request.get("HTTP_ORIGIN")
        if origin:
            allowed = self.origin or f"{request['wsgi.url_scheme']}://{request.get('HTTP_HOST', '')}"
            if origin != allowed:
                raise OrderError("Use the website directly to perform this action.", 403)
        elif self.origin:
            raise OrderError("Missing request origin.", 403)
        if request.get("CONTENT_TYPE", "").split(";", 1)[0] != "application/json":
            raise OrderError("Submit a JSON request.", 415)
        length = request.get("CONTENT_LENGTH", "")
        if not length.isdecimal() or int(length) > 16384:
            raise OrderError("This request is too large or missing a body.", 413)
        try:
            body = json.loads(request["wsgi.input"].read(int(length)))
        except (ValueError, UnicodeDecodeError, RecursionError):
            raise OrderError("That request could not be read. Please try again.") from None
        if not isinstance(body, dict):
            raise OrderError("Submit a JSON object.")
        return body

    def static(self, path):
        filename = ROOT / "public" / path
        if not filename.is_file():
            raise OrderError("Page not found.", 404)
        filetype = mimetypes.guess_type(filename)[0] or "application/octet-stream"
        if filetype.startswith(("text/", "application/javascript")):
            filetype += "; charset=utf-8"
        return 200, filename.read_bytes(), [("Content-Type", filetype)]

    def staff_token(self, request):
        cookies = SimpleCookie()
        try:
            cookies.load(request.get("HTTP_COOKIE", ""))
        except CookieError:
            return ""
        item = cookies.get(SESSION_COOKIE)
        return item.value if item else ""

    def cookie_header(self, value, age):
        secure = "; Secure" if self.origin else ""
        return [("Set-Cookie", f"{SESSION_COOKIE}={value}; Path=/; HttpOnly; SameSite=Strict; Max-Age={age}{secure}")]

    def menu(self):
        return {"products": self.store.catalog(), "categories": CATEGORIES, "toppings": TOPPINGS,
                "sugar": SUGAR_LEVELS, "ice": ICE_LEVELS, "large_price": LARGE_PRICE,
                "tax": TAX_PER_100000, "pickup": PICKUP_OPTIONS, "demo": self.demo,
                "feedback_topics": FEEDBACK_TOPICS}

    def staff(self, request, path, method, body, client):
        token = self.staff_token(request)
        if path == "/api/staff/login" and method == "POST":
            self.store.rate_limit("login", client, 8, 900)
            entered = body.get("passphrase")
            if not isinstance(entered, str) or not hmac.compare_digest(entered.encode(), self.passphrase.encode()):
                raise OrderError("Staff passphrase is incorrect.", 401)
            if token:
                self.store.remove_session(token)
            return 200, {"signed_in": True}, self.cookie_header(self.store.new_session(), 28800)

        if not self.store.session_ok(token):
            raise OrderError("Sign in to open the staff dashboard.", 401)
        if path == "/api/staff/logout" and method == "POST":
            self.store.remove_session(token)
            return 200, {"signed_in": False}, self.cookie_header("", 0)
        if path == "/api/staff/orders" and method == "GET":
            return 200, {"orders": self.store.staff_orders(), "statuses": STATUSES}, []
        if path == "/api/staff/status" and method == "POST":
            return 200, self.store.staff_action(body), []
        if path == "/api/staff/product" and method == "POST":
            return 200, self.store.save_product(body), []
        if path == "/api/staff/report" and method == "GET":
            try:
                filters = {key: values[0] for key, values in
                           parse_qs(request.get("QUERY_STRING", ""), max_num_fields=10).items()}
            except ValueError:
                raise OrderError("Too many report filters.") from None
            report = self.store.report(filters)
            if filters.get("format") == "csv":
                return 200, self.store.export(report).encode("utf-8-sig"), [
                    ("Content-Type", "text/csv; charset=utf-8"),
                    ("Content-Disposition", 'attachment; filename="dino-boba-sales.csv"'),
                ]
            return 200, report, []
        raise OrderError("Page not found.", 404)

    def route(self, request):
        path, method = request["PATH_INFO"], request["REQUEST_METHOD"]
        if path == "/health" and method == "GET":
            return 200, {"status": "ok"}, []
        if self.origin and request.get("HTTP_HOST") != urlsplit(self.origin).netloc:
            raise OrderError("Use the configured website address.", 403)
        if method in ("GET", "HEAD"):
            if path == "/":
                return self.static("index.html")
            if path == "/staff":
                return self.static("staff.html")
            if path in ASSETS:
                return self.static(path.lstrip("/"))
        if not path.startswith("/api/"):
            raise OrderError("Page not found.", 404)
        if time.monotonic() - self.last_cleaned > 3600 or self.last_cleaned == 0:
            self.store.cleanup()
            self.last_cleaned = time.monotonic()
        client = request.get("REMOTE_ADDR", "local")
        # Only enable this when the trusted reverse proxy overwrites X-Real-IP.
        if self.origin and os.getenv("DINO_TRUST_PROXY") == "yes":
            proxy_client = request.get("HTTP_X_REAL_IP", "")
            if re.fullmatch(r"[a-fA-F0-9.:]{3,45}", proxy_client):
                client = proxy_client
        body = self.parse_input(request) if method == "POST" else {}
        if path.startswith("/api/staff/"):
            return self.staff(request, path, method, body, client)
        if path == "/api/menu" and method == "GET":
            return 200, self.menu(), []
        if method == "POST":
            if path == "/api/quote":
                self.store.rate_limit("quote", client, 90, 60)
                return 200, self.store.quote(body), []
            if path == "/api/orders":
                self.store.rate_limit("order", client, 12, 600)
                return 201, self.store.place_order(body), []
            if path in ("/api/track", "/api/cancel"):
                self.store.rate_limit("track", client, 40, 60)
                return 200, self.store.lookup(body.get("code"), cancel=path == "/api/cancel"), []
            if path == "/api/feedback":
                self.store.rate_limit("feedback", client, 10, 3600)
                return 201, self.store.add_feedback(body), []
        raise OrderError("Page not found.", 404)


if __name__ == "__main__":
    app = Site()
    if app.origin:
        raise SystemExit("Use a production WSGI server for a hosted domain. See README.md.")
    port = int(os.getenv("PORT", "8000"))
    with make_server("127.0.0.1", port, app) as server:
        print(f"DinoBoba Go is running at http://localhost:{port}", flush=True)
        server.serve_forever()
else:
    # Load lazily so importing Site for test cases does not create application data.
    _site = None
    _site_lock = Lock()

    def application(request, start_response):
        global _site
        if _site is None:
            with _site_lock:
                if _site is None:
                    if not os.getenv("DINO_ORIGIN"):
                        raise RuntimeError("Set DINO_ORIGIN to the public HTTPS address.")
                    _site = Site()
        return _site(request, start_response)
