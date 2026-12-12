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
| Tab | Hand control to the agent, or take it back |

## Stock it from a web page

With the store running, load the sample page:

```bash
npm run stock -- data/sample-page.json
```

The store sorts the products into aisles, gives each one a shelf position and shows its picture on the boxes. Your own file needs a `url` and a list of `products`, each with a `name` and `price`. Add `image` and `category` for better results. The sample products and pictures come from dummyjson.com, so pictures need an internet connection.

## Let an agent shop

`.mcp.json` connects Claude Code when you start it in this folder. Other MCP clients can run `node apps/mcp-server/main.ts`.

1. Start the store and press Tab to hand over control.
2. Ask the agent to shop, for example: "Open this gift page, stock the store from it and put the best mug under $20 in the cart."

The agent names a goal, such as a product, and the store does the walking. To read a shop page, the agent also needs a browser tool. It gets a script from `get_page_reader`, runs it in the page and sends the result to `stock_store`.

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

## Built so far

Built: the 3D store, movement, cart, stocking from page data, product images, and agent tools with automatic walking.

Not built: checkout, 1Password, budgets, saved orders and sound. See [requirements](requirements/README.md).

Differences from the requirements: the HUD uses plain TypeScript instead of React because it is only a few panels, and one process serves both the store logic and the web page.
