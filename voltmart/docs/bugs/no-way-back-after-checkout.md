# Bug: no way back to the store after checkout

| | |
| --- | --- |
| **Status** | Fixed |
| **Found** | December 12, 2026 |
| **Affected** | Approval page (`apps/broker/page`) |
| **Severity** | High for demos: the purchase works, but the shopper gets stuck |

## What happened

After approving a purchase, the person stayed on the approval page. It had no button or link back to the store:

```text
Nothing to approve
Purchases appear here when someone checks out in the store. You can leave this page open.

Paid. Receipt VM-1001, card ending 4242.
```

## Steps to reproduce

1. Add a product to the cart and check out at the registers.
2. Select **Review purchase** in the store.
3. Enter the approval code and approve.

**Expected:** you return to the store and see the receipt.

**Actual:** you stay on "Nothing to approve" with no way back.

The payment itself was correct. The charge, receipt, stock and cart were all right.

## Cause

- **Review purchase** opened the approval page in a new tab, and the page assumed the person would close it or switch tabs.
- The page comes from a separate program on another port, and it didn't know the store's address. So it couldn't offer a link.
- The store showed a receipt only if it was open at the moment of payment. Going back by hand and reloading would not have shown it.

## Fix

- **Review purchase** now opens in the same tab.
- After you approve or deny, the page goes back to the store. The store then shows the receipt, or a message if the purchase was denied or failed.
- The page always has a **Back to the store** link, including before you enter the code.
- If you opened the approval page yourself, for example on a second screen, it stays open for the next purchase.

The store's address comes from the checkout program's own settings, never from the page address. A crafted link can't send someone to another site.

## How it is tested

`tests/approval-page.test.ts` covers returning after approving and denying, staying put after an error or when the page was opened by itself, and ignoring an address added to the link.
