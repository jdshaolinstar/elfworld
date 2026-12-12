# Use 1Password for checkout

You do this once. Don't give the token to an agent or paste it into chat.

You need a 1Password account that supports service accounts, and the [1Password command-line tool](https://developer.1password.com/docs/cli/get-started/) 2.18 or newer.

## 1. Make a vault and a fake card

Service accounts can't open your Personal, Private or Employee vaults, so make a new one.

```bash
op vault create VoltMart-Sim
```

These are published test values. Never put a real card here. Checkout rejects any card that isn't a known test card.

```bash
op item create --category "Secure Note" --vault VoltMart-Sim --title sim-card 'holder[text]=Test Shopper' 'number[password]=4242424242424242' 'expiry[text]=12/30' 'cvc[password]=123'
```

To demo a declined card, use `4000000000000002`.

## 2. Make a read-only service account

```bash
op service-account create voltmart-broker --expires-in 90d --vault VoltMart-Sim:read_items
```

The token is shown once. Save it in your own Private vault as an item named `voltmart-broker`, in a field named `credential`.

## 3. Point checkout at the vault

Both new files are ignored by Git. They hold references, not secrets.

```bash
cp config/broker.1password.example.json config/broker.1password.json
```

```bash
cp config/broker.env.example config/broker.env
```

## 4. Run it

In one terminal, start the store without the fake checkout:

```bash
npm run dev:no-broker
```

In a second terminal, start checkout. 1Password asks you to unlock, then passes the token to this program only:

```bash
op run --env-file=config/broker.env -- npm run broker:1password
```

It should say `Card source: 1Password` and print an approval code.

## If it fails

| Message | Fix |
| --- | --- |
| `OP_SERVICE_ACCOUNT_TOKEN is not set` | Start it with the `op run` command above |
| `Port 5174 is already in use` | Stop the store started with `npm run dev`, which runs its own checkout |
| `The card could not be read from 1Password` | Check the vault, item and field names in `config/broker.1password.json`, and that the token hasn't expired |
| `not a supported test card` | Use one of the two test numbers above |

A failed purchase never falls back to the fake card, and nothing is charged.

## What protects the card

- Only the checkout program gets the token. The store, the web page and the agent's tools don't.
- The card is read after you approve, used once and not saved.
- Everything else sees only the result, receipt number, card brand and last four digits.
- The agent must not have shell access on the same computer account during a demo. An agent that can run commands as you could get around these walls.
