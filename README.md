# DinoBoba Go

A pickup-ordering website for the Dino Boba project in Cranford, New Jersey. The storefront and staff dashboard use HTML, CSS and JavaScript. The server is also written in JavaScript and uses Node.js and its built-in SQLite module.

## Purpose

DinoBoba Go addresses the FBLA local-business ordering prompt. Customers can check availability and prices, choose drink options, review the total against their budget, and follow a pickup order. Staff can manage orders and inventory from the same dashboard and use sales and feedback reports to see what is selling and what customers want improved.

## Run in VS Code

1. Open the `DinoBoba-JavaScript` folder in VS Code.
2. Open **Terminal → New Terminal** and run `node server.js`. Use Node.js 24. The project needs no npm install.
3. Open [the storefront](http://localhost:8000). For [the staff dashboard](http://localhost:8000/staff), the local demo passphrase is `dino-demo`.
4. Press **Control+C** in the server terminal to stop it. If port 8000 is occupied, run `PORT=8001 node server.js` and open [localhost on port 8001](http://localhost:8001).

On this Mac, the installed copy of VS Code also includes a compatible runtime. If the terminal says `command not found: node`, run this from the project folder:

```bash
ELECTRON_RUN_AS_NODE=1 "/Applications/Visual Studio Code.app/Contents/MacOS/Code" server.js
```

The project runs offline once Node.js is available. Google Maps is an external link.

## Menu verification

The December 9, 2026 Cranford pickup listing had 36 products and six topping choices. Of the 36 products, 25 had an order option and 11 were marked sold out. The earlier project also included seven products absent from this pickup snapshot. The updated app omits those seven and retains sold-out products in the menu for reference. Toppings appear inside drink customization. The site keeps the two Yakult drinks in their own filter. Prices in `menu.js` are in cents and use the published base prices. [Dino Boba’s Cranford pickup listing](https://pos.chowbus.com/online-ordering/store/dino-bob-cranford/21199)

This menu is a snapshot. The demo uses sample stock for orderable products. Staff inventory changes are saved in SQLite and can override initial availability. For example, staff can restock a sold-out drink.

## Customer and staff instructions

| Task | Where to go and what to do |
| --- | --- |
| Find a drink or croffle | Open **Menu**, then search, select a category, or sort the list. The menu labels unavailable items **Sold out**. |
| Customize and order | Select **Customize** or **Add**, choose the available options and quantity, and open **Bag**. Review the total, enter an optional budget, and select **Continue to checkout**. Choose a pickup time and enter a sample name for a demo order. |
| Track or cancel an order | Open **My orders**. Choose a recent order saved by your browser or paste the access code from the receipt. Select **Refresh status** to see staff updates. You can cancel while the order is still **Received**. |
| Ask for help or give feedback | Open **Visit & help**. Ask the menu guide about pickup, tracking, or your budget. Use **Give feedback** to submit a rating, a topic and an optional comment. |
| Run the pickup queue | Sign in to Staff and open **Orders**. Advance the order to **Preparing**, then **Ready**. Choose **Mark paid & complete** when payment is received at pickup. |
| Change prices or stock | Open Staff → **Inventory**. Search for the item, select **Edit**, enter the new price or stock count, and select **Save item**. |
| Analyze sales | Open Staff → **Reports & feedback**. Choose dates, a category, and how to group the sales. Select **Apply filters**, then **Download CSV** to save that view. Sales count completed, paid orders. |

## Where to look in the code

| File | What it handles |
| --- | --- |
| `server.js` | Starts the server, serves the pages, checks staff sign-in and sends requests to the ordering code |
| `store.js` | Checks input and availability, calculates prices, manages order status and prepares reports |
| `database.js` | Creates the database tables, loads starter stock and saves changes in SQLite |
| `menu.js` | Products, categories, topping charges and pickup availability at the time of verification |
| `public/index.html` and `public/shop.js` | Storefront, shopping bag, checkout, tracking and help |
| `public/staff.html` and `public/staff.js` | Staff order queue, inventory and reports |
| `public/styles.css` and `public/shared.js` | Responsive styling and shared browser functions |
| `tests/server.test.js` | Tests the running site on an automatically selected local port |

When the browser requests a quote, `server.js` calls `Store.quote`. `priceItem` adds size and topping charges to the unit price and multiplies by quantity. `quote` adds the line totals, calculates tax, and compares the total to the customer's budget. When the customer confirms, `placeOrder` checks the price and stock again. The receipt and stock changes are saved in one database transaction.

| Data | How the program uses it |
| --- | --- |
| Menu array and bag array | The storefront loops through products to display choices. Each bag line stores its own quantity and customizations. |
| Stock and sales maps | The quote adds up quantities by product ID, even across different customizations. Reports use a map to group paid receipt lines by product, category, or date. |
| Integer cents | Prices, tax and budgets use whole cents so the quote, receipt and staff reports use the same amounts. |
| Browser storage | The browser remembers a customer's bag and recent access codes between visits. |
| SQLite tables | The server stores product and stock records, order receipts and statuses, feedback, staff sessions, and request-limit counters. |

## FBLA demonstration checklist

These checks use a fresh local demo. The program can run on the presentation laptop using its local server.

| What to demonstrate | What to do | Expected result |
| --- | --- | --- |
| Menu navigation and availability | Search for Mango Slush. Then clear the search and switch to Milk Tea. | Mango Slush is listed as sold out. Selecting Milk Tea shows items in that category. |
| Real-world inventory limit | Customize a Taro Milk Tea, enter a quantity of 3, and select **Add to bag**. | A fresh demo starts with 2 Taro Milk Teas, so the bag rejects a quantity of 3. |
| Input format and budget validation | Add a large Signature Black Milk Tea with brown sugar boba. Try entering `eight` as the budget and continuing, then try `8.00`. | The first entry is rejected as invalid. The second is over budget by $0.21. Subtotal $7.70, tax $0.51, total $8.21. |
| Interactive assistance | In **Visit & help**, ask the menu guide “What milk tea can I get under $8?” | It uses current availability and estimated tax to suggest drinks within the budget before toppings. |
| Order management and persistence | Raise the budget to `9.00`, submit the order, and follow it from **Received** to **Preparing**, **Ready**, and **Completed** in Staff. Return to **My orders** and refresh the receipt. | Staff and customer views show the same order. The completed receipt shows payment at pickup. |
| Customizable reporting | With that order completed, open **Reports & feedback**. Use today for both dates, select **Milk Tea**, and choose **Product**. Then change the grouping to **Category** and download the CSV. | On a fresh demo, the filtered report shows 1 order, 1 item, and $7.70 in sales before tax. The group changes to Milk Tea, and the CSV uses the selected filters. |
| Comments and program organization | Show the request in `server.js`, then follow `Store.quote` and `placeOrder` in `store.js` and the transaction in `database.js`. | The code shows where input is checked, totals are calculated, and the order and stock update are saved together. |

Run `node --test` from the project folder. If you use VS Code's bundled runtime, replace `server.js` with `--test` in the command above. The tests cover the HTML, menu count, prices, sold-out items, staff sign-in, duplicate checkout, concurrent reservations, the order lifecycle, CSV, and database compatibility.

## Saved orders and hosting

The demo writes to `data/demo.sqlite3`. The program creates this file when it starts. To keep demo runs separate, set `DINO_DATA_DIR` to a new folder before starting the server.

The database schema is compatible with the earlier Java and Python editions. To bring over prior orders and inventory, stop the old server and use SQLite's backup command. Replace the example source path with your old database path and use a fresh destination.

```bash
mkdir -p data/migrated
sqlite3 /path/to/old-project/data/demo.sqlite3 ".backup 'data/migrated/demo.sqlite3'"
DINO_DATA_DIR=./data/migrated node server.js
```

For a real domain, use the included Dockerfile or run the Node.js server on a host with a persistent writable disk and an HTTPS reverse proxy. Forward the original `Host` header. Keep the direct Node port private and set `DINO_ORIGIN` to the public HTTPS origin. For Docker, mount a writable volume at `/data` for the container's `node` user. Configure the health check at `/health`.

| Setting | Value |
| --- | --- |
| `DINO_ORIGIN` | Public HTTPS origin, such as `https://orders.example.com` |
| `DINO_STAFF_PASSPHRASE` | A unique staff secret of at least 16 characters for a hosted site |
| `DINO_MODE` | `demo` for testing or `live` after the shop approves |
| `DINO_STORE_APPROVED` | Set to `yes` once the shop has approved live ordering |
| `DINO_DATA_DIR` | Database folder. The Dockerfile uses `/data` |
| `DINO_BIND` | Optional hosted listen address. Use `127.0.0.1` if the proxy runs on the same host |
| `DINO_TRUST_PROXY` | Set to `yes` only if the proxy overwrites `X-Real-IP` |
| `PORT` | Server port. Defaults to `8000` |

Live mode uses a separate database and starts with zero stock. Before using live mode, confirm the shop's authorization, prices, pickup options, order hours, and tax handling. Fill stock through the staff dashboard and keep the dashboard open so the shop can see incoming orders. Staff record payments at pickup.

## Templates, libraries, and sources

| Type | What the project uses |
| --- | --- |
| Templates | Custom HTML and CSS in `public/`. |
| Server libraries | Node.js built-ins `node:http`, `node:crypto`, `node:fs`, `node:fs/promises`, `node:path`, and `node:sqlite`. [Node.js documentation](https://nodejs.org/docs/latest-v24.x/api/) |
| Test libraries | Node.js built-ins, including `node:test`, `node:assert/strict`, `node:events`, and `node:os`. [Node.js test runner](https://nodejs.org/docs/latest-v24.x/api/test.html) |
| Browser features | The Fetch API, local storage, international number and date formatting, and the native HTML dialog. |
| Hosting | The official Node.js container image specified in the Dockerfile. [Node.js Docker image](https://hub.docker.com/_/node) |
| Artwork | The generated boba illustration in `public/hero.webp`, CSS drink drawings, and a text wordmark. |

- The FBLA project plan and screen prototype informed the pickup and staff workflows. [FBLA Introduction to Programming guidelines](https://greektrack-fbla-public.s3.us-east-1.amazonaws.com/files/1/High%20School%20Competitive%20Events%20Resources/Individual%20Guidelines/Presentation%20Events/Introduction-to-Programming.pdf)
- Pickup products, base prices, availability and pickup hours. [Dino Boba on Chowbus](https://pos.chowbus.com/online-ordering/store/dino-bob-cranford/21199)
- Third-party delivery listing referred to in the menu guide. [Dino Boba on Uber Eats](https://www.ubereats.com/store/dino-boba/W8ya1qkIWbK3b9wg8WMFjQ)
- New Jersey sales tax rate used for the demo. [NJ Division of Taxation](https://nj.gov/treasury/taxation/salestax.shtml)
- The navigation link opens the pickup address externally. [Google Maps](https://www.google.com/maps/search/?api=1&query=16+North+Avenue+West+Cranford+NJ+07016)
- OpenAI ChatGPT generated the initial website, JavaScript rewrite, documentation and boba illustration.
