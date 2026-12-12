import { randomBytes } from 'node:crypto'
import { DatabaseSync } from 'node:sqlite'
import { APPROVAL_MS, isOpen, type CheckoutView, type Outcome, type Quote, type Receipt, type Status } from '../../packages/shared/checkout.ts'
import type { LogEntry } from '../../packages/shared/log.ts'
import { money } from '../../packages/shared/rules.ts'
import type { Goal, Layout, Product } from '../../packages/shared/schema.ts'
import { BrokerDown, BrokerRefused, type BrokerLink } from './broker-client.ts'
import { StoreError, type Sim } from './sim.ts'

type Row = { id: string; quote: string; status: Status; message: string; receipt: string | null }
export type SavedStore = { source: string; layout: Layout; catalog: Product[] }
const NO_GOAL: Goal = { goal: '', budgetCents: null, currency: 'USD', spentCents: 0 }

/** Saved stock, orders and the budget, plus the store's half of checkout. It never sees a card. */
export class Checkouts {
  goal: Goal
  private sim: Sim
  private db: DatabaseSync
  private broker: BrokerLink
  private now: () => number
  private testMode: boolean
  private log: (e: LogEntry) => void
  private starting = new Map<string, Promise<CheckoutView>>()
  private source = ''
  private syncing: Promise<void> | null = null
  onChange: (view: CheckoutView) => void = () => {}
  /** Stock and cart changed because something was paid for. */
  onPaid: () => void = () => {}

  constructor(sim: Sim, file: string, broker: BrokerLink, options: { now?: () => number; testMode?: boolean; log?: (e: LogEntry) => void } = {}) {
    this.sim = sim
    this.broker = broker
    this.now = options.now ?? Date.now
    this.testMode = options.testMode ?? false
    this.log = options.log ?? (() => {})
    this.db = new DatabaseSync(file)
    this.db.exec(`PRAGMA journal_mode = WAL;
      CREATE TABLE IF NOT EXISTS saved (name TEXT PRIMARY KEY, value TEXT NOT NULL);
      CREATE TABLE IF NOT EXISTS checkouts (id TEXT PRIMARY KEY, idempotency_key TEXT NOT NULL UNIQUE, quote TEXT NOT NULL,
        status TEXT NOT NULL, message TEXT NOT NULL DEFAULT '', receipt TEXT);`)
    this.goal = this.read<Goal>('goal') ?? { ...NO_GOAL }
  }

  close() { this.db.close() }

  private read<T>(name: string): T | null {
    const row = this.db.prepare('SELECT value FROM saved WHERE name = ?').get(name) as { value: string } | undefined
    return row ? JSON.parse(row.value) as T : null
  }
  private write(name: string, value: unknown) {
    this.db.prepare('INSERT INTO saved VALUES (?, ?) ON CONFLICT (name) DO UPDATE SET value = excluded.value').run(name, JSON.stringify(value))
  }
  private transaction(work: () => void) {
    this.db.exec('BEGIN IMMEDIATE')
    try { work(); this.db.exec('COMMIT') } catch (err) { this.db.exec('ROLLBACK'); throw err }
  }

  /** Brings back the stock from last time, unless the starting data files changed since. */
  restore(starterSource: string) {
    const saved = this.read<SavedStore>('store')
    const usable = saved && (saved.source === 'page' || saved.source === starterSource || this.open())
    this.source = usable ? saved.source : starterSource
    if (usable) this.sim.restock(saved.layout, saved.catalog)
    this.reserve()
    this.saveStore()
  }
  private saveStore() {
    this.write('store', { source: this.source, layout: this.sim.layout, catalog: [...this.sim.catalog.values()] } satisfies SavedStore)
  }

