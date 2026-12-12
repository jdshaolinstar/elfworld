import { readFileSync } from 'node:fs'
import { beforeEach, describe, expect, it } from 'vitest'
import { AgentApi } from '../apps/game-server/agent.ts'
import { fetchPicture, isPublic } from '../apps/game-server/images.ts'
import { Checkouts } from '../apps/game-server/checkout.ts'
import type { BrokerLink } from '../apps/game-server/broker-client.ts'
import { Sim } from '../apps/game-server/sim.ts'
import { parsePrice, productsFromHtml, stockFromPage } from '../apps/game-server/stocking.ts'
import { Layout, parseCatalog } from '../packages/shared/schema.ts'

const read = (n: string) => JSON.parse(readFileSync(new URL(`../data/${n}`, import.meta.url), 'utf8'))
const layout = Layout.parse(read('layout.json'))
const starter = parseCatalog(read('catalog.json'), layout)
const sample = read('sample-page.json')
const url = 'https://shop.example/list'
const many = (n: number, extra = {}) => Array.from({ length: n }, (_, i) => ({ name: `Thing ${i}`, price: 5 + i, ...extra }))

describe('reading prices', () => {
  it.each([
    ['$1,299.00', 129900, 'USD'], ['1.299,00 €', 129900, 'EUR'], ['£51.77', 5177, 'GBP'], ['$12 - $20', 1200, 'USD'],
    ['$1,299', 129900, 'USD'], ['From $9.5', 950, 'USD'], [18.5, 1850, 'USD'],
  ])('%s', (raw, cents, currency) => expect(parsePrice(raw as string)).toEqual({ cents, currency }))
  it('refuses text with no price', () => {
    expect(parsePrice('Call us')).toBeNull()
    expect(parsePrice(0)).toBeNull()
  })
})

describe('stocking from a page', () => {
  it('gives every product a valid, unique place, the same way each time', () => {
    const a = stockFromPage(sample, layout)
    expect(a.catalog.length).toBe(sample.products.length)
    expect(a.layout.aisles.map((x) => x.name)).toContain('More')
    expect(() => parseCatalog(a.catalog, a.layout)).not.toThrow()
    expect(stockFromPage(sample, layout)).toEqual(a)
  })
  it('uses the standard aisles when products fit them', () => {
    const products = [{ name: 'Gaming Controller', price: 5 }, { name: 'Laptop', price: 6 }, { name: 'Coffee Maker', price: 7 }, { name: 'Gel Pens', price: 8 }]
    const r = stockFromPage({ url, products }, layout)
    expect(r.layout.aisles).toEqual(layout.aisles)
    expect(r.catalog.map((p) => p.aisleId).sort()).toEqual(['appliances', 'electronics', 'office-supplies', 'video-games'])
  })
  it('splits one big category by price', () => {
    const r = stockFromPage({ url, products: many(40, { category: 'Books' }) }, layout)
    expect(r.layout.aisles.every((a) => a.name.startsWith('Books'))).toBe(true)
    expect(r.layout.aisles[0]!.name).toMatch(/under \$/)
  })
  it('reports what it skips and keeps one currency', () => {
    const r = stockFromPage({ url, products: [...many(3), { name: 'No price' }, { name: 'Euro', price: '€5' }] }, layout)
    expect(r.catalog).toHaveLength(3)
    expect(r.skipped.map((s) => s.name)).toEqual(['No price', 'Euro'])
  })
  it('reads schema.org data, skipping broken blocks', () => {
    const ld = { '@graph': [{ '@type': 'ItemList', itemListElement: [{ item: { '@type': 'Product', name: 'Mug', image: ['/m.jpg'], offers: { price: '18.50', priceCurrency: 'USD', availability: 'https://schema.org/OutOfStock' } } }] }] }
    const html = `<script type="application/ld+json">{oops</script><script type="application/ld+json">${JSON.stringify(ld)}</script>`
    expect(productsFromHtml(html)).toHaveLength(1)
    expect(stockFromPage({ url, html }, layout).catalog[0]).toMatchObject({ name: 'Mug', priceCents: 1850, stock: 0, image: 'https://shop.example/m.jpg' })
  })
  it('drops links that are not web addresses', () => {
    expect(stockFromPage({ url, products: [{ name: 'x', price: 1, image: 'javascript:alert(1)' }] }, layout).catalog[0]!.image).toBeUndefined()
  })
})

