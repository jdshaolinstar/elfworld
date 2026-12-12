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

## Change the store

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

Built: store logic, movement, catalog, cart, and the 3D store with keyboard and mouse control.

Not built: the AI shopper's tools, checkout, 1Password, saved orders and sound. See [requirements](requirements/README.md).

Differences from the requirements: the HUD uses plain TypeScript instead of React because it is only a few panels, and one process serves both the store logic and the web page.
