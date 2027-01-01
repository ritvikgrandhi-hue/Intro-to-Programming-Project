// Storefront behavior. The browser manages the bag and the server confirms orders.
// Reading guide: menu, product choices, bag and checkout, receipts, then the menu guide.
import {
  api,
  centsFromInput,
  displayDate,
  escapeHTML,
  formError,
  get,
  lineOptions,
  money,
  options,
  readLocal,
  showDialog,
  toast,
  writeLocal
} from "/shared.js";

// Keep the bag and this browser's saved order receipts across refreshes.
let catalog;
let category = "All";
let cart = readLocal("dino-cart", []);
let budget = readLocal("dino-budget", null);
// Keep a private key so retrying checkout cannot create a duplicate order.
let checkoutKey = readLocal("dino-pending", null);
let savedOrders = readLocal("dino-orders", []);
if (!Array.isArray(savedOrders)) savedOrders = [];
const oldLastOrderKey = readLocal("dino-last-order", null);
let oldOrderWasSaved = false;
for (const order of savedOrders) {
  if (order && order.request_key === oldLastOrderKey) oldOrderWasSaved = true;
}
if (oldLastOrderKey && !oldOrderWasSaved) {
  savedOrders.push({ request_key: oldLastOrderKey });
  writeLocal("dino-orders", savedOrders);
}
let cartRevision = 0;
const featuredProducts = [
  "Signature Black Milk Tea",
  "Passion Fruit & Lemon Green Tea",
  "Taro Milk Tea",
  "Brown Sugar Milk"
];
const pngProductIds = [5, 16, 25, 26, 42];

function refreshBadge() {
  let itemCount = 0;
  for (const line of cart) itemCount += line.quantity;
  get("#cart-count").textContent = itemCount;
}

// MENU

function updateCart(newCart) {
  cart = newCart;
  checkoutKey = null;
  cartRevision += 1;
  writeLocal("dino-cart", cart);
  writeLocal("dino-pending", checkoutKey);
  refreshBadge();
}

async function loadCatalog() {
  catalog = await api("/api/menu");
  const categoryNames = ["All", ...catalog.categories];
  let categoryButtons = "";
  for (const name of categoryNames) {
    const isSelected = name === category;
    categoryButtons += `<button type="button" aria-pressed="${isSelected}" data-category="${escapeHTML(name)}">${escapeHTML(name)}</button>`;
  }
  get("#categories").innerHTML = categoryButtons;

  renderMenu();
}

function productImage(product) {
  const extension = pngProductIds.includes(product.id) ? "png" : "jpg";

  return `<div class="product-art" aria-hidden="true">
    <img class="menu-photo" src="/menu-images/${product.id}.${extension}" alt="" loading="lazy">
  </div>`;
}

function renderProductCard(product) {
  // Only show order button when item is available or in stock
  const canOrder = product.available && product.stock > 0;
  // Food can be added right away
  // For drinks and other items you need add options
  const actionLabel = product.modifiers === "food" ? "Add" : "Customize";
  const actionButton = canOrder
    ? `<button type="button" class="button subtle" aria-label="${actionLabel} ${escapeHTML(product.name)}" data-product="${product.id}">
        ${actionLabel} <span aria-hidden="true">+</span>
      </button>`
    : '<span class="sold-out">Sold out</span>';

  // Keep product names and descriptions from being treated like HTML objects
  return `<article class="product-card">
    ${productImage(product)}
    <div class="product-copy">
      <h3>${escapeHTML(product.name)}</h3>
      <p>${escapeHTML(product.description)}</p>
      <div class="product-foot">
        <span class="price">${money(product.price)}</span>
        ${actionButton}
      </div>
    </div>
  </article>`;
}

