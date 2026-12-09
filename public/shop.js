// Storefront behavior. The browser manages the bag and the server confirms orders.
import { api, centsFromInput, displayDate, escapeHTML as esc, formError, get, lineOptions,
  money, options, readLocal, showDialog, toast, writeLocal } from "/shared.js";

// Keep the bag and recent receipt codes when the customer refreshes this browser.
let catalog;
let category = "All";
let cart = readLocal("dino-cart", []);
let budget = readLocal("dino-budget", null);
let previousOrders = readLocal("dino-orders", []);
let pendingCode = readLocal("dino-pending", null);
let cartRevision = 0;
const featured = ["Signature Black Milk Tea", "Passion Fruit & Lemon Green Tea", "Taro Milk Tea", "Brown Sugar Milk"];

function refreshBadge() {
  get("#cart-count").textContent = cart.reduce((total, line) => total + line.quantity, 0);
}

function updateCart(newCart) {
  cart = newCart;
  pendingCode = null;
  cartRevision += 1;
  writeLocal("dino-cart", cart);
  writeLocal("dino-pending", pendingCode);
  refreshBadge();
}

async function loadCatalog() {
  catalog = await api("/api/menu");
  get("#categories").innerHTML = ["All", ...catalog.categories].map(name =>
    `<button type="button" aria-pressed="${name === category}" data-category="${esc(name)}">${esc(name)}</button>`
  ).join("");
  renderMenu();
}

function productArt(item) {
  let tone = catalog.categories.indexOf(item.category);
  if (/taro|ube/i.test(item.name)) tone = "purple";
  if (/strawberry|grape/i.test(item.name)) tone = "pink";
  return `<div class="product-art tone-${tone}" aria-hidden="true"><span class="${item.modifiers === "food" ? "pastry" : "cup"}"></span></div>`;
}

// Filter and sort the catalog already loaded from the server.
function renderMenu() {
  if (!catalog) return;
  const query = get("#search").value.trim().toLowerCase();
  const sort = get("#sort").value;
  const results = catalog.products.filter(item => (category === "All" || item.category === category)
    && `${item.name} ${item.description} ${item.category}`.toLowerCase().includes(query));
  if (sort === "low") results.sort((a, b) => a.price - b.price);
  if (sort === "high") results.sort((a, b) => b.price - a.price);
  if (sort === "name") results.sort((a, b) => a.name.localeCompare(b.name));
  if (sort === "menu" && category === "All") {
    const rank = item => featured.includes(item.name) ? featured.indexOf(item.name) : featured.length;
    results.sort((a, b) => rank(a) - rank(b));
  }
  const availableCount = results.filter(item => item.available && item.stock > 0).length;
  const resultCount = `${results.length} ${results.length === 1 ? "item" : "items"}`;
  get("#results-label").textContent = availableCount === results.length
    ? resultCount : `${resultCount} · ${availableCount} available`;
  get("#menu-grid").innerHTML = results.map(item => `<article class="product-card">
    ${productArt(item)}<div class="product-copy">
    <h3>${esc(item.name)}</h3><p>${esc(item.description)}</p>
    <div class="product-foot"><span class="price">${money(item.price)}</span>
    ${item.available && item.stock > 0
      ? `<button type="button" class="button subtle" aria-label="${item.modifiers === "food" ? "Add" : "Customize"} ${esc(item.name)}" data-product="${item.id}">${item.modifiers === "food" ? "Add" : "Customize"} <span aria-hidden="true">+</span></button>`
      : '<span class="sold-out">Sold out</span>'}</div>
    </div></article>`).join("") || '<p class="empty-panel">No matches. Try a different search or category.</p>';
}

function getProduct(id) {
  return catalog.products.find(product => product.id === id);
}

