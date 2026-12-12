import { hits, RADIUS, type Box, type Point } from '../../packages/shared/rules.ts'
import type { Layout } from '../../packages/shared/schema.ts'

const CELL = 0.25
const CLEARANCE = RADIUS + 0.08

export class PathFinder {
  private cols: number
  private rows: number
  private solid: Uint8Array
  private layout: Layout
  private boxes: Box[]

  constructor(layout: Layout, boxes: Box[]) {
    this.layout = layout
    this.boxes = boxes
    this.cols = Math.round(layout.width / CELL)
    this.rows = Math.round(layout.depth / CELL)
    this.solid = new Uint8Array(this.cols * this.rows)
    for (let i = 0; i < this.solid.length; i++) {
      this.solid[i] = hits(this.center(i), boxes, layout, CLEARANCE) ? 1 : 0
    }
  }

  private center(i: number): Point {
    return {
      x: ((i % this.cols) + 0.5) * CELL - this.layout.width / 2,
      z: (Math.floor(i / this.cols) + 0.5) * CELL - this.layout.depth / 2,
    }
  }

  /** Nearest open cell to a point. */
  private cellNear(p: Point): number {
    const c = Math.floor((p.x + this.layout.width / 2) / CELL)
    const r = Math.floor((p.z + this.layout.depth / 2) / CELL)
    let best = -1
    let bestD = Infinity
    for (let dr = -6; dr <= 6; dr++) for (let dc = -6; dc <= 6; dc++) {
      const cc = c + dc
      const rr = r + dr
      if (cc < 0 || rr < 0 || cc >= this.cols || rr >= this.rows) continue
      const i = rr * this.cols + cc
      const d = dr * dr + dc * dc
      if (!this.solid[i] && d < bestD) { best = i; bestD = d }
    }
    return best
  }

  private clear(a: Point, b: Point): boolean {
    const steps = Math.ceil(Math.hypot(b.x - a.x, b.z - a.z) / 0.12)
    for (let i = 1; i < steps; i++) {
      const t = i / steps
      if (hits({ x: a.x + (b.x - a.x) * t, z: a.z + (b.z - a.z) * t }, this.boxes, this.layout, CLEARANCE - 0.04)) return false
    }
    return true
  }

  /** A* over the grid, then straightened. Returns null when there is no way through. */
  find(from: Point, to: Point): Point[] | null {
    const start = this.cellNear(from)
    const goal = this.cellNear(to)
    if (start < 0 || goal < 0) return null
    const { cols } = this
    const cost = new Float32Array(this.solid.length).fill(Infinity)
    const came = new Int32Array(this.solid.length).fill(-1)
    const done = new Uint8Array(this.solid.length)
    const guess = (i: number) => Math.hypot((i % cols) - (goal % cols), Math.floor(i / cols) - Math.floor(goal / cols))
    const heap: [number, number][] = [[guess(start), start]]
    cost[start] = 0
    while (heap.length) {
      const i = pop(heap)
      if (i === goal) break
      if (done[i]) continue
      done[i] = 1
      const c = i % cols
      const r = Math.floor(i / cols)
      for (let dr = -1; dr <= 1; dr++) for (let dc = -1; dc <= 1; dc++) {
        if (!dr && !dc) continue
        const cc = c + dc
        const rr = r + dr
        if (cc < 0 || rr < 0 || cc >= cols || rr >= this.rows) continue
        const n = rr * cols + cc
        if (this.solid[n] || done[n]) continue
        if (dr && dc && (this.solid[r * cols + cc] || this.solid[rr * cols + c])) continue
        const g = cost[i]! + (dr && dc ? Math.SQRT2 : 1)
        if (g < cost[n]!) {
          cost[n] = g
          came[n] = i
          push(heap, [g + guess(n), n])
        }
      }
    }
    if (cost[goal] === Infinity) return null
    const raw: Point[] = []
    for (let i = goal; i !== -1; i = came[i]!) raw.push(this.center(i))
    raw.reverse()
    const path: Point[] = []
    let at = from
    for (let i = 0; i < raw.length;) {
      let far = i
      for (let j = raw.length - 1; j > i; j--) if (this.clear(at, raw[j]!)) { far = j; break }
      at = raw[far]!
      path.push(at)
      i = far + 1
    }
    return path
  }
}

function push(h: [number, number][], item: [number, number]) {
  let i = h.push(item) - 1
  while (i > 0) {
    const p = (i - 1) >> 1
    if (h[p]![0] <= h[i]![0]) break
    ;[h[p], h[i]] = [h[i]!, h[p]!]
    i = p
  }
}

function pop(h: [number, number][]): number {
  const top = h[0]!
  const last = h.pop()!
  if (h.length) {
    h[0] = last
    for (let i = 0; ;) {
      let k = i
      for (const c of [2 * i + 1, 2 * i + 2]) if (c < h.length && h[c]![0] < h[k]![0]) k = c
      if (k === i) break
      ;[h[k], h[i]] = [h[i]!, h[k]!]
      i = k
    }
  }
  return top[1]
}
