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
| `menu.js` | Menu items, prices, and customization options. |
| `server.js` | HTTP server, API routes, and staff authentication. |
| `store.js` | Ordering, pricing, inventory, feedback, and reporting logic. |
| `database.js` | SQLite setup, tables, and database operations. |
| `public/index.html`, `public/shop.js` | Customer storefront and behavior. |
| `public/staff.html`, `public/staff.js` | Staff dashboard and behavior. |
| `public/shared.js`, `public/styles.css` | Shared browser helpers and site styling. |
| `public/hero.webp` | Storefront hero illustration. |
| `tests/server.test.js` | Automated server and application tests. |

## Built with

The project uses Node.js built-in modules, SQLite via `node:sqlite`, and browser features such as Fetch and local storage.

- [Node.js 24 documentation](https://nodejs.org/docs/latest-v24.x/api/)
- [Node.js test runner](https://nodejs.org/docs/latest-v24.x/api/test.html)
- [SQLite documentation](https://www.sqlite.org/docs.html)

## Sources and credit

The menu names and base prices are based on the [Dino Boba pickup menu on Chowbus](https://pos.chowbus.com/online-ordering/store/dino-bob-cranford/21199). Other business references: [Dino Boba on Uber Eats](https://www.ubereats.com/store/dino-boba/W8ya1qkIWbK3b9wg8WMFjQ) and [business location on Google Maps](https://www.google.com/maps/search/?api=1&query=16+North+Avenue+West+Cranford+NJ+07016).

DinoBoba Go is an independent student project for educational and demonstration purposes. It is not an official Dino Boba website or ordering service and is not sponsored or endorsed by the business. The business name, branding, and official logos belong to their respective owners. Menu details and prices may change. OpenAI ChatGPT was used to generate the boba illustrations.