// Use the same form when adding a drink or editing an existing bag line.
function customize(id, index = null) {
  const item = getProduct(id);
  if (!item) return;
  const prior = index === null ? {} : cart[index];
  const food = item.modifiers === "food";
  const toppings = Object.entries(catalog.toppings).map(([name, price]) =>
    `<label><input type="checkbox" name="topping" value="${esc(name)}"${prior.toppings?.includes(name) ? " checked" : ""}>
    ${esc(name)} +${money(price)}</label>`
  ).join("");
  showDialog(item.name, `<form id="customize" class="form-stack">
    <p class="muted">${esc(item.description)}</p>
    ${item.stock > 0 && item.stock <= 3 ? `<p class="sold-out">Only ${item.stock} left</p>` : ""}
    <div class="fields">${item.large ? `<label>Size<select name="size"><option>Regular</option>
      <option value="Large"${prior.size === "Large" ? " selected" : ""}>Large (+${money(catalog.large_price)})</option></select></label>` : ""}
      <label>Quantity<input type="number" name="quantity" min="1" max="20" value="${prior.quantity || 1}" required></label></div>
    ${item.modifiers === "drink" ? `<div class="fields"><label>Sweetness<select name="sugar">${options(catalog.sugar, prior.sugar)}</select></label>
    <label>Ice<select name="ice">${options(catalog.ice, prior.ice)}</select></label></div>` : ""}
    ${food ? "" : `<fieldset><legend>Toppings <span class="small">(up to 3)</span></legend><div class="check-list">${toppings}</div></fieldset>`}
    <p class="small">For allergies or dietary questions, check with the shop before ordering.</p>
    <p class="form-error" role="alert"></p>
    <button type="submit" class="button plum"><span>${index === null ? "Add to bag" : "Save changes"}</span><strong id="item-total">${money(item.price)}</strong></button>
    </form>`);
  const form = get("#customize");
  function readLine() {
    const data = new FormData(form);
    return { id, quantity: Number(data.get("quantity")), size: data.get("size") || "Regular",
      sugar: data.get("sugar") || "", ice: data.get("ice") || "", toppings: data.getAll("topping") };
  }
  function showItemTotal() {
    const line = readLine();
    get("#item-total").textContent = money(unitPrice(item, line) * (line.quantity || 0));
  }
  form.addEventListener("input", showItemTotal);
  showItemTotal();
  form.onsubmit = event => {
    event.preventDefault();
    const line = readLine();
    const others = cart.filter((_, position) => position !== index);
    const reserved = others.filter(other => other.id === id).reduce((sum, other) => sum + other.quantity, 0);
    if (line.toppings.length > 3) return formError(form, "Choose up to three toppings per drink.");
    if (!item.available || line.quantity + reserved > item.stock) {
      return formError(form, `There are ${item.available ? Math.max(0, item.stock - reserved) : 0} more available for this bag.`);
    }
    if (others.length >= 20 || others.reduce((sum, other) => sum + other.quantity, line.quantity) > 30) {
      return formError(form, "Your bag can hold up to 20 lines and 30 total items.");
    }
    if (index === null) {
      updateCart([...cart, line]);
      get("#dialog").close();
      toast(`Added ${item.name} to your bag.`);
    } else {
      updateCart(cart.map((oldLine, position) => position === index ? line : oldLine));
      openBag();
    }
  };
}

function unitPrice(item, line) {
  const size = line.size === "Large" ? catalog.large_price : 0;
  return (item?.price || 0) + size + line.toppings.reduce((sum, topping) => sum + (catalog.toppings[topping] || 0), 0);
}

// Show an instant estimate while the customer edits the bag.
function estimatedTotals() {
  const subtotal = cart.reduce((sum, line) => sum + unitPrice(getProduct(line.id), line) * line.quantity, 0);
  const tax = Math.floor((subtotal * catalog.tax + 50000) / 100000);
  return { subtotal, tax, total: subtotal + tax };
}

function totalsHTML(receipt) {
  return `<div class="row"><span>Subtotal</span><span>${money(receipt.subtotal)}</span></div>
    <div class="row"><span>Sales tax (6.625%)</span><span>${money(receipt.tax)}</span></div>
    <div class="row total-row"><span>Total</span><span>${money(receipt.total)}</span></div>`;
}

