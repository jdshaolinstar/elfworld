import { createHash } from 'node:crypto'
import { DatabaseSync } from 'node:sqlite'
import { APPROVAL_MS, isOpen, Quote, type Outcome, type Receipt, type Status } from '../../packages/shared/checkout.ts'
import type { LogEntry } from '../../packages/shared/log.ts'
import { tax } from '../../packages/shared/rules.ts'
import { charge, type Card } from './gateway.ts'
import { SecretError, type SecretProvider } from './secrets.ts'

export class BrokerError extends Error {}
type Row = { id: string; hash: string; quote: string; status: Status; message: string; receipt: string | null; expires_at: number }
export type Pending = { quote: Quote; hash: string; status: Status }

/** Holds quotes, waits for a person, then pays. The only code that ever sees the card. */
export class Broker {
  readonly provider: SecretProvider
  private db: DatabaseSync
  private log: (e: LogEntry) => void
  private autoUnder: number
  private now: () => number

  constructor(file: string, provider: SecretProvider, options: { autoApproveUnderCents?: number; log?: (e: LogEntry) => void; now?: () => number } = {}) {
    this.provider = provider
    this.autoUnder = options.autoApproveUnderCents ?? 0
    this.log = options.log ?? (() => {})
    this.now = options.now ?? Date.now
    this.db = new DatabaseSync(file)
    this.db.exec(`PRAGMA journal_mode = WAL;
      CREATE TABLE IF NOT EXISTS quotes (id TEXT PRIMARY KEY, hash TEXT NOT NULL, quote TEXT NOT NULL, status TEXT NOT NULL,
        message TEXT NOT NULL DEFAULT '', receipt TEXT, expires_at INTEGER NOT NULL);
      CREATE TABLE IF NOT EXISTS charges (number INTEGER PRIMARY KEY AUTOINCREMENT, quote_id TEXT NOT NULL UNIQUE, total_cents INTEGER NOT NULL);`)
    // A charge and its "paid" status are saved together. So if we stopped mid-payment, nothing was charged.
    this.db.prepare(`UPDATE quotes SET status = 'failed', message = 'The checkout service restarted during payment. Nothing was charged.' WHERE status = 'processing'`).run()
  }

  close() { this.db.close() }

  private row(id: string) {
    this.db.prepare(`UPDATE quotes SET status = 'expired', message = 'Nobody approved it in time.' WHERE status = 'awaiting_approval' AND expires_at <= ?`).run(this.now())
    return this.db.prepare('SELECT * FROM quotes WHERE id = ?').get(id) as Row | undefined
  }

  get(id: string): Outcome | null {
    const r = this.row(id)
    return r ? { id: r.id, status: r.status, message: r.message, receipt: r.receipt ? JSON.parse(r.receipt) as Receipt : null } : null
  }

  /** Sending the same quote again is safe and returns where it stands. */
  submit(input: unknown): Outcome {
    const parsed = Quote.safeParse(input)
    if (!parsed.success) throw new BrokerError('That quote is not valid.')
    const q = parsed.data
    const text = JSON.stringify(q)
    const hash = createHash('sha256').update(text).digest('hex')
    const old = this.row(q.id)
    if (old) {
      if (old.hash !== hash) throw new BrokerError('A checkout cannot be changed after it was requested.')
      return this.get(q.id)!
    }
    const subtotal = q.items.reduce((sum, i) => sum + i.totalCents, 0)
    if (q.items.some((i) => i.unitCents * i.quantity !== i.totalCents) || subtotal !== q.subtotalCents || tax(subtotal) !== q.taxCents || q.subtotalCents + q.taxCents !== q.totalCents) throw new BrokerError('The totals do not add up.')
    if (q.expiresAt > this.now() + APPROVAL_MS + 5000) throw new BrokerError('That approval time is too long.')
    if (q.testMode && this.provider.name === '1password') throw new BrokerError('Test mode cannot be used with 1Password.')
    if (this.pending()) throw new BrokerError('Another checkout is still open.')
    this.db.prepare(`INSERT INTO quotes (id, hash, quote, status, expires_at) VALUES (?, ?, ?, 'awaiting_approval', ?)`).run(q.id, hash, text, q.expiresAt)
    this.log({ event: 'quote', checkoutId: q.id, status: 'awaiting_approval' })
    if (q.currency === 'USD' && q.totalCents < this.autoUnder) void this.approve(q.id, hash)
    return this.get(q.id)!
  }

