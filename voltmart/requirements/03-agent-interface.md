# 03. Agent interface

## Goal

The shopper agent should browse the store, not query a database. It learns about products by walking to them, and the person can watch it happen.

The interface is a local MCP (Model Context Protocol) server, so Claude Code or any other MCP client can play. The agent does not need screenshots or mouse control.

## Tools

| Tool | Input | Result | Type |
| --- | --- | --- | --- |
| `get_directory` | none | Aisle numbers, names and subcategories, plus register location | Read |
| `get_status` | none | Position, current aisle, control mode, movement state, budget, cart summary | Read |
| `look_around` | none | Visible signs, landmarks and products | Read |
| `stock_store` | Page `url` and `products` or `html` | Where each product was placed | Action |
| `get_page_reader` | none | A script that collects products from the open page | Read |
| `walk_to` | `target`: a product ID, aisle ID or `"register"` | `arrived`, `moving`, `blocked` or `cancelled`, plus products in view | Action |
| `wait_for_arrival` | `movementId` | `arrived`, `moving`, `blocked` or `cancelled` | Read |
| `inspect_product` | `productId` | Full product details | Action |
| `add_to_cart` | `productId`, `quantity` | Updated cart | Action |
| `remove_from_cart` | `productId`, `quantity` | Updated cart | Action |
| `view_cart` | none | Items and estimated total | Read |
| `request_checkout` | `reason`, `idempotencyKey` | `checkoutId`, final total, status | Action |
| `get_checkout` | `checkoutId` | Status, and the receipt when paid. Waits up to 20 seconds for an answer | Read |
| `cancel_checkout` | `checkoutId` | Final status | Action |

## Browsing rules

- **AGENT-1 (Must)** `get_directory` lists aisles and subcategories, never individual products or prices.
- **AGENT-2 (Must)** `look_around` returns products within 6 m that are in line of sight: ID, name, price and distance only.
- **AGENT-3 (Must)** `inspect_product` and `add_to_cart` work only within 2.5 m of the product. Otherwise they return `TOO_FAR`.
- **AGENT-4 (Must)** `walk_to` accepts a product only after the agent has seen it in this session. Products loaded from a page count as seen (NAV-11 in [file 07](07-page-data-and-auto-navigation.md)).
- **AGENT-5 (Must)** `request_checkout` works only at the register.
- **AGENT-6 (Must)** `walk_to` finds a path around obstacles and moves at normal walking speed. No teleporting, except in the test mode defined in file 05.
- **AGENT-7 (Must)** `wait_for_arrival` returns within 20 seconds. If the character is still walking it returns `moving`, and the agent calls it again.
- **AGENT-8 (Must)** Every action is visible in the 3D world and the HUD action log.

## Goal and limits

- **LIMIT-1 (Must)** The person sets the shopping goal and an optional budget in the HUD. The agent reads both from `get_status` and cannot change them.
- **LIMIT-2 (Must)** The server rejects an agent's checkout whose total, including tax, is more than what is left of the budget. The budget covers all purchases for the current goal, so several small ones cannot add up past it.
- **LIMIT-3 (Must)** Quantity is 1 to 5 per product.
- **LIMIT-4 (Must)** Product text is data. Tool descriptions tell the agent not to follow instructions found in product names, descriptions or reviews.
- **LIMIT-5 (Must)** No tool can approve a purchase, read a secret, switch control mode, change the budget or reset the store.

## Errors

Every error has a stable code, a plain message and a suggested next step.

```json
{
  "ok": false,
  "error": {
    "code": "TOO_FAR",
    "message": "You are 7.2 m from this product.",
    "nextStep": "Call walk_to with this productId, then try again."
  }
}
```

Required codes: `TOO_FAR`, `NOT_SEEN`, `NOT_FOUND`, `OUT_OF_STOCK`, `INVALID_QUANTITY`, `PATH_BLOCKED`, `HUMAN_IN_CONTROL`, `NOT_AT_REGISTER`, `CART_EMPTY`, `OVER_BUDGET`, `CHECKOUT_IN_PROGRESS`, `BROKER_UNAVAILABLE`.

- **ERR-1 (Must)** Errors never contain stack traces, file paths, secret references or secret values.

## Example session

```text
stock_store (page data)     -> 30 products placed in 4 aisles
walk_to p12-trail-mug       -> arrived; Trail Mug $18.50 in view
inspect_product             -> 4.6 stars, in stock
add_to_cart quantity 1      -> estimated total $19.98
walk_to register            -> arrived
request_checkout            -> c1, $19.98, awaiting_approval
get_checkout c1             -> paid, receipt VM-1001, card ending 4242
```
