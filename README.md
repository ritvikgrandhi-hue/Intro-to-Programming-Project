# DinoBoba Go

DinoBoba Go is a digital pickup-ordering system for a local bubble tea business in Cranford, New Jersey.

Customers can browse the menu, customize drinks, check availability, calculate prices, set a budget, place pickup orders, and track or cancel eligible orders. Staff can manage the pickup queue, update menu items and inventory, and review sales reports and customer feedback.

## Run the program

1. Open the project folder in VS Code.
2. Open **Terminal → New Terminal**.
3. Run:

   ```
   node server.js
   ```

4. Open [http://localhost:8000](http://localhost:8000)

The local demo staff passphrase is `dino-demo`.

To stop the server, press `Control+C` in the terminal.


## Customer features

- Menu browsing: Browse menu items, search by name, filter by category, and sort by price or name. Sold-out products remain visible.
- Customization: Select available drink sizes, sweetness levels, ice levels, and up to three toppings per drink.
- Shopping bag: Add products, adjust quantities, remove items, and review the order before checkout.
- Price calculation: View item prices, customization charges, sales tax, and the final total. Prices and tax calculations use whole cents.
- Budget validation: Enter a budget and see how much the order exceeds it.
- Inventory validation: The system checks product availability before accepting an order.
- Pickup checkout: Enter pickup details and confirm the order.
- Order tracking: Use the Orders Tab to look at orders taken on your device.
- Order cancellation: Customers can cancel an order while its status is still 'Received'.
- Menu guide: Ask questions about pickup, customization, tracking, delivery, and available products within a budget. The guide uses predefined rules and is not an AI chatbot.

## Staff features

The staff dashboard is available at `/staff` and is available after putting in the passkey.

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
| `database.js` | Sets up the SQLite database and manages database transactions. |
| `public/index.html` | Defines the customer storefront structure. |
| `public/shop.js` | Handles customer interactions on the storefront. |
| `public/staff.html` | Defines the staff dashboard structure. |
| `public/staff.js` | Implements staff sign-in, order management, inventory editing, sales reports, and feedback review. |
| `public/shared.js` | Provides reusable browser functions for API requests, input conversion, formatting, dialogs, and browser storage. |
| `public/styles.css` | Controls the appearance and layout of the website. |
| `public/hero.webp` | Contains the generated hero illustration displayed on the storefront. |
| `tests/server.test.js` | Runs automated tests against the HTTP server, ordering rules, inventory, reports, and other application behavior. |

## How the program works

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

- [Node.js 24 documentation](https://nodejs.org/docs/latest-v24.x/api/)
- [Node.js test runner](https://nodejs.org/docs/latest-v24.x/api/test.html)
- [SQLite documentation](https://www.sqlite.org/docs.html)

### External information and references

- **Menu information and base prices:** [Dino Boba's Cranford pickup menu on Chowbus](https://pos.chowbus.com/online-ordering/store/dino-bob-cranford/21199)
- **Additional delivery reference:** [Dino Boba on Uber Eats](https://www.ubereats.com/store/dino-boba/W8ya1qkIWbK3b9wg8WMFjQ)
- **Business location:** [Dino Boba on Google Maps](https://www.google.com/maps/search/?api=1&query=16+North+Avenue+West+Cranford+NJ+07016)

### Branding and attribution

DinoBoba Go is an independent student project created for FBLA's Introduction to Programming competition. Menu items and prices were obtained from Dino Boba's public pickup menu. This project is for demonstration purposes only.

The name **Dino Boba** is used to identify the local business whose menu and business information we used for this project. Dino Boba retains ownership of its name and branding and has given us permission to use its name, logo, and menu for this project.

The menu names, product information, and base prices are referenced from the publicly available pickup menu linked above. They are included for educational demonstration and may change over time.

**AI-generated artwork:** OpenAI ChatGPT was used to generate missing boba illustrations.
