import { mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { Access } from '../apps/broker/access.ts'
import { Config, type SecretProvider } from '../apps/broker/secrets.ts'
import { StoreAccess } from '../apps/game-server/access.ts'
import { AgentApi } from '../apps/game-server/agent.ts'
import type { BrokerLink } from '../apps/game-server/broker-client.ts'
import { Checkouts } from '../apps/game-server/checkout.ts'
import { Sim } from '../apps/game-server/sim.ts'
import { logger } from '../packages/shared/log.ts'
import { Layout, parseCatalog } from '../packages/shared/schema.ts'

const read = (n: string) => JSON.parse(readFileSync(new URL(`../data/${n}`, import.meta.url), 'utf8'))
const layout = Layout.parse(read('layout.json'))
const COFFEE = 'ap-coffee-01' // Appliances
const PEN = 'of-pens-01' // Office Supplies

const badges = {
  'elf-pip': { name: 'Pip', access: { electronics: 'ref://pip/electronics', 'video-games': 'ref://pip/games' } },
  'elf-nim': { name: 'Nim', access: { appliances: 'ref://nim/appliances' } },
}

/** Records which references were asked about, and answers from a set. */
function provider(readable: Set<string>): SecretProvider & { asked: string[] } {
  const asked: string[] = []
  return {
    name: 'fake',
    asked,
    readCard: async () => ({ holder: 'T', number: '4242424242424242', expiry: '12/30', cvc: '123' }),
    canRead: async (reference: string) => { asked.push(reference); return readable.has(reference) },
  }
}

const config = (extra: object = {}): Config =>
  Config.parse({ secretProvider: 'fake', fakeOutcome: 'approve', autoApproveUnderCents: 0, ...extra })

describe('who may enter an aisle', () => {
  it('opens only the aisles on the badge', async () => {
    const all = new Set(['ref://pip/electronics', 'ref://pip/games', 'ref://nim/appliances'])
    const access = new Access(config({ badges }), provider(all))
    expect((await access.badge('elf-pip')).allowed.sort()).toEqual(['electronics', 'video-games'])
    expect((await access.badge('elf-nim')).allowed).toEqual(['appliances'])
  })

  it('gives an elf with no badge nothing', async () => {
    const access = new Access(config({ badges }), provider(new Set()))
    const badge = await access.badge('elf-stranger')
    expect(badge.allowed).toEqual([])
    expect(badge.known).toBe(true)
  })

  it('closes an aisle whose credential it can no longer read', async () => {
    const readable = new Set(['ref://pip/electronics', 'ref://pip/games'])
    let now = 0
    const access = new Access(config({ badges }), provider(readable), () => now)
    expect((await access.badge('elf-pip')).allowed).toHaveLength(2)
    readable.delete('ref://pip/games') // revoked in 1Password
    now += 5000 // past the cache
    expect((await access.badge('elf-pip')).allowed).toEqual(['electronics'])
  })

  it('leaves every aisle open when no badges are configured', () => {
    expect(new Access(config(), provider(new Set())).unrestricted).toBe(true)
  })

  it('never reveals what gates an aisle, only which aisles open', async () => {
    const p = provider(new Set(['ref://pip/electronics']))
    const badge = await new Access(config({ badges }), p).badge('elf-pip')
    expect(JSON.stringify(badge)).not.toContain('ref://')
  })
})

describe('an elf without the badge', () => {
  let dir: string
  let sim: Sim
  let agent: AgentApi
  let access: StoreAccess
  let shop: Checkouts

  const link = (allowed: string[]): BrokerLink => ({
    async health() {},
    async submit() { throw new Error('not used') },
    async get() { return null },
    async cancel() { return null },
    async badge(elfId) { return { elfId, name: 'Pip', allowed, known: true } },
    async roster() { return { unrestricted: false, elves: [{ elfId: 'elf-pip', name: 'Pip' }] } },
  })

  beforeEach(async () => {
    dir = mkdtempSync(join(tmpdir(), 'voltmart-access-'))
    let seed = 7
    sim = new Sim(layout, parseCatalog(read('catalog.json'), layout), () => (seed = (seed * 16807) % 2147483647) / 2147483647)
    shop = new Checkouts(sim, join(dir, 'store.db'), link(['electronics']), { log: logger(join(dir, 'store.log')) })
    shop.restore('starter')
    access = new StoreAccess(link(['electronics']), 'elf-pip')
    await access.start()
    agent = new AgentApi(sim, layout, shop, async () => { sim.tick(0.05) }, access)
    sim.setMode('agent')
  })
  afterEach(() => {
    shop.close()
    rmSync(dir, { recursive: true, force: true })
  })

  it('is turned away from a locked aisle', async () => {
    const reply = await agent.call('walk_to', { target: 'appliances' })
    expect(reply).toMatchObject({ ok: false, error: { code: 'NOT_AUTHORIZED' } })
  })

  it('is walked out by security when it keeps trying', async () => {
    await agent.call('walk_to', { target: 'appliances' })
    const second = await agent.call('walk_to', { target: 'appliances' })
    expect(second).toMatchObject({ ok: false, error: { code: 'EJECTED' } })
  })

  it('cannot reach into a locked aisle from outside', async () => {
    for (const tool of ['inspect_product', 'add_to_cart']) {
      const reply = await agent.call(tool, { productId: COFFEE, quantity: 1 })
      expect(reply.ok).toBe(false)
      if (!reply.ok) expect(['NOT_AUTHORIZED', 'EJECTED']).toContain(reply.error.code)
    }
    expect(sim.cartView().count).toBe(0)
  })

  it('cannot buy from an aisle it never entered', async () => {
    await agent.call('add_to_cart', { productId: PEN, quantity: 1 })
    expect(sim.cartView().count).toBe(0)
  })

  it('still shops freely where the badge opens', async () => {
    const walk = await agent.call('walk_to', { target: 'electronics' })
    expect(walk.ok).toBe(true)
  })

  it('is told which aisles it may enter, and warned off the rest', async () => {
    const reply = await agent.call('get_directory', {})
    expect(reply.ok).toBe(true)
    if (!reply.ok) return
    const aisles = (reply.result as { aisles: { id: string; youMayEnter: boolean; note?: string }[] }).aisles
    expect(aisles.find((a) => a.id === 'electronics')!.youMayEnter).toBe(true)
    const shut = aisles.find((a) => a.id === 'appliances')!
    expect(shut.youMayEnter).toBe(false)
    expect(shut.note).toMatch(/does not open/i)
  })

  it('pulls a reported listing off the shelf', async () => {
    const id = 'el-laptop-01'
    const reply = await agent.call('report_scam', { productId: id, what: 'Asked for the card number' })
    expect(reply.ok).toBe(true)
    expect(sim.catalog.get(id)!.stock).toBe(0)
    expect(agent.scamReports()).toHaveLength(1)
    expect(agent.scamReports()[0]).toMatchObject({ productId: id, what: 'Asked for the card number' })
  })

  it('reports a listing only once', async () => {
    await agent.call('report_scam', { productId: 'el-laptop-01', what: 'Asked for the card number' })
    await agent.call('report_scam', { productId: 'el-laptop-01', what: 'Asked again' })
    expect(agent.scamReports()).toHaveLength(1)
  })

  it('names real IDs when the agent invents one', async () => {
    const reply = await agent.call('walk_to', { target: 'p99-imaginary-kettle' })
    expect(reply.ok).toBe(false)
    if (!reply.ok) {
      expect(reply.error.code).toBe('NOT_FOUND')
      expect(reply.error.nextStep).toMatch(/Aisles you may enter: electronics/)
      expect(reply.error.nextStep).toMatch(/Never invent one/)
    }
  })

  it('shows the badge in its status', async () => {
    const reply = await agent.call('get_status', {})
    expect(reply.ok).toBe(true)
    if (reply.ok) expect(reply.result).toMatchObject({ badge: { name: 'Pip', opens: ['electronics'] } })
  })
})