// Displays menu
function renderMenu() {
  if (!catalog) return;
  // Gets search and sorting options from input
  const searchText = get("#search").value.trim().toLowerCase();
  const sortOrder = get("#sort").value;
  const results = [];
  // Keep products that match search or category
  for (const product of catalog.products) {
    const matchesCategory = category === "All" || product.category === category;
    const searchableText = `${product.name} ${product.description} ${product.category}`.toLowerCase();
    if (matchesCategory && searchableText.includes(searchText)) results.push(product);
  }
  // Arrange products according to sort
  if (sortOrder === "low") {
    results.sort(function (a, b) { return a.price - b.price; });
  } else if (sortOrder === "high") {
    results.sort(function (a, b) { return b.price - a.price; });
  } else if (sortOrder === "name") {
    results.sort(function (a, b) { return a.name.localeCompare(b.name); });
  } else if (sortOrder === "menu" && category === "All") {
    results.sort(function (a, b) { return menuPosition(a) - menuPosition(b); });
  }

  // How many of the matching products are still in stock.
  let availableCount = 0;
  for (const product of results) {
    if (product.available && product.stock > 0) availableCount += 1;
  }
  // Update availability label.
  const resultCount = `${results.length} ${results.length === 1 ? "item" : "items"}`;
  get("#results-label").textContent = availableCount === results.length
    ? resultCount
    : `${resultCount} · ${availableCount} available`;
  // Turn the matching products into cards.
  let cards = "";
  for (const product of results) cards += renderProductCard(product);
  get("#menu-grid").innerHTML = cards || '<p class="empty-panel">No matches. Try a different search or category.</p>';
}

// Keep the featured drinks first when showing menu.
function menuPosition(product) {
  const position = featuredProducts.indexOf(product.name);
  return position === -1 ? featuredProducts.length : position;
}

function getProduct(productId) {
  for (const product of catalog.products) {
    if (product.id === productId) return product;
  }
  return undefined;
}

// PRODUCT CUSTOMIZATION

// Use the same form when adding a drink or editing an existing bag line.
function customizeProduct(productId, cartIndex = null) {
  const product = getProduct(productId);
  if (!product) return;

  const existingLine = cartIndex === null ? {} : cart[cartIndex];
  const isFood = product.modifiers === "food";
  let toppingOptions = "";
  for (const [name, price] of Object.entries(catalog.toppings)) {
    const isChecked = existingLine.toppings?.includes(name) ? " checked" : "";
    toppingOptions += `<label>
      <input type="checkbox" name="topping" value="${escapeHTML(name)}"${isChecked}>
      ${escapeHTML(name)} +${money(price)}
    </label>`;
  }

  const sizeOptions = product.large
    ? `<label>Size
        <select name="size">
          <option>Regular</option>
          <option value="Large"${existingLine.size === "Large" ? " selected" : ""}>
            Large (+${money(catalog.large_price)})
          </option>
        </select>
      </label>`
    : "";
  const drinkOptions = product.modifiers === "drink"
    ? `<div class="fields">
        <label>Sweetness<select name="sugar">${options(catalog.sugar, existingLine.sugar)}</select></label>
        <label>Ice<select name="ice">${options(catalog.ice, existingLine.ice)}</select></label>
      </div>`
    : "";
  const toppingsSection = isFood
    ? ""
    : `<fieldset>
        <legend>Toppings <span class="small">(up to 3)</span></legend>
        <div class="check-list">${toppingOptions}</div>
      </fieldset>`;

  showDialog(product.name, `<form id="customize" class="form-stack">
    <p class="muted">${escapeHTML(product.description)}</p>
    ${product.stock > 0 && product.stock <= 3 ? `<p class="sold-out">Only ${product.stock} left</p>` : ""}
    <div class="fields">
      ${sizeOptions}
      <label>Quantity
        <input type="number" name="quantity" min="1" max="20" value="${existingLine.quantity || 1}" required>
      </label>
    </div>
    ${drinkOptions}
    ${toppingsSection}
    <p class="small">For allergies or dietary questions, check with the shop before ordering.</p>
    <p class="form-error" role="alert"></p>
    <button type="submit" class="button plum">
      <span>${cartIndex === null ? "Add to bag" : "Save changes"}</span>
      <strong id="item-total">${money(product.price)}</strong>
    </button>
  </form>`);

  const form = get("#customize");

  function readFormLine() {
    const formData = new FormData(form);

    return {
      id: productId,
      quantity: Number(formData.get("quantity")),
      size: formData.get("size") || "Regular",
      sugar: formData.get("sugar") || "",
      ice: formData.get("ice") || "",
      toppings: formData.getAll("topping")
    };
  }

  function updateItemTotal() {
    const line = readFormLine();
    const total = getUnitPrice(product, line) * (line.quantity || 0);

    get("#item-total").textContent = money(total);
  }

  form.addEventListener("input", updateItemTotal);
  updateItemTotal();

  form.onsubmit = function (event) {
    event.preventDefault();
    const line = readFormLine();
    const otherLines = [];
    let reservedQuantity = 0;
    for (let index = 0; index < cart.length; index += 1) {
      if (index === cartIndex) continue;
      otherLines.push(cart[index]);
      if (cart[index].id === productId) reservedQuantity += cart[index].quantity;
    }

    if (line.toppings.length > 3) return formError(form, "Choose up to three toppings per drink.");

    if (!product.available || line.quantity + reservedQuantity > product.stock) {
      const remaining = product.available ? Math.max(0, product.stock - reservedQuantity) : 0;
      return formError(form, `There are ${remaining} more available for this bag.`);
    }

    let totalQuantity = line.quantity;
    for (const otherLine of otherLines) totalQuantity += otherLine.quantity;
    if (otherLines.length >= 20 || totalQuantity > 30) {
      return formError(form, "Your bag can hold up to 20 lines and 30 total items.");
    }

    if (cartIndex === null) {
      updateCart([...cart, line]);
      get("#dialog").close();
      toast(`Added ${product.name} to your bag.`);
    } else {
      const updatedCart = [];
      for (let index = 0; index < cart.length; index += 1) {
        updatedCart.push(index === cartIndex ? line : cart[index]);
      }
      updateCart(updatedCart);
      openBag();
    }
  };
}