  /** Every change of stock goes through here, so an open purchase can't lose its products. */
  restock(source: string, layout: Layout, catalog: Product[], clearOrders = false) {
    if (this.open() || this.starting.size) throw new StoreError('CHECKOUT_IN_PROGRESS', 'Finish or cancel the open checkout first.')
    this.sim.restock(layout, catalog)
    this.source = source
    this.transaction(() => {
      this.saveStore()
      if (!clearOrders) return
      this.db.prepare('DELETE FROM checkouts').run()
      this.goal = { ...this.goal, spentCents: 0 }
      this.write('goal', this.goal)
    })
  }

  setGoal(goal: string, budgetCents: number | null) {
    this.goal = { goal, budgetCents, currency: this.sim.cartView().currency, spentCents: 0 }
    this.write('goal', this.goal)
  }

  private open(): Row | undefined {
    return this.db.prepare(`SELECT * FROM checkouts WHERE status IN ('awaiting_approval', 'processing')`).get() as Row | undefined
  }
  latest(): CheckoutView | null {
    const row = this.db.prepare('SELECT * FROM checkouts ORDER BY rowid DESC LIMIT 1').get() as Row | undefined
    return row ? view(row) : null
  }
  get(id: string): CheckoutView {
    const row = this.db.prepare('SELECT * FROM checkouts WHERE id = ?').get(id) as Row | undefined
    if (!row) throw new StoreError('NOT_FOUND', 'There is no such checkout.')
    return view(row)
  }

  request(by: 'agent' | 'human', reason: string, key: string): Promise<CheckoutView> {
    const old = this.db.prepare('SELECT * FROM checkouts WHERE idempotency_key = ?').get(key) as Row | undefined
    if (old) return Promise.resolve(view(old))
    const running = this.starting.get(key)
    if (running) return running
    if (this.starting.size || this.open()) return Promise.reject(new StoreError('CHECKOUT_IN_PROGRESS', 'Another checkout is still open.'))
    const work = this.begin(by, reason, key).finally(() => this.starting.delete(key))
    this.starting.set(key, work)
    return work
  }

  private async begin(by: 'agent' | 'human', reason: string, key: string): Promise<CheckoutView> {
    const check = (): Quote => {
      const { sim } = this
      const cart = sim.cartView()
      if (!cart.count) throw new StoreError('CART_EMPTY', 'The cart is empty.')
      if (sim.distanceToRegister() > 2.5) throw new StoreError('NOT_AT_REGISTER', 'Checkout happens at the registers.')
      const items = cart.lines.map((l) => {
        const p = sim.catalog.get(l.id)!
        if (l.quantity > p.stock) throw new StoreError('OUT_OF_STOCK', p.stock ? `Only ${p.stock} of ${p.name} left.` : `${p.name} is out of stock.`)
        return { productId: p.id, name: p.name, quantity: l.quantity, unitCents: p.priceCents, totalCents: l.totalCents }
      })
      if (by === 'agent' && this.goal.budgetCents !== null) {
        if (this.goal.currency !== cart.currency) throw new StoreError('OVER_BUDGET', `The budget is in ${this.goal.currency}, but this store uses ${cart.currency}.`)
        const left = this.goal.budgetCents - this.goal.spentCents
        if (cart.totalCents > left) throw new StoreError('OVER_BUDGET', `The total with tax is ${money(cart.totalCents, cart.currency)}, but only ${money(left, cart.currency)} of the budget is left.`)
      }
      return {
        id: `c-${randomBytes(8).toString('hex')}`, items, subtotalCents: cart.subtotalCents, taxCents: cart.taxCents, totalCents: cart.totalCents,
        currency: cart.currency, reason, by, expiresAt: this.now() + APPROVAL_MS, testMode: this.testMode,
      }
    }
    check()
    try { await this.broker.health() } catch { throw new StoreError('BROKER_UNAVAILABLE', 'Checkout is not running.') }
    // Build the quote after waiting, since the cart may have changed meanwhile.
    const quote = check()
    this.db.prepare(`INSERT INTO checkouts (id, idempotency_key, quote, status) VALUES (?, ?, ?, 'awaiting_approval')`).run(quote.id, key, JSON.stringify(quote))
    this.reserve()
    this.log({ event: 'checkout', checkoutId: quote.id, status: 'awaiting_approval' })
    await this.sync()
    const now = this.get(quote.id)
    if (isOpen(now.status)) this.onChange(now)
    return now
  }

