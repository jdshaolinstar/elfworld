import {
  cartView, hits, JOG, MAX_QUANTITY, obstacles, productSpot, RADIUS, REACH, resolve, WALK,
  type Box, type Point,
} from '../../packages/shared/rules.ts'
import type { CartView, Layout, Pose, Product } from '../../packages/shared/schema.ts'
import { PathFinder } from './path.ts'

export class StoreError extends Error {
  code: string
  constructor(code: string, message: string) {
    super(message)
    this.code = code
  }
}

export type Walk = { id: string; target: string; status: 'moving' | 'arrived' | 'blocked' | 'cancelled' }
type Walker = Point & { heading: number; speed: number; path: Point[] }
type Npc = Walker & { staff: boolean; pace: number; pause: number; stuck: number; face: number | null }

/** The whole store, with no browser needed. Every command goes through here. */
export class Sim {
  layout: Layout
  catalog: Map<string, Product>
  player!: Walker
  npcs: Npc[] = []
  cart = new Map<string, number>()
  /** Held for an open checkout. */
  reserved = new Map<string, number>()
  private boxes: Box[]
  private finder: PathFinder
  private input = { x: 0, z: 0, jog: false }
  private goal: { at: Point; face: number | null; pace: number; walk: Walk } | null = null
  private walks = 0
  /** Who is moving the shopper. The other side's movement is refused. */
  mode: 'human' | 'agent' = 'human'
  private stuck = 0
  private retries = 0
  private random: () => number
  /** Called when a walk ends by itself. */
  onWalkEnd: (arrived: boolean) => void = () => {}

  constructor(layout: Layout, catalog: Product[], random: () => number = Math.random) {
    this.layout = layout
    this.catalog = new Map(catalog.map((p) => [p.id, p]))
    this.random = random
    this.boxes = obstacles(layout)
    this.finder = new PathFinder(layout, this.boxes)
    this.reset()
  }

  reset() {
    this.cart.clear()
    this.input = { x: 0, z: 0, jog: false }
    this.stopWalk()
    this.player = { ...this.layout.spawn, heading: Math.PI, speed: 0, path: [] }
    const starts: [number, number, boolean][] = [
      [-13, -4, false], [-4, -8, false], [4, -2, false], [12, -6, false], [3, 6, false], [-11, 11.5, true], [8, 5, true],
    ]
    this.npcs = starts.map(([x, z, staff], i) => ({
      x, z, staff, heading: i, speed: 0, path: [], pace: 0.9 + this.random() * 0.4,
      pause: this.random() * 4, stuck: 0, face: null,
    }))
  }

  /** Replaces the aisles' names and all products. The building itself stays the same. */
  restock(layout: Layout, catalog: Product[]) {
    this.layout = layout
    this.catalog = new Map(catalog.map((p) => [p.id, p]))
    this.reset()
  }

  setMode(mode: 'human' | 'agent') {
    this.mode = mode
    this.input = { x: 0, z: 0, jog: false }
    this.stopWalk()
  }

  setInput(x: number, z: number, jog: boolean) {
    const len = Math.max(1, Math.hypot(x, z))
    this.input = { x: x / len, z: z / len, jog }
    if (x || z) this.stopWalk()
  }

  private stopWalk() {
    if (this.goal) this.goal.walk.status = 'cancelled'
    this.goal = null
    if (this.player) this.player.path = []
  }

