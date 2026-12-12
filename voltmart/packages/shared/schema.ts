import { z } from 'zod'
import type { CheckoutView } from './checkout.ts'

const point = z.object({ x: z.number(), z: z.number() })

export const Product = z.object({
  id: z.string().min(1),
  aisleId: z.string(),
  subcategory: z.string(),
  name: z.string().min(1),
  brand: z.string(),
  description: z.string(),
  priceCents: z.number().int().positive(),
  currency: z.string().length(3).default('USD'),
  rating: z.number().min(0).max(5).nullable(),
  reviewCount: z.number().int().nonnegative().nullable(),
  specs: z.record(z.string(), z.union([z.string(), z.number()])),
  stock: z.number().int().nonnegative(),
  /** True when the page did not say how many there are. */
  stockAssumed: z.boolean().optional(),
  image: z.string().optional(),
  url: z.string().optional(),
  slot: z.object({
    shelf: z.string().regex(/^\d[AB]$/),
    bay: z.number().int().positive(),
    level: z.number().int().positive(),
    /** How many products share this bay. */
    of: z.number().int().min(1).max(3).default(1),
  }),
  model: z.string(),
  color: z.string().regex(/^#[0-9a-f]{6}$/i),
})
export type Product = z.infer<typeof Product>

export const Layout = z.object({
  width: z.number(),
  depth: z.number(),
  ceiling: z.number(),
  spawn: point,
  shelf: z.object({
    offset: z.number(), depth: z.number(), zStart: z.number(),
    bayWidth: z.number(), bays: z.number().int(), height: z.number(),
  }),
  aisles: z.array(point.pick({ x: true }).extend({
    id: z.string(), number: z.number().int(), name: z.string(), accent: z.string(),
  })),
  registers: z.array(point.extend({ w: z.number(), d: z.number() })),
  registerStand: point,
  featured: point.extend({ r: z.number() }),
})
export type Layout = z.infer<typeof Layout>

/** Validates the catalog, naming the product and field that is wrong. */
export function parseCatalog(raw: unknown, layout: Layout): Product[] {
  if (!Array.isArray(raw)) throw new Error('Catalog must be a list of products')
  const ids = new Set<string>()
  const slots = new Set<string>()
  return raw.map((item, i) => {
    const label = `product "${item?.id ?? `#${i + 1}`}"`
    const parsed = Product.safeParse(item)
    if (!parsed.success) {
      const issue = parsed.error.issues[0]!
      throw new Error(`Invalid catalog: ${label}, field "${issue.path.join('.')}": ${issue.message}`)
    }
    const p = parsed.data
    const fail = (field: string, why: string): never => {
      throw new Error(`Invalid catalog: ${label}, field "${field}": ${why}`)
    }
    const aisle = layout.aisles.find((a) => a.id === p.aisleId) ?? fail('aisleId', 'unknown aisle')
    if (Number(p.slot.shelf[0]) !== aisle.number) fail('slot.shelf', 'belongs to a different aisle')
    if (p.slot.bay > layout.shelf.bays) fail('slot.bay', 'does not exist')
    if (ids.has(p.id)) fail('id', 'is used twice')
    const slot = `${p.slot.shelf}/${p.slot.bay}/${p.slot.level}`
    if (slots.has(slot)) fail('slot', 'is used twice')
    ids.add(p.id)
    slots.add(slot)
    return p
  })
}

export const ClientMessage = z.discriminatedUnion('t', [
  z.object({ t: z.literal('input'), x: z.number().min(-1).max(1), z: z.number().min(-1).max(1), jog: z.boolean() }),
  z.object({ t: z.literal('walkTo'), target: z.string().max(80) }),
  z.object({ t: z.literal('add'), id: z.string().max(80), quantity: z.number().int() }),
  z.object({ t: z.literal('remove'), id: z.string().max(80), quantity: z.number().int() }),
  z.object({ t: z.literal('reset') }),
  z.object({ t: z.literal('goal'), goal: z.string().max(300), budgetCents: z.number().int().positive().max(100_000_000).nullable() }),
  z.object({ t: z.literal('checkout') }),
  z.object({ t: z.literal('cancelCheckout'), id: z.string().max(40) }),
  z.object({ t: z.literal('mode'), mode: z.enum(['human', 'agent']) }),
  z.object({ t: z.literal('elf'), elfId: z.string().min(1).max(60) }),
])
export type ClientMessage = z.infer<typeof ClientMessage>

/** x, z, heading, speed */
export type Pose = [number, number, number, number]
export type CartView = {
  lines: { id: string; name: string; quantity: number; totalCents: number }[]
  count: number
  subtotalCents: number
  taxCents: number
  totalCents: number
  currency: string
}
/** What the person asked for. Only the person can change it. */
export type Goal = { goal: string; budgetCents: number | null; currency: string; spentCents: number }
export type AgentLog = { mode: 'human' | 'agent'; doing: string; log: string[]; /** The product the agent is heading to or looking at. */ focus: string | null }
/** A listing the elf reported for trying to talk it into something. */
export type ScamReport = { productId: string; name: string; what: string; by: string; at: number }

/** Who each present is for. The elf fills this in as it shops. */
export type Gift = { recipient: string; productId: string; name: string; price: string; reason: string }

/** Which aisles the elf on duty may enter. Aisle IDs only: no credential reaches the browser. */
export type AccessView = {
  elfId: string
  elfName: string
  allowed: string[]
  unrestricted: boolean
  roster: { elfId: string; name: string }[]
  refusals: Record<string, number>
  ejecting: { aisleId: string; reason: string } | null
}
export type ServerMessage =
  | { t: 'init'; layout: Layout; catalog: Product[]; npcs: { staff: boolean }[] }
  | { t: 'state'; player: Pose; npcs: Pose[]; path: { x: number; z: number }[] }
  | { t: 'cart'; cart: CartView }
  | ({ t: 'agent' } & AgentLog)
  | ({ t: 'goal' } & Goal)
  | { t: 'checkout'; checkout: CheckoutView | null; approvalUrl: string; fresh: boolean }
  | { t: 'notice'; kind: 'ok' | 'error'; code: string; message: string }
  | ({ t: 'access' } & AccessView)
  | { t: 'gifts'; gifts: Gift[] }
  | { t: 'scams'; reports: ScamReport[] }
