// Staff pickup queue, inventory editor and sales report.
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
  showDialog,
  toast
} from "/shared.js";

let tab = "orders";
let signedIn = false;
let loadVersion = 0;
let menu;
let reportFilters = {};

function setSignedIn(value) {
  signedIn = value;

  get("#login").hidden = value;
  get("#dashboard").hidden = !value;
  get("#logout").hidden = !value;
  if (value) get("#login").reset();
}

function staffError(error) {
  if (error.status === 401) {
    setSignedIn(false);
    formError(get("#login"), error.message);
  } else {
    toast(error.message);
  }
}

// Load the selected dashboard tab and ignore old responses if the staff member switched tabs.
async function renderTab(initialOrders) {
  if (!signedIn) return;

  // Keep a slower request from replacing the screen after staff switch tabs.
  const currentLoad = ++loadVersion;
  const selectedTab = tab;
  const content = get("#staff-content");
  content.textContent = "Loading…";

  try {
    if (selectedTab === "orders") {
      const orderData = initialOrders || await api("/api/staff/orders");
      if (currentLoad === loadVersion) renderOrders(orderData);
      return;
    }

    if (selectedTab === "inventory") {
      menu = await api("/api/menu");
      if (currentLoad === loadVersion) renderInventory();
      return;
    }

    const [report, catalog] = await Promise.all([
      api("/api/staff/report?" + new URLSearchParams(reportFilters)),
      menu ? Promise.resolve(menu) : api("/api/menu")
    ]);
    menu = catalog;
    if (currentLoad === loadVersion) renderReport(report);
  } catch (error) {
    if (currentLoad !== loadVersion) return;

    content.innerHTML = '<div class="panel stack"><p></p><button class="button outline" type="button">Try again</button></div>';
    content.querySelector("p").textContent = error.message;
    content.querySelector("button").onclick = function () { renderTab(); };
    if (error.status === 401) staffError(error);
  }
}

function renderOrders({ orders, statuses, next_status: nextStatus }) {
  const content = get("#staff-content");
  content.innerHTML = `<div class="staff-section-heading row wrap"><div>
    <h2>Pickup queue</h2><p class="muted">Start drinks in order. Mark completed after payment at pickup.</p>
    </div><button id="queue-refresh" class="button outline" type="button">Refresh orders</button></div>
    <label class="sort-label">Status <select id="status-filter">${options(["Open orders", "All orders", ...statuses])}</select></label>
    <div class="staff-grid" id="queue"></div>`;
  const filter = get("#status-filter");
  const queue = get("#queue");
  get("#queue-refresh").onclick = function () { renderTab(); };
  // Filter the loaded orders by status and attach controls to the visible cards.
  function updateQueue() {
    const matches = orders.filter(function (order) {
      const showAllOrders = filter.value === "All orders";
      const matchesStatus = filter.value === order.status;
      const isOpenOrder = filter.value === "Open orders" && Object.hasOwn(nextStatus, order.status);
      return showAllOrders || matchesStatus || isOpenOrder;
    });
    queue.innerHTML = matches.map(function (order) { return `<article class="order-card stack">
      <div class="row wrap"><h3>Order #${order.id}</h3><span class="tag">${escapeHTML(order.status)}</span></div>
      <p class="small">${escapeHTML(displayDate(order.placed_at))} · ${escapeHTML(order.pickup)}</p>
      <p>${escapeHTML(order.first_name || "Pickup name removed")}</p>
      <ul>${order.items.map(function (line) {
        const details = lineOptions(line);
        const optionsText = details ? ` · ${escapeHTML(details)}` : "";
        return `<li>${line.quantity} × ${escapeHTML(line.name)}${optionsText}</li>`;
      }).join("")}</ul>
      <div class="row"><strong>${money(order.total)}</strong><span class="small">${order.paid ? "Paid" : "Unpaid"}</span></div>
      ${nextStatus[order.status] ? `<div class="row wrap"><button class="button plum" data-order="${order.id}"
        data-target="${nextStatus[order.status]}">${order.status === "Ready" ? "Mark paid &amp; complete" : "Mark " + nextStatus[order.status].toLowerCase()}</button>
        <button type="button" class="button danger" data-order="${order.id}" data-target="Cancelled">Cancel</button></div>` : ""}
      </article>`; }).join("") || '<p class="empty-panel">No orders match this filter. Refresh after placing a pickup order.</p>';
    queue.querySelectorAll("[data-order]").forEach(function (button) {
      button.onclick = async function () {
        const target = button.dataset.target;
        const needsConfirmation = target === "Cancelled" || target === "Completed";
        if (needsConfirmation && button.dataset.confirm !== "yes") {
          button.dataset.confirm = "yes";
          button.textContent = target === "Cancelled" ? "Confirm cancellation" : "Confirm payment received";
          return;
        }
        button.disabled = true;
        try {
          const orderId = Number(button.dataset.order);
          const updated = await api("/api/staff/status", { id: orderId, status: target });
          const orderIndex = orders.findIndex(function (order) { return order.id === updated.id; });
          orders[orderIndex] = updated;
          if (filter.isConnected) updateQueue();
          toast(`Order #${updated.id} · ${updated.status}`);
        } catch (error) {
          staffError(error);
          button.disabled = false;
        }
      };
    });
  }
  filter.onchange = updateQueue;
  updateQueue();
}

