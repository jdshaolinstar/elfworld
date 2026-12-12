# 02. Aisles and catalog

This is the starting stock. When the agent loads a page, its products replace these. See [file 07](07-page-data-and-auto-navigation.md).

## Aisles

| Aisle | ID | Example products | Accent |
| --- | --- | --- | --- |
| 1. Video Games | `video-games` | Consoles, controllers, headsets, games, gift cards | Purple |
| 2. Appliances | `appliances` | Refrigerators, washers, microwaves, vacuums, coffee makers | Teal |
| 3. Electronics | `electronics` | TVs, laptops, tablets, headphones, cameras | Blue |
| 4. Office Supplies | `office-supplies` | Printers, paper, pens, chairs, desk lamps | Orange |

- **CAT-1 (Must)** Every product belongs to exactly one aisle.
- **CAT-2 (Must)** The first version has 12 products per aisle, 48 in total.
- **CAT-3 (Must)** Each aisle covers at least four subcategories and a range of low, middle and high prices.
- **CAT-4 (Must)** Brands and product names are fictional.
- **CAT-5 (Must)** At least one product per aisle is out of stock and at least one has only one unit left, so the agent has to handle both.
- **CAT-6 (Must)** Each aisle has at least two similar products with a real trade-off, such as a cheaper one with a lower rating.

## Product data

Products live in `data/catalog.json` and are validated when the server starts. An invalid catalog stops startup with an error naming the product and field.

```json
{
  "id": "vg-controller-01",
  "aisleId": "video-games",
  "subcategory": "controllers",
  "name": "Pulse Wireless Controller",
  "brand": "Northbyte",
  "description": "Wireless controller with remappable rear buttons.",
  "priceCents": 5999,
  "rating": 4.4,
  "reviewCount": 812,
  "specs": { "connection": "Bluetooth", "batteryHours": 30 },
  "stock": 7,
  "slot": { "shelf": "1A", "bay": 2, "level": 3 },
  "model": "controller"
}
```

- **DATA-1 (Must)** Prices are whole cents in USD. Never use floating-point numbers for money.
- **DATA-2 (Must)** Product IDs and shelf slots are unique.
- **DATA-3 (Must)** `model` names a reusable 3D shape. Products may share a shape with different colors and labels.
- **DATA-4 (Must)** Large items, such as refrigerators, stand on the floor. The cart holds a pickup ticket for them.

## Stock

- **STOCK-1 (Must)** Adding to the cart does not reserve stock.
- **STOCK-2 (Must)** Requesting checkout reserves stock for 5 minutes. Denial, failure, cancellation or expiry releases it.
- **STOCK-3 (Must)** Stock drops permanently only when payment succeeds, and never goes below zero.
- **STOCK-4 (Must)** A reset command restores the catalog, stock, cart and orders to their starting state.

## Pricing

- **PRICE-1 (Must)** The server calculates every total. It ignores prices sent by the browser or the agent.
- **PRICE-2 (Must)** Sales tax is a single configurable rate, 8% by default, applied to the subtotal and rounded half up to the nearest cent.
- **PRICE-3 (Must)** Checkout shows subtotal, tax and total separately.