function getUnitPrice(product, line) {
  let price = product ? product.price : 0;
  if (line.size === "Large") price += catalog.large_price;
  for (const topping of line.toppings) {
    price += catalog.toppings[topping] || 0;
  }
  return price;
}

// Show an instant estimate while the customer edits the bag.
function getEstimatedTotals() {
  let subtotal = 0;
  for (const line of cart) {
    const product = getProduct(line.id);
    const lineTotal = getUnitPrice(product, line) * line.quantity;
    subtotal += lineTotal;
  }
  const tax = Math.floor((subtotal * catalog.tax + 50000) / 100000);

  return { subtotal, tax, total: subtotal + tax };
}

function renderTotals(receipt) {
  return `<div class="row"><span>Subtotal</span><span>${money(receipt.subtotal)}</span></div>
    <div class="row">
      <span>Sales tax (${(catalog.tax / 1000).toFixed(3)}%)</span>
      <span>${money(receipt.tax)}</span>
    </div>
    <div class="row total-row">
      <span>Total</span>
      <span>${money(receipt.total)}</span>
    </div>`;
}

// BAG AND CHECKOUT

function renderBagLine(line, index) {
  const product = getProduct(line.id);
  const productName = product?.name || "Unavailable item";
  const lineTotal = getUnitPrice(product, line) * line.quantity;
  const editButton = product
    ? `<button type="button" data-edit="${index}" aria-label="Edit ${escapeHTML(product.name)}">Edit</button>`
    : "";

  return `<div class="bag-line">
    <div class="row">
      <strong>${line.quantity} × ${escapeHTML(productName)}</strong>
      <span class="price">${money(lineTotal)}</span>
    </div>
    <p class="small">${escapeHTML(lineOptions(line))}</p>
    <div class="bag-actions">
      ${editButton}
      <button type="button" data-remove="${index}" aria-label="Remove ${escapeHTML(productName)}">Remove</button>
    </div>
  </div>`;
}

