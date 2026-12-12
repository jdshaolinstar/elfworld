# VoltMart

A 3D electronics store you can walk around in your browser. It runs entirely on your machine.

## Run it

Needs Node.js 24 or newer.

```bash
npm install
```

```bash
npm run dev
```

Open http://localhost:5173 in a desktop browser. Set `PORT` to use a different port.

## Controls

| Input | Action |
| --- | --- |
| W A S D or arrows | Move |
| Shift | Jog |
| Drag, or click to capture the mouse | Look around (Esc releases the mouse) |
| 1 to 4 | Walk to an aisle |
| 5 | Walk to the registers |
| E | Inspect the highlighted product |
| C | Open the cart, or reset the store from there |
| M | Sound on or off |
| Tab | Hand control to the agent, or take it back |

## Stock it from a web page

With the store running, load the sample page:

```bash
npm run stock -- data/sample-page.json
```

The store sorts the products into aisles, gives each one a shelf position and shows its picture on the boxes. Your own file needs a `url` and a list of `products`, each with a `name` and `price`. Add `image` and `category` for better results. The sample products and pictures come from dummyjson.com, so pictures need an internet connection.

## Let Grok shop

```bash
npm install
BROKER_CONFIG=config/broker.badges.json npm run dev
```

Press Tab in the store to hand over control, then in another terminal:

```bash
op run --environment <environmentID> -- npm run elf "A good laptop for my sister who codes, under $500"
```

Grok reads the goal and budget, walks the aisles, compares what it finds, puts one
thing in the cart, goes to the register and asks to buy. A person approves on the
broker's page. The card is read from 1Password only after that, and Grok sees only
the last four digits. Every run ends with a count of how many secret values reached
the model, which should always be 0.

Without `op run`, set `XAI_API_KEY` (or `FAL_KEY`) in the environment yourself.

## Badges: aisles an elf cannot enter

Each elf has a badge, and an aisle it cannot open is dark, barriered and marked
NO BADGE. The broker answers which aisles open by asking 1Password, and replies with
aisle IDs only, so nothing else in the system sees a credential. Switch elves in the
HUD and the lights move. See [docs/badges.md](docs/badges.md).

## Let an MCP agent shop

`.mcp.json` connects Claude Code when you start it in this folder. Other MCP clients can run `node apps/mcp-server/main.ts`.

1. Start the store. Select **Set goal** to enter what to buy and a budget.
2. Press Tab to hand over control.
3. Tell the agent to check its goal and start shopping.

The agent names a goal, such as a product, and the store does the walking. To stock the store from a shop page, the agent also needs a browser tool. It gets a script from `get_page_reader`, runs it in the page and sends the result to `stock_store`.

For a real demo, give the agent only the VoltMart tools and a browser. With shell access it could get around the approval step.

## Approve a purchase

When the agent or you check out at the registers, the store shows **Review purchase**. The first time, enter the approval code from the terminal. After you approve or deny, it takes you back to the store. Only this page can approve, and the agent has no tool for it. Requests expire after 5 minutes.

`npm run dev` pays with a fake test card. To read the card from 1Password instead, follow [the 1Password setup](docs/1password-setup.md).

## Change the starting stock

- `data/catalog.json`: products, prices and stock
- `data/layout.json`: aisles, colors and positions

Restart after changing either. A mistake in the catalog stops startup and names the product and field.

## Check it

```bash
npm test
```

```bash
npm run typecheck
```

## Saved data

Stock, orders and the budget are kept in `.voltmart`, which Git ignores. **Reset store** in the cart restores the starting stock and clears orders. To clear everything, stop the store and delete that folder.

`VOLTMART_TEST=1 npm run dev` runs walks eight times faster with repeatable shoppers. It doesn't work with 1Password.

## Differences from the requirements

- The HUD uses plain TypeScript instead of React because it is only a few panels.
- One process serves both the store logic and the web page. Checkout is separate.

See [requirements](requirements/README.md) for the full plan and [the checklist](requirements/06-build-plan-and-acceptance.md) for what still needs checking by hand.
