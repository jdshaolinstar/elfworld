# 🎁 Elfworld: Santa's Secret Shopper

**A 3D store where Grok does the shopping, a person approves the spending, and 1Password decides which doors open.**

Built at [Santa's Agenthon](https://luma.com/1password-hra2). 1Password × Grok Bot, December 12 2026, San Francisco.
Mission: **The Gift Whisperer**, find the perfect gift for everyone on the list, within budget.

![Santa's list filling in as the elf shops](docs/images/santas-list.png)

---

## The idea

Most agent demos put a secret in a vault and read it back out. We wanted to see the
security, not take it on trust. So Elfworld turns 1Password into something you can
**watch**:

- **An aisle the elf has no credential for is dark**, barriered and marked NO BADGE.
  The lights are a live reading of what 1Password will let that elf do, not decoration.
- **The card is never in the agent's reach.** A separate broker reads it from 1Password
  only after a person clicks Approve, pays a mock gateway, and hands back a receipt
  showing four digits.
- **Every run counts the leaks.** The elf scans the whole conversation it had with Grok
  for anything shaped like a key or a card number. It prints the number. It is 0.

## What happens in a run

```text
🎅 Santa's elf is on the job: "Mum loves her morning coffee and crosswords,
   Dad is always losing his headphones, and my sister streams games."
🧠 Thinking with grok-4.7
🔐 Payment details stay in 1Password. The elf never sees them.

  · Checking the list and the budget
  · Walking to office-supplies
  · Putting of-pens-01 in the cart
  · Writing on Santa's list: of-pens-01 for Mum
  ...
  · At the register, asking to buy
  · Waiting for a person to approve

🎁 All three presents are wrapped and paid for.
   - Mum gets Glide Gel Pens and a Halo LED desk lamp. The coffee-maker aisle was
     closed to my badge, so I could not pick up a coffee gift.
   - Dad gets Hush Lite wireless headphones.
   - Your sister gets an Echo 7 gaming headset plus a $100 Novaplay gift card.
   Total: $371.49, under the $400 budget. Visa ending 4242, receipt VM-1002.

🔒 Secret values Grok saw: 0
```

Grok noticed the locked aisle and said so, unprompted. Nobody wrote that line.

## Three things to look at

### 1. The lights are the permission model

![An aisle the badge does not open](docs/images/locked-aisle.png)

Each elf carries a badge: a set of aisles, each gated by one 1Password secret reference.
The **broker** answers "may this elf enter?", because it is the only process holding the
token, and it replies with aisle IDs and nothing else. Switch elves in the HUD and the
lights move.

The store re-asks every two seconds, so **revoking access in 1Password closes the aisle
while you watch**, with no restart and no code change.

An agent that tries anyway gets `NOT_AUTHORIZED`, and on a second attempt security walks
it to the front of the store.

See [docs/badges.md](voltmart/docs/badges.md).

### 2. The human holds the card

![Approving a purchase](docs/images/approval.png)

The agent can ask to buy. It cannot buy. The approval page runs on its own origin behind
a one-time code, shows the basket and the agent's own reason, and only then does the
broker read the card, use it once, and forget it.

### 3. The elf shops for everyone at once

One wish can name several people. The elf plans a share of the budget for each, works
through the list, and writes on Santa's list who every present is for. If the money will
not stretch, it says who it could not shop for rather than going over.

## The demo video

`elfworld-demo.mp4` (98s). The store, the badge checks, the scam reporting, the approval and the
receipt in it are all live. The shopper's turn-by-turn decisions are a Grok session recorded
earlier the same afternoon and replayed, because the API key hit its spending limit during the
take.

## Run it

Needs Node 24 or newer. On Windows:

```powershell
.\start.ps1                                        # the store, badges on
.\elf.ps1 "Presents for Mum, Dad and my sister"    # send the elf shopping
```

`start.ps1` installs dependencies on first run, and if the system Node is older than 24
it picks up a portable copy from `~\tools` for that window only, leaving the rest of the
machine alone. Set `OP_ENVIRONMENT` to your 1Password environment ID and `elf.ps1` runs
the elf under `op run`.

By hand:

```bash
cd voltmart
npm install
BROKER_CONFIG=config/broker.badges.json npm run dev
```

Open http://localhost:5173, set a goal and budget, press **Tab** to hand over control,
then in another terminal:

```bash
op run --environment <environmentID> -- npm run elf "Presents for Mum, Dad and my sister"
```

Approve the purchase at http://127.0.0.1:5174 with the code printed in the store's terminal.

Without `op run`, set `XAI_API_KEY` (or `FAL_KEY`) yourself, but the whole point is that
you do not have to.

## How it is put together

| Piece | What it does |
| --- | --- |
| `voltmart/apps/web` | The 3D store: three.js, a character you can walk, aisles, a minimap and the HUD |
| `voltmart/apps/game-server` | The simulation, the agent tools, and who may enter where |
| `voltmart/apps/broker` | The only process that touches 1Password. Reads the card after approval, answers badge questions |
| `voltmart/apps/elf` | Grok's shopping loop and the leak scanner |
| `voltmart/apps/mcp-server` | The same tools over MCP, so Claude Code or any MCP client can shop too |

**The security line:** the browser, the game server, the MCP server and the model all run
without the 1Password token. Only the broker has it, and the only things it ever returns
are a receipt with four digits and a list of aisle IDs. A test asserts that no `op://`
reference ever leaves it.

74 tests. `npm test` and `npm run typecheck` in `voltmart/`.

## Credits

Built by [@jdshaolinstar](https://github.com/jdshaolinstar) and
[@migueltillisjr](https://github.com/migueltillisjr).

The [Agenthon starter project](starter/) is vendored under `starter/` for reference
(MIT, by [tony-workbench](https://github.com/tony-workbench/santa-shopping-elf)). It is
not part of the build.

Nothing here spends real money. Published test card numbers only.
