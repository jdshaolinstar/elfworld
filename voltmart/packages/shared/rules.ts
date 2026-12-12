import type { CartView, Layout, Product } from './schema.ts'

export const WALK = 1.6
export const JOG = 3.5
export const RADIUS = 0.35
export const REACH = 2.5
export const MAX_QUANTITY = 5
export const TAX_PERCENT = 8

export type Point = { x: number; z: number }
export type Box = { x0: number; x1: number; z0: number; z1: number; h: number }

export const money = (cents: number, currency = 'USD') =>
  (cents / 100).toLocaleString('en-US', { style: 'currency', currency })

export const BOX = { w: 0.5, h: 0.56, d: 0.3 }
/** Heights of the three shelves that hold product boxes. */
export const BOX_SHELVES = [0.1, 0.84, 1.56]

/** The shelves a boxed product fills. The first one is its main spot. */
export function boxRows(level: number, of: number): number[] {
  const [low, mid, high] = BOX_SHELVES as [number, number, number]
  if (of === 1) return [mid, high, low]
  if (of === 2) return level === 1 ? [mid, low] : [high]
  return [[low, mid, high][level - 1]!]
}

/** Everything solid in the store, apart from the outer walls. */
export function obstacles(l: Layout): Box[] {
  const s = l.shelf
  const z1 = s.zStart + s.bays * s.bayWidth
  const shelves = l.aisles.flatMap((a) => [-1, 1].map((side) => ({
    x0: a.x + side * s.offset - s.depth / 2, x1: a.x + side * s.offset + s.depth / 2,
    z0: s.zStart, z1: z1 + 0.15, h: s.height,
  })))
  const registers = l.registers.map((r) => ({
    x0: r.x - r.w / 2, x1: r.x + r.w / 2, z0: r.z - r.d / 2, z1: r.z + r.d / 2, h: 1.1,
  }))
  const f = l.featured
  return [...shelves, ...registers, { x0: f.x - f.r, x1: f.x + f.r, z0: f.z - f.r, z1: f.z + f.r, h: 1.4 }]
}

/** Where a product sits on its shelf front, and where a shopper stands to reach it. */
export function productSpot(l: Layout, p: Product) {
  const aisle = l.aisles.find((a) => a.id === p.aisleId)!
  const side = p.slot.shelf.endsWith('A') ? -1 : 1
  const x = aisle.x + side * (l.shelf.offset - l.shelf.depth / 2)
  const z = l.shelf.zStart + (p.slot.bay - 0.5) * l.shelf.bayWidth
  const y = p.model === 'box' ? boxRows(p.slot.level, p.slot.of)[0]! + BOX.h / 2 : 1.1
  return { x, y, z, side, stand: { x: x - side * 1.2, z } }
}

export function hits(p: Point, boxes: Box[], l: Layout, r: number): boolean {
  if (Math.abs(p.x) > l.width / 2 - r || Math.abs(p.z) > l.depth / 2 - r) return true
  return boxes.some((b) => {
    const dx = p.x - Math.min(Math.max(p.x, b.x0), b.x1)
    const dz = p.z - Math.min(Math.max(p.z, b.z0), b.z1)
    return dx * dx + dz * dz < r * r
  })
}

/** Pushes a circle out of walls and boxes, so movement slides along them. */
export function resolve(p: Point, boxes: Box[], l: Layout, r: number): Point {
  let { x, z } = p
  for (const b of boxes) {
    const cx = Math.min(Math.max(x, b.x0), b.x1)
    const cz = Math.min(Math.max(z, b.z0), b.z1)
    const dx = x - cx
    const dz = z - cz
    const d = Math.hypot(dx, dz)
    if (d >= r) continue
    if (d > 1e-6) {
      x = cx + (dx / d) * r
      z = cz + (dz / d) * r
    } else {
      const exits = [x - b.x0, b.x1 - x, z - b.z0, b.z1 - z]
      const k = exits.indexOf(Math.min(...exits))
      if (k === 0) x = b.x0 - r
      else if (k === 1) x = b.x1 + r
      else if (k === 2) z = b.z0 - r
      else z = b.z1 + r
    }
  }
  const mx = l.width / 2 - r
  const mz = l.depth / 2 - r
  return { x: Math.min(Math.max(x, -mx), mx), z: Math.min(Math.max(z, -mz), mz) }
}

/** Whole cents, rounded half up. */
export const tax = (subtotalCents: number) => Math.floor((subtotalCents * TAX_PERCENT + 50) / 100)

export function cartView(cart: Map<string, number>, catalog: Map<string, Product>): CartView {
  const lines = [...cart].map(([id, quantity]) => {
    const p = catalog.get(id)!
    return { id, name: p.name, quantity, totalCents: p.priceCents * quantity }
  })
  const subtotalCents = lines.reduce((sum, line) => sum + line.totalCents, 0)
  const taxCents = tax(subtotalCents)
  return {
    lines, currency: catalog.values().next().value?.currency ?? 'USD', subtotalCents, taxCents, totalCents: subtotalCents + taxCents,
    count: lines.reduce((sum, line) => sum + line.quantity, 0),
  }
}