// Let staff search inventory and open an item form to edit it.
function renderInventory() {
  const content = get("#staff-content");
  content.innerHTML = `<div class="staff-section-heading row wrap"><div>
    <h2>Menu inventory</h2><p class="muted">Update stock and availability before taking orders.</p>
    </div><button type="button" class="button outline" id="inventory-refresh">Refresh stock</button></div>
    <div class="filters"><label>Filter inventory<input id="inventory-search" type="search" placeholder="Name or category"></label></div>
    <div class="panel table-wrap"><table><caption>Pickup menu</caption>
    <thead><tr><th scope="col">Item</th><th scope="col">Price</th><th scope="col">Stock</th><th scope="col">Pickup</th><th scope="col">Edit</th></tr></thead>
    <tbody id="inventory-rows"></tbody></table></div>`;
  const search = get("#inventory-search");

  function updateInventory() {
    const query = search.value.trim().toLowerCase();
    const matchingProducts = menu.products.filter(function (product) {
      return `${product.name} ${product.category}`.toLowerCase().includes(query);
    });
    const rows = matchingProducts.map(function (product) { return `<tr><td><strong>${escapeHTML(product.name)}</strong>
      <p class="small">${escapeHTML(product.category)}</p></td><td>${money(product.price)}</td><td>${product.stock}</td>
      <td>${product.available && product.stock > 0 ? "Available" : "Unavailable"}</td>
      <td><button class="link-button" type="button" data-item="${product.id}" aria-label="Edit ${escapeHTML(product.name)}">Edit</button></td></tr>`; }).join("");
    get("#inventory-rows").innerHTML = rows
      || '<tr><td colspan="5">No matching menu items.</td></tr>';
    get("#inventory-rows").querySelectorAll("[data-item]").forEach(function (button) {
      const productId = Number(button.dataset.item);
      const product = menu.products.find(function (menuItem) { return menuItem.id === productId; });
      button.onclick = function () { editProduct(product); };
    });
  }
  get("#inventory-refresh").onclick = function () { renderTab(); };
  search.oninput = updateInventory;
  updateInventory();
}

function editProduct(item) {
  showDialog(`Edit ${escapeHTML(item.name)}`, `<form class="form-stack" id="product-form">
    <label>Item name<input name="name" value="${escapeHTML(item.name)}" maxlength="80" required></label>
    <label>Category<select name="category">${options(menu.categories, item.category)}</select></label>
    <label>Description<textarea name="description" rows="2" maxlength="160">${escapeHTML(item.description)}</textarea></label>
    <div class="fields"><label>Price in dollars<input name="price" inputmode="decimal" value="${item.price ? (item.price / 100).toFixed(2) : ""}" required></label>
    <label>Stock<input type="number" min="0" max="10000" name="stock" value="${item.stock}" required></label></div>
    <label class="inline-check"><input type="checkbox" name="available"${item.available ? " checked" : ""}>Accept pickup orders for this item</label>
    <p class="form-error" role="alert"></p><button class="button plum" type="submit">Save item</button></form>`);
  const form = get("#product-form");
  form.onsubmit = async function (event) {
    event.preventDefault();
    const formData = Object.fromEntries(new FormData(form));
    const price = centsFromInput(formData.price.trim());
    if (!price || price > 99999) return formError(form, "Enter a price between $0.01 and $999.99.");

    const button = form.querySelector("button");
    button.disabled = true;
    try {
      await api("/api/staff/product", {
        id: item.id,
        name: formData.name,
        category: formData.category,
        description: formData.description,
        price,
        stock: Number(formData.stock),
        available: formData.available === "on",
        previous_stock: item.stock
      });
      get("#dialog").close();
      toast("Menu item saved.");
      await renderTab();
    } catch (error) {
      formError(form, error.message);
      button.disabled = false;
    }
  };
}

