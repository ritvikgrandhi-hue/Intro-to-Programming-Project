const cartBadge = document.querySelector("#cart-count");

if (cartBadge) {
  try {
    const savedCart = JSON.parse(localStorage.getItem("dino-cart") || "[]");
    const itemCount = Array.isArray(savedCart)
      ? savedCart.reduce((count, item) => count + (Number(item.quantity) || 0), 0)
      : 0;
    cartBadge.textContent = itemCount;
  } catch {
    cartBadge.textContent = "0";
  }
}
