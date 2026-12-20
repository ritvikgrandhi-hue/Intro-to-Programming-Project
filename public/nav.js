const badge = document.querySelector("#cart-count");

if (badge) {
  try {
    const cart = JSON.parse(localStorage.getItem("dino-cart") || "[]");
    badge.textContent = Array.isArray(cart)
      ? cart.reduce((count, item) => count + (Number(item.quantity) || 0), 0)
      : 0;
  } catch {
    badge.textContent = "0";
  }
}