// Use the report's current filters for both the on-screen table and CSV link.
function renderReport(report) {
  const categories = ["All", ...menu.categories];
  const csvLink = "/api/staff/report?" + new URLSearchParams({
    start: report.start,
    end: report.end,
    category: report.category,
    group: report.group,
    format: "csv"
  });
  const salesRows = report.rows.map(function (row) { return `<tr>
    <td>${escapeHTML(row.name)}</td>
    <td>${row.units}</td>
    <td>${money(row.sales)}</td>
  </tr>`; }).join("");
  get("#staff-content").innerHTML = `<div class="panel stack">
    <div class="row wrap"><div><h2>Sales report</h2><p class="muted">Completed, paid orders. Sales exclude tax.</p></div>
    <a class="button outline" href="${escapeHTML(csvLink)}">Download CSV</a></div>
    <form class="filters" id="report-filter">
      <label>Start date<input type="date" name="start" value="${escapeHTML(report.start)}" required></label>
      <label>End date<input type="date" name="end" value="${escapeHTML(report.end)}" required></label>
      <label>Category<select name="category">${options(categories, report.category)}</select></label>
      <label>Group by<select name="group">${options(["Product", "Category", "Day"], report.group)}</select></label>
      <button type="submit" class="button plum">Apply filters</button><p class="form-error" role="alert"></p>
    </form>
    <div class="report-cards"><p>Paid orders<strong>${report.orders}</strong></p>
    <p>Items sold<strong>${report.items}</strong></p><p>Net sales<strong>${money(report.sales)}</strong></p></div>
    <div class="table-wrap"><table><caption>Sales by ${escapeHTML(report.group.toLowerCase())}</caption>
    <thead><tr><th scope="col">${escapeHTML(report.group)}</th><th scope="col">Units</th><th scope="col">Sales</th></tr></thead>
    <tbody>${salesRows || '<tr><td colspan="3">No completed sales for these filters.</td></tr>'}</tbody></table></div>
    </div>`;
  const form = get("#report-filter");
  form.onsubmit = function (event) {
    event.preventDefault();
    const nextFilters = Object.fromEntries(new FormData(form));
    if (nextFilters.start > nextFilters.end) {
      return formError(form, "Choose a start date on or before the end date.");
    }
    reportFilters = nextFilters;
    renderTab();
  };
}

get("#dashboard").querySelector("nav").addEventListener("click", function (event) {
  const button = event.target.closest("[data-tab]");
  if (!button) return;

  tab = button.dataset.tab;
  get("#dashboard").querySelectorAll("[data-tab]").forEach(function (control) {
    control.setAttribute("aria-pressed", button === control);
  });
  renderTab();
});

get("#login").onsubmit = async function (event) {
  event.preventDefault();

  const form = event.currentTarget;
  const button = form.querySelector("button");
  button.disabled = true;
  try {
    const passphrase = new FormData(form).get("passphrase");
    await api("/api/staff/login", { passphrase });
    formError(form, "");
    setSignedIn(true);
    renderTab();
  } catch (error) {
    formError(form, error.message);
  } finally {
    button.disabled = false;
  }
};

get("#logout").onclick = async function () {
  try {
    await api("/api/staff/logout", {});
    setSignedIn(false);
    loadVersion += 1;
    get("#staff-content").replaceChildren();
    toast("Signed out.");
  } catch (error) {
    staffError(error);
  }
};

api("/api/staff/orders").then(function (data) {
  setSignedIn(true);
  renderTab(data);
}).catch(function (error) {
  setSignedIn(false);
  if (error.status !== 401) formError(get("#login"), error.message);
});
