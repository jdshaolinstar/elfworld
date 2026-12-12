import type { AccessView } from '../../packages/shared/schema.ts'
import type { Badge, BrokerLink, Roster } from './broker-client.ts'

/**
 * Which aisles the elf on duty may enter.
 *
 * The answer comes from the broker, which is the only process that can reach
 * 1Password. This process never sees a credential: it is told aisle IDs and
 * nothing else. Because it re-asks, revoking an elf's access closes the aisle
 * while the demo is running.
 */
const EJECT_AFTER = 2

export class StoreAccess {
  private link: BrokerLink
  private badge: Badge | null = null
  private roster: Roster = { unrestricted: true, elves: [] }
  /** The broker starts a moment after the store, so keep asking until it answers. */
  private rosterKnown = false
  private refusals = new Map<string, number>()
  private ejecting: { aisleId: string; reason: string } | null = null
  elfId: string
  onChange: (view: AccessView) => void = () => {}
  onEject: (aisleId: string, reason: string) => void = () => {}

  constructor(link: BrokerLink, elfId = 'elf-pip') {
    this.link = link
    this.elfId = elfId
  }

  get unrestricted() { return this.roster.unrestricted }

  view(): AccessView {
    return {
      elfId: this.elfId,
      elfName: this.badge?.name ?? this.elfId,
      allowed: this.badge?.allowed ?? [],
      unrestricted: this.roster.unrestricted,
      roster: this.roster.elves,
      refusals: Object.fromEntries(this.refusals),
      ejecting: this.ejecting,
    }
  }

  /** Every aisle is open until the broker says otherwise, so the store works without badges. */
  allows(aisleId: string | null | undefined): boolean {
    if (this.roster.unrestricted || !aisleId) return true
    return (this.badge?.allowed ?? []).includes(aisleId)
  }

  async start() { await this.refresh() }

  async refresh() {
    if (!this.rosterKnown) {
      try {
        this.roster = await this.link.roster()
        this.rosterKnown = true
        this.onChange(this.view())
      } catch {
        return // The broker is not up yet. Try again on the next tick.
      }
    }
    if (this.roster.unrestricted) return
    try {
      const next = await this.link.badge(this.elfId)
      const before = JSON.stringify(this.badge?.allowed ?? [])
      this.badge = next
      if (JSON.stringify(next.allowed) !== before) this.onChange(this.view())
    } catch { /* broker down: keep the last answer rather than opening doors */ }
  }

  async setElf(elfId: string) {
    if (elfId === this.elfId) return
    this.elfId = elfId
    this.badge = null
    this.refusals.clear()
    this.ejecting = null
    await this.refresh()
    this.onChange(this.view())
  }

  /** Records a turned-away elf. After a second try at the same aisle, a guard walks it out. */
  refuse(aisleId: string, reason: string): { ejected: boolean; times: number } {
    const times = (this.refusals.get(aisleId) ?? 0) + 1
    this.refusals.set(aisleId, times)
    const ejected = times >= EJECT_AFTER
    if (ejected) {
      this.ejecting = { aisleId, reason }
      this.onEject(aisleId, reason)
      setTimeout(() => { this.ejecting = null; this.onChange(this.view()) }, 6000)
    }
    this.onChange(this.view())
    return { ejected, times }
  }
}
