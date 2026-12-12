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
| `walk_to` | `aisleId`, `productId` or `"register"` | `movementId` | Action |
| `wait_for_arrival` | `movementId` | `arrived`, `moving`, `blocked` or `cancelled` | Read |
| `inspect_product` | `productId` | Full product details | Action |
| `add_to_cart` | `productId`, `quantity` | Updated cart | Action |
| `remove_from_cart` | `productId`, `quantity` | Updated cart | Action |
| `view_cart` | none | Items and estimated total | Read |
| `request_checkout` | `reason`, `idempotencyKey` | `checkoutId`, final total, status | Action |
| `get_checkout` | `checkoutId` | Status, and the receipt when paid | Read |
| `cancel_checkout` | `checkoutId` | Final status | Action |

## Browsing rules

- **AGENT-1 (Must)** `get_directory` lists aisles and subcategories, never individual products or prices.
- **AGENT-2 (Must)** `look_around` returns products within 6 m that are in line of sight: ID, name, price and distance only.
- **AGENT-3 (Must)** `inspect_product` and `add_to_cart` work only within 2.5 m of the product. Otherwise they return `TOO_FAR`.
- **AGENT-4 (Must)** `walk_to` accepts a product only after the agent has seen it in this session.
- **AGENT-5 (Must)** `request_checkout` works only at the register.
- **AGENT-6 (Must)** `walk_to` finds a path around obstacles and moves at normal walking speed. No teleporting, except in the test mode defined in file 05.
- **AGENT-7 (Must)** `wait_for_arrival` returns within 20 seconds. If the character is still walking it returns `moving`, and the agent calls it again.
- **AGENT-8 (Must)** Every action is visible in the 3D world and the HUD action log.

## Goal and limits

- **LIMIT-1 (Must)** The person sets the shopping goal and an optional budget in the HUD. The agent reads both from `get_status` and cannot change them.
- **LIMIT-2 (Must)** The server rejects a checkout whose total, including tax, is over budget.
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
get_directory            -> Aisle 1: Video Games (consoles, controllers, ...)
walk_to video-games      -> movementId m1
wait_for_arrival m1      -> arrived
look_around              -> Pulse Wireless Controller $59.99, 3.1 m ...
walk_to vg-controller-01 -> movementId m2
wait_for_arrival m2      -> arrived
inspect_product          -> 4.4 stars, 30-hour battery, 7 in stock
add_to_cart quantity 1   -> estimated total $64.79
walk_to register         -> movementId m3
wait_for_arrival m3      -> arrived
request_checkout         -> c1, $64.79, awaiting_approval
get_checkout c1          -> paid, receipt VM-1001, card ending 4242
```
