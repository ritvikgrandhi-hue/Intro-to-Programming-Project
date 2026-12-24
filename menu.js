// Chowbus pickup menu for Cranford, checked December 9, 2026.
// Prices are in cents. "available" is the published availability when checked.
// Keep product IDs stable so receipts and inventory refer to the same items.
const categories = [
  "Milk Tea",
  "Fruit Tea",
  "Brown Sugar & Milk",
  "Matcha",
  "Coffee",
  "Slushes",
  "Yakult",
  "Croffles",
  "Seasonal"
];

// These prices are added per drink when a customer chooses toppings.
const toppings = {
  "Brown sugar boba": 75,
  "Oreo": 75,
  "Lychee jelly": 75,
  "Crystal boba": 75,
  "Strawberry popping boba": 75,
  "Mango popping boba": 75
};

const sugar = [
  "Regular",
  "Less",
  "Half",
  "No added sugar"
];

const ice = [
  "Regular",
  "Less",
  "No ice"
];

// Each product follows the same shape so the menu, cart, and staff editor can share it.
// Keep IDs stable because saved orders refer to products by ID.
const products = [
  {
    "id": 1,
    "name": "Signature Black Milk Tea",
    "category": "Milk Tea",
    "price": 595,
    "description": "Black tea with a smooth, creamy finish.",
    "available": true,
    "source": "Chowbus",
    "modifiers": "drink",
    "large": true
  },
  {
    "id": 2,
    "name": "Jasmine Green Milk Tea",
    "category": "Milk Tea",
    "price": 625,
    "description": "Fragrant jasmine green tea and a creamy finish.",
    "available": true,
    "source": "Chowbus",
    "modifiers": "drink",
    "large": true
  },
  {
    "id": 3,
    "name": "Thai Milk Tea",
    "category": "Milk Tea",
    "price": 595,
    "description": "Bold Thai tea with a rich, creamy finish.",
    "available": true,
    "source": "Chowbus",
    "modifiers": "drink",
    "large": true
  },
  {
    "id": 4,
    "name": "Taro Milk Tea",
    "category": "Milk Tea",
    "price": 595,
    "description": "A mellow purple milk tea with a nutty taro flavor.",
    "available": true,
    "source": "Chowbus",
    "modifiers": "drink",
    "large": true
  },
  {
    "id": 5,
    "name": "Wintermelon Milk Tea",
    "category": "Milk Tea",
    "price": 650,
    "description": "Milk tea with mellow, caramel-like wintermelon.",
    "available": true,
    "source": "Chowbus",
    "modifiers": "drink",
    "large": true
  },
  {
    "id": 6,
    "name": "Tropical Fruit Punch",
    "category": "Fruit Tea",
    "price": 695,
    "description": "A punchy blend of tropical fruit flavors.",
    "available": true,
    "source": "Chowbus",
    "modifiers": "drink",
    "large": false
  },
  {
    "id": 7,
    "name": "Passion Fruit & Orange Juice",
    "category": "Fruit Tea",
    "price": 695,
    "description": "Tart passion fruit and sunny orange.",
    "available": true,
    "source": "Chowbus",
    "modifiers": "drink",
    "large": false
  },
  {
    "id": 8,
    "name": "Passion Fruit & Lemon Green Tea",
    "category": "Fruit Tea",
    "price": 695,
    "description": "Green tea with tangy passion fruit and bright lemon.",
    "available": true,
    "source": "Chowbus",
    "modifiers": "drink",
    "large": false
  },
  {
    "id": 9,
    "name": "Strawberry Lemon Green Tea",
    "category": "Fruit Tea",
    "price": 695,
    "description": "Strawberry, lemon and a refreshing green tea base.",
    "available": false,
    "source": "Chowbus",
    "modifiers": "drink",
    "large": false
  },
  {
    "id": 10,
    "name": "Grapefruit Breeze",
    "category": "Fruit Tea",
    "price": 695,
    "description": "A bright grapefruit refresher.",
    "available": true,
    "source": "Chowbus",
    "modifiers": "drink",
    "large": false
  },
  {
    "id": 11,
    "name": "Lychee Green Tea",
    "category": "Fruit Tea",
    "price": 695,
    "description": "Light green tea with fragrant lychee.",
    "available": true,
    "source": "Chowbus",
    "modifiers": "drink",
    "large": false
  },
  {
    "id": 12,
    "name": "Brown Sugar Milk",
    "category": "Brown Sugar & Milk",
    "price": 575,
    "description": "Creamy milk with deep caramel notes.",
    "available": true,
    "source": "Chowbus",
    "modifiers": "drink",
    "large": true
  },
  {
    "id": 13,
    "name": "Oreo Brown Sugar Milk",
    "category": "Brown Sugar & Milk",
    "price": 625,
    "description": "Brown sugar milk with chocolate cookie crunch.",
    "available": true,
    "source": "Chowbus",
    "modifiers": "drink",
    "large": true
  },
  {
    "id": 14,
    "name": "Strawberry Milk",
    "category": "Brown Sugar & Milk",
    "price": 625,
    "description": "Creamy milk swirled with strawberry.",
    "available": true,
    "source": "Chowbus",
    "modifiers": "drink",
    "large": true
  },
  {
    "id": 15,
    "name": "Mango Milk",
    "category": "Brown Sugar & Milk",
    "price": 625,
    "description": "A creamy sip with sunny mango flavor.",
    "available": true,
    "source": "Chowbus",
    "modifiers": "drink",
    "large": true
  },
  {
    "id": 16,
    "name": "Matcha Latte",
    "category": "Matcha",
    "price": 725,
    "description": "Earthy green matcha balanced with milk.",
    "available": true,
    "source": "Chowbus",
    "modifiers": "drink",
    "large": false
  },
  {
    "id": 17,
    "name": "Strawberry Matcha Latte",
    "category": "Matcha",
    "price": 799,
    "description": "Tart strawberry meets earthy matcha.",
    "available": true,
    "source": "Chowbus",
    "modifiers": "drink",
    "large": false
  },
  {
    "id": 18,
    "name": "Dirty Brown Sugar Matcha",
    "category": "Matcha",
    "price": 799,
    "description": "Matcha with espresso and brown sugar.",
    "available": true,
    "source": "Chowbus",
    "modifiers": "drink",
    "large": false
  },
  {
    "id": 19,
    "name": "Cookie Butter Matcha",
    "category": "Matcha",
    "price": 799,
    "description": "Matcha with a sweet, spiced cookie finish.",
    "available": true,
    "source": "Chowbus",
    "modifiers": "drink",
    "large": false
  },
  {
    "id": 20,
    "name": "Sweet Brown Sugar Latte",
    "category": "Coffee",
    "price": 575,
    "description": "Espresso, oat milk and brown sugar.",
    "available": true,
    "source": "Chowbus",
    "modifiers": "drink",
    "large": false
  },
  {
    "id": 21,
    "name": "Ube Latte",
    "category": "Coffee",
    "price": 575,
    "description": "A latte with mellow purple yam flavor.",
    "available": true,
    "source": "Chowbus",
    "modifiers": "drink",
    "large": false
  },
  {
    "id": 22,
    "name": "Americano",
    "category": "Coffee",
    "price": 575,
    "description": "Espresso lengthened with water.",
    "available": true,
    "source": "Chowbus",
    "modifiers": "drink",
    "large": false
  },
  {
    "id": 23,
    "name": "Latte",
    "category": "Coffee",
    "price": 575,
    "description": "Espresso with a smooth milk finish.",
    "available": true,
    "source": "Chowbus",
    "modifiers": "drink",
    "large": false
  },
  {
    "id": 24,
    "name": "Mango Slush",
    "category": "Slushes",
    "price": 799,
    "description": "Golden mango blended with ice.",
    "available": false,
    "source": "Chowbus",
    "modifiers": "frozen",
    "large": false
  },
  {
    "id": 25,
    "name": "Strawberry Slush",
    "category": "Slushes",
    "price": 799,
    "description": "A frosty strawberry blend.",
    "available": false,
    "source": "Chowbus",
    "modifiers": "frozen",
    "large": false
  },
  {
    "id": 26,
    "name": "Taro Milk Shake",
    "category": "Slushes",
    "price": 699,
    "description": "A thick shake with mellow taro flavor.",
    "available": false,
    "source": "Chowbus",
    "modifiers": "frozen",
    "large": false
  },
  {
    "id": 27,
    "name": "Yogurt Peach Smoothie",
    "category": "Slushes",
    "price": 799,
    "description": "Tangy yogurt and peach blended smooth.",
    "available": true,
    "source": "Chowbus",
    "modifiers": "frozen",
    "large": false
  },
  {
    "id": 28,
    "name": "Watermelon Slush",
    "category": "Slushes",
    "price": 799,
    "description": "A frosty take on juicy watermelon.",
    "available": false,
    "source": "Chowbus",
    "modifiers": "frozen",
    "large": false
  },
  {
    "id": 30,
    "name": "Honey Peach Jasmine",
    "category": "Slushes",
    "price": 799,
    "description": "A frozen blend with peach and jasmine notes.",
    "available": true,
    "source": "Chowbus",
    "modifiers": "frozen",
    "large": false
  },
  {
    "id": 32,
    "name": "Strawberry Yakult",
    "category": "Yakult",
    "price": 799,
    "description": "Tart cultured milk with strawberry.",
    "available": false,
    "source": "Chowbus",
    "modifiers": "drink",
    "large": false
  },
  {
    "id": 33,
    "name": "Mango Yakult",
    "category": "Yakult",
    "price": 799,
    "description": "Tart cultured milk with mango.",
    "available": false,
    "source": "Chowbus",
    "modifiers": "drink",
    "large": false
  },
  {
    "id": 37,
    "name": "Biscoff Croffle",
    "category": "Croffles",
    "price": 499,
    "description": "A crisp pressed croissant with spiced cookie spread.",
    "available": true,
    "source": "Chowbus",
    "modifiers": "food",
    "large": false
  },
  {
    "id": 40,
    "name": "Pumpkin Spice Black Milk Tea",
    "category": "Seasonal",
    "price": 799,
    "description": "Black milk tea finished with pumpkin spice foam.",
    "available": false,
    "source": "Chowbus",
    "modifiers": "drink",
    "large": false
  },
  {
    "id": 41,
    "name": "Pumpkin Spice Jasmine Milk Tea",
    "category": "Seasonal",
    "price": 799,
    "description": "Jasmine milk tea with pumpkin spice foam.",
    "available": false,
    "source": "Chowbus",
    "modifiers": "drink",
    "large": false
  },
  {
    "id": 42,
    "name": "Pumpkin Spice Thai Milk Tea",
    "category": "Seasonal",
    "price": 799,
    "description": "Thai tea finished with pumpkin spice foam.",
    "available": false,
    "source": "Chowbus",
    "modifiers": "drink",
    "large": false
  },
  {
    "id": 43,
    "name": "Pumpkin Spice Cream Croffle",
    "category": "Seasonal",
    "price": 499,
    "description": "A crisp pressed croissant with pumpkin spice cream.",
    "available": false,
    "source": "Chowbus",
    "modifiers": "food",
    "large": false
  }
];

// Old product IDs stay recognizable on earlier receipts, but are hidden from the menu.
const retired = {
  "29": "Piña Colada",
  "31": "Grapefruit Slush",
  "34": "Passion Fruit Yakult",
  "35": "Lemon Yakult",
  "36": "Grape Yakult",
  "38": "Nutella Banana Croffle",
  "39": "Dubai Chocolate Croffle"
};

module.exports = { categories, toppings, sugar, ice, products, retired };
