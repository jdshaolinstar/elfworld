# Getting started

You need [Node.js](https://nodejs.org) 24 or newer, Git and a desktop browser. You don't need 1Password yet, because the store starts with a fake test card.

## 1. Run the store

```bash
git clone https://github.com/jdshaolinstar/elfworld.git
```

```bash
cd elfworld/voltmart
```

```bash
npm install
```

```bash
npm run dev
```

Open http://localhost:5173. Keep the terminal visible, because it shows the **approval code** you need in step 3.

## 2. Look around

| Key | Action |
| --- | --- |
| W A S D | Move (hold Shift to jog) |
| Drag the mouse | Look around |
| 1 to 4 | Walk to an aisle |
| 5 | Walk to the registers |
| E | Inspect the highlighted product |
| C | Open the cart |
| Tab | Hand control to the agent, or take it back |

## 3. Buy something yourself

1. Press **1** to walk to the first aisle. Move up to a shelf until a product is highlighted.
2. Press **E**, then select **Add to cart**.
3. Press **5** to walk to the registers.
4. Press **C** and select **Check out**.
5. Select **Review purchase** and enter the approval code from the terminal.
6. Select **Approve**. You return to the store and see your receipt.

## 4. Fill the store from page data

With the store running, open a second terminal in `elfworld/voltmart`:

```bash
npm run stock -- data/sample-page.json
```

The aisles change to 68 new products with their pictures on the boxes. To go back, open the cart and select **Reset store**.

## 5. Let an agent shop

1. In the store, select **Set goal**. Enter what to buy and a budget.
2. Press **Tab** to hand over control.
3. Start Claude Code in `elfworld/voltmart`. It finds the store through `.mcp.json` and asks you to allow it.
4. Tell it: "Check your shopping goal and start shopping."
5. When it asks to buy, review the purchase as in step 3.

For a demo, give the agent only the VoltMart tools and a browser. An agent with terminal access could get around the approval step.

## 6. Use 1Password

Follow [the 1Password setup](../../voltmart/docs/1password-setup.md). Use only the published test card numbers in that guide. Never commit a token or paste one into a chat.

## Check your changes

Run these in `elfworld/voltmart` before you push:

```bash
npm test
```

```bash
npm run typecheck
```

## If something goes wrong

| Problem | Fix |
| --- | --- |
| "Port 5173 is already in use" | The store is already running. Stop the other copy with Ctrl+C |
| "Checkout is not running" | Restart with `npm run dev`, and look for a checkout error in the terminal |
| The approval code is refused | Each code works once. Use the latest one in the terminal |
| The agent says a person is in control | Press Tab in the store |
| Boxes show names instead of pictures | Pictures need an internet connection, and some sites block them |
| You want a completely fresh start | Stop the store, then delete `voltmart/.voltmart` |
