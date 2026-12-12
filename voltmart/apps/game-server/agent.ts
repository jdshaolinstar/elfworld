import { z } from 'zod'
import { JOG, money, productSpot, REACH, WALK } from '../../packages/shared/rules.ts'
import type { AgentLog, CartView, Layout, Product } from '../../packages/shared/schema.ts'
import { StoreError, type Sim, type Walk } from './sim.ts'
import { StockingError, stockFromPage } from './stocking.ts'

const VIEW = 6
const WAIT_MS = 20_000
const NEXT: Record<string, string> = {
  TOO_FAR: 'Call walk_to with this product ID, then try again.',
  NOT_SEEN: 'Walk to an aisle first. Products in view come back with the result.',
  NOT_FOUND: 'Call get_directory for aisles, or use an ID from stock_store or look_around.',
  HUMAN_IN_CONTROL: 'Ask the person to press Tab in the store to hand over control.',
  PATH_BLOCKED: 'Call walk_to again, or choose another goal.',
  OUT_OF_STOCK: 'Choose another product or a smaller quantity.',
}

export const inputs = {
  get_directory: z.object({}),
  get_status: z.object({}),
  look_around: z.object({}),
  walk_to: z.object({ target: z.string().min(1).max(120), pace: z.enum(['walk', 'jog']).default('walk') }),
  wait_for_arrival: z.object({ movementId: z.string().max(20) }),
  inspect_product: z.object({ productId: z.string().max(120) }),
  add_to_cart: z.object({ productId: z.string().max(120), quantity: z.number().int().min(1).max(5).default(1) }),
  remove_from_cart: z.object({ productId: z.string().max(120), quantity: z.number().int().min(1).max(5).default(1) }),
  view_cart: z.object({}),
  stock_store: z.unknown(),
}
export type Tool = keyof typeof inputs
export type Result = { ok: true; result: unknown } | { ok: false; error: { code: string; message: string; nextStep?: string } }

/** The shopper agent's commands. It names goals; the store does the walking. */
export class AgentApi {
  private sim: Sim
  private base: Layout
  private sleep: (ms: number) => Promise<void>
  private seen = new Set<string>()
  private walks = new Map<string, Walk>()
  private log: string[] = []
  private doing = ''
  private focus: string | null = null
  onLog: (state: AgentLog) => void = () => {}
  onCart: (cart: CartView, added: Product | null) => void = () => {}
  onRestock: () => void = () => {}

