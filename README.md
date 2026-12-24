# DinoBoba Go

DinoBoba Go is a digital pickup-ordering system for a local bubble tea business in Cranford, New Jersey.

Customers can browse the menu, customize drinks, check availability, calculate prices, set a budget, place pickup orders, and track or cancel eligible orders. Staff can manage the pickup queue, update menu items and inventory, and review sales reports and customer feedback.

## Run the program

**Requirements:** Node.js
1. Open the project folder in VS Code.
2. Open **Terminal → New Terminal**.
3. Run:

   ```bash
   node server.js
   ```

4. Open [http://localhost:8000](http://localhost:8000) to access the customer storefront.
5. Open [http://localhost:8000/staff](http://localhost:8000/staff) to access the staff dashboard.

The local demo staff passphrase is `dino-demo`.

To stop the server, press `Control+C` in the terminal.

The demo database is stored in `data/demo.sqlite3`. The program creates the database and its tables when it starts.

## Customer features

| Feature | Description |
|---|---|
| Menu browsing | Browse drinks and croffles, search by name, filter by category, and sort by price or name. Sold-out products remain visible. |
| Customization | Select available drink sizes, sweetness levels, ice levels, and up to three toppings per drink. |
| Shopping bag | Add products, adjust quantities, remove items, and review the order before checkout. |
| Price calculation | View item prices, customization charges, sales tax, and the final total. Prices and tax calculations use whole cents. |
| Budget validation | Enter a budget and see how much the order exceeds it, if applicable. |
| Inventory validation | The system checks product availability and stock before accepting an order. |
| Pickup checkout | Enter pickup details, choose a pickup time, and confirm the order. |
| Order tracking | Use the access code on the receipt or a recent order saved in the browser to retrieve order status. |
| Order cancellation | Customers can cancel an order while its status is still **Received**. |
| Menu guide | Ask questions about pickup, customization, tracking, delivery, and available products within a budget. The guide uses predefined rules and current menu data; it is not an AI chatbot. |
## Staff features

The staff dashboard is available at `/staff`.

| Feature | Description |
|---|---|
| Staff sign-in | Authenticate with the staff passphrase before accessing dashboard functions. |
| Order queue | View orders, filter by status, and refresh the queue. |
| Order management | Move orders through **Received**, **Preparing**, **Ready**, and **Completed**. Staff can also cancel orders. |
| Payment tracking | Mark an order completed after payment is received at pickup. |
| Inventory management | Search menu items, edit prices and stock, change availability, and add menu items. |
| Sales reports | Filter completed, paid orders by date range and product category. |
| Report grouping | Group sales by product, category, or day. |
| Feedback reports | Review customer ratings, topics, comments, and rating counts over a selected date range. |

## Project organization

| File | Purpose |
|---|---|
| `menu.js` | Defines menu products, categories, prices, availability, toppings, sweetness levels, and ice options. |
| `server.js` | Creates the HTTP server, serves browser files, handles requests, authenticates staff, and routes API calls. |
| `store.js` | Implements order validation, customization pricing, inventory updates, order tracking, staff actions, feedback, and sales reporting. |
| `database.js` | Creates SQLite tables, prepares reusable SQL statements, manages transactions, and initializes inventory. |
| `public/index.html` | Defines the customer storefront structure. |
| `public/shop.js` | Implements menu browsing, customization, the shopping bag, checkout, order tracking, the menu guide, and customer feedback. |
| `public/staff.html` | Defines the staff dashboard structure. |
| `public/staff.js` | Implements staff sign-in, order management, inventory editing, sales reports, and feedback review. |
| `public/shared.js` | Provides reusable browser functions for API requests, input conversion, formatting, dialogs, and browser storage. |
| `public/styles.css` | Contains the website's layout, styling, responsive design, and visual elements. |
| `public/hero.webp` | Contains the generated hero illustration displayed on the storefront. |
| `tests/server.test.js` | Runs automated tests against the HTTP server, ordering rules, inventory, reports, and other application behavior. |

## How the program works

### Data structures and programming concepts

The project uses several programming concepts throughout its implementation:

- **Arrays:** Store menu products, categories, toppings, and individual order lines.
- **Maps:** Organize product lookups, track requested quantities during checkout, and group sales report results.
- **Functions:** Separate tasks such as pricing, validation, database operations, and request handling into reusable sections.
- **Conditionals:** Check product availability, validate customer input, enforce order rules, and determine order status.
- **Loops:** Process menu products, order lines, inventory records, and report results.
- **SQLite:** Stores products, inventory, orders, feedback, staff sessions, and request limits between application runs.

### Order pricing and validation

When a customer requests a price quote, `server.js` sends the request to `Store.quote()` in `store.js`.

The quote process:

1. Checks that the submitted order contains valid items.
2. Looks up each product using its product ID.
3. Checks product availability and stock.
4. Adds together quantities for the same product, even when the customer selected different customizations.
5. Validates sizes, sweetness, ice levels, and toppings.
6. Calculates each order line and the subtotal.
7. Calculates sales tax and the final total.
8. Checks the total against the customer's budget.

### Database structure

The application uses SQLite through Node.js's built-in `node:sqlite` module.

| Table | Information stored |
|---|---|
| `products` | Product information, stock quantities, and availability. |
| `orders` | Order access-code hashes, pickup details, status, timestamps, and receipts. |
| `feedback` | Customer ratings, topics, comments, and submission dates. |
| `staff_sessions` | Hashed staff session tokens and expiration times. |
| `rate_limits` | Request counts and expiration times used to limit repeated requests. |

### Sales reports

The reporting system processes completed orders and groups receipt line totals according to the selected option:

- **Product:** Groups sales by individual menu item.
- **Category:** Groups sales by menu category.
- **Day:** Groups sales by date.

Reports can be filtered by date range and category. The same filters are used when exporting the report to CSV.

Customer feedback is also summarized by date range, with rating counts and individual responses displayed separately.

## Templates, libraries, and external resources

### Templates and libraries

| Type | Resources |
|---|---|
| Templates | Custom HTML and CSS written for the project. No third-party website templates are used. |
| Server libraries | Node.js built-in modules: `node:http`, `node:crypto`, `node:fs`, `node:fs/promises`, `node:path`, and `node:sqlite`. |
| Test libraries | Node.js built-in modules: `node:test`, `node:assert/strict`, `node:events`, and `node:os`. |
| Browser features | Fetch API, browser local storage, native HTML dialogs, and JavaScript internationalization features. |
| Database | SQLite through Node.js's built-in `node:sqlite` module. |

Official documentation:

- [Node.js 24 documentation](https://nodejs.org/docs/latest-v24.x/api/)
- [Node.js test runner](https://nodejs.org/docs/latest-v24.x/api/test.html)
- [SQLite documentation](https://www.sqlite.org/docs.html)

### External information and references

- **Menu information and base prices:** [Dino Boba's Cranford pickup menu on Chowbus](https://pos.chowbus.com/online-ordering/store/dino-bob-cranford/21199)
- **Additional delivery reference:** [Dino Boba on Uber Eats](https://www.ubereats.com/store/dino-boba/W8ya1qkIWbK3b9wg8WMFjQ)
- **Business location:** [Dino Boba on Google Maps](https://www.google.com/maps/search/?api=1&query=16+North+Avenue+West+Cranford+NJ+07016)

### Branding and attribution

DinoBoba Go is an independent student project created for educational and demonstration purposes. It is not an official Dino Boba website or ordering service, and it is not sponsored or endorsed by Dino Boba.

The name **Dino Boba** is used to identify the local business whose publicly available menu and business information informed this project. The business name, its branding, and any official logos remain the property of their respective owner(s), and they gave us explicit permission .

The menu names, product information, and base prices are referenced from the publicly available pickup menu linked above. They are included for educational demonstration and may change over time.

**AI-generated artwork:** OpenAI ChatGPT was used to generate missing boba illustrations.
