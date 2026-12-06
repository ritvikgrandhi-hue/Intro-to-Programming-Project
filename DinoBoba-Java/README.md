# DinoBoba Go — Java edition

DinoBoba Go is a pickup ordering website for the Dino Boba project in Cranford, New Jersey. Customers can see prices and availability, customize drinks, review their total against a budget and track an order using a private receipt code. Staff can see the pickup queue, update stock and prices, and use sales and feedback reports to see what is working.

The backend is written in Java. The customer and staff pages use HTML and CSS, with browser-side JavaScript for searching the menu, opening dialogs, updating the bag and sending requests. SQLite keeps the same database schema as the Python edition.

## Run in VS Code

1. In VS Code, choose **File → Open Folder** and select **DinoBoba-Java**.
2. Choose **Terminal → New Terminal** and run `bash run.sh`. This compiles and starts the Java backend. JDK 17 or newer and the `sqlite3` command are required. Both were available on the Mac used for this project.
3. Open [the storefront](http://localhost:8000). Open [the staff dashboard](http://localhost:8000/staff) in a second tab and sign in with `dino-demo`.
4. Press **Control+C** in the terminal to stop the server.

The same local server works offline. Gson and the website assets are included in the project. Google Maps is an optional external link. If port 8000 is occupied, use `PORT=8001 bash run.sh`.

## Customer and staff walkthrough

1. Browse by category or search. Choose **Customize** on a drink and select a size, sweetness, ice, or up to three toppings when offered. The price changes as you customize.
2. Open **Bag** to edit quantity, remove items, or add a budget. The budget includes tax and toppings. Enter a small budget to see the order blocked, then increase the budget.
3. Complete checkout with a sample name such as Alex. Select a pickup time. The confirmation shows the receipt, current status and private access code. Open **My orders** to return to the receipt. Customers can cancel while the status is **Received**.
4. In Staff, open **Orders** and refresh the pickup queue. Move the order from **Received** to **Preparing** to **Ready**. Choose **Mark paid & complete** after the customer pays at pickup. Return to the customer receipt and refresh the status.
5. In **Inventory**, edit a price, change stock, temporarily stop sales, or add an item. Taro Milk Tea starts with two available in a fresh demo. Try adding three or reserving both in one order.
6. In **Visit & help**, ask the menu guide about a budget, pickup, allergies, or tracking. Submit a rating and a short comment through **Give feedback**. Avoid personal information.
7. In **Reports & feedback**, change dates, category and grouping. Compare sales by product, category or day, then download CSV. Paid orders are counted using the completion date in Eastern time. Sales totals exclude tax. Rating counts use the date range across all feedback topics.

The demo starts with the published menu snapshot and sample inventory, then saves orders and feedback in `data/demo.sqlite3`.

### Bring over an existing Python database

The Java edition can open the same SQLite data. To use a separate copy, stop the Python app, make a new destination, and use SQLite’s backup command. Replace the placeholder path below with the location of the original database.

```bash
mkdir -p data/migrated
sqlite3 /path/to/python-project/data/demo.sqlite3 ".backup 'data/migrated/demo.sqlite3'"
DINO_DATA_DIR=./data/migrated bash run.sh
```

Use a fresh destination for the backup. A separate copy keeps its own orders after the switch. The same approach works for `live.sqlite3` with the approved live settings.

## Deploy on a real domain

Use the included Dockerfile on a host that supports Docker and a **persistent local disk**. The Java application has its own HTTP server. The container uses SQLite and runs as UID 10001. Mount the persistent disk read/write for that UID at `/data`. Hosting that serves static files alone cannot run the ordering or staff API.

1. Build and run the included Dockerfile. Set the environment variables below before starting the app. If your host assigns an internal port, use the provided `PORT` variable.
2. Connect the domain using your host's DNS instructions. Put the app behind the host's HTTPS reverse proxy, forwarding the public `Host` header. Keep Java's direct port private and use HTTPS for public traffic.
3. Set the environment variables below. Set `DINO_TRUST_PROXY=yes` only if the proxy overwrites `X-Real-IP` before forwarding. This lets request limits distinguish visitors behind the proxy. Set the host's health check to `/health`.
4. Check the live-domain demo from a phone and a computer. Place a demo order, verify it appears on Staff, and confirm both orders and inventory persist after restarting the host.

| Variable | Value |
| --- | --- |
| `DINO_ORIGIN` | Public HTTPS origin, such as `https://orders.example.com`, with no path |
| `DINO_STAFF_PASSPHRASE` | Unique secret of at least 16 characters, stored in hosting settings |
| `DINO_MODE` | `demo` while preparing and testing. Switch to `live` after approval and setup |
| `DINO_DATA_DIR` | Persistent disk directory, set to `/data` by the Dockerfile |
| `DINO_STORE_APPROVED` | Set to `yes` after obtaining genuine written shop approval |
| `DINO_TRUST_PROXY` | Optional. Set to `yes` for a proxy configured as described above |
| `DINO_SQLITE` | Optional. SQLite executable path if it is not on your shell path |
| `DINO_BIND` | Optional hosted listen address. Use `127.0.0.1` for a reverse proxy on the same host |

Before taking real orders, get written authorization to use the business name and verify the pickup menu, prices, stock, per-item options, order hours, contact details and tax procedure with the shop. Confirm the store's staff coverage, expected pickup timing, cancellation procedure and data retention policy. Fill inventory in Staff before taking orders. Live mode starts with zero stock and uses `live.sqlite3`. The demo database is separate. The staff dashboard is the order queue, so the shop needs to monitor it. Set up protected backups of the database and confirm that a restart preserves the disk. Keep the site's demo visibly labeled if you publish a competition demo.

Payment is handled by the shop at pickup. The app records payment status and takes no card information. The live checkout asks for a first name and phone for order coordination. The first API request after the housekeeping interval clears names and phone numbers older than 30 days and deletes feedback older than 90 days. Backups need their own retention schedule. No POS, SMS, or delivery integration is included. The public menu attributes and demo availability are starting data, not a live feed.

## Code guide and tests

| File | Responsibility |
| --- | --- |
| `src/App.java` | Starts the server, loads pages, routes API requests and checks staff sign-in |
| `src/Store.java` | Validates inputs, prices orders, updates stock and prepares staff reports |
| `src/Sqlite.java` | Runs SQLite queries and keeps each order and stock update in one transaction |
| `config/menu.json` | Menu categories, 43 products, topping choices and starter prices |
| `public/index.html` and `public/shop.js` | Customer storefront, cart, checkout, tracker, help and feedback |
| `public/staff.html` and `public/staff.js` | Staff queue, inventory editor and reports |
| `public/shared.js` and `public/styles.css` | Shared formatting, dialogs and responsive styling |
| `tests/AppTest.java` | Integration tests for the request handler and SQLite database |

### Follow a checkout through the code

1. `shop.js` sends the bag and optional budget to `/api/quote`.
2. `App.java` sends the request to `Store.quote`. It checks stock across the whole bag, even for drinks with different toppings.
3. `priceItem` adds the charge for large sizes and toppings, then multiplies by quantity. The quote adds the line totals, rounds tax once and checks the budget. All totals are stored in cents.
4. At confirmation, `placeOrder` rechecks the quote and saves the receipt and inventory changes together. The staff dashboard reads the same order.

Run `bash test.sh` to compile and run nine integration tests without opening a network port. They cover menu pages, prices, budgets, invalid requests, concurrent checkout, cancellation, staff sessions, feedback, inventory, sales and CSV reports.

## FBLA rubric and sources

| Scoring area | Evidence in the site |
| --- | --- |
| Comments and modular code | Walk through `quote`, `placeOrder` and `changeStatus`. Show how routing, menu data and the UI are in separate modules. |
| Navigation and clear instructions | Show a category filter, a drink customization, budget guidance, and how shoppers return to a receipt. |
| Interactive help | Ask for a milk tea under a price and show how the menu guide checks available products and calculates the amount with tax. |
| Input validation | Try ordering beyond stock, entering an invalid quantity, or setting a budget lower than the full order total. |
| Functionality and data storage | Demonstrate the same order appearing in the staff queue, the customer's status changing separately, and the receipt preserving original prices. |
| Customizable reports | Complete a paid order, filter by date or category, regroup the sales and download the CSV. Submit a feedback rating and show the response graph. |
| Documentation | This guide, the entire source tree, the dependency list, and the links below. |

- **Project research.** The team’s *Intro to Programming – FBLA Work Breakdown: Project Plan* and the *Dinoboba Screen Prototype* informed the customer and staff workflows, payment at pickup, data minimization, feedback, and offline demo. The separate *Research* and *Past Competitor Research* tabs were unavailable when this reference was written.
- **Menu and location.** The seed includes 41 products and six toppings from the [Cranford pickup catalog on Chowbus](https://pos.chowbus.com/online-ordering/store/dino-bob-cranford/21199), with shortened original descriptions. Published sold-out items remain visible. Nutella Banana and Dubai Chocolate croffles appear on the [Cranford DoorDash listing](https://www.doordash.com/store/dino-bubble-llc-cranford-33425943/) and are shown as pickup unconfirmed at the prototype’s sample prices. The address is cross-checked with [Downtown Cranford](https://downtowncranford.org/need-a-bubble-tea-fix-check-out-dino-boba-in-downtown-cranford/). Hours shown are those of the Chowbus pickup listing. Delivery listings establish third-party availability only. [Uber Eats](https://www.ubereats.com/store/dino-boba/W8ya1qkIWbK3b9wg8WMFjQ)
- **Taxes.** The demo applies New Jersey’s standard 6.625% rate on the complete taxable subtotal and rounds to the nearest cent. [NJ Division of Taxation, Sales and Use Tax](https://nj.gov/treasury/taxation/salestax.shtml)
- **Competition guidance.** The rubric is the 2026–2027 National Introduction to Programming rating sheet. FBLA lists Alpharetta High School as the 2024 national winner. No prior team's code, graphics or functionality were copied. Use the NJ handbook or ask your chapter adviser for local competition rules. [National guidelines](https://greektrack-fbla-public.s3.us-east-1.amazonaws.com/files/1/High%20School%20Competitive%20Events%20Resources/Individual%20Guidelines/Presentation%20Events/Introduction-to-Programming.pdf) · [2024 national results](https://www.fbla.org/media/2024/07/2024-NLC_CE-Results_HS.pdf#page=25) · [NJ FBLA resources](https://www.njfbla.org/resources)
- **Tools.** The website uses HTML, CSS and JavaScript. The backend uses Java 17, the JDK HTTP server, SQLite and Gson 2.10.1. The Gson Apache 2.0 license is included in the project. [JDK HTTP server](https://docs.oracle.com/en/java/javase/17/docs/api/jdk.httpserver/com/sun/net/httpserver/HttpServer.html) · [SQLite command-line shell](https://www.sqlite.org/cli.html) · [Gson](https://github.com/google/gson)
- **Implementation and artwork.** OpenAI ChatGPT generated the initial website code, Java port, documentation and boba illustration.
