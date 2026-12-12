# 05. Architecture

## Processes

| Process | Job | Can reach 1Password |
| --- | --- | --- |
| **Web client** | Draws the store, HUD and human controls | No |
| **Game server** | Owns position, catalog, stock, cart and checkout status | No |
| **MCP server** | Turns agent tool calls into game server commands | No |
| **Checkout broker** | Approval page, secrets, mock payment, receipts | Yes |

```text
Web client <--WebSocket--> Game server <--local HTTP--> Checkout broker --> 1Password
                               ^
                               | local HTTP
                           MCP server <--stdio--> Shopper agent
```

- **ARCH-1 (Must)** The game server holds the true state. The web client and MCP server send commands and show results; neither decides outcomes.
- **ARCH-2 (Must)** Human and agent commands go through the same rules for movement, distance, stock and cart.
- **ARCH-3 (Must)** The simulation runs on the server without a browser, so the agent can shop and tests can run headlessly.
- **ARCH-4 (Must)** Every service listens on `127.0.0.1` only.
- **ARCH-7 (Must)** The web server never serves keys, saved data or config files.
- **ARCH-5 (Must)** The game server and broker authenticate to each other with a random key created at startup. The MCP server has its own separate key, which the broker rejects.
- **ARCH-6 (Must)** Human-only commands, such as switching control, setting the budget or resetting, are rejected when they come from the MCP server.

## Tech stack

| Need | Choice |
| --- | --- |
| Language | TypeScript in strict mode, current Node.js LTS |
| 3D | Three.js |
| Web build | Vite |
| HUD and panels | React |
| Validation | Zod, shared by all processes |
| Agent interface | Official MCP TypeScript SDK |
| Secrets | `@1password/sdk`, installed only in the broker |
| Storage | SQLite for orders, stock and checkouts |
| Tests | Vitest for logic, Playwright for the browser |

The coding agent may replace a choice if it explains why first.

## Folders

```text
apps/
  web/            3D store and HUD
  game-server/    Simulation, cart, stock
  mcp-server/     Shopper agent tools
  broker/         Approval, 1Password, mock gateway
packages/
  shared/         Types, schemas, error codes, money functions
data/
  catalog.json
  layout.json
requirements/     These files
```

## Movement

- **NAV-1 (Must)** The server builds a walkable grid from `layout.json` and finds paths with A*.
- **NAV-2 (Must)** The simulation runs at 20 updates per second. The client smooths movement between updates.
- **NAV-3 (Must)** If a path is blocked for 3 seconds the server finds another. After three failed attempts it reports `blocked`.

## Persistence and recovery

- **STATE-1 (Must)** Orders, stock and checkouts survive a restart. Position and cart may reset.
- **STATE-2 (Must)** The broker saves the payment result before reporting it. After a restart, the game server asks the broker for the result of any unfinished checkout, so nothing is charged twice or lost.
- **STATE-3 (Must)** The web client reconnects by itself and reloads the full state.

## Running it

- **RUN-1 (Must)** `npm run dev` starts the web client, game server and a broker using the fake provider.
- **RUN-2 (Must)** `npm run broker:1password` starts the broker by itself with the 1Password provider, for use with `npm run dev:no-broker`.
- **RUN-3 (Must)** `npm test` runs all logic and headless tests without 1Password or internet access.
- **RUN-4 (Must)** A test mode speeds up movement and fixes random choices. It is off by default and refuses to start with the 1Password provider.
- **RUN-5 (Must)** The project README explains setup, how to connect an MCP client and how to reset the store.

## Logging

- **LOG-1 (Must)** Each agent action is logged with time, tool, result code and checkout ID where relevant.
- **LOG-2 (Must)** Logs list the fields they allow, rather than trying to filter out secrets afterwards.