function openBag() {
  if (!catalog) return toast("The menu is still loading.");
  if (!cart.length) {
    showDialog("Your bag", '<p>Your bag is empty. Add a drink or a croffle to get started.</p>');
    return;
  }
  const bag = cart.map((line, index) => {
    const item = getProduct(line.id);
    return `<div class="bag-line"><div class="row"><strong>${line.quantity} × ${esc(item?.name || "Unavailable item")}</strong>
      <span class="price">${money(unitPrice(item, line) * line.quantity)}</span></div><p class="small">${esc(lineOptions(line))}</p>
      <div class="bag-actions">${item ? `<button type="button" data-edit="${index}" aria-label="Edit ${esc(item.name)}">Edit</button>` : ""}
      <button type="button" data-remove="${index}" aria-label="Remove ${esc(item?.name || "unavailable item")}">Remove</button></div></div>`;
  }).join("");
  showDialog("Your bag", `<div class="stack">${bag}<form id="bag-form" class="form-stack">
    <label>Budget in dollars <span class="small">(optional · includes tax)</span>
      <input id="budget" inputmode="decimal" maxlength="8" placeholder="e.g. 15.00" value="${budget ? (budget / 100).toFixed(2) : ""}">
    </label>
    <div>${totalsHTML(estimatedTotals())}</div>
    <p id="budget-note" class="small" role="status"></p><p class="form-error" role="alert"></p>
    <button type="submit" class="button plum">Continue to checkout</button></form></div>`);
  const form = get("#bag-form");
  const budgetInput = get("#budget");
  function updateBudgetNote() {
    const input = budgetInput.value.trim();
    const cap = centsFromInput(input);
    if (!input) {
      get("#budget-note").textContent = "";
    } else if (!cap || cap > 100000) {
      get("#budget-note").textContent = "Enter a budget between $0.01 and $1,000.";
    } else {
      const difference = cap - estimatedTotals().total;
      get("#budget-note").textContent = difference < 0
        ? `Over budget by ${money(-difference)}. Edit your bag or change the budget.`
        : `${money(difference)} left in your budget.`;
    }
  }
  budgetInput.addEventListener("input", updateBudgetNote);
  updateBudgetNote();
  get("#dialog").querySelectorAll("[data-edit]").forEach(button => {
    const index = Number(button.dataset.edit);
    button.onclick = () => customize(cart[index].id, index);
  });
  get("#dialog").querySelectorAll("[data-remove]").forEach(button => {
    button.onclick = () => { updateCart(cart.filter((_, index) => index !== Number(button.dataset.remove))); openBag(); };
  });
  form.onsubmit = async event => {
    event.preventDefault();
    const input = budgetInput.value.trim();
    const cap = input ? centsFromInput(input) : null;
    if (input && (!cap || cap > 100000)) return formError(form, "Enter a valid budget or leave it blank.");
    if (cap !== budget) {
      pendingCode = null;
      writeLocal("dino-pending", pendingCode);
    }
    budget = cap;
    writeLocal("dino-budget", budget);
    form.querySelector("button").disabled = true;
    // Ignore a quote if the user closed the bag or changed it while the request was running.
    const revision = cartRevision;
    try {
      const quote = await api("/api/quote", { items: cart, budget });
      if (!get("#dialog").open || get("#bag-form") !== form || revision !== cartRevision) return;
      if (quote.over_budget) return formError(form, `Your order is ${money(quote.over_budget)} over budget.`);
      openCheckout(quote);
    } catch (error) {
      formError(form, error.message);
      if (error.status === 409) loadCatalog().catch(() => {});
    } finally {
      form.querySelector("button").disabled = false;
    }
  };
}