function openBag() {
  if (!catalog) return toast("The menu is still loading.");

  if (!cart.length) {
    showDialog("Your bag", '<p>Your bag is empty. Add a drink or a croffle to get started.</p>');
    return;
  }
  let bagLines = "";
  for (let index = 0; index < cart.length; index += 1) {
    bagLines += renderBagLine(cart[index], index);
  }
  const currentBudget = budget ? (budget / 100).toFixed(2) : "";

  showDialog("Your bag", `<div class="stack">
    ${bagLines}
    <form id="bag-form" class="form-stack">
      <label>Budget in dollars <span class="small">(optional · includes tax)</span>
        <input id="budget" inputmode="decimal" maxlength="8" placeholder="e.g. 15.00" value="${currentBudget}">
      </label>
      <div>${renderTotals(getEstimatedTotals())}</div>
      <p id="budget-note" class="small" role="status"></p>
      <p class="form-error" role="alert"></p>
      <button type="submit" class="button plum">Continue to checkout</button>
    </form>
  </div>`);

  const form = get("#bag-form");
  const budgetInput = get("#budget");
  const budgetNote = get("#budget-note");

  function updateBudgetMessage() {
    const budgetText = budgetInput.value.trim();
    const budgetLimit = centsFromInput(budgetText);

    if (!budgetText) {
      budgetNote.textContent = "";
      return;
    }

    if (!budgetLimit || budgetLimit > 100000) {
      budgetNote.textContent = "Enter a budget between $0.01 and $1,000.";
      return;
    }

    const difference = budgetLimit - getEstimatedTotals().total;
    budgetNote.textContent = difference < 0
      ? `Over budget by ${money(-difference)}. Edit your bag or change the budget.`
      : `${money(difference)} left in your budget.`;
  }

  budgetInput.addEventListener("input", updateBudgetMessage);
  updateBudgetMessage();

  get("#dialog").querySelectorAll("[data-edit]").forEach(function (button) {
    const cartIndex = Number(button.dataset.edit);
    button.onclick = function () { customizeProduct(cart[cartIndex].id, cartIndex); };
  });

  get("#dialog").querySelectorAll("[data-remove]").forEach(function (button) {
    button.onclick = function () {
      const cartIndex = Number(button.dataset.remove);
      const updatedCart = [];
      for (let index = 0; index < cart.length; index += 1) {
        if (index !== cartIndex) updatedCart.push(cart[index]);
      }
      updateCart(updatedCart);
      openBag();
    };
  });

  form.onsubmit = async function (event) {
    event.preventDefault();
    const budgetText = budgetInput.value.trim();
    const newBudget = budgetText ? centsFromInput(budgetText) : null;

    if (budgetText && (!newBudget || newBudget > 100000)) {
      return formError(form, "Enter a valid budget or leave it blank.");
    }

    if (newBudget !== budget) {
      checkoutKey = null;
      writeLocal("dino-pending", checkoutKey);
    }

    budget = newBudget;
    writeLocal("dino-budget", budget);
    form.querySelector("button").disabled = true;

    // Ignore a quote if the user closed the bag or changed it while the request was running.
    const startingRevision = cartRevision;

    try {
      const quote = await api("/api/quote", { items: cart, budget });
      const bagIsStillOpen = get("#dialog").open && get("#bag-form") === form;
      const bagHasNotChanged = startingRevision === cartRevision;

      if (!bagIsStillOpen || !bagHasNotChanged) return;
      if (quote.over_budget) {
        return formError(form, `Your order is ${money(quote.over_budget)} over budget.`);
      }

      openCheckout(quote);
    } catch (error) {
      formError(form, error.message);
      if (error.status === 409) loadCatalog().catch(function () {});
    } finally {
      form.querySelector("button").disabled = false;
    }
  };
}

