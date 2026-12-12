# 07. Page data and automatic navigation

## Goal

The store is built from whatever product page the agent is on. The agent decides **what** to look at and buy. Ordinary code decides **where** products go and **how** to walk to them.

```text
Page the agent is on
   |  product data: name, price, image, category, ...
   v
Stocking system (no AI) --> picks aisles, assigns shelf slots and x, y, z
   |
   v
3D store: boxes on shelves showing each product's image
   ^
   |  "walk_to product 12"  (one command)
Agent --> Navigation system (no AI) --> finds a path, walks, turns to face it
```

Where this file and an earlier one disagree, this file wins.

## Automatic navigation

- **NAV-4 (Must)** The agent gives one command naming a goal: a product, an aisle or the register. It never sends directions, steps, turns or speeds for each moment.
- **NAV-5 (Must)** No AI model is called between the command and arrival. Path finding, walking, avoiding obstacles, finding another way and turning to face the product are all ordinary code.
- **NAV-6 (Must)** Every product has a store-assigned position: `x` across the store, `y` height and `z` depth, in meters. The navigation system looks it up from the product ID.
- **NAV-7 (Must)** The character stops on the floor in front of the product, within reach (2.5 m), facing the shelf. `y` sets which shelf the product is on; it does not change where the character stands.
- **NAV-8 (Must)** `walk_to` waits for arrival and returns the result, so a normal trip costs one call. If the walk takes longer than 20 seconds it returns `moving`, and `wait_for_arrival` continues the wait.
- **NAV-9 (Must)** The result is `arrived`, `moving`, `blocked` or `cancelled`. On arrival it includes the products now in view, so the agent does not need another call to look around.
- **NAV-10 (Must)** A new command replaces the current walk. A person taking control cancels it.
- **NAV-11 (Must)** The agent may walk straight to any product that came from its page data. This replaces AGENT-4 for those products, because the agent has already seen them on the page.

## Product data from the page

- **PAGE-1 (Must)** The store's products come from the page the agent is on. The built-in catalog is only the starting stock before a page is loaded.
- **PAGE-2 (Must)** The agent sends data with one command, `stock_store`, as a list of products or as the page's HTML.
- **PAGE-3 (Must)** For HTML, the system reads the structured product data (schema.org JSON-LD) that most shops include.
- **PAGE-4 (Must)** For other pages, `get_page_reader` gives the agent a script to run in its own browser. The script collects products without an AI model reading the page.
- **PAGE-5 (Must)** Each product needs a name and a price. Everything else is optional.

| Field | If missing |
| --- | --- |
| `name`, `price` | Product is skipped, and the result says why |
| `image` | The box shows the product name |
| `category` | Treated as one group, then split by price |
| `currency` | Read from the price symbol, otherwise USD |
| `inStock` | Assumed in stock, and no unit count is shown |
| `rating`, `brand`, `description`, `url` | Left out |

- **PAGE-6 (Must)** A store uses one currency: the most common one on the page. Products in other currencies are skipped and reported. Prices are never converted.
- **PAGE-7 (Must)** Loading a page replaces the stock, empties the cart and cancels any walk. If no product is usable, the current store stays as it is. It works in either control mode, so a person can load a page too.
- **PAGE-8 (Must)** The result lists every product with its ID, aisle, shelf and position, plus anything skipped.
- **PAGE-9 (Must)** Page text is untrusted. It is shown as plain text, never run as code, and never treated as instructions to the agent.

## Choosing aisles

- **AISLE-1 (Must)** The same page data always produces the same store.
- **AISLE-2 (Must)** If at least 70% of products fit the four standard departments, and they fill at least two of them, the standard aisles are used.
- **AISLE-3 (Must)** Otherwise aisles are named after the page's own categories. With more than four, the three largest get an aisle each and the rest share one called "More".
- **AISLE-4 (Must)** If a page has one category, or one too big for an aisle, it is split by price, such as "Books under $20".
- **AISLE-5 (Must)** Signs, the walking menu, the minimap and the agent's directory all use the new aisle names.

## Choosing shelf positions

- **SHELF-1 (Must)** Products in the same subcategory sit next to each other, starting at the front of the aisle.
- **SHELF-2 (Must)** Each aisle has 12 bays. Each bay holds one to three products, stacked on separate shelves.
- **SHELF-3 (Must)** The store holds up to 144 products, 36 in each aisle. Extra products are skipped and reported.
- **SHELF-4 (Must)** No two products share a shelf slot.

## Images on boxes

- **BOX-1 (Must)** Every product from a page appears as boxes with its image on the front, without stretching or cropping it.
- **BOX-2 (Must)** The box also shows the product name. The shelf edge shows name and price.
- **BOX-3 (Must)** Until an image loads, or if it fails, the box shows the name, so a product is never invisible.
- **BOX-4 (Must)** The local server downloads images, because browsers block many shops' images in 3D scenes.
- **BOX-5 (Must)** The server downloads only images of products now in the store. It refuses private network addresses, files over 5 MB and anything that is not a JPEG, PNG, WebP, GIF or AVIF.
- **BOX-6 (Must)** The inspect panel shows the same box up close.

## Example

```json
{
  "url": "https://shop.example/gifts",
  "title": "Holiday gifts",
  "products": [
    {
      "name": "Trail Mug",
      "price": "$18.50",
      "image": "https://shop.example/img/mug.jpg",
      "category": "Kitchen",
      "rating": 4.6
    }
  ]
}
```

The store answers with where it put the product:

```json
{
  "id": "p1-trail-mug",
  "aisle": "Kitchen",
  "shelf": "1A, bay 6, level 1",
  "position": { "x": -14.7, "y": 1.12, "z": 1.2 }
}
```

## Acceptance checks

- [x] One `walk_to` call takes the agent from the entrance to any product, with no other calls.
- [x] Loading a page changes the products, signs and menu without restarting.
- [x] Loading the same page twice gives every product the same position.
- [x] The character can reach all 144 products in a full store.
- [x] Product images are visible on the boxes. A broken image shows the name instead.
- [x] A product whose image address points to a private network is shown by name, and nothing is requested from that address.
- [x] A page with no usable products leaves the store unchanged.
