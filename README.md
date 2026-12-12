# 🎁 Elfworld — Santa's Secret Shopper

**The Gift Whisperer:** find the perfect gift for everyone on the list, within budget.

Built at [Santa's Agenthon](https://www.1password.dev) — 1Password × Grok Bot, December 12 2026, Humanmade, San Francisco.

---

## The mission

A snowstorm knocked Santa's workshop offline and the gift list is a mess. Elfworld is an
agent that takes a list of people — each with their quirks, constraints and a budget — and
figures out what to actually buy them.

One agent. One job. Shown live.

## Status

🚧 Scaffolding in progress. Repo is set up; stack lands next.

## Getting started

```bash
git clone https://github.com/jdshaolinstar/elfworld.git
cd elfworld
cp .env.example .env   # then fill it in
```

Secrets go in `.env` (gitignored) or, better, in 1Password — see below.

## Secrets

This is a 1Password hackathon, so we do this properly:

- **Never** commit a real key. `.env`, `*.pem`, `*.key` and friends are gitignored.
- Prefer 1Password secret references (`op://vault/item/field`) over raw values.
- Load them at runtime with `op run -- <command>` or the 1Password SDK with a
  service-account token.

`.env.example` lists every variable the project needs, with empty values.

## Team

- [@jdshaolinstar](https://github.com/jdshaolinstar)
- _teammate — add yourself here_

## Working agreement

- `main` stays demo-able at all times. If `main` is broken 20 minutes before demos, we lose.
- Branch per feature: `feat/<thing>`, `fix/<thing>`. Open a PR, don't push to `main` directly.
- Commit early, commit often — a hackathon repo is a save file.

## Links

- [1Password developer docs](https://www.1password.dev)
- [Agenthon Slack](https://1password-devs.slack.com/archives/C0CS333PKGR)