function openCheckout(quote) {
  let orderLines = "";
  for (const line of quote.items) {
    const choices = lineOptions(line);
    const safeChoices = choices ? ` · ${escapeHTML(choices)}` : "";
    orderLines += `<li>${line.quantity} × ${escapeHTML(line.name)}${safeChoices}</li>`;
  }

  showDialog("Pickup details", `<form id="checkout" class="form-stack">
    <p class="muted">Pickup at 16 North Avenue West, Cranford. Pay at pickup.</p>
    <label>Sample pickup name
      <input name="first_name" maxlength="40" placeholder="e.g. Alex" autocomplete="off" required>
    </label>
    <label>Pickup time
      <select name="pickup">${options(catalog.pickup)}</select>
    </label>
    <ul>${orderLines}</ul>
    <div>${renderTotals(quote)}</div>
    <p class="form-error" role="alert"></p>
    <div class="row wrap">
      <button type="button" id="back-to-bag" class="button outline">Back to bag</button>
      <button type="submit" class="button plum">Place pickup order</button>
    </div>
  </form>`);

  const form = get("#checkout");
  get("#back-to-bag").onclick = openBag;

  form.onsubmit = async function (event) {
    event.preventDefault();
    const dialog = get("#dialog");
    const submitButton = form.querySelector("[type=submit]");
    const closeButton = dialog.querySelector(".close");
    const backButton = get("#back-to-bag");
    const preventClosing = function (event) { event.preventDefault(); };

    submitButton.disabled = true;
    closeButton.disabled = true;
    backButton.disabled = true;
    dialog.addEventListener("cancel", preventClosing);

    // Reuse this key if checkout must be retried, so a slow response cannot create duplicates.
    if (!checkoutKey) {
      checkoutKey = Array.from(
        crypto.getRandomValues(new Uint8Array(16)),
        function (number) { return number.toString(16).padStart(2, "0"); }
      ).join("");
      writeLocal("dino-pending", checkoutKey);
    }

    try {
      const customerDetails = Object.fromEntries(new FormData(form));
      const order = await api("/api/orders", {
        ...customerDetails,
        request_key: checkoutKey,
        items: cart,
        budget,
        expected_total: quote.total
      });

      const placedOrderKey = checkoutKey;
      const ordersWithoutDuplicate = [];
      for (const saved of savedOrders) {
        if (saved && saved.request_key !== placedOrderKey) ordersWithoutDuplicate.push(saved);
      }
      savedOrders = ordersWithoutDuplicate;
      savedOrders.push({ id: order.id, request_key: placedOrderKey });
      writeLocal("dino-orders", savedOrders);
      get("#track-order").hidden = false;
      updateCart([]);
      budget = null;
      writeLocal("dino-budget", budget);
      showReceipt(order, placedOrderKey);
      loadCatalog().catch(function () {});
    } catch (error) {
      formError(form, error.message);
      if (error.status === 409) loadCatalog().catch(function () {});
    } finally {
      submitButton.disabled = false;
      closeButton.disabled = false;
      backButton.disabled = false;
      dialog.removeEventListener("cancel", preventClosing);
    }
  };
}