  async cancel(id: string): Promise<CheckoutView> {
    if (!isOpen(this.get(id).status)) return this.get(id)
    await this.syncing
    try {
      const outcome = await this.broker.cancel(id)
      this.apply(id, outcome ?? { id, status: 'cancelled', message: 'The checkout was cancelled.', receipt: null })
    } catch { throw new StoreError('BROKER_UNAVAILABLE', 'Checkout is not running, so this could not be cancelled yet.') }
    return this.get(id)
  }

  /** Asks the broker about the open checkout. Safe to call often, and after a restart. */
  sync(): Promise<void> {
    this.syncing ??= this.check().finally(() => { this.syncing = null })
    return this.syncing
  }

  private async check() {
    const row = this.open()
    if (!row) return
    const quote = JSON.parse(row.quote) as Quote
    try {
      let outcome = await this.broker.get(row.id)
      if (!outcome && quote.expiresAt > this.now()) outcome = await this.broker.submit(quote)
      this.apply(row.id, outcome ?? { id: row.id, status: 'expired', message: 'Nobody approved it in time.', receipt: null })
    } catch (err) {
      if (err instanceof BrokerRefused) this.apply(row.id, { id: row.id, status: 'failed', message: err.message, receipt: null })
      // When the broker is down the outcome is unknown, so keep the stock reserved and ask again.
      else if (!(err instanceof BrokerDown)) throw err
    }
  }

  private apply(id: string, o: Outcome) {
    const row = this.db.prepare('SELECT * FROM checkouts WHERE id = ?').get(id) as Row | undefined
    if (!row || !isOpen(row.status) || row.status === o.status) return
    const quote = JSON.parse(row.quote) as Quote
    const { sim } = this
    const before = new Map(quote.items.map((i) => [i.productId, sim.catalog.get(i.productId)?.stock ?? 0]))
    const oldGoal = this.goal
    try {
      this.transaction(() => {
        this.db.prepare('UPDATE checkouts SET status = ?, message = ?, receipt = ? WHERE id = ?').run(o.status, o.message, o.receipt ? JSON.stringify(o.receipt) : null, id)
        if (o.status !== 'paid') return
        for (const i of quote.items) {
          const p = sim.catalog.get(i.productId)
          if (p) p.stock = Math.max(0, p.stock - i.quantity)
        }
        if (quote.by === 'agent') this.goal = { ...this.goal, spentCents: this.goal.spentCents + quote.totalCents }
        this.write('goal', this.goal)
        this.saveStore()
      })
    } catch (err) {
      for (const [pid, stock] of before) { const p = sim.catalog.get(pid); if (p) p.stock = stock }
      this.goal = oldGoal
      throw err
    }
    this.reserve()
    if (o.status === 'paid') {
      for (const i of quote.items) if (sim.cart.has(i.productId)) sim.remove(i.productId, i.quantity)
      this.onPaid()
    }
    this.log({ event: 'checkout', checkoutId: id, status: o.status })
    this.onChange(this.get(id))
  }

  private reserve() {
    const row = this.open()
    this.sim.reserved = new Map(row ? (JSON.parse(row.quote) as Quote).items.map((i) => [i.productId, i.quantity]) : [])
  }
}

function view(row: Row): CheckoutView {
  const { items, subtotalCents, taxCents, totalCents, currency, by, expiresAt } = JSON.parse(row.quote) as Quote
  return { id: row.id, status: row.status, message: row.message, receipt: row.receipt ? JSON.parse(row.receipt) as Receipt : null, items, subtotalCents, taxCents, totalCents, currency, by, expiresAt }
}
