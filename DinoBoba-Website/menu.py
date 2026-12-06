"""Starter catalog for the Cranford store. Prices are integer cents."""

CATEGORIES = ["Milk Tea", "Fruit Tea", "Brown Sugar & Milk", "Matcha", "Coffee",
              "Slushes", "Yakult", "Croffles", "Seasonal"]

TOPPINGS = {
    "Brown sugar boba": 75,
    "Oreo": 75,
    "Lychee jelly": 75,
    "Crystal boba": 75,
    "Strawberry popping boba": 75,
    "Mango popping boba": 75,
}
SUGAR_LEVELS = ["Regular", "Less", "Half", "No added sugar"]
ICE_LEVELS = ["Regular", "Less", "No ice"]

# name, category index, pickup price, short original description, availability,
# catalog source. Platform-only pickup prices are estimates from the project prototype.
_ROWS = [
    ("Signature Black Milk Tea", 0, 595, "Black tea with a smooth, creamy finish.", True, "Chowbus"),
    ("Jasmine Green Milk Tea", 0, 625, "Fragrant jasmine green tea and a creamy finish.", True, "Chowbus"),
    ("Thai Milk Tea", 0, 595, "Bold Thai tea with a rich, creamy finish.", True, "Chowbus"),
    ("Taro Milk Tea", 0, 595, "A mellow purple milk tea with a nutty taro flavor.", True, "Chowbus"),
    ("Wintermelon Milk Tea", 0, 650, "Milk tea with mellow, caramel-like wintermelon.", True, "Chowbus"),
    ("Tropical Fruit Punch", 1, 695, "A punchy blend of tropical fruit flavors.", True, "Chowbus"),
    ("Passion Fruit & Orange Juice", 1, 695, "Tart passion fruit and sunny orange.", True, "Chowbus"),
    ("Passion Fruit & Lemon Green Tea", 1, 695, "Green tea with tangy passion fruit and bright lemon.", True, "Chowbus"),
    ("Strawberry Lemon Green Tea", 1, 695, "Strawberry, lemon and a refreshing green tea base.", True, "Chowbus"),
    ("Grapefruit Breeze", 1, 695, "A bright grapefruit refresher.", True, "Chowbus"),
    ("Lychee Green Tea", 1, 695, "Light green tea with fragrant lychee.", True, "Chowbus"),
    ("Brown Sugar Milk", 2, 575, "Creamy milk with deep caramel notes.", True, "Chowbus"),
    ("Oreo Brown Sugar Milk", 2, 625, "Brown sugar milk with chocolate cookie crunch.", True, "Chowbus"),
    ("Strawberry Milk", 2, 625, "Creamy milk swirled with strawberry.", True, "Chowbus"),
    ("Mango Milk", 2, 625, "A creamy sip with sunny mango flavor.", True, "Chowbus"),
    ("Matcha Latte", 3, 725, "Earthy green matcha balanced with milk.", True, "Chowbus"),
    ("Strawberry Matcha Latte", 3, 799, "Tart strawberry meets earthy matcha.", True, "Chowbus"),
    ("Dirty Brown Sugar Matcha", 3, 799, "Matcha with espresso and brown sugar.", True, "Chowbus"),
    ("Cookie Butter Matcha", 3, 799, "Matcha with a sweet, spiced cookie finish.", False, "Chowbus"),
    ("Sweet Brown Sugar Latte", 4, 575, "Espresso, oat milk and brown sugar.", True, "Chowbus"),
    ("Ube Latte", 4, 575, "A latte with mellow purple yam flavor.", True, "Chowbus"),
    ("Americano", 4, 575, "Espresso lengthened with water.", True, "Chowbus"),
    ("Latte", 4, 575, "Espresso with a smooth milk finish.", True, "Chowbus"),
    ("Mango Slush", 5, 799, "Golden mango blended with ice.", True, "Chowbus"),
    ("Strawberry Slush", 5, 799, "A frosty strawberry blend.", True, "Chowbus"),
    ("Taro Milk Shake", 5, 699, "A thick shake with mellow taro flavor.", False, "Chowbus"),
    ("Yogurt Peach Smoothie", 5, 799, "Tangy yogurt and peach blended smooth.", True, "Chowbus"),
    ("Watermelon Slush", 5, 799, "A frosty take on juicy watermelon.", False, "Chowbus"),
    ("Piña Colada", 5, 799, "Tropical pineapple and coconut in a frozen blend.", False, "Chowbus"),
    ("Honey Peach Jasmine", 5, 799, "A frozen blend with peach and jasmine notes.", True, "Chowbus"),
    ("Grapefruit Slush", 5, 799, "Tart grapefruit blended with ice.", True, "Chowbus"),
    ("Strawberry Yakult", 6, 799, "Tart cultured milk with strawberry.", True, "Chowbus"),
    ("Mango Yakult", 6, 799, "Tart cultured milk with mango.", True, "Chowbus"),
    ("Passion Fruit Yakult", 6, 799, "Tart cultured milk with passion fruit.", True, "Chowbus"),
    ("Lemon Yakult", 6, 799, "Tart cultured milk with lemon.", True, "Chowbus"),
    ("Grape Yakult", 6, 799, "Tart cultured milk with grape.", True, "Chowbus"),
    ("Biscoff Croffle", 7, 499, "A crisp pressed croissant with spiced cookie spread.", True, "Chowbus"),
    ("Nutella Banana Croffle", 7, 499, "A pressed croissant with banana and chocolate-hazelnut spread.", False, "Delivery menu"),
    ("Dubai Chocolate Croffle", 7, 499, "A pressed croissant with chocolate and pistachio.", False, "Delivery menu"),
    ("Pumpkin Spice Black Milk Tea", 8, 799, "Black milk tea finished with pumpkin spice foam.", False, "Chowbus"),
    ("Pumpkin Spice Jasmine Milk Tea", 8, 799, "Jasmine milk tea with pumpkin spice foam.", False, "Chowbus"),
    ("Pumpkin Spice Thai Milk Tea", 8, 799, "Thai tea finished with pumpkin spice foam.", False, "Chowbus"),
    ("Pumpkin Spice Cream Croffle", 8, 499, "A crisp pressed croissant with pumpkin spice cream.", False, "Chowbus"),
]

CATALOG = []
for index, (name, category, price, description, available, source) in enumerate(_ROWS, start=1):
    pastry = category == 7 or "Croffle" in name
    CATALOG.append({
        "id": index,
        "name": name,
        "category": CATEGORIES[category],
        "price": price,
        "description": description,
        "available": available,
        "source": source,
        "modifiers": "food" if pastry else "frozen" if category == 5 else "drink",
        "large": category in (0, 2) and not pastry,
    })
