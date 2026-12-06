"""Offline integration tests for the real WSGI routes and SQLite database."""

import json
import secrets
import unittest
from concurrent.futures import ThreadPoolExecutor
from io import BytesIO
from pathlib import Path
from tempfile import TemporaryDirectory
from wsgiref.util import setup_testing_defaults

from orders import day_at
from server import Site


class WebsiteTest(unittest.TestCase):
    def setUp(self):
        self.temp = TemporaryDirectory()
        self.addCleanup(self.temp.cleanup)
        self.site = Site(data_dir=self.temp.name, mode="demo", origin="", passphrase="dino-demo")

    def request(self, url, body=None, cookie="", site=None, origin=None):
        path, _, query = url.partition("?")
        environ = {}
        setup_testing_defaults(environ)
        environ.update(PATH_INFO=path, QUERY_STRING=query, HTTP_COOKIE=cookie,
                       HTTP_HOST="orders.example.test" if origin else "localhost")
        if origin:
            environ["HTTP_ORIGIN"] = origin
        if body is not None:
            encoded = json.dumps(body).encode()
            environ.update(REQUEST_METHOD="POST", CONTENT_TYPE="application/json", CONTENT_LENGTH=str(len(encoded)))
            environ["wsgi.input"] = BytesIO(encoded)
        result = {}

        def start_response(status, headers):
            result.update(status=int(status.split()[0]), headers=dict(headers))

        response = b"".join((site or self.site)(environ, start_response))
        content_type = result["headers"]["Content-Type"]
        result["data"] = json.loads(response) if content_type.startswith("application/json") else response
        return result["status"], result["data"], result["headers"]

    def sign_in(self):
        status, _, headers = self.request("/api/staff/login", {"passphrase": "dino-demo"})
        self.assertEqual(status, 200)
        return headers["Set-Cookie"].split(";")[0]

    def product(self, item_id):
        catalog = self.request("/api/menu")[1]["products"]
        return next(item for item in catalog if item["id"] == item_id)

    def draft(self, item=1, quantity=1, budget=None, **customizations):
        line = {"id": item, "quantity": quantity, **customizations}
        draft = {"items": [line], "budget": budget, "first_name": "Sample", "pickup": "ASAP",
                 "code": secrets.token_hex(16)}
        result = self.request("/api/quote", draft)[1]
        draft["expected_total"] = result.get("total", 0)
        return draft

    def test_pages_assets_and_catalog(self):
        for url in ("/", "/staff", "/hero.webp", "/styles.css", "/shop.js", "/staff.js", "/shared.js"):
            status, body, headers = self.request(url)
            self.assertEqual(status, 200, url)
            self.assertGreater(len(body), 0, url)
            self.assertIn("default-src 'self'", headers["Content-Security-Policy"])
        menu = self.request("/api/menu")[1]
        self.assertEqual(len(menu["products"]), 43)
        self.assertEqual(len(menu["toppings"]), 6)
        self.assertIn("Croffles", menu["categories"])
        self.assertEqual(self.request("/server.py")[0], 404)

    def test_checkout_customizations_tax_and_budget(self):
        draft = self.draft(1, 2, 1500, size="Large", sugar="Less", ice="No ice", toppings=["Brown sugar boba"])
        quote = self.request("/api/quote", draft)[1]
        self.assertEqual([quote["subtotal"], quote["tax"], quote["total"]], [1540, 102, 1642])
        self.assertEqual(quote["over_budget"], 142)
        self.assertEqual(self.request("/api/orders", draft)[0], 409)
        draft["budget"] = 1700
        status, receipt, _ = self.request("/api/orders", draft)
        self.assertEqual(status, 201)
        self.assertEqual(receipt["total"], 1642)
        self.assertEqual(receipt["items"][0]["sugar"], "Less")
        self.assertNotIn("first_name", receipt)
        self.assertEqual(self.product(1)["stock"], 14)

    def test_invalid_inputs_and_stock_aggregation(self):
        for lines, status in [
            ([{"id": 1, "quantity": True}], 400),
            ([{"id": 1, "quantity": 1, "ice": {}}], 400),
            ([{"id": 1, "quantity": 1, "toppings": [{"topping": "Oreo"}]}], 400),
            ([{"id": 37, "quantity": 1, "toppings": ["Oreo"]}], 400),
            ([{"id": 13, "quantity": 2, "size": "Family bucket"}], 400),
            ([{"id": 4, "quantity": 1}, {"id": 4, "quantity": 2}], 409),
            ([{"id": 26, "quantity": 1}], 409),
        ]:
            self.assertEqual(self.request("/api/quote", {"items": lines})[0], status)
        draft = self.draft()
        self.assertEqual(self.request("/api/orders", {**draft, "expected_total": 1})[0], 409)
        self.assertEqual(self.request("/api/orders", {**draft, "first_name": "1234"})[0], 400)
        self.assertEqual(self.product(1)["stock"], 16)

    def test_duplicate_order_persists_and_cancel_restores_stock_once(self):
        draft = self.draft(4, 2)
        first = self.request("/api/orders", draft)[1]
        another_process = Site(data_dir=Path(self.temp.name), mode="demo", origin="", passphrase="dino-demo")
        retry = self.request("/api/orders", draft, site=another_process)[1]
        self.assertEqual(first["id"], retry["id"])
        self.assertEqual(self.product(4)["stock"], 0)
        self.assertEqual(self.request("/api/track", {"code": secrets.token_hex(16)})[0], 404)
        for _ in range(2):
            self.assertEqual(self.request("/api/cancel", {"code": draft["code"]})[1]["status"], "Cancelled")
        self.assertEqual(self.product(4)["stock"], 2)

    def test_concurrent_checkout_cannot_oversell(self):
        drafts = [self.draft(4, 2) for _ in range(2)]
        with ThreadPoolExecutor(max_workers=2) as pool:
            statuses = list(pool.map(lambda draft: self.request("/api/orders", draft)[0], drafts))
        self.assertEqual(sorted(statuses), [201, 409])
        self.assertEqual(self.product(4)["stock"], 0)

    def test_staff_orders_reports_and_feedback(self):
        self.assertEqual(self.request("/api/staff/orders")[0], 401)
        cookie = self.sign_in()
        draft = self.draft()
        receipt = self.request("/api/orders", draft)[1]
        order_id = receipt["id"]
        today = day_at(receipt["placed_at"])
        report_url = f"/api/staff/report?start={today}&end={today}&group=Category"
        self.assertEqual(self.request(report_url, cookie=cookie)[1]["orders"], 0)
        self.assertEqual(self.request("/api/staff/status", {"id": order_id, "status": "Completed"}, cookie)[0], 409)
        for status in ("Preparing", "Ready", "Completed"):
            response = self.request("/api/staff/status", {"id": order_id, "status": status}, cookie)
            self.assertEqual(response[1]["status"], status)
            self.assertEqual(self.request("/api/cancel", {"code": draft["code"]})[0], 409)
        self.assertEqual(self.request("/api/feedback", {"rating": 0, "topic": "Menu"})[0], 400)
        self.assertEqual(self.request("/api/feedback", {"rating": 5, "topic": "Menu", "comment": "Clear menu."})[0], 201)
        report = self.request(report_url, cookie=cookie)[1]
        self.assertEqual((report["orders"], report["items"], report["sales"]), (1, 1, 595))
        self.assertEqual(report["rows"], [{"name": "Milk Tea", "units": 1, "sales": 595}])
        self.assertEqual(report["ratings"], {"5": 1})
        self.assertEqual(self.request(report_url + "&category=Coffee", cookie=cookie)[1]["sales"], 0)
        exported = self.request(report_url + "&format=csv", cookie=cookie)
        self.assertEqual(exported[2]["Content-Type"], "text/csv; charset=utf-8")
        self.assertIn(b",Milk Tea,1,5.95", exported[1])
        self.assertEqual(self.request("/api/staff/logout", {}, cookie)[0], 200)
        self.assertEqual(self.request("/api/staff/orders", cookie=cookie)[0], 401)

    def test_staff_inventory_rejects_stale_updates(self):
        cookie = self.sign_in()
        product = self.product(4)
        change = {**product, "stock": 6, "previous_stock": 2}
        self.assertEqual(self.request("/api/staff/product", change, cookie)[0], 200)
        self.assertEqual(self.product(4)["stock"], 6)
        self.assertEqual(self.request("/api/staff/product", change, cookie)[0], 409)
        new_item = {**product, "id": 0, "name": "Test latte", "category": "Coffee"}
        new_id = self.request("/api/staff/product", new_item, cookie)[1]["id"]
        self.assertEqual(self.product(new_id)["name"], "Test latte")

    def test_hosted_demo_has_strong_password_and_checks_origin(self):
        public_origin = "https://orders.example.test"
        hosted = Site(data_dir=self.temp.name, mode="demo", origin=public_origin,
                      passphrase="a-unique-test-passphrase")
        body = {"passphrase": "a-unique-test-passphrase"}
        ok = self.request("/api/staff/login", body, site=hosted, origin=public_origin)
        self.assertEqual(ok[0], 200)
        self.assertIn("Secure", ok[2]["Set-Cookie"])
        self.assertIn("HttpOnly", ok[2]["Set-Cookie"])
        wrong_origin = self.request("/api/staff/login", body, site=hosted, origin="https://different.example.test")
        self.assertEqual(wrong_origin[0], 403)
        self.assertEqual(self.request("/api/menu", site=hosted)[0], 403)
        with self.assertRaises(RuntimeError):
            Site(data_dir=self.temp.name, origin=public_origin, passphrase="dino-demo")

    def test_login_attempts_throttled(self):
        for _ in range(8):
            self.assertEqual(self.request("/api/staff/login", {"passphrase": "incorrect"})[0], 401)
        self.assertEqual(self.request("/api/staff/login", {"passphrase": "incorrect"})[0], 429)
