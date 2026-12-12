# What's built so far

As of December 12, 2026.

## Working

**The store**
- A 3D store with four aisles, registers, other shoppers, a minimap and a third-person character
- 48 starting products across video games, appliances, electronics and office supplies
- Inspecting products, a cart with tax, sound and a reduced-motion option

**Stocking from a web page**
- Turns product data from a shop page into stocked shelves, with no AI involved
- Sorts products into aisles, gives each one a shelf position and shows its picture on boxes
- Includes a script the agent can run to collect products from the page it has open

**Agent shopping**
- Tools for any MCP client, such as Claude Code
- One command, such as "walk to this product", covers the whole walk. Ordinary code finds the path.
- A goal and budget that only a person can set. The budget covers all the agent's purchases for that goal.

**Checkout**
- A separate program with its own approval page. The agent has no tool that can approve.
- The card is read only after approval, from 1Password or a fake test card. The agent sees only the last four digits.
- Only published test cards work. Real cards are rejected.
- Orders, stock and the budget survive a restart, and nothing is charged twice

## Built but not tried for real

| What | What we know |
| --- | --- |
| Card from a real 1Password vault | The code loads the real 1Password SDK, but nobody has run it with a real account |
| A real AI agent shopping | A test script has used the tools and made a purchase. No AI model has yet |
| Sound | Nobody has listened to it yet |

## Not built

- Choosing gifts for a list of several people. The agent handles one goal at a time.
- Grok. The agent tools use MCP, but nothing here calls the Grok API yet.

## How the parts fit together

```text
Your browser <---> Store server <---> Checkout program ---> 1Password
                        ^                    ^
                        |                    |
                   Agent tools         You approve here
                        ^
                        |
                    AI agent
```

| Folder in `voltmart/` | What it holds |
| --- | --- |
| `apps/web` | The 3D store and on-screen panels |
| `apps/game-server` | Store rules, walking, stocking, stock and orders |
| `apps/mcp-server` | The agent's tools |
| `apps/broker` | Checkout, approval page and 1Password |
| `packages/shared` | Rules and data formats the parts share |
| `data` | Starting products, store layout and sample pages |
| `requirements` | The full plan |
| `tests` | 62 automated tests |

## How we got here

1. Wrote the requirements.
2. Built the store, its rules and the 3D world.
3. Added stocking from page data, product pictures and one-command walking for the agent.
4. Added checkout, approval, 1Password support, budgets and saved orders.
5. Fixed [getting stuck on the approval page](../../voltmart/docs/bugs/no-way-back-after-checkout.md) after checkout.
6. Fixed a security problem where the store's web server could expose its private keys to other local pages.

## Next steps

1. Connect a real 1Password vault and make one purchase.
2. Have a real agent run the seven scenarios in [the checklist](../../voltmart/requirements/06-build-plan-and-acceptance.md).
3. Decide whether the demo agent runs on Grok, and connect it to the store's tools.
4. Rehearse the demo from start to finish.
