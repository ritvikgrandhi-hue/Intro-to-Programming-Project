# DinoBoba Go

DinoBoba Go is a local pickup-ordering program for a bubble tea shop. It demonstrates the FBLA Introduction to Programming topic, **Local Business Digital Ordering System**. Customers can browse and customize drinks, check stock and prices, set a budget, place an order, and track it. Staff can update orders and inventory and create a filtered sales report.

## Run the program

Use Node.js 24. In the project folder, run:

```bash
node server.js
```

Open <http://localhost:8000> for the introduction, then choose **Browse the Menu**. Open <http://localhost:8000/staff> and sign in with the demo passphrase `dino-demo` for the staff dashboard. The site runs on this computer and saves orders and inventory in `data/demo.sqlite3`.

## Demonstrate the program

1. Start on the introduction page, open the menu, and notice that sold-out drinks are still visible.
2. Customize Taro Milk Tea and try to order 3. A fresh demo starts with 2, so the program rejects the request.
3. Add a large Signature Black Milk Tea with brown sugar boba. Enter a budget of `$8.00`; the program explains that the total is over budget.
4. Open **Ask the menu guide** and ask what milk tea is under $8. It uses current stock and prices to answer.
5. Place an order, then open Staff and move it through **Preparing**, **Ready**, and **Completed**.
6. Open **Sales report**, filter by today's date and Milk Tea, and compare the Product and Category groupings. Download the filtered report as CSV.
7. Open **Contact** to fill out a message. The form opens an email draft for the customer to review and send.

## How it is organized

| File | Purpose |
| --- | --- |
| `menu.js` | Menu items, categories and customization choices |
| `server.js` | Serves the pages and connects browser requests to the program |
| `store.js` | Validates orders, calculates totals, updates stock and builds sales reports |
| `database.js` | Creates SQLite tables and loads starting inventory |
| `public/index.html`, `public/menu.html`, `public/contact.html` | Introduction, ordering menu and contact form |
| `public/shop.js`, `public/contact.js`, `public/nav.js` | Customer ordering, tracking, menu guide, contact form and shared bag count |
| `public/staff.html`, `public/staff.js` | Staff order queue, inventory and sales report |
| `public/shared.js`, `public/styles.css` | Shared browser helpers and page styling |
| `tests/server.test.js` | Automated checks for the HTTP server and ordering rules |

The program uses arrays for menu choices and order lines, maps for grouping report results, functions for each task, conditionals for validation and order rules, loops to process menu items and orders, and SQLite to save inventory and orders between runs. Prices and tax use whole cents. The server checks every submitted order, so browser changes cannot bypass stock, budget or input rules.

The automated checks can be run with `node --test`.

## Templates, libraries and sources

- **Templates:** Custom HTML and CSS in `public/`; no third-party templates.
- **Libraries:** Node.js built-ins `node:http`, `node:crypto`, `node:fs`, `node:fs/promises`, `node:path`, and `node:sqlite`. The browser uses the Fetch API, local storage, and the native HTML dialog.
- **FBLA criteria:** [Introduction to Programming guidelines](https://greektrack-fbla-public.s3.us-east-1.amazonaws.com/files/1/High%20School%20Competitive%20Events%20Resources/Individual%20Guidelines/Presentation%20Events/Introduction-to-Programming.pdf).
- **Menu reference:** [Dino Boba pickup menu on Chowbus](https://pos.chowbus.com/online-ordering/store/dino-bob-cranford/21199).
- **Sales tax reference:** [New Jersey Division of Taxation](https://nj.gov/treasury/taxation/salestax.shtml).
- **Location link:** [Google Maps](https://www.google.com/maps/search/?api=1&query=16+North+Avenue+West+Cranford+NJ+07016).
- **Artwork and initial code:** The boba illustration and initial website/code draft were generated with OpenAI ChatGPT. Menu facts and prices were checked against the cited pickup menu.
