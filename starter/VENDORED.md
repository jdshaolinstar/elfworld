# About this folder

This is the **Santa's Agenthon starter project**, vendored into our repo for reference.

- Upstream: https://github.com/tony-workbench/santa-shopping-elf
- Commit: `4b0a41c` ("Add Santa's Shopping Elf, a Grok gift-buying agent that keeps every secret in 1Password.")
- Vendored: 2026-12-12
- License: MIT (see `LICENSE`) — original author retains copyright.
- Official starter doc: https://docs.google.com/document/d/e/2PACX-1vSZ033TXrCBtTSlr8IgLDaoJTUE_FCMiTqwExvAOpUzChT69avLn3xDOuyMB84Huzml2mfPhhiqcsUw/pub

This is **not our code** and is not part of our build. It is here so we can crib the
patterns the judges are looking for: `op run` secret injection, the secret/model
boundary, the masked tool-result contract, and the leak counter.

Note: there is no official 1Password-authored starter repo. `1password.dev` and the
1Password blog have no starter kit; this repo is the one the event materials point to.

Do not run `elf_agent.py` from inside our app. If we want these patterns, we port them.
