// Staff sign-in, pickup queue, inventory editor and sales reports.
import { api, centsFromInput, displayDate, escapeHTML as esc, formError, get,
  lineOptions, money, options, showDialog, toast } from "/shared.js";

let tab = "orders";
let signedIn = false;
let loadVersion = 0;
let menu;
let reportFilters = {};
const nextStatus = { Received: "Preparing", Preparing: "Ready", Ready: "Completed" };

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

async function renderTab(initialOrders) {
  if (!signedIn) return;
  // Keep a slower request from replacing the screen after staff switch tabs.
  const version = ++loadVersion;
  const selected = tab;
  const content = get("#staff-content");
  content.textContent = "Loading…";
  try {
    if (selected === "orders") {
      const data = initialOrders || await api("/api/staff/orders");
      if (version === loadVersion) renderOrders(data);
    } else if (selected === "inventory") {
      menu = await api("/api/menu");
      if (version === loadVersion) renderInventory();
    } else {
      const report = await api("/api/staff/report?" + new URLSearchParams(reportFilters));
      if (version === loadVersion) renderReport(report);
    }
  } catch (error) {
    if (version !== loadVersion) return;
    content.innerHTML = '<div class="panel stack"><p></p><button class="button outline" type="button">Try again</button></div>';
    content.querySelector("p").textContent = error.message;
    content.querySelector("button").onclick = () => renderTab();
    if (error.status === 401) staffError(error);
  }
}

