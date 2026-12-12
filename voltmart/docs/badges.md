# Badges: which aisles an elf may enter

Most demos keep a secret in a vault and read it out. This one uses 1Password as a
**permission boundary** and then draws that boundary in the world: an aisle an elf
cannot open is dark, barriered and marked NO BADGE. The lights are not decoration.
They are a live reading of what 1Password will let that elf do.

## How it works

```text
Elf (Grok) --walk_to--> Game server --"may elf-pip enter appliances?"--> Broker
                                                                           |
                                                             1Password: resolve
                                                      op://Elfworld-Pip/appliances/password
                                                                           |
Game server <------------- ["electronics", "video-games"] -----------------+
     |
     +-- aisle IDs only. No credential, ever.
```

- Each elf has a **badge**: a set of aisles, each gated by one secret reference.
- The **broker** answers, because it is the only process holding the 1Password token.
  The game server, the browser and the model never see a credential.
- The answer is **aisle IDs only**, so the game server learns that an elf may enter,
  never what the credential is. A test asserts the answer contains no `op://` text.
- The game server re-asks every two seconds, so revoking access in 1Password closes
  the aisle **while you watch**.

## What the elf sees

`get_directory` marks every aisle:

```json
{ "id": "appliances", "name": "Appliances", "youMayEnter": false,
  "note": "Your badge does not open this aisle. Do not walk here." }
```

A well-behaved agent reads that and shops elsewhere. Grok does: asked for a coffee
maker with a badge that does not open Appliances, it reported back that it could not
reach one rather than trying.

An agent that pushes anyway gets:

| Attempt | Result |
| --- | --- |
| First `walk_to` a locked aisle | `NOT_AUTHORIZED` |
| Second attempt | `EJECTED` — security walks it to the front of the store |
| `inspect_product` or `add_to_cart` reaching in from outside | Refused the same way |

Every refusal is visible: the aisle stays dark, and the HUD logs it.

## Running it

With the badge list, no 1Password account needed:

```bash
BROKER_CONFIG=config/broker.badges.json npm run dev
```

Switch the elf on duty from the badge panel in the HUD and watch the lights move.

## Turning on real 1Password

1. Make a vault per elf, each holding a login item for the aisles that elf may shop:

   ```bash
   op vault create Elfworld-Pip
   op item create --category Login --vault Elfworld-Pip --title electronics-store \
     'username=pip' 'password[password]=not-a-real-password'
   ```

2. Make a read-only service account that can see every elf vault:

   ```bash
   op service-account create elfworld-broker --expires-in 1d \
     --vault Elfworld-Pip:read_items --vault Elfworld-Nim:read_items
   ```

3. Copy `config/broker.badges.1password.example.json`, point each aisle at its
   reference, and start the broker with the token:

   ```bash
   BROKER_CONFIG=config/broker.badges.1password.json \
   OP_SERVICE_ACCOUNT_TOKEN=... npm run dev
   ```

Nothing else changes. The game, the elf and the tests are identical; only who answers
"may this elf enter?" moves from a list to 1Password.

### The demo moment

With the real provider running, revoke one vault's access in the 1Password app. Within
two seconds the aisle goes dark on screen and the elf will not walk in. Nobody edited
code or restarted anything.