describe('agent commands', () => {
  let sim: Sim
  let agent: AgentApi
  let calls = 0
  const ok = async (tool: string, input?: unknown): Promise<any> => {
    calls++
    const r = await agent.call(tool, input)
    if (!r.ok) throw new Error(r.error.code)
    return r.result
  }
  beforeEach(() => {
    let seed = 7
    calls = 0
    sim = new Sim(layout, starter, () => (seed = (seed * 16807) % 2147483647) / 2147483647)
    agent = new AgentApi(sim, layout, new Checkouts(sim, ':memory:', {} as BrokerLink), async () => sim.tick(0.05))
    sim.setMode('agent')
  })

  it('reaches every product in a full store with one command each', async () => {
    const stocked = await ok('stock_store', { url, products: many(150, { category: 'Toys' }) })
    expect(stocked.placed).toBe(144)
    expect(stocked.skipped).toHaveLength(6)
    calls = 0
    for (const p of stocked.products) {
      let r = await ok('walk_to', { target: p.id, pace: 'jog' })
      expect(r.status, p.id).toBe('arrived')
      expect(sim.distanceTo(p.id)).toBeLessThan(2.5)
      expect(r.inView.some((v: any) => v.id === p.id)).toBe(true)
    }
    expect(calls).toBe(144)
  }, 60_000)

  it('shops from start to register', async () => {
    const { products } = await ok('stock_store', sample)
    const { id, position } = products[20]
    expect(position).toMatchObject({ x: expect.any(Number), y: expect.any(Number), z: expect.any(Number) })
    await expect(ok('add_to_cart', { productId: id })).rejects.toThrow('TOO_FAR')
    await ok('walk_to', { target: id })
    expect((await ok('inspect_product', { productId: id })).stock).toBe('In stock')
    expect((await ok('add_to_cart', { productId: id, quantity: 2 })).items[0].quantity).toBe(2)
    expect((await ok('walk_to', { target: 'register' })).status).toBe('arrived')
  })

  it('obeys the person', async () => {
    const aisle = (await ok('get_directory')).aisles[0].id
    sim.setMode('human')
    await expect(ok('walk_to', { target: aisle })).rejects.toThrow('HUMAN_IN_CONTROL')
    sim.setMode('agent')
    const walk = ok('walk_to', { target: aisle })
    sim.setMode('human')
    expect((await walk).status).toBe('cancelled')
  })

  it('keeps the store when a page has nothing usable', async () => {
    const before = [...sim.catalog.keys()]
    await expect(ok('stock_store', { url, html: '<p>Hi</p>' })).rejects.toThrow('NO_PRODUCTS')
    expect([...sim.catalog.keys()]).toEqual(before)
  })

  it('does not reveal starter products it has not seen', async () => {
    await expect(ok('walk_to', { target: 'vg-controller-01' })).rejects.toThrow('NOT_SEEN')
    await expect(ok('constructor')).rejects.toThrow('NOT_FOUND')
  })
})

describe('picture downloads', () => {
  it.each(['127.0.0.1', '10.1.2.3', '192.168.1.1', '169.254.169.254', '::1', '::ffff:127.0.0.1', 'fd00::1', 'fe80::1'])('refuses %s', (ip) => expect(isPublic(ip)).toBe(false))
  it('refuses private addresses and names that lead to them', async () => {
    await expect(fetchPicture('http://127.0.0.1:1/x.png')).rejects.toThrow(/not public/)
    await expect(fetchPicture('http://[::1]:1/x.png')).rejects.toThrow(/not public/)
    await expect(fetchPicture('http://localhost:1/x.png')).rejects.toThrow(/not public/)
  })
})