function showReceipt(order, requestKey = null) {
  let receiptLines = "";
  for (const line of order.items) {
    const choices = lineOptions(line);
    let optionsText = "";
    if (choices) optionsText = `<p class="small">${escapeHTML(choices)}</p>`;
    receiptLines += `<li>
      <div class="row">
        <span>${line.quantity} × ${escapeHTML(line.name)}</span>
        <strong>${money(line.line_total)}</strong>
      </div>
      ${optionsText}
    </li>`;
  }

  showDialog("Order received", `<div class="stack">
    <div class="row">
      <strong>Pickup order #${order.id}</strong>
      <span class="tag">${escapeHTML(order.status)}</span>
    </div>

    <p class="small">
      ${escapeHTML(displayDate(order.placed_at))} · ${escapeHTML(order.pickup)}
      · ${order.paid ? "Paid at pickup" : "Pay at pickup"}
    </p>

    <p>16 North Avenue West, Cranford, NJ</p>

    <h3>Order details</h3>
    <ul>${receiptLines}</ul>

    <div>${renderTotals(order)}</div>

    <p class="small">
      Keep this receipt until you collect your order.
    </p>

    <button type="button" class="button plum" id="receipt-done">
      Done
    </button>
    <button type="button" class="button outline" id="receipt-orders">My orders</button>
    ${requestKey ? '<button type="button" class="button outline" id="receipt-refresh">Refresh status</button>' : ""}
  </div>`);

  get("#receipt-done").onclick = function () { get("#dialog").close(); };
  get("#receipt-orders").onclick = openMyOrders;
  if (requestKey) {
    get("#receipt-refresh").onclick = async function () {
      try {
        showReceipt(await api("/api/order/track", { request_key: requestKey }), requestKey);
      } catch (error) {
        toast(error.message);
      }
    };
  }
}

// SAVED ORDERS

async function openMyOrders() {
  if (!savedOrders.length) return;
  try {
    const results = [];
    for (const saved of savedOrders) {
      const order = await api("/api/order/track", { request_key: saved.request_key });
      results.push({ request_key: saved.request_key, order });
    }
    results.sort(function (a, b) { return b.order.placed_at - a.order.placed_at; });
    let orderCards = "";
    for (let index = 0; index < results.length; index += 1) {
      const order = results[index].order;
      orderCards += `<article class="order-card stack">
        <div class="row"><strong>Order #${order.id}</strong><span class="tag">${escapeHTML(order.status)}</span></div>
        <p>${escapeHTML(displayDate(order.placed_at))} · ${escapeHTML(order.pickup)}</p>
        <strong>${money(order.total)}</strong>
        <button type="button" class="button outline" data-saved-order="${index}">View receipt</button>
      </article>`;
    }
    showDialog("My orders", `<div class="stack">
      <p>Orders saved on this device.</p>
      ${orderCards}
    </div>`);
    get("#dialog").querySelectorAll("[data-saved-order]").forEach(function (button) {
      button.onclick = function () {
        const selectedOrder = results[Number(button.dataset.savedOrder)];
        showReceipt(selectedOrder.order, selectedOrder.request_key);
      };
    });
  } catch (error) {
    toast(error.message);
  }
}

const helpPrompts = [
  "How does pickup work?",
  "What can I get under $8?",
  "Can I customize my drink?",
  "Can I cancel my order?"
];

// MENU GUIDE

