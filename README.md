# DinoBoba Go

DinoBoba Go is a student project for ordering bubble tea for pickup from a local Cranford, New Jersey business. Customers can browse and customize drinks, check prices and availability, place orders, and track or cancel eligible orders. Staff can manage orders, inventory, sales reports, and feedback.

## Run locally

1. Open the project folder in VS Code.
2. Open **Terminal > New Terminal**.
3. Start the server:

   ```sh
   node server.js
   ```

4. Visit [http://localhost:8000](http://localhost:8000).

The demo staff passphrase is `dino-demo`. Press `Ctrl+C` in the terminal to stop the server.

## Features

### Customer

- Browse, search, filter, and sort the menu.
- Customize drinks with available sizes, sweetness, ice, and up to three toppings.
- Manage a shopping bag and see item prices, tax, and order total.
- Check the order against a budget and current inventory.
- Place pickup orders, track orders on the same device, and cancel orders whos status is still **Received**.
- Use the menu guide for common questions. It follows predefined rules and is not an AI chatbot.

### Staff

Open `/staff` and enter the passphrase to use the dashboard.

- View and update order statuses through **Received**, **Preparing**, **Ready**, and **Completed**, and cancel orders when needed.
- Update menu prices, stock, and availability, or add menu items.
- Review paid, completed sales by date range and category; group results by product, category, or day, and export them to CSV.
- Review customer ratings and feedback.

## Project files

| File | What it contains |
|---|---|
<<<<<<< HEAD
| `menu.js` | Menu items, prices, and customization options. |
| `server.js` | HTTP server, API routes, and staff authentication. |
| `store.js` | Ordering, pricing, inventory, feedback, and reporting logic. |
| `database.js` | SQLite setup, tables, and database operations. |
| `public/index.html`, `public/shop.js` | Customer storefront and behavior. |
| `public/staff.html`, `public/staff.js` | Staff dashboard and behavior. |
| `public/shared.js`, `public/styles.css` | Shared browser helpers and site styling. |
| `public/hero.webp` | Storefront hero illustration. |
| `tests/server.test.js` | Automated server and application tests. |
=======
| `menu.js` | Defines menu products, categories, prices, availability, toppings, sweetness levels, and ice options. |
| `server.js` | Creates the HTTP server, serves browser files, handles requests, authenticates staff, and routes API calls. |
| `store.js` | Implements order validation, customization pricing, inventory updates, order tracking, staff actions, feedback, and sales reporting. |
| `database.js` | Sets up the SQLite database and manages database transactions. |
| `public/index.html` | Defines the customer storefront structure. |
| `public/shop.js` | Handles customer interactions on the storefront. |
| `public/staff.html` | Defines the staff dashboard structure. |
| `public/staff.js` | Implements staff sign-in, order management, inventory editing, sales reports, and feedback review. |
| `public/shared.js` | Provides reusable browser functions for API requests, input conversion, formatting, dialogs, and browser storage. |
| `public/styles.css` | Controls the appearance and layout of the website. |
| `public/hero.webp` | Contains the generated hero illustration displayed on the storefront. |
| `tests/server.test.js` | Runs automated tests against the HTTP server, ordering rules, inventory, reports, and other application behavior. |
>>>>>>> 416eacf2e3ad947d18eb61f7c911b1aa24af8817

## Built with

<<<<<<< HEAD
The project uses Node.js built-in modules, SQLite via `node:sqlite`, and browser features such as Fetch and local storage.
=======
### Data structures and programming concepts

- Variables store values such as prices, quantities, and budgets.
- Arrays store menu items and drinks in the shopping bag.
- Objects store individual drink customizations and order details.
- Maps track the total quantity requested for each drink.
- Local storage saves the customer's bag and recent order access codes.
- SQLite stores orders, inventory, and customer feedback.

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
>>>>>>> 416eacf2e3ad947d18eb61f7c911b1aa24af8817

- [Node.js 24 documentation](https://nodejs.org/docs/latest-v24.x/api/)
- [Node.js test runner](https://nodejs.org/docs/latest-v24.x/api/test.html)
- [SQLite documentation](https://www.sqlite.org/docs.html)

## Sources and credit

The menu names and base prices are based on the [Dino Boba pickup menu on Chowbus](https://pos.chowbus.com/online-ordering/store/dino-bob-cranford/21199). Other business references: [Dino Boba on Uber Eats](https://www.ubereats.com/store/dino-boba/W8ya1qkIWbK3b9wg8WMFjQ) and [business location on Google Maps](https://www.google.com/maps/search/?api=1&query=16+North+Avenue+West+Cranford+NJ+07016).

<<<<<<< HEAD
DinoBoba Go is an independent student project for educational and demonstration purposes. It is not an official Dino Boba website or ordering service and is not sponsored or endorsed by the business. The business name, branding, and official logos belong to their respective owners. Menu details and prices may change. OpenAI ChatGPT was used to generate the boba illustrations.
=======
### Branding and attribution

DinoBoba Go is an independent student project created for FBLA's Introduction to Programming competition. Menu items and prices were obtained from Dino Boba's public pickup menu. This project is for demonstration purposes only.

The name **Dino Boba** is used to identify the local business whose menu and business information we used for this project. Dino Boba retains ownership of its name and branding and has given us permission to use its name, logo, and menu for this project.

The menu names, product information, and base prices are referenced from the publicly available pickup menu linked above. They are included for educational demonstration and may change over time.

**AI-generated artwork:** OpenAI ChatGPT was used to generate missing boba illustrations.
>>>>>>> 416eacf2e3ad947d18eb61f7c911b1aa24af8817
