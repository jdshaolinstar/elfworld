# Demo script — 90 seconds

One agent, one job, shown live. The whole case is: **you can see the security**.

## Before you start

Two terminals and two browser windows, arranged so the store fills the screen and the
elf's terminal sits beside it. The terminal matters: the leak count only appears there.

```bash
# Terminal 1 — the store
cd voltmart
ELF_ID=elf-holly BROKER_CONFIG=config/broker.badges.json npm run dev

# Terminal 2 — ready, do not run yet
cd voltmart
op run --environment <environmentID> -- npm run elf "Mum loves her morning coffee and crosswords, Dad is always losing his headphones, and my sister streams games. Keep the whole lot under the budget."
```

In the store: set the goal to **"Presents for Mum, Dad and my sister"** with a **$400**
budget, then press **Tab** to hand control to the agent. Sign in to the approval page at
http://127.0.0.1:5174 with the code from Terminal 1 **before** you start, so you are not
typing a code on stage.

Reset the store from the cart dialog if you have already bought something.

## The shots

| # | Time | On screen | What to say |
| --- | --- | --- | --- |
| 1 | 0:00–0:10 | The store, elf standing in the aisle | "This is a shop. A real one, in the sense that everything in it came off a real product page. Our elf is about to do the Christmas shopping, and it is Grok doing the thinking." |
| 2 | 0:10–0:20 | Pan to the dark aisle with the NO BADGE barrier | "Except this aisle. Our elf has no credential for it, so the lights are off. That is not a texture we painted. It is 1Password saying no." |
| 3 | 0:20–0:30 | Click Nim, then Pip in the badge panel | "Different elf, different badge, different doors. The store asks 1Password every two seconds — revoke an elf's access and the aisle goes dark while you are standing in it." |
| 4 | 0:30–0:50 | Start Terminal 2. Elf walks, inspects, carts. Santa's list fills in | "One wish, three people, one budget. It plans a share for each, walks the aisles, compares what it finds, and writes on Santa's list who each present is for." |
| 5 | 0:50–1:05 | Approval page, with the agent's reason | "It cannot buy anything. It can only ask. Here is the basket and the elf's own reason for each pick — and I am the one who decides." |
| 6 | 1:05–1:15 | Click Approve. Receipt appears | "Now, and only now, a separate process reads the card from 1Password, uses it once, and forgets it. The receipt comes back as four digits." |
| 7 | 1:15–1:30 | The terminal: the summary and `🔒 Secret values Grok saw: 0` | "And the part I care about. Every run scans the whole conversation the model saw for anything shaped like a card or a key. Zero. The elf did the shopping and never once held the wallet." |

## The line to land on

> "The agent did the shopping. It never held the wallet, and it could only open the doors
> we gave it keys to — and you could see both, the whole way through."

## If something breaks

- **Elf says HUMAN_IN_CONTROL** — press Tab in the store.
- **Checkout expires** — it lasts 5 minutes; rerun the elf, approve faster.
- **Approval page asks for a code** — it is in Terminal 1, printed at startup.
- **Nothing in the aisles** — reset the store from the cart dialog (`C`, then Reset).
- **Grok errors** — check the key has credits. `FAL_KEY` is the fallback route.

Fallback: a recorded run beats a broken live one. Record a clean take before you present
and keep it open in a tab.

## Recording notes

- Record at 1920×1080, store window maximised, HUD visible on the right.
- Keep the elf's terminal in shot for shots 4 and 7, or cut to it full-screen for 7.
- Shot 3 is the one people remember. Hold on the lights changing for a full beat.
- 60–90 seconds total. Upload unlisted and put the link in the submission form early —
  you can keep editing after you submit.