  /**
   * Starts an automatic walk. Everything after this call is plain code in tick().
   * target: an aisle id, a product id or "register"
   */
  walkTo(target: string, pace = JOG): Walk {
    const aisle = this.layout.aisles.find((a) => a.id === target)
    const product = this.catalog.get(target)
    let at: Point
    let face: number | null = null
    if (target === 'register') at = this.layout.registerStand
    else if (aisle) {
      at = { x: aisle.x, z: this.layout.shelf.zStart + this.layout.shelf.bays * this.layout.shelf.bayWidth - 1 }
      face = Math.PI
    } else if (product) {
      const spot = productSpot(this.layout, product)
      at = spot.stand
      face = (spot.side * Math.PI) / 2
    } else throw new StoreError('NOT_FOUND', 'There is nowhere like that in the store.')
    const path = this.finder.find(this.player, at)
    if (!path) throw new StoreError('PATH_BLOCKED', 'There is no clear way there.')
    this.stopWalk()
    this.input = { x: 0, z: 0, jog: false }
    const walk: Walk = { id: `m${++this.walks}`, target, status: 'moving' }
    this.goal = { at, face, pace, walk }
    this.player.path = path
    this.stuck = 0
    this.retries = 0
    return walk
  }

  /** Products within `range` meters with nothing solid in between, nearest first. */
  visible(range: number): { product: Product; distance: number }[] {
    const from = this.player
    return [...this.catalog.values()].flatMap((product) => {
      const spot = productSpot(this.layout, product)
      const to = { x: spot.x - spot.side * 0.1, z: spot.z }
      const distance = Math.hypot(to.x - from.x, to.z - from.z)
      if (distance > range) return []
      const steps = Math.ceil(distance / 0.1)
      for (let i = 1; i <= steps; i++) {
        const t = i / steps
        if (hits({ x: from.x + (to.x - from.x) * t, z: from.z + (to.z - from.z) * t }, this.boxes, this.layout, 0.02)) return []
      }
      return [{ product, distance }]
    }).sort((a, b) => a.distance - b.distance)
  }

  distanceToRegister(): number {
    const r = this.layout.registerStand
    return Math.hypot(r.x - this.player.x, r.z - this.player.z)
  }

  distanceTo(id: string): number {
    const spot = productSpot(this.layout, this.product(id))
    return Math.hypot(spot.x - this.player.x, spot.z - this.player.z)
  }

  private product(id: string): Product {
    const p = this.catalog.get(id)
    if (!p) throw new StoreError('NOT_FOUND', 'That product does not exist.')
    return p
  }

  add(id: string, quantity: number) {
    const p = this.product(id)
    const d = this.distanceTo(id)
    if (d > REACH) throw new StoreError('TOO_FAR', `You are ${d.toFixed(1)} m away. Walk closer first.`)
    const free = p.stock - (this.reserved.get(id) ?? 0)
    if (free <= 0) throw new StoreError('OUT_OF_STOCK', `${p.name} is out of stock.`)
    if (!Number.isInteger(quantity) || quantity < 1) throw new StoreError('INVALID_QUANTITY', 'Choose at least one.')
    const next = (this.cart.get(id) ?? 0) + quantity
    if (next > MAX_QUANTITY) throw new StoreError('INVALID_QUANTITY', `The limit is ${MAX_QUANTITY} per product.`)
    if (next > free) throw new StoreError('OUT_OF_STOCK', p.stockAssumed ? 'There are not that many left.' : `Only ${free} in stock.`)
    this.cart.set(id, next)
  }

  remove(id: string, quantity: number) {
    const have = this.cart.get(id)
    if (!have) throw new StoreError('NOT_FOUND', 'That product is not in the cart.')
    if (!Number.isInteger(quantity) || quantity < 1) throw new StoreError('INVALID_QUANTITY', 'Choose at least one.')
    if (quantity >= have) this.cart.delete(id)
    else this.cart.set(id, have - quantity)
  }

  cartView(): CartView {
    return cartView(this.cart, this.catalog)
  }

  tick(dt: number) {
    this.movePlayer(dt)
    for (const npc of this.npcs) this.moveNpc(npc, dt)
  }