// Answer common pickup questions and suggest in-stock items for budget questions.
function answerQuestion(question) {
  const query = question.toLowerCase().replaceAll("’", "'");
  // Find a number after phrases like "under $8" or "budget 8".
  const priceMatch = query.match(/(?:\$\s*|under\s+|budget\s*(?:of\s*)?|less than\s+)(\d+(?:\.\d{1,2})?)/);
  if (priceMatch && catalog) {
    const budgetLimit = centsFromInput(priceMatch[1]);
    let requestedCategory = "";
    for (const name of catalog.categories) {
      if (query.includes(name.toLowerCase())) {
        requestedCategory = name;
        break;
      }
    }

    const availableProducts = [];
    for (const product of catalog.products) {
      const matchesCategory = !requestedCategory || product.category === requestedCategory;
      const isInStock = product.available && product.stock > 0;
      const tax = Math.floor((product.price * catalog.tax + 50000) / 100000);
      const fitsBudget = product.price + tax <= budgetLimit;
      if (matchesCategory && isInStock && fitsBudget) availableProducts.push(product);
    }

    availableProducts.sort(function (first, second) { return first.price - second.price; });

    if (!availableProducts.length) {
      return "There are no matching items within that budget. Try a higher amount or another category.";
    }

    let suggestions = "";
    const suggestionCount = Math.min(availableProducts.length, 5);
    for (let index = 0; index < suggestionCount; index += 1) {
      const product = availableProducts[index];
      const tax = Math.floor((product.price * catalog.tax + 50000) / 100000);
      if (index > 0) suggestions += ", ";
      suggestions += `${product.name} (${money(product.price + tax)})`;
    }

    return `Options within that budget, including tax before toppings: ${suggestions}.`;
  }
  if (/cancel|track|status|already placed|my order/.test(query)) {
    return "For questions about an existing order, contact Dino Boba directly.";
  }
  if (/allerg|vegan|dairy|caffeine|gluten|halal/.test(query)) {
    return "Please check directly with Dino Boba about ingredients and cross-contact before ordering. Call (732) 925-9698.";
  }
  if (/deliver/.test(query)) {
    return "DinoBoba currently supports pickup orders only.";
  }
  if (/custom|topping|ice|sweet|size/.test(query)) {
    return "Select Customize to see the options for that drink. Drink options can include size, ice, sweetness and up to three toppings.";
  }
  if (/budget|price|cost|cheap/.test(query)) {
    return "Enter a budget in your bag to check your total with tax and toppings. You can also ask me a question like ‘What milk tea can I get under $8?’";
  }
  if (/pickup|pick up|hour|where|when|pay/.test(query)) {
    return "Choose a pickup time at checkout and pay at 16 North Avenue West, Cranford. Listed online pickup hours are 11 AM–9 PM Eastern daily.";
  }
  if (/sold out|stock|unavailable/.test(query)) {
    return "Sold-out items stay visible in the menu. Your bag and final order also check the available quantity.";
  }

  let product;
  if (catalog) {
    for (const item of catalog.products) {
      if (query.includes(item.name.toLowerCase())) {
        product = item;
        break;
      }
    }
  }
  if (product) {
    const availability = product.available && product.stock
      ? "It is available for pickup."
      : "It is currently unavailable for pickup.";

    return `${product.name} starts at ${money(product.price)}. ${availability}`;
  }

  return "Try asking about pickup, customization, cancellations, or something under a certain price.";
}

function openHelp() {
  let promptButtons = "";
  for (const prompt of helpPrompts) {
    promptButtons += `<button type="button" class="button subtle" data-question="${escapeHTML(prompt)}">${escapeHTML(prompt)}</button>`;
  }
  showDialog("Ask the menu guide", `<form class="form-stack" id="help-form">
    <div class="chips">${promptButtons}</div>
    <label>Your question
      <input name="question" placeholder="e.g. Do you have drinks under $7?" maxlength="150" required>
    </label>
    <button class="button plum">Ask</button>
    <p id="answer" class="help-answer" role="status">Choose a question or type your own.</p>
  </form>`);

  const form = get("#help-form");
  form.onsubmit = function (event) {
    event.preventDefault();
    get("#answer").textContent = answerQuestion(new FormData(form).get("question"));
  };

  form.querySelectorAll("[data-question]").forEach(function (button) {
    button.onclick = function () {
      form.elements.question.value = button.dataset.question;
      form.requestSubmit();
    };
  });
}

get("#categories").addEventListener("click", function (event) {
  const button = event.target.closest("[data-category]");
  if (!button) return;

  category = button.dataset.category;
  get("#categories").querySelectorAll("button").forEach(function (choice) {
    choice.setAttribute("aria-pressed", choice === button);
  });
  renderMenu();
});

get("#menu-grid").addEventListener("click", function (event) {
  const button = event.target.closest("[data-product]");
  if (button) customizeProduct(Number(button.dataset.product));
});

get("#search").addEventListener("input", function () { renderMenu(); });
get("#sort").addEventListener("change", function () { renderMenu(); });
get("#open-help").onclick = openHelp;
get("#open-cart").onclick = openBag;
get("#track-order").hidden = !savedOrders.length;
get("#track-order").onclick = openMyOrders;

refreshBadge();
loadCatalog().catch(function () {
  get("#results-label").textContent = "The menu could not load. Refresh the page to try again.";
});
