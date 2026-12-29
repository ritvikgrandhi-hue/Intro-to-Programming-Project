// Browser helpers shared by the storefront and staff dashboard.
const dollars = new Intl.NumberFormat("en-US", {
  style: "currency",
  currency: "USD"
});

export const money = function (cents) { return dollars.format(cents / 100); };
// Short helper for finding an element by its CSS selector.
export const get = function (selector) { return document.querySelector(selector); };

// Display menu names and customer text as text when inserting them into HTML.
export function escapeHTML(value) {
  const htmlEntities = {
    "&": "&amp;",
    "<": "&lt;",
    ">": "&gt;",
    '"': "&quot;",
    "'": "&#39;"
  };

  return String(value ?? "").replace(/[&<>"']/g, function (character) { return htmlEntities[character]; });
}

// Send JSON to the server and pass its error messages back to the form.
export async function api(path, data) {
  const requestOptions = data === undefined
    ? {}
    : {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(data)
      };
  const response = await fetch(path, requestOptions);
  const result = await response.json();
  if (!response.ok) {
    const error = new Error(result.error || "Try again in a moment.");
    error.status = response.status;
    throw error;
  }
  return result;
}

export function options(values, selected) {
  return values.map(function (value) {
    const selectedAttribute = value === selected ? " selected" : "";
    return `<option${selectedAttribute}>${escapeHTML(value)}</option>`;
  }).join("");
}

// Check a dollar amount and convert it to whole cents.
export function centsFromInput(text) {
  if (!/^\d{1,5}(?:\.\d{1,2})?$/.test(text)) return null;
  const [dollars, cents = ""] = text.split(".");
  return Number(dollars) * 100 + Number(cents.padEnd(2, "0"));
}

// Reuse the native dialog for forms and receipts and focus its current heading.
export function showDialog(title, content) {
  const dialog = get("#dialog");
  dialog.innerHTML = `<div class="dialog-inner"><header class="dialog-header">
    <h2 id="dialog-title" tabindex="-1">${escapeHTML(title)}</h2>
    <button class="close" type="button" aria-label="Close dialog">×</button>
    </header>${content}</div>`;
  dialog.querySelector(".close").onclick = function () { dialog.close(); };

  if (!dialog.open) dialog.showModal();
  dialog.scrollTop = 0;
  get("#dialog-title").focus();
}

let toastTimer;
export function toast(message) {
  const notification = get("#toast");
  notification.textContent = message;
  notification.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(function () {
    notification.hidden = true;
  }, 3700);
}

export function formError(form, message) {
  form.querySelector(".form-error").textContent = message;
}

export function displayDate(seconds) {
  return new Intl.DateTimeFormat("en-US", {
    timeZone: "America/New_York",
    month: "short",
    day: "numeric",
    hour: "numeric",
    minute: "2-digit"
  }).format(seconds * 1000) + " ET";
}

export function lineOptions(line) {
  const notes = [];
  if (line.size === "Large") notes.push("Large");
  if (line.sugar && line.sugar !== "Regular") notes.push(`Sweetness: ${line.sugar}`);
  if (line.ice && line.ice !== "Regular") notes.push(`Ice: ${line.ice}`);
  return [...notes, ...line.toppings].join(" · ");
}

export function readLocal(key, fallback) {
  try {
    return JSON.parse(localStorage.getItem(key)) ?? fallback;
  } catch {
    return fallback;
  }
}

export function writeLocal(key, value) {
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch {
    // The site still works with temporary state when browser storage is blocked.
  }
}
