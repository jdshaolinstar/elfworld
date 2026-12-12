import type { Config, SecretProvider } from './secrets.ts'

/**
 * Who may walk into which aisle.
 *
 * The broker answers this because it is the only process allowed to reach 1Password.
 * It replies with aisle IDs and nothing else, so the game server learns that an elf
 * may enter, never what the credential is. Revoke an elf's access in 1Password and
 * the next answer, at most FRESH_MS later, closes the aisle.
 */
const FRESH_MS = 3000

export type Badge = { elfId: string; name: string; allowed: string[]; known: boolean }

export class Access {
  private config: Config
  private provider: SecretProvider
  private cache = new Map<string, { at: number; badge: Badge }>()
  private now: () => number

  constructor(config: Config, provider: SecretProvider, now = () => Date.now()) {
    this.config = config
    this.provider = provider
    this.now = now
  }

  /** True when no badges are configured, so every aisle is open. */
  get unrestricted() { return !this.config.badges }

  async badge(elfId: string): Promise<Badge> {
    const fresh = this.cache.get(elfId)
    if (fresh && this.now() - fresh.at < FRESH_MS) return fresh.badge

    const badge = await this.look(elfId)
    this.cache.set(elfId, { at: this.now(), badge })
    return badge
  }

  private async look(elfId: string): Promise<Badge> {
    const badges = this.config.badges
    if (!badges) return { elfId, name: elfId, allowed: [], known: false }
    const entry = badges[elfId]
    // An elf with no badge gets into nothing.
    if (!entry) return { elfId, name: elfId, allowed: [], known: true }

    const checks = Object.entries(entry.access).map(async ([aisleId, reference]) =>
      (await this.provider.canRead(reference)) ? aisleId : null)
    const allowed = (await Promise.all(checks)).filter((a): a is string => a !== null)
    return { elfId, name: entry.name, allowed, known: true }
  }

  /** The elves this deployment knows about, for the HUD. */
  roster(): { elfId: string; name: string }[] {
    const badges = this.config.badges
    return badges ? Object.entries(badges).map(([elfId, b]) => ({ elfId, name: b.name })) : []
  }
}
