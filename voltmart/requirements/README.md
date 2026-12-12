# VoltMart: a virtual store an AI agent can shop in

VoltMart is a 3D big-box electronics store that runs in the browser. An AI agent controls a character who walks the aisles, looks at products, fills a cart and makes a simulated purchase. The payment details come from 1Password, and the agent never sees them.

A person can watch the agent, take over the controls, and approve or deny each purchase.

## The requirement files

| File | Covers |
| --- | --- |
| [01-world-and-gameplay.md](01-world-and-gameplay.md) | Store layout, look and feel, camera, controls, HUD |
| [02-aisles-and-catalog.md](02-aisles-and-catalog.md) | The four aisles, product data, stock rules |
| [03-agent-interface.md](03-agent-interface.md) | The tools the agent uses to see, move and shop |
| [04-checkout-and-1password.md](04-checkout-and-1password.md) | Cart to receipt, approval, 1Password setup, secret handling |
| [05-architecture.md](05-architecture.md) | Processes, tech stack, folders, shared state |
| [06-build-plan-and-acceptance.md](06-build-plan-and-acceptance.md) | Build order and the tests that decide when it is done |
| [07-page-data-and-auto-navigation.md](07-page-data-and-auto-navigation.md) | Stocking the store from the page the agent is on, product images, one-command walking |

Each requirement has an ID such as `WORLD-3`. **Must** means required for the first version. **Should** means build it after every Must works. If two files disagree, the file that owns the topic in the table above wins. File 07 was added later and wins over files 01 to 05.

## The main scenario

1. The user tells the agent: "Find me a wireless controller under $70 and buy it."
2. The agent reads the store directory and walks to the Video Games aisle.
3. It looks at the shelves, inspects a few products and compares them.
4. It adds one to the cart, walks to the register and requests checkout.
5. The user sees the item, total and agent's reason on an approval screen, and approves.
6. A separate checkout broker reads the fake card from 1Password and pays a mock payment gateway.
7. The agent gets a receipt showing only the last four digits of the card.

## Two different agents

- **The coding agent** builds this project from these files. It does not need 1Password access; it builds and tests with a fake secret provider.
- **The shopper agent** plays inside the finished store. It gets only the tools in file 03.

## Out of scope for the first version

- Real purchases, real cards, real retailers (product data may come from real pages, but nothing can be bought there)
- Streets, vehicles, weapons, combat or crime
- Multiplayer, mobile controls, user accounts
- Best Buy names, logos, colors or store designs, and any GTA assets. Both are references for feel only.

## Assumptions to change if they are wrong

- It runs locally in a desktop browser, not in Unity or Unreal.
- "GTA-like" means a third-person character, a free camera, a minimap and a lived-in space, with stylized graphics rather than photorealism.
- The store has exactly four aisles. Their product types can change with the page data.
- Every purchase needs human approval by default.

## Prompt to start the coding agent

```text
Read every file in requirements/ before writing code. Build the milestones in
06-build-plan-and-acceptance.md in order. After each milestone, run its checks,
show me the results, and stop for my review. Use the fake secret provider for
all development and tests. Never ask me to paste a 1Password token or card
number into chat. If a requirement is unclear or conflicts with another, ask.
```
