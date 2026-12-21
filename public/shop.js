// Storefront behavior. The browser manages the bag and the server confirms orders.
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

// Keep the bag and recent receipt codes when the customer refreshes this browser.
let catalog;
let category = "All";
let cart = readLocal("dino-cart", []);
let budget = readLocal("dino-budget", null);
// Keep a private key so retrying checkout cannot create a duplicate order.
let checkoutKey = readLocal("dino-pending", null);
let cartRevision = 0;
const featuredProducts = [
  "Signature Black Milk Tea",
  "Passion Fruit & Lemon Green Tea",
  "Taro Milk Tea",
  "Brown Sugar Milk"
];
const pngProductIds = [5, 16, 25, 26, 42];

function refreshBadge() {
  get("#cart-count").textContent = cart.reduce((total, line) => total + line.quantity, 0);
}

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

  get("#categories").innerHTML = categoryNames.map(name => {
    const isSelected = name === category;

    return `<button type="button" aria-pressed="${isSelected}" data-category="${escapeHTML(name)}">${escapeHTML(name)}</button>`;
  }).join("");

  renderMenu();
}

function productImage(product) {
  const extension = pngProductIds.includes(product.id) ? "png" : "jpg";

  return `<div class="product-art" aria-hidden="true">
    <img class="menu-photo" src="/menu-images/${product.id}.${extension}" alt="" loading="lazy">
  </div>`;
}

function renderProductCard(product) {
  const canOrder = product.available && product.stock > 0;
  const actionLabel = product.modifiers === "food" ? "Add" : "Customize";
  const actionButton = canOrder
    ? `<button type="button" class="button subtle" aria-label="${actionLabel} ${escapeHTML(product.name)}" data-product="${product.id}">
        ${actionLabel} <span aria-hidden="true">+</span>
      </button>`
    : '<span class="sold-out">Sold out</span>';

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

// Filter and sort the catalog already loaded from the server.
function renderMenu() {
  if (!catalog) return;
  const searchText = get("#search").value.trim().toLowerCase();
  const sortOrder = get("#sort").value;
  const results = catalog.products.filter(product => {
    const matchesCategory = category === "All" || product.category === category;
    const searchableText = `${product.name} ${product.description} ${product.category}`.toLowerCase();

    return matchesCategory && searchableText.includes(searchText);
  });

  if (sortOrder === "low") {
    results.sort((first, second) => first.price - second.price);
  } else if (sortOrder === "high") {
    results.sort((first, second) => second.price - first.price);
  } else if (sortOrder === "name") {
    results.sort((first, second) => first.name.localeCompare(second.name));
  } else if (sortOrder === "menu" && category === "All") {
    const menuRank = product => {
      const featuredIndex = featuredProducts.indexOf(product.name);
      return featuredIndex === -1 ? featuredProducts.length : featuredIndex;
    };

    results.sort((first, second) => menuRank(first) - menuRank(second));
  }

  const availableCount = results.filter(product => product.available && product.stock > 0).length;
  const resultCount = `${results.length} ${results.length === 1 ? "item" : "items"}`;
  get("#results-label").textContent = availableCount === results.length
    ? resultCount
    : `${resultCount} · ${availableCount} available`;

  const cards = results.map(renderProductCard).join("");
  get("#menu-grid").innerHTML = cards || '<p class="empty-panel">No matches. Try a different search or category.</p>';
}

function getProduct(productId) {
  return catalog.products.find(product => product.id === productId);
}

// Use the same form when adding a drink or editing an existing bag line.
function customizeProduct(productId, cartIndex = null) {
  const product = getProduct(productId);
  if (!product) return;

  const existingLine = cartIndex === null ? {} : cart[cartIndex];
  const isFood = product.modifiers === "food";
  const toppingOptions = Object.entries(catalog.toppings).map(([name, price]) => {
    const isChecked = existingLine.toppings?.includes(name) ? " checked" : "";

    return `<label>
      <input type="checkbox" name="topping" value="${escapeHTML(name)}"${isChecked}>
      ${escapeHTML(name)} +${money(price)}
    </label>`;
  }).join("");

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

  form.onsubmit = event => {
    event.preventDefault();
    const line = readFormLine();
    const otherLines = cart.filter((_, index) => index !== cartIndex);
    const reservedQuantity = otherLines
      .filter(otherLine => otherLine.id === productId)
      .reduce((total, otherLine) => total + otherLine.quantity, 0);

    if (line.toppings.length > 3) return formError(form, "Choose up to three toppings per drink.");

    if (!product.available || line.quantity + reservedQuantity > product.stock) {
      const remaining = product.available ? Math.max(0, product.stock - reservedQuantity) : 0;
      return formError(form, `There are ${remaining} more available for this bag.`);
    }

    const totalQuantity = otherLines.reduce((total, otherLine) => total + otherLine.quantity, line.quantity);
    if (otherLines.length >= 20 || totalQuantity > 30) {
      return formError(form, "Your bag can hold up to 20 lines and 30 total items.");
    }

    if (cartIndex === null) {
      updateCart([...cart, line]);
      get("#dialog").close();
      toast(`Added ${product.name} to your bag.`);
    } else {
      updateCart(cart.map((oldLine, index) => index === cartIndex ? line : oldLine));
      openBag();
    }
  };
}

function getUnitPrice(product, line) {
  const size = line.size === "Large" ? catalog.large_price : 0;
  const toppingCost = line.toppings.reduce((total, topping) => {
    return total + (catalog.toppings[topping] || 0);
  }, 0);

  return (product?.price || 0) + size + toppingCost;
}

// Show an instant estimate while the customer edits the bag.
function getEstimatedTotals() {
  const subtotal = cart.reduce((total, line) => {
    const product = getProduct(line.id);
    return total + getUnitPrice(product, line) * line.quantity;
  }, 0);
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
  const bagLines = cart.map(renderBagLine).join("");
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

  get("#dialog").querySelectorAll("[data-edit]").forEach(button => {
    const cartIndex = Number(button.dataset.edit);
    button.onclick = () => customizeProduct(cart[cartIndex].id, cartIndex);
  });

  get("#dialog").querySelectorAll("[data-remove]").forEach(button => {
    button.onclick = () => {
      const cartIndex = Number(button.dataset.remove);
      updateCart(cart.filter((_, index) => index !== cartIndex));
      openBag();
    };
  });

  form.onsubmit = async event => {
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
      if (error.status === 409) loadCatalog().catch(() => {});
    } finally {
      form.querySelector("button").disabled = false;
    }
  };
}