  constructor(sim: Sim, base: Layout, sleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms))) {
    this.sim = sim
    this.base = base
    this.sleep = sleep
  }

  state(): AgentLog { return { mode: this.sim.mode, doing: this.doing, log: this.log, focus: this.focus } }

  /** Call after the stock changes by any route. */
  forget() {
    this.seen.clear()
    this.walks.clear()
    this.doing = ''
    this.focus = null
  }

  private note(doing: string, done?: string) {
    this.doing = doing
    if (done) this.log = [done, ...this.log].slice(0, 5)
    this.onLog(this.state())
  }

  async call(tool: string, input: unknown): Promise<Result> {
    if (!Object.hasOwn(inputs, tool)) return fail('NOT_FOUND', 'There is no tool with that name.')
    const parsed = inputs[tool as Tool].safeParse(input ?? {})
    if (!parsed.success) {
      const issue = parsed.error.issues[0]!
      return fail('BAD_REQUEST', `${issue.path.join('.')}: ${issue.message}`)
    }
    try {
      return { ok: true, result: await this.run(tool as Tool, parsed.data as any) }
    } catch (err) {
      if (err instanceof StockingError) return fail('NO_PRODUCTS', err.message, 'The store was not changed. Try get_page_reader, or send products yourself.')
      if (!(err instanceof StoreError)) throw err
      this.note('', `Couldn't do that: ${err.message}`)
      return fail(err.code, err.message, NEXT[err.code])
    }
  }

  private async run(tool: Tool, i: any): Promise<unknown> {
    const { sim } = this
    const acting = ['walk_to', 'inspect_product', 'add_to_cart', 'remove_from_cart'].includes(tool)
    if (acting && sim.mode !== 'agent') throw new StoreError('HUMAN_IN_CONTROL', 'A person is controlling the shopper.')

    switch (tool) {
      case 'get_directory':
        return {
          aisles: sim.layout.aisles.flatMap((a) => {
            const items = [...sim.catalog.values()].filter((p) => p.aisleId === a.id)
            return items.length ? [{ id: a.id, number: a.number, name: a.name, subcategories: [...new Set(items.map((p) => p.subcategory))], products: items.length }] : []
          }),
          register: 'register',
        }
      case 'get_status': {
        const p = sim.player
        const aisle = sim.layout.aisles.find((a) => Math.abs(a.x - p.x) < sim.layout.shelf.offset && p.z < 2.4)
        return { position: { x: round(p.x), y: 0, z: round(p.z) }, aisle: aisle?.name ?? null, control: sim.mode, moving: p.path.length > 0, cart: this.cart() }
      }
      case 'look_around': return { products: this.look() }
      case 'walk_to': {
        const product = sim.catalog.get(i.target)
        if (product && product.model !== 'box' && !this.seen.has(product.id)) throw new StoreError('NOT_SEEN', 'You have not seen that product yet.')
        const walk = sim.walkTo(i.target, i.pace === 'jog' ? JOG : WALK)
        this.walks.set(walk.id, walk)
        this.focus = product?.id ?? null
        this.note(`Walking to ${this.label(i.target)}`)
        return this.arrival(walk)
      }
      case 'wait_for_arrival': {
        const walk = this.walks.get(i.movementId)
        if (!walk) throw new StoreError('NOT_FOUND', 'There is no walk with that ID.')
        return this.arrival(walk)
      }
      case 'inspect_product': {
        const p = this.near(i.productId)
        this.focus = p.id
        this.note(`Looking at ${p.name}`, `Inspected ${p.name}`)
        const { name, brand, description, subcategory, rating, reviewCount, specs, url } = p
        return { id: p.id, name, brand, description, subcategory, price: money(p.priceCents, p.currency), rating, reviewCount, specs, url, stock: stockText(p), position: position(sim.layout, p) }
      }
      case 'add_to_cart': {
        sim.add(i.productId, i.quantity)
        const p = sim.catalog.get(i.productId)!
        this.note('', `Added ${i.quantity > 1 ? `${i.quantity} × ` : ''}${p.name}`)
        this.onCart(sim.cartView(), p)
        return this.cart()
      }
      case 'remove_from_cart': {
        sim.remove(i.productId, i.quantity)
        this.note('', `Removed ${sim.catalog.get(i.productId)!.name}`)
        this.onCart(sim.cartView(), null)
        return this.cart()
      }
      case 'view_cart': return this.cart()
      case 'stock_store': {
        const { layout, catalog, skipped } = stockFromPage(i, this.base)
        sim.restock(layout, catalog)
        this.forget()
        this.onRestock()
        this.note('', `Stocked ${catalog.length} products from the page`)
        return {
          placed: catalog.length,
          aisles: layout.aisles.filter((a) => catalog.some((p) => p.aisleId === a.id)).map((a) => ({ id: a.id, number: a.number, name: a.name })),
          products: catalog.map((p) => ({
            id: p.id, name: p.name, price: money(p.priceCents, p.currency), rating: p.rating,
            aisle: layout.aisles.find((a) => a.id === p.aisleId)!.name,
            shelf: `${p.slot.shelf}, bay ${p.slot.bay}, level ${p.slot.level}`, position: position(layout, p),
          })),
          skipped,
        }
      }
    }
  }

  private async arrival(walk: Walk) {
    for (let waited = 0; walk.status === 'moving' && waited < WAIT_MS; waited += 50) await this.sleep(50)
    const base = { movementId: walk.id, target: walk.target, status: walk.status }
    if (walk.status === 'moving') return { ...base, nextStep: 'Call wait_for_arrival with this movementId.' }
    this.note('', walk.status === 'arrived' ? `Walked to ${this.label(walk.target)}` : `Walk ${walk.status}: ${this.label(walk.target)}`)
    return walk.status === 'arrived' ? { ...base, inView: this.look() } : base
  }

  private label(target: string) {
    return this.sim.catalog.get(target)?.name ?? this.sim.layout.aisles.find((a) => a.id === target)?.name ?? (target === 'register' ? 'the registers' : 'a place that changed')
  }

  private look() {
    return this.sim.visible(VIEW).map(({ product: p, distance }) => {
      this.seen.add(p.id)
      return { id: p.id, name: p.name, price: money(p.priceCents, p.currency), distance: round(distance), withinReach: this.sim.distanceTo(p.id) <= REACH }
    })
  }

  private near(id: string): Product {
    const d = this.sim.distanceTo(id)
    if (d > REACH) throw new StoreError('TOO_FAR', `You are ${d.toFixed(1)} m from this product.`)
    return this.sim.catalog.get(id)!
  }

  private cart() {
    const c = this.sim.cartView()
    const show = (n: number) => money(n, c.currency)
    return { items: c.lines.map((l) => ({ id: l.id, name: l.name, quantity: l.quantity, total: show(l.totalCents) })), subtotal: show(c.subtotalCents), tax: show(c.taxCents), estimatedTotal: show(c.totalCents) }
  }
}

const round = (n: number) => Math.round(n * 100) / 100
const stockText = (p: Product) => (p.stock === 0 ? 'Out of stock' : p.stockAssumed ? 'In stock' : `${p.stock} in stock`)
const position = (l: Layout, p: Product) => {
  const s = productSpot(l, p)
  return { x: round(s.x), y: round(s.y), z: round(s.z) }
}
const fail = (code: string, message: string, nextStep?: string): Result => ({ ok: false, error: { code, message, nextStep } })
