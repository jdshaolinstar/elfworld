# 04. Checkout and 1Password

## Goal

The agent can ask to buy something, but it never holds the means to pay. A separate process, the **checkout broker**, reads the payment details from 1Password only after a person approves that exact purchase.

```text
Shopper agent --request_checkout--> Game server --quote--> Checkout broker
                                                              |
                                       Person approves in the broker's page
                                                              |
                                        1Password --fake card--> Broker
                                                              |
                                                     Mock payment gateway
                                                              |
Shopper agent <--receipt, last 4 digits-- Game server <-------+
```

## Checkout states

| State | Meaning | Next |
| --- | --- | --- |
| `awaiting_approval` | Stock reserved, total locked | `processing`, `denied`, `expired`, `cancelled` |
| `processing` | Approved; broker is paying | `paid`, `failed` |
| `paid` | Receipt issued, stock reduced | Final |
| `denied`, `expired`, `cancelled`, `failed` | Nothing charged, stock released | Final |

- **PAY-1 (Must)** The quote locks the items, quantities, tax and total, and expires after 5 minutes.
- **PAY-2 (Must)** Approval covers one quote. Changing the cart does not change the quote; buying something different needs a new checkout and a new approval.
- **PAY-3 (Must)** Repeating `request_checkout` with the same `idempotencyKey` returns the same checkout. Each checkout can be charged at most once, even after a retry or restart.
- **PAY-4 (Must)** Only one checkout can be open at a time.
- **PAY-5 (Must)** A paid checkout empties the purchased items from the cart. Any other result leaves the cart alone.

## Human approval

- **APPR-1 (Must)** The broker serves its own approval page showing the items, total, agent's reason and time left, with Approve and Deny buttons.
- **APPR-2 (Must)** The page needs an approval session. The broker prints a one-time code in its own terminal at startup, and the person enters it once.
- **APPR-3 (Must)** The approval page and its endpoints are never exposed through the agent's tools. They reject requests from other origins.
- **APPR-4 (Must)** The game HUD shows that approval is pending and links to the page.
- **APPR-6 (Must)** After approving or denying, the person returns to the store, which shows the receipt or the reason it failed. The approval page always has a link back to the store.
- **APPR-5 (Should)** An `autoApproveUnderCents` setting skips approval for small totals. It defaults to `0`, meaning off, and only the broker's config file can change it.

## 1Password setup

For step-by-step instructions, see [the setup guide](../docs/1password-setup.md).

This uses a [1Password service account](https://developer.1password.com/docs/service-accounts/get-started/) and the official [JavaScript SDK](https://github.com/1Password/onepassword-sdk-js). A person does this setup once, not the coding agent or the shopper agent.

1. Create a vault used only for this project. Service accounts cannot use the built-in Personal, Private or Employee vaults.

   ```bash
   op vault create VoltMart-Sim
   ```

2. Add a fake card. These are published test values, not a real card.

   ```bash
   op item create --category "Secure Note" --vault VoltMart-Sim --title sim-card 'holder[text]=Test Shopper' 'number[password]=4242424242424242' 'expiry[text]=12/30' 'cvc[password]=123'
   ```

3. Create a read-only service account limited to that vault. The token is shown once, so save it in 1Password straight away. Permissions cannot be edited later; to change them, create a new account.

   ```bash
   op service-account create voltmart-broker --expires-in 90d --vault VoltMart-Sim:read_items
   ```

4. Supply the token as `OP_SERVICE_ACCOUNT_TOKEN` to the broker process only. Preferably start the broker with `op run`, using an env file that holds a secret reference to the token rather than the token itself.

The broker's config contains references, which are not secret values:

```json
{
  "secretProvider": "1password",
  "card": {
    "holder": "op://VoltMart-Sim/sim-card/holder",
    "number": "op://VoltMart-Sim/sim-card/number",
    "expiry": "op://VoltMart-Sim/sim-card/expiry",
    "cvc": "op://VoltMart-Sim/sim-card/cvc"
  }
}
```

The SDK calls were checked against version 0.6 of the SDK. The commands follow the current docs but still need a run with a real account.

## Secret handling

- **SEC-1 (Must)** Only the broker can reach 1Password. The token is not in the environment of the browser, game server, MCP server or shopper agent.
- **SEC-2 (Must)** The broker reads the card after approval, immediately before payment. It does not cache it or write it to disk.
- **SEC-3 (Must)** Only these payment details leave the broker: success or failure, receipt number, card brand and last four digits.
- **SEC-4 (Must)** Secret values never appear in logs, errors, receipts, URLs, browser storage or test snapshots.
- **SEC-5 (Must)** Tokens and `.env` files are ignored by Git. The repository contains only an example config.
- **SEC-6 (Must)** If 1Password is locked, unreachable, rate limited or missing the item, checkout ends as `failed` with a safe message. It never falls back to the fake provider.
- **SEC-7 (Must)** The shopper agent runs without shell or file access to the broker. An agent with full access to the same user account could get around process separation.

## Secret providers

- **PROV-1 (Must)** The broker uses a `SecretProvider` interface with two versions: `fake` for development and tests, and `1password` for the real demo.
- **PROV-2 (Must)** The provider is chosen explicitly in config, and the approval page shows which one is active.

## Mock payment gateway

- **GATE-1 (Must)** The gateway is local code inside the broker and makes no network calls.
- **GATE-2 (Must)** It accepts only the test numbers below and rejects every other number without logging it. This stops a real card from being used by mistake.

| Test number | Result |
| --- | --- |
| `4242 4242 4242 4242` | Approved |
| `4000 0000 0000 0002` | Declined |

- **GATE-3 (Must)** Receipts say "SIMULATED PURCHASE" and include the receipt number, time, items, tax, total and last four digits.

## Later options

- A member login item in the same vault for loyalty pricing
- A second vault and service account, so different agents can have different wallets
