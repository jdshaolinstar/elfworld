import { readFileSync } from 'node:fs'
import { beforeEach, describe, expect, it } from 'vitest'
import { Sim } from '../apps/game-server/sim.ts'
import { hits, obstacles, RADIUS, tax } from '../packages/shared/rules.ts'
import { Layout, parseCatalog } from '../packages/shared/schema.ts'

const read = (n: string) => JSON.parse(readFileSync(new URL(`../data/${n}`, import.meta.url), 'utf8'))
const layout = Layout.parse(read('layout.json'))
const catalog = parseCatalog(read('catalog.json'), layout)
const boxes = obstacles(layout)

let sim: Sim
beforeEach(() => {
  let seed = 7
  sim = new Sim(layout, catalog, () => (seed = (seed * 16807) % 2147483647) / 2147483647)
})

function walk(target: string) {
  let arrived: boolean | null = null
  sim.onWalkEnd = (ok) => { arrived = ok }
  sim.walkTo(target)
  for (let i = 0; i < 1200 && arrived === null; i++) {
    sim.tick(0.05)
    expect(hits(sim.player, boxes, layout, RADIUS - 0.01)).toBe(false)
  }
  return arrived
}

describe('catalog', () => {
  it('has 12 products per aisle with low, empty and varied stock', () => {
    for (const aisle of layout.aisles) {
      const items = catalog.filter((p) => p.aisleId === aisle.id)
      expect(items).toHaveLength(12)
      expect(new Set(items.map((p) => p.subcategory)).size).toBeGreaterThanOrEqual(4)
      expect(items.some((p) => p.stock === 0)).toBe(true)
      expect(items.some((p) => p.stock === 1)).toBe(true)
    }
  })
  it('names the product and field when something is wrong', () => {
    const bad = structuredClone(catalog)
    bad[3]!.priceCents = 9.5
    expect(() => parseCatalog(bad, layout)).toThrow(/vg-controller-02.*priceCents/)
  })
})

describe('movement', () => {
  it('can walk to every product and end within reach', () => {
    for (const p of catalog) {
      expect(walk(p.id), p.id).toBe(true)
      expect(sim.distanceTo(p.id)).toBeLessThan(2.5)
    }
  }, 60_000)
  it('can walk to every aisle and the register', () => {
    for (const t of [...layout.aisles.map((a) => a.id), 'register']) expect(walk(t), t).toBe(true)
  })
  it('never lets direct input push through shelves or walls', () => {
    for (let a = 0; a < 16; a++) {
      sim.reset()
      sim.setInput(Math.sin(a * 0.4), Math.cos(a * 0.4), true)
      for (let i = 0; i < 300; i++) sim.tick(0.05)
      expect(hits(sim.player, boxes, layout, RADIUS - 0.01)).toBe(false)
    }
  })
  it('stops an automatic walk when the player takes over', () => {
    sim.walkTo('electronics')
    sim.setInput(0, 1, false)
    sim.setInput(0, 0, false)
    const { x, z } = sim.player
    sim.tick(0.05)
    expect(sim.player).toMatchObject({ x, z, speed: 0 })
  })
})

describe('cart', () => {
  it('needs the shopper to be close', () => {
    expect(() => sim.add('vg-controller-01', 1)).toThrow(/Walk closer/)
  })
  it('adds up totals and tax in whole cents', () => {
    walk('vg-controller-01')
    sim.add('vg-controller-01', 1)
    expect(sim.cartView()).toMatchObject({ count: 1, subtotalCents: 5999, taxCents: 480, totalCents: 6479 })
    expect(tax(5999)).toBe(480)
    expect(tax(6)).toBe(0)
    expect(tax(7)).toBe(1)
  })
  it('enforces quantity and stock limits', () => {
    walk('vg-controller-01')
    sim.add('vg-controller-01', 5)
    expect(() => sim.add('vg-controller-01', 1)).toThrow(/limit is 5/)
    walk('vg-controller-03')
    expect(() => sim.add('vg-controller-03', 2)).toThrow(/Only 1/)
    walk('vg-game-03')
    expect(() => sim.add('vg-game-03', 1)).toThrow(/out of stock/)
  })
  it('removes items', () => {
    walk('vg-controller-01')
    sim.add('vg-controller-01', 2)
    sim.remove('vg-controller-01', 1)
    expect(sim.cartView().count).toBe(1)
    sim.remove('vg-controller-01', 1)
    expect(sim.cartView().lines).toEqual([])
  })
})