function openCheckout(quote) {
  showDialog("Pickup details", `<form id="checkout" class="form-stack">
    <p class="muted">Pickup at 16 North Avenue West, Cranford. Pay at pickup.</p>
    <label>Sample pickup name
      <input name="first_name" maxlength="40" placeholder="e.g. Alex" autocomplete="off" required>
    </label>
    <label>Pickup time
      <select name="pickup">${options(catalog.pickup)}</select>
    </label>
    <ul>
      ${quote.items.map(line => {
        const choices = lineOptions(line);
        const safeChoices = choices ? ` · ${escapeHTML(choices)}` : "";

        return `<li>${line.quantity} × ${escapeHTML(line.name)}${safeChoices}</li>`;
      }).join("")}
    </ul>
    <div>${renderTotals(quote)}</div>
    <p class="form-error" role="alert"></p>
    <div class="row wrap">
      <button type="button" id="back-to-bag" class="button outline">Back to bag</button>
      <button type="submit" class="button plum">Place pickup order</button>
    </div>
  </form>`);

  const form = get("#checkout");
  get("#back-to-bag").onclick = openBag;

  form.onsubmit = async event => {
    event.preventDefault();
    const dialog = get("#dialog");
    const submitButton = form.querySelector("[type=submit]");
    const closeButton = dialog.querySelector(".close");
    const backButton = get("#back-to-bag");
    const preventClosing = event => event.preventDefault();

    submitButton.disabled = true;
    closeButton.disabled = true;
    backButton.disabled = true;
    dialog.addEventListener("cancel", preventClosing);

    // Reuse this key if checkout must be retried, so a slow response cannot create duplicates.
    if (!checkoutKey) {
      checkoutKey = Array.from(
        crypto.getRandomValues(new Uint8Array(16)),
        number => number.toString(16).padStart(2, "0")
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

      updateCart([]);
      budget = null;
      writeLocal("dino-budget", budget);
      showReceipt(order);
      loadCatalog().catch(() => {});
    } catch (error) {
      formError(form, error.message);
      if (error.status === 409) loadCatalog().catch(() => {});
    } finally {
      submitButton.disabled = false;
      closeButton.disabled = false;
      backButton.disabled = false;
      dialog.removeEventListener("cancel", preventClosing);
    }
  };
}

function showReceipt(order) {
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
    <ul>
      ${order.items.map(line => `
        <li>
          <div class="row">
            <span>${line.quantity} × ${escapeHTML(line.name)}</span>
            <strong>${money(line.line_total)}</strong>
          </div>
          ${lineOptions(line)
            ? `<p class="small">${escapeHTML(lineOptions(line))}</p>`
            : ""}
        </li>
      `).join("")}
    </ul>

    <div>${renderTotals(order)}</div>

    <p class="small">
      Keep this receipt until you collect your order.
    </p>

    <button type="button" class="button plum" id="receipt-done">
      Done
    </button>
  </div>`);

  get("#receipt-done").onclick = () => get("#dialog").close();
}

const helpPrompts = [
  "How does pickup work?",
  "What can I get under $8?",
  "Can I customize my drink?",
  "Can I cancel my order?"
];

// Answer common pickup questions and suggest in-stock items for budget questions.
function answerQuestion(question) {
  const query = question.toLowerCase().replaceAll("’", "'");
  const priceMatch = query.match(/(?:\$\s*|under\s+|budget\s*(?:of\s*)?|less than\s+)(\d+(?:\.\d{1,2})?)/);
  if (priceMatch && catalog) {
    const budgetLimit = centsFromInput(priceMatch[1]);
    const requestedCategory = catalog.categories.find(name => query.includes(name.toLowerCase()));
    const availableProducts = catalog.products.filter(product => {
      const matchesCategory = !requestedCategory || product.category === requestedCategory;
      const isAvailable = product.available && product.stock > 0;
      const tax = Math.floor((product.price * catalog.tax + 50000) / 100000);

      return matchesCategory && isAvailable && product.price + tax <= budgetLimit;
    });

    availableProducts.sort((first, second) => first.price - second.price);

    if (!availableProducts.length) {
      return "There are no matching items within that budget. Try a higher amount or another category.";
    }

    const suggestions = availableProducts.slice(0, 5).map(product => {
      const tax = Math.floor((product.price * catalog.tax + 50000) / 100000);
      return `${product.name} (${money(product.price + tax)})`;
    });

    return `Options within that budget, including tax before toppings: ${suggestions.join(", ")}.`;
  }
  if (/cancel|track|status|already placed|my order/.test(query)) {
    return "For questions about an existing order, contact Dino Boba directly.";
  }
  if (/allerg|vegan|dairy|caffeine|gluten|halal/.test(query)) {
    return "Please check directly with Dino Boba about ingredients and cross-contact before ordering. Call (732) 925-9698.";
  }
  if (/deliver/.test(query)) {
    return "DinoBoba Go currently supports pickup orders only.";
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

  const product = catalog?.products.find(item => query.includes(item.name.toLowerCase()));
  if (product) {
    const availability = product.available && product.stock
      ? "It is available for pickup."
      : "It is currently unavailable for pickup.";

    return `${product.name} starts at ${money(product.price)}. ${availability}`;
  }

  return "Try asking about pickup, customization, cancellations, or something under a certain price.";
}

function openHelp() {
  showDialog("Ask the menu guide", `<form class="form-stack" id="help-form">
    <div class="chips">
      ${helpPrompts.map(prompt => `
        <button type="button" class="button subtle" data-question="${escapeHTML(prompt)}">${escapeHTML(prompt)}</button>
      `).join("")}
    </div>
    <label>Your question
      <input name="question" placeholder="e.g. Do you have drinks under $7?" maxlength="150" required>
    </label>
    <button class="button plum">Ask</button>
    <p id="answer" class="help-answer" role="status">Choose a question or type your own.</p>
  </form>`);

  const form = get("#help-form");
  form.onsubmit = event => {
    event.preventDefault();
    get("#answer").textContent = answerQuestion(new FormData(form).get("question"));
  };

  form.querySelectorAll("[data-question]").forEach(button => {
    button.onclick = () => {
      form.elements.question.value = button.dataset.question;
      form.requestSubmit();
    };
  });
}

get("#categories").addEventListener("click", event => {
  const button = event.target.closest("[data-category]");
  if (!button) return;

  category = button.dataset.category;
  get("#categories").querySelectorAll("button").forEach(choice => {
    choice.setAttribute("aria-pressed", choice === button);
  });
  renderMenu();
});

get("#menu-grid").addEventListener("click", event => {
  const button = event.target.closest("[data-product]");
  if (button) customizeProduct(Number(button.dataset.product));
});

get("#search").addEventListener("input", renderMenu);
get("#sort").addEventListener("change", renderMenu);
get("#open-cart").onclick = openBag;

refreshBadge();
loadCatalog().catch(() => {
  get("#results-label").textContent = "The menu could not load. Refresh the page to try again.";
});