function renderOrders({ orders, statuses }) {
  const content = get("#staff-content");
  content.innerHTML = `<div class="staff-section-heading row wrap"><div>
    <h2>Pickup queue</h2><p class="muted">Start drinks in order. Mark completed after payment at pickup.</p>
    </div><button id="queue-refresh" class="button outline" type="button">Refresh orders</button></div>
    <label class="sort-label">Status <select id="status-filter">${options(["Open orders", "All orders", ...statuses])}</select></label>
    <div class="staff-grid" id="queue"></div>`;
  const filter = get("#status-filter");
  const queue = get("#queue");
  get("#queue-refresh").onclick = () => renderTab();
  // Filter the loaded orders by status and attach controls to the visible cards.
  function updateQueue() {
    const matches = orders.filter(order => filter.value === "All orders" || filter.value === order.status
      || (filter.value === "Open orders" && Object.hasOwn(nextStatus, order.status)));
    queue.innerHTML = matches.map(order => `<article class="order-card stack">
      <div class="row wrap"><h3>Order #${order.id}</h3><span class="tag">${esc(order.status)}</span></div>
      <p class="small">${esc(displayDate(order.placed_at))} · ${esc(order.pickup)}</p>
      <p>${esc(order.first_name || "Pickup name removed")}${order.phone ? " · " + esc(order.phone) : ""}</p>
      <ul>${order.items.map(line => `<li>${line.quantity} × ${esc(line.name)}${lineOptions(line) ? " · " + esc(lineOptions(line)) : ""}</li>`).join("")}</ul>
      <div class="row"><strong>${money(order.total)}</strong><span class="small">${order.paid ? "Paid" : "Unpaid"}</span></div>
      ${nextStatus[order.status] ? `<div class="row wrap"><button class="button plum" data-order="${order.id}"
        data-target="${nextStatus[order.status]}">${order.status === "Ready" ? "Mark paid &amp; complete" : "Mark " + nextStatus[order.status].toLowerCase()}</button>
        <button type="button" class="button danger" data-order="${order.id}" data-target="Cancelled">Cancel</button></div>` : ""}
      </article>`).join("") || '<p class="empty-panel">No orders match this filter. Refresh after placing a pickup order.</p>';
    queue.querySelectorAll("[data-order]").forEach(button => {
      button.onclick = async () => {
        const target = button.dataset.target;
        if ((target === "Cancelled" || target === "Completed") && button.dataset.confirm !== "yes") {
          button.dataset.confirm = "yes";
          button.textContent = target === "Cancelled" ? "Confirm cancellation" : "Confirm payment received";
          return;
        }
        button.disabled = true;
        try {
          const updated = await api("/api/staff/status", { id: Number(button.dataset.order), status: target });
          const position = orders.findIndex(order => order.id === updated.id);
          orders[position] = updated;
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

function renderInventory() {
  const content = get("#staff-content");
  content.innerHTML = `<div class="staff-section-heading row wrap"><div>
    <h2>Menu inventory</h2><p class="muted">Update stock and availability before taking orders.</p>
    </div><div class="row wrap"><button type="button" class="button outline" id="inventory-refresh">Refresh stock</button>
    <button type="button" class="button plum" id="new-item">Add menu item</button></div></div>
    <div class="filters"><label>Filter inventory<input id="inventory-search" type="search" placeholder="Name or category"></label></div>
    <div class="panel table-wrap"><table><caption>Pickup menu</caption>
    <thead><tr><th scope="col">Item</th><th scope="col">Price</th><th scope="col">Stock</th><th scope="col">Pickup</th><th scope="col">Edit</th></tr></thead>
    <tbody id="inventory-rows"></tbody></table></div>`;
  const search = get("#inventory-search");
  function updateInventory() {
    const query = search.value.trim().toLowerCase();
    const rows = menu.products.filter(item => `${item.name} ${item.category}`.toLowerCase().includes(query));
    get("#inventory-rows").innerHTML = rows.map(item => `<tr><td><strong>${esc(item.name)}</strong>
      <p class="small">${esc(item.category)}</p></td><td>${money(item.price)}</td><td>${item.stock}</td>
      <td>${item.available && item.stock > 0 ? "Available" : "Unavailable"}</td>
      <td><button class="link-button" type="button" data-item="${item.id}" aria-label="Edit ${esc(item.name)}">Edit</button></td></tr>`).join("")
      || '<tr><td colspan="5">No matching menu items.</td></tr>';
    get("#inventory-rows").querySelectorAll("[data-item]").forEach(button => {
      button.onclick = () => editProduct(menu.products.find(item => item.id === Number(button.dataset.item)));
    });
  }
  get("#new-item").onclick = () => editProduct({ id: 0, stock: 0, available: false });
  get("#inventory-refresh").onclick = () => renderTab();
  search.oninput = updateInventory;
  updateInventory();
}

// An item ID of zero creates a product. Existing items keep their original ID.
function editProduct(item) {
  showDialog(item.id ? `Edit ${item.name}` : "Add menu item", `<form class="form-stack" id="product-form">
    <label>Item name<input name="name" value="${esc(item.name)}" maxlength="80" required></label>
    <label>Category<select name="category">${options(menu.categories, item.category)}</select></label>
    <label>Description<textarea name="description" rows="2" maxlength="160">${esc(item.description)}</textarea></label>
    <div class="fields"><label>Price in dollars<input name="price" inputmode="decimal" value="${item.price ? (item.price / 100).toFixed(2) : ""}" required></label>
    <label>Stock<input type="number" min="0" max="10000" name="stock" value="${item.stock}" required></label></div>
    <label class="inline-check"><input type="checkbox" name="available"${item.available ? " checked" : ""}>Accept pickup orders for this item</label>
    <p class="form-error" role="alert"></p><button class="button plum" type="submit">Save item</button></form>`);
  const form = get("#product-form");
  form.onsubmit = async event => {
    event.preventDefault();
    const data = Object.fromEntries(new FormData(form));
    const price = centsFromInput(data.price.trim());
    if (!price || price > 99999) return formError(form, "Enter a price between $0.01 and $999.99.");
    const button = form.querySelector("button");
    button.disabled = true;
    try {
      await api("/api/staff/product", { id: item.id, name: data.name, category: data.category,
        description: data.description, price, stock: Number(data.stock), available: data.available === "on",
        previous_stock: item.stock });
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
  const categories = ["All", ...(menu?.categories || ["Milk Tea", "Fruit Tea", "Brown Sugar & Milk", "Matcha", "Coffee", "Slushes", "Yakult", "Croffles", "Seasonal"])];
  const csvLink = "/api/staff/report?" + new URLSearchParams({
    start: report.start, end: report.end, category: report.category, group: report.group, format: "csv"
  });
  const salesRows = report.rows.map(row => `<tr><td>${esc(row.name)}</td><td>${row.units}</td><td>${money(row.sales)}</td></tr>`).join("");
  const topRatings = Math.max(1, ...Object.values(report.ratings));
  const ratings = [5, 4, 3, 2, 1].map(rating => `<label>${rating} / 5
    <meter min="0" max="${topRatings}" value="${report.ratings[rating] || 0}" aria-label="Count of ${rating}-star responses"></meter>
    <span>${report.ratings[rating] || 0}</span></label>`).join("");
  get("#staff-content").innerHTML = `<div class="panel stack">
    <div class="row wrap"><div><h2>Sales report</h2><p class="muted">Completed, paid orders. Sales exclude tax.</p></div>
    <a class="button outline" href="${esc(csvLink)}">Download CSV</a></div>
    <form class="filters" id="report-filter">
      <label>Start date<input type="date" name="start" value="${esc(report.start)}" required></label>
      <label>End date<input type="date" name="end" value="${esc(report.end)}" required></label>
      <label>Category<select name="category">${options(categories, report.category)}</select></label>
      <label>Group by<select name="group">${options(["Product", "Category", "Day"], report.group)}</select></label>
      <button type="submit" class="button plum">Apply filters</button><p class="form-error" role="alert"></p>
    </form>
    <div class="report-cards"><p>Paid orders<strong>${report.orders}</strong></p>
    <p>Items sold<strong>${report.items}</strong></p><p>Net sales<strong>${money(report.sales)}</strong></p></div>
    <div class="table-wrap"><table><caption>Sales by ${esc(report.group.toLowerCase())}</caption>
    <thead><tr><th scope="col">${esc(report.group)}</th><th scope="col">Units</th><th scope="col">Sales</th></tr></thead>
    <tbody>${salesRows || '<tr><td colspan="3">No completed sales for these filters.</td></tr>'}</tbody></table></div>
    </div><div class="panel stack report-feedback"><h2>Customer feedback</h2>
    <p class="muted">${report.feedback_count} responses across the selected dates.</p>
    <div class="report-graph">${ratings}</div>
    ${report.feedback.map(row => `<article class="order-card"><h3>${esc(row.topic)} · ${row.rating}/5</h3>
      <p class="small">${esc(row.date)}</p><p>${esc(row.comment)}</p></article>`).join("")}
    </div>`;
  const form = get("#report-filter");
  form.onsubmit = event => {
    event.preventDefault();
    const filters = Object.fromEntries(new FormData(form));
    if (filters.start > filters.end) return formError(form, "Choose a start date on or before the end date.");
    reportFilters = filters;
    renderTab();
  };
}

get("#dashboard").querySelector("nav").addEventListener("click", event => {
  const button = event.target.closest("[data-tab]");
  if (!button) return;
  tab = button.dataset.tab;
  get("#dashboard").querySelectorAll("[data-tab]").forEach(control => control.setAttribute("aria-pressed", button === control));
  renderTab();
});

get("#login").onsubmit = async event => {
  event.preventDefault();
  const form = event.currentTarget;
  const button = form.querySelector("button");
  button.disabled = true;
  try {
    await api("/api/staff/login", { passphrase: new FormData(form).get("passphrase") });
    formError(form, "");
    setSignedIn(true);
    renderTab();
  } catch (error) {
    formError(form, error.message);
  } finally {
    button.disabled = false;
  }
};

get("#logout").onclick = async () => {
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

api("/api/menu").then(data => {
  menu = data;
  get("#staff-mode").textContent = data.demo ? "Demo mode · Orders and feedback are for testing." : "Live pickup orders";
}).catch(() => {});
api("/api/staff/orders").then(data => { setSignedIn(true); renderTab(data); }).catch(error => {
  setSignedIn(false);
  if (error.status !== 401) formError(get("#login"), error.message);
});