  cancel(id: string): Outcome | null {
    if (this.row(id)) this.settle(id, 'cancelled', 'The checkout was cancelled.')
    return this.get(id)
  }

  pending(): Pending | null {
    this.row('')
    const r = this.db.prepare(`SELECT * FROM quotes WHERE status IN ('awaiting_approval', 'processing') ORDER BY rowid DESC LIMIT 1`).get() as Row | undefined
    return r ? { quote: JSON.parse(r.quote) as Quote, hash: r.hash, status: r.status } : null
  }

  deny(id: string, hash: string): Outcome {
    this.check(id, hash)
    if (!this.settle(id, 'denied', 'The person said no.')) throw new BrokerError('That checkout is no longer waiting.')
    return this.get(id)!
  }

  /** `hash` ties the approval to exactly what the person was shown. */
  async approve(id: string, hash: string): Promise<Outcome> {
    this.check(id, hash)
    const claimed = this.db.prepare(`UPDATE quotes SET status = 'processing' WHERE id = ? AND status = 'awaiting_approval'`).run(id)
    if (!claimed.changes) throw new BrokerError('That checkout is no longer waiting.')
    this.log({ event: 'approved', checkoutId: id, status: 'processing' })
    let card: Card | null = null
    try {
      card = await this.provider.readCard()
      const result = charge(card)
      if (result.ok) this.pay(id, result.brand, result.last4)
      else this.finish(id, 'failed', result.message)
    } catch (err) {
      this.finish(id, 'failed', err instanceof SecretError ? err.message : 'The payment could not be completed. Nothing was charged.')
    } finally { card = null }
    const done = this.get(id)!
    this.log({ event: 'settled', checkoutId: id, status: done.status })
    return done
  }

  private check(id: string, hash: string) {
    const r = this.row(id)
    if (!r) throw new BrokerError('There is no such checkout.')
    if (r.hash !== hash) throw new BrokerError('This is not the purchase you were shown.')
    if (!isOpen(r.status)) throw new BrokerError('That checkout is no longer waiting.')
  }

  private settle(id: string, status: Status, message: string): boolean {
    const { changes } = this.db.prepare(`UPDATE quotes SET status = ?, message = ? WHERE id = ? AND status = 'awaiting_approval'`).run(status, message, id)
    if (changes) this.log({ event: 'settled', checkoutId: id, status })
    return changes > 0
  }

  private finish(id: string, status: Status, message: string) {
    this.db.prepare(`UPDATE quotes SET status = ?, message = ? WHERE id = ? AND status = 'processing'`).run(status, message, id)
  }

  private pay(id: string, cardBrand: string, cardLast4: string) {
    const quote = JSON.parse((this.db.prepare('SELECT quote FROM quotes WHERE id = ?').get(id) as Row).quote) as Quote
    this.db.exec('BEGIN IMMEDIATE')
    try {
      const { lastInsertRowid } = this.db.prepare('INSERT INTO charges (quote_id, total_cents) VALUES (?, ?)').run(id, quote.totalCents)
      const receipt: Receipt = { number: `VM-${1000 + Number(lastInsertRowid)}`, label: 'SIMULATED PURCHASE', paidAt: new Date(this.now()).toISOString(), cardBrand, cardLast4 }
      this.db.prepare(`UPDATE quotes SET status = 'paid', message = 'Paid.', receipt = ? WHERE id = ? AND status = 'processing'`).run(JSON.stringify(receipt), id)
      this.db.exec('COMMIT')
    } catch (err) {
      this.db.exec('ROLLBACK')
      throw err
    }
  }
}