function openCheckout(quote) {
  showDialog("Pickup details", `<form id="checkout" class="form-stack">
    <p class="muted">Pickup at 16 North Avenue West, Cranford. Pay at pickup.</p>
    <label>${catalog.demo ? "Sample pickup name" : "First name"}
      <input name="first_name" maxlength="40" placeholder="${catalog.demo ? "e.g. Alex" : "First name"}" autocomplete="${catalog.demo ? "off" : "given-name"}" required>
    </label>
    ${catalog.demo ? "" : '<label>Pickup phone number<input name="phone" type="tel" autocomplete="tel" maxlength="20" required></label><p class="small">The shop uses your contact details to manage pickup and removes them from order records after 30 days.</p>'}
    <label>Pickup time<select name="pickup">${options(catalog.pickup)}</select></label>
    <ul>${quote.items.map(line => `<li>${line.quantity} × ${esc(line.name)}${lineOptions(line) ? ` · ${esc(lineOptions(line))}` : ""}</li>`).join("")}</ul>
    <div>${totalsHTML(quote)}</div><p class="form-error" role="alert"></p>
    <div class="row wrap"><button type="button" id="back-to-bag" class="button outline">Back to bag</button>
    <button type="submit" class="button plum">${catalog.demo ? "Place demo order" : "Place pickup order"}</button></div></form>`);
  const form = get("#checkout");
  get("#back-to-bag").onclick = openBag;
  form.onsubmit = async event => {
    event.preventDefault();
    const submit = form.querySelector("[type=submit]");
    const dialog = get("#dialog");
    const close = dialog.querySelector(".close");
    const back = get("#back-to-bag");
    const stopClosing = closeEvent => closeEvent.preventDefault();
    submit.disabled = close.disabled = back.disabled = true;
    dialog.addEventListener("cancel", stopClosing);
    // Reuse this receipt code on retries so a slow response cannot place a duplicate order.
    if (!pendingCode) {
      pendingCode = Array.from(crypto.getRandomValues(new Uint8Array(16)), number => number.toString(16).padStart(2, "0")).join("");
      writeLocal("dino-pending", pendingCode);
    }
    const code = pendingCode;
    try {
      const fields = Object.fromEntries(new FormData(form));
      const order = await api("/api/orders", { ...fields, code, items: cart, budget, expected_total: quote.total });
      rememberOrder(code, order.id);
      updateCart([]);
      budget = null;
      writeLocal("dino-budget", budget);
      showReceipt(order, code, true);
      loadCatalog().catch(() => {});
    } catch (error) {
      formError(form, error.message);
      if (error.status === 409) loadCatalog().catch(() => {});
    } finally {
      submit.disabled = false;
      close.disabled = back.disabled = false;
      dialog.removeEventListener("cancel", stopClosing);
    }
  };
}

function rememberOrder(code, id) {
  previousOrders = [{ code, id }, ...previousOrders.filter(order => order.code !== code)].slice(0, 15);
  writeLocal("dino-orders", previousOrders);
}

function showReceipt(order, code, newlyPlaced = false) {
  showDialog(newlyPlaced ? "Order received" : `Order #${order.id}`, `<div class="stack">
    <div class="row"><strong>Pickup order #${order.id}</strong><span class="tag">${esc(order.status)}</span></div>
    <p class="small">${esc(displayDate(order.placed_at))} · ${esc(order.pickup)} · ${order.status === "Cancelled" ? "No payment due" : order.paid ? "Paid at pickup" : "Pay at pickup"}</p>
    <p>16 North Avenue West, Cranford, NJ</p>
    <ul>${order.items.map(line => `<li>${line.quantity} × ${esc(line.name)}${lineOptions(line) ? ` · ${esc(lineOptions(line))}` : ""}</li>`).join("")}</ul>
    <div>${totalsHTML(order)}</div>
    <p class="small">Save this private access code to track or cancel from another device.</p>
    <code class="receipt-code">${esc(code)}</code><p class="form-error" id="order-error" role="alert"></p>
    <div class="row wrap"><button type="button" id="order-back" class="button outline">My orders</button>
    <button type="button" id="refresh-order" class="button plum">Refresh status</button>
    ${order.status === "Received" ? '<button type="button" id="cancel-order" class="button danger">Cancel order</button>' : ""}</div></div>`);
  get("#order-back").onclick = openOrders;
  get("#refresh-order").onclick = () => lookupOrder(code, get("#order-error"));
  const cancelButton = get("#cancel-order");
  if (cancelButton) cancelButton.onclick = async () => {
    if (cancelButton.dataset.confirm !== "yes") {
      cancelButton.dataset.confirm = "yes";
      cancelButton.textContent = "Confirm cancellation";
      return;
    }
    cancelButton.disabled = true;
    try {
      const cancelled = await api("/api/cancel", { code });
      showReceipt(cancelled, code);
      loadCatalog().catch(() => {});
    } catch (error) {
      get("#order-error").textContent = error.message;
      cancelButton.disabled = false;
    }
  };
}