  private movePlayer(dt: number) {
    const p = this.player
    if (this.input.x || this.input.z) {
      const speed = this.input.jog ? JOG : WALK
      const next = resolve({ x: p.x + this.input.x * speed * dt, z: p.z + this.input.z * speed * dt }, this.boxes, this.layout, RADIUS)
      p.speed = Math.hypot(next.x - p.x, next.z - p.z) / dt
      p.x = next.x
      p.z = next.z
      p.heading = Math.atan2(this.input.x, this.input.z)
      return
    }
    if (!this.goal) { p.speed = 0; return }
    const moved = this.follow(p, this.goal.pace, dt)
    if (!p.path.length) {
      if (this.goal.face !== null) p.heading = this.goal.face
      this.goal.walk.status = 'arrived'
      this.goal = null
      p.speed = 0
      this.onWalkEnd(true)
      return
    }
    this.stuck = moved < 0.2 * dt ? this.stuck + dt : 0
    if (this.stuck > 3) {
      this.stuck = 0
      const path = ++this.retries < 3 ? this.finder.find(p, this.goal.at) : null
      if (path) p.path = path
      else { this.goal.walk.status = 'blocked'; this.goal = null; p.path = []; p.speed = 0; this.onWalkEnd(false) }
    }
  }

  private follow(w: Walker, pace: number, dt: number): number {
    let left = pace * dt
    const from = { x: w.x, z: w.z }
    while (left > 0 && w.path.length) {
      const t = w.path[0]!
      const dx = t.x - w.x
      const dz = t.z - w.z
      const d = Math.hypot(dx, dz)
      if (d > 0.01) w.heading = Math.atan2(dx, dz)
      if (d <= left) {
        w.x = t.x
        w.z = t.z
        w.path.shift()
        left -= d
      } else {
        w.x += (dx / d) * left
        w.z += (dz / d) * left
        left = 0
      }
    }
    Object.assign(w, resolve(w, this.boxes, this.layout, RADIUS))
    const moved = Math.hypot(w.x - from.x, w.z - from.z)
    w.speed = moved / dt
    return moved
  }

  private moveNpc(n: Npc, dt: number) {
    if (n.path.length) {
      const moved = this.follow(n, n.pace, dt)
      n.stuck = moved < 0.2 * dt ? n.stuck + dt : 0
      if (!n.path.length || n.stuck > 1.5) {
        n.path = []
        n.stuck = 0
        n.speed = 0
        n.pause = 3 + this.random() * 6
        if (n.face !== null) n.heading = n.face
      }
    } else {
      n.speed = 0
      n.pause -= dt
      if (n.pause <= 0) this.sendSomewhere(n)
    }
    // Ambient people always give way, so they can never trap the shopper.
    for (const other of [this.player, ...this.npcs]) {
      if (other === n) continue
      const dx = n.x - other.x
      const dz = n.z - other.z
      const d = Math.hypot(dx, dz)
      const gap = RADIUS * 2
      if (d >= gap) continue
      const push = other === this.player ? gap - d : (gap - d) / 2
      const ux = d > 0.001 ? dx / d : 1
      const uz = d > 0.001 ? dz / d : 0
      Object.assign(n, resolve({ x: n.x + ux * push, z: n.z + uz * push }, this.boxes, this.layout, RADIUS))
    }
  }

  private sendSomewhere(n: Npc) {
    const all = [...this.catalog.values()]
    if (n.staff && this.random() < 0.6) {
      n.face = null
      n.path = this.finder.find(n, { x: -14 + this.random() * 24, z: 5 + this.random() * 2 }) ?? []
    } else {
      const spot = productSpot(this.layout, all[Math.floor(this.random() * all.length)]!)
      n.face = (spot.side * Math.PI) / 2
      n.path = this.finder.find(n, spot.stand) ?? []
    }
    if (!n.path.length) n.pause = 2
  }

  poses(): { player: Pose; npcs: Pose[]; path: Point[] } {
    const pose = (w: Walker): Pose => [+w.x.toFixed(3), +w.z.toFixed(3), +w.heading.toFixed(3), +w.speed.toFixed(2)]
    return { player: pose(this.player), npcs: this.npcs.map(pose), path: this.player.path }
  }
}