async function lookupOrder(code, errorNode) {
  try {
    const order = await api("/api/track", { code });
    rememberOrder(code.trim().toLowerCase(), order.id);
    if (errorNode.isConnected && get("#dialog").open) showReceipt(order, code.trim().toLowerCase());
  } catch (error) {
    errorNode.textContent = error.message;
  }
}

function openOrders() {
  const list = previousOrders.map(order => `<button type="button" class="button subtle" data-code="${esc(order.code)}">Order #${esc(order.id)}</button>`).join("");
  showDialog("My orders", `<div class="stack">
    <p>${previousOrders.length ? "Recent orders on this browser" : "Your orders on this browser will appear here."}</p>
    <div class="chips">${list}</div>
    <form id="track-form" class="form-stack"><label>Order access code
    <input name="code" maxlength="32" minlength="32" spellcheck="false" autocapitalize="none" required></label>
    <p class="small">Find it on the receipt you saved at checkout.</p>
    <p class="form-error" role="alert"></p><button class="button plum">Find order</button></form></div>`);
  const form = get("#track-form");
  form.onsubmit = event => {
    event.preventDefault();
    lookupOrder(new FormData(form).get("code"), form.querySelector(".form-error"));
  };
  get("#dialog").querySelectorAll("[data-code]").forEach(button => {
    button.onclick = () => lookupOrder(button.dataset.code, form.querySelector(".form-error"));
  });
}

const helpPrompts = ["How does pickup work?", "What can I get under $8?", "Can I customize my drink?", "Can I cancel my order?", "Do you offer delivery?"];
// Use keywords for pickup questions and filter in-stock drinks for budget questions.
function answerQuestion(question) {
  const query = question.toLowerCase().replaceAll("’", "'");
  const price = query.match(/(?:\$\s*|under\s+|budget\s*(?:of\s*)?|less than\s+)(\d+(?:\.\d{1,2})?)/);
  if (price && catalog) {
    const cap = centsFromInput(price[1]);
    const categoryMatch = catalog.categories.find(name => query.includes(name.toLowerCase()));
    const products = catalog.products.filter(item => (!categoryMatch || categoryMatch === item.category)
      && item.available && item.stock && item.price + Math.floor((item.price * catalog.tax + 50000) / 100000) <= cap);
    products.sort((a, b) => a.price - b.price);
    return products.length ? "Options within that budget, including tax before toppings: "
      + products.slice(0, 5).map(item => item.name + " (" + money(item.price + Math.floor((item.price * catalog.tax + 50000) / 100000)) + ")").join(", ") + "."
      : "There are no matching items within that budget. Try a higher amount or another category.";
  }
  if (/cancel|track|status|already placed|my order/.test(query)) return "Open My orders and select your recent order or enter the access code from your receipt. You can cancel while its status is Received.";
  if (/allerg|vegan|dairy|caffeine|gluten|halal/.test(query)) return "Please check directly with Dino Boba about ingredients and cross-contact before ordering. Call (732) 925-9698.";
  if (/deliver/.test(query)) return "This site takes pickup orders. Dino Boba also has a separate listing on Uber Eats, where you can check delivery availability for your address.";
  if (/custom|topping|ice|sweet|size/.test(query)) return "Select Customize to see the options for that drink. Drink options can include size, ice, sweetness and up to three toppings.";
  if (/budget|price|cost|cheap/.test(query)) return "Enter a budget in your bag to check your total with tax and toppings. You can also ask me a question like ‘What milk tea can I get under $8?’";
  if (/pickup|pick up|hour|where|when|pay/.test(query)) return "Choose a pickup time at checkout and pay at 16 North Avenue West, Cranford. Listed online pickup hours are 11 AM–9 PM Eastern daily.";
  if (/sold out|stock|unavailable/.test(query)) return "Sold-out items stay visible in the menu. Your bag and final order also check the available quantity.";
  const named = catalog?.products.find(item => query.includes(item.name.toLowerCase()));
  if (named) return `${named.name} starts at ${money(named.price)}. ${named.available && named.stock ? "It is available for pickup." : "It is currently unavailable for pickup."}`;
  return "Try asking about pickup, customization, cancellations, delivery, or something under a certain price.";
}

function openHelp() {
  showDialog("Ask the menu guide", `<form class="form-stack" id="help-form">
    <div class="chips">${helpPrompts.map(prompt => `<button type="button" class="button subtle" data-question="${esc(prompt)}">${esc(prompt)}</button>`).join("")}</div>
    <label>Your question<input name="question" placeholder="e.g. Do you have drinks under $7?" maxlength="150" required></label>
    <button class="button plum">Ask</button><p id="answer" class="help-answer" role="status">Choose a question or type your own.</p>
    </form>`);
  const form = get("#help-form");
  form.onsubmit = event => {
    event.preventDefault();
    get("#answer").textContent = answerQuestion(new FormData(form).get("question"));
  };
  form.querySelectorAll("[data-question]").forEach(button => {
    button.onclick = () => { form.elements.question.value = button.dataset.question; form.requestSubmit(); };
  });
}

function openFeedback() {
  if (!catalog) return toast("The menu is still loading.");
  showDialog("How was your experience?", `<form class="form-stack" id="feedback-form">
    <label>Rating<select name="rating" required><option value="">Choose a rating</option>
    <option value="5">5 — Excellent</option><option value="4">4 — Good</option><option value="3">3 — Okay</option>
    <option value="2">2 — Needs improvement</option><option value="1">1 — Poor</option></select></label>
    <label>Topic<select name="topic">${options(catalog.feedback_topics)}</select></label>
    <label>What should we improve? <span class="small">(optional)</span><textarea name="comment" maxlength="350" rows="3" placeholder="Please leave out names and contact information."></textarea></label>
    <p class="form-error" role="alert"></p><button class="button plum">Send feedback</button></form>`);
  const form = get("#feedback-form");
  form.onsubmit = async event => {
    event.preventDefault();
    const button = form.querySelector("button");
    button.disabled = true;
    const result = Object.fromEntries(new FormData(form));
    try {
      await api("/api/feedback", { ...result, rating: Number(result.rating) });
      if (get("#feedback-form") === form && get("#dialog").open) {
        showDialog("Thanks for the feedback", '<p>Your response was saved for the staff dashboard.</p>');
      }
    } catch (error) {
      formError(form, error.message);
      button.disabled = false;
    }
  };
}

get("#categories").addEventListener("click", event => {
  const button = event.target.closest("[data-category]");
  if (!button) return;
  category = button.dataset.category;
  get("#categories").querySelectorAll("button").forEach(choice => choice.setAttribute("aria-pressed", choice === button));
  renderMenu();
});
get("#menu-grid").addEventListener("click", event => {
  const button = event.target.closest("[data-product]");
  if (button) customize(Number(button.dataset.product));
});
get("#search").addEventListener("input", renderMenu);
get("#sort").addEventListener("change", renderMenu);
get("#open-cart").onclick = openBag;
get("#open-orders").onclick = openOrders;
get("#open-help").onclick = openHelp;
get("#open-feedback").onclick = openFeedback;
refreshBadge();
loadCatalog().catch(() => { get("#results-label").textContent = "The menu could not load. Refresh the page to try again."; });
