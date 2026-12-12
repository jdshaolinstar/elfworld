import { mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { Broker } from '../apps/broker/broker.ts'
import { charge } from '../apps/broker/gateway.ts'
import { Access } from '../apps/broker/access.ts'
import { serve } from '../apps/broker/http.ts'
import { Config, createProvider, SecretError, type SecretProvider } from '../apps/broker/secrets.ts'
import { AgentApi } from '../apps/game-server/agent.ts'
import { BrokerDown, BrokerRefused, HttpBroker, type BrokerLink } from '../apps/game-server/broker-client.ts'
import { Checkouts } from '../apps/game-server/checkout.ts'
import { Sim } from '../apps/game-server/sim.ts'
import { logger } from '../packages/shared/log.ts'
import { Layout, parseCatalog } from '../packages/shared/schema.ts'

const read = (n: string) => JSON.parse(readFileSync(new URL(`../data/${n}`, import.meta.url), 'utf8'))
const layout = Layout.parse(read('layout.json'))
const PEN = 'of-pens-01' // $14.99, 36 in stock
const card = { holder: 'Test Shopper', number: '4242424242424242', expiry: '12/30', cvc: '987' }

let dir: string
let clock: number
let reads: number
let readCard: () => Promise<typeof card>
let down: boolean
let broker: Broker
let sim: Sim
let shop: Checkouts
let agent: AgentApi

const provider: SecretProvider = { name: 'fake', readCard: () => { reads++; return readCard() }, canRead: async () => true }
const openBroker = () => new Broker(join(dir, 'broker.db'), provider, { now: () => clock, log: logger(join(dir, 'broker.log')) })
const link: BrokerLink = {
  async health() { if (down) throw new BrokerDown() },
  async submit(q) { if (down) throw new BrokerDown(); try { return broker.submit(q) } catch (e) { throw new BrokerRefused((e as Error).message) } },
  async get(id) { if (down) throw new BrokerDown(); return broker.get(id) },
  async cancel(id) { if (down) throw new BrokerDown(); return broker.cancel(id) },
  async badge(elfId) { if (down) throw new BrokerDown(); return { elfId, name: elfId, allowed: [], known: false } },
  async roster() { if (down) throw new BrokerDown(); return { unrestricted: true, elves: [] } },
}
function openShop() {
  let seed = 7
  sim = new Sim(layout, parseCatalog(read('catalog.json'), layout), () => (seed = (seed * 16807) % 2147483647) / 2147483647)
  shop = new Checkouts(sim, join(dir, 'store.db'), link, { now: () => clock, log: logger(join(dir, 'store.log')) })
  shop.restore('starter')
  agent = new AgentApi(sim, layout, shop, async () => { sim.tick(0.05); await shop.sync() })
  agent.record = logger(join(dir, 'store.log'))
  sim.setMode('agent')
}
const ok = async (tool: string, input?: unknown): Promise<any> => {
  const r = await agent.call(tool, input)
  if (!r.ok) throw new Error(r.error.code)
  return r.result
}
const stock = () => sim.catalog.get(PEN)!.stock
async function fill(quantity = 2) {
  await ok('walk_to', { target: 'office-supplies', pace: 'jog' })
  while (!sim.visible(6).some((v) => v.product.id === PEN)) { sim.player.z -= 1; await ok('look_around') }
  await ok('look_around')
  await ok('walk_to', { target: PEN, pace: 'jog' })
  await ok('add_to_cart', { productId: PEN, quantity })
  await ok('walk_to', { target: 'register', pace: 'jog' })
}
const ask = (key = 'key-00000001') => ok('request_checkout', { reason: 'They asked for pens', idempotencyKey: key })
const approve = () => { const p = broker.pending()!; return broker.approve(p.quote.id, p.hash) }

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'voltmart-'))
  clock = Date.UTC(2026, 11, 12)
  reads = 0
  down = false
  readCard = async () => card
  broker = openBroker()
  openShop()
})
afterEach(() => {
  broker.close()
  shop.close()
  rmSync(dir, { recursive: true, force: true })
})

describe('how a checkout ends', () => {
  it('paid: reads the card once, after approval, then updates stock and cart', async () => {
    await fill()
    const c = await ask()
    expect(c).toMatchObject({ status: 'awaiting_approval', total: '$32.38' })
    expect(stock()).toBe(36)
    expect(reads).toBe(0)
    await approve()
    expect(reads).toBe(1)
    const done = await ok('get_checkout', { checkoutId: c.checkoutId })
    expect(done).toMatchObject({ status: 'paid', receipt: { number: 'VM-1001', label: 'SIMULATED PURCHASE', cardLast4: '4242' } })
    expect(stock()).toBe(34)
    expect((await ok('view_cart')).items).toEqual([])
  })
  it('denied, expired and cancelled: card never read, stock and cart kept', async () => {
    await fill()
    await ask('key-denied-1')
    const p = broker.pending()!
    broker.deny(p.quote.id, p.hash)
    await shop.sync()
    expect(shop.latest()!.status).toBe('denied')
    await ask('key-expired-1')
    const late = broker.pending()!
    clock += 5 * 60_000
    await shop.sync()
    expect(shop.latest()!.status).toBe('expired')
    await expect(broker.approve(late.quote.id, late.hash)).rejects.toThrow(/no longer waiting/)
    const c = await ask('key-cancel-1')
    expect((await ok('cancel_checkout', { checkoutId: c.checkoutId })).status).toBe('cancelled')
    expect(reads).toBe(0)
    expect(stock()).toBe(36)
    expect(sim.reserved.size).toBe(0)
    expect((await ok('view_cart')).items).toHaveLength(1)
  })
  it('failed: declined card, or 1Password not answering', async () => {
    await fill()
    readCard = async () => ({ ...card, number: '4000000000000002' })
    await ask('key-decline-1')
    expect(await approve()).toMatchObject({ status: 'failed', message: 'The card was declined.', receipt: null })
    await shop.sync()
    readCard = async () => { throw new Error('op://secret/path token ops_abc') }
    await ask('key-broken-1')
    const r = await approve()
    expect(r.status).toBe('failed')
    expect(r.message).not.toMatch(/op:|ops_/)
    await shop.sync()
    expect(stock()).toBe(36)
  })
})

describe('never charging twice or charging the wrong thing', () => {
  it('repeating a request or an approval changes nothing', async () => {
    await fill()
    const [a, b] = await Promise.all([ask(), ask()])
    expect(a.checkoutId).toBe(b.checkoutId)
    const p = broker.pending()!
    const results = await Promise.allSettled([broker.approve(p.quote.id, p.hash), broker.approve(p.quote.id, p.hash)])
    expect(results.filter((r) => r.status === 'fulfilled')).toHaveLength(1)
    await shop.sync()
    await shop.sync()
    expect((await ask()).status).toBe('paid')
    expect(reads).toBe(1)
    expect(stock()).toBe(34)
  })
  it('keeps the approved items when the cart changes afterwards', async () => {
    await fill(1)
    const c = await ask()
    await ok('remove_from_cart', { productId: PEN })
    expect(broker.pending()!.quote.items).toMatchObject([{ productId: PEN, quantity: 1 }])
    expect((await ok('get_checkout', { checkoutId: c.checkoutId })).total).toBe('$16.19')
  })
  it('refuses a changed quote, wrong totals and an approval for something else', async () => {
    await fill()
    await ask()
    const { quote } = broker.pending()!
    expect(() => broker.submit({ ...quote, totalCents: 1 })).toThrow(/cannot be changed/)
    await expect(broker.approve(quote.id, 'f'.repeat(64))).rejects.toThrow(/not the purchase/)
    broker.cancel(quote.id)
    expect(() => broker.submit({ ...quote, id: 'c-0000000000000001', totalCents: 1 })).toThrow(/add up/)
  })
  it('allows one open checkout, and no restocking while it is open', async () => {
    await fill()
    await ask()
    await expect(ask('key-another-1')).rejects.toThrow('CHECKOUT_IN_PROGRESS')
    await expect(ok('stock_store', read('sample-page.json'))).rejects.toThrow('CHECKOUT_IN_PROGRESS')
  })
})

describe('restarts and outages', () => {
  it('a store restart during approval still records the purchase once', async () => {
    await fill()
    const c = await ask()
    shop.close()
    await approve()
    openShop()
    expect(sim.reserved.get(PEN)).toBe(2)
    await shop.sync()
    expect(shop.get(c.checkoutId).status).toBe('paid')
    expect(stock()).toBe(34)
    shop.close()
    openShop()
    await shop.sync()
    expect(stock()).toBe(34)
  })
  it('a broker restart mid-payment charges nothing', async () => {
    await fill()
    const c = await ask()
    readCard = () => new Promise(() => {})
    void approve()
    broker.close()
    broker = openBroker()
    await shop.sync()
    expect(shop.get(c.checkoutId)).toMatchObject({ status: 'failed' })
    expect(stock()).toBe(36)
  })
  it('keeps stock reserved while the broker is away', async () => {
    await fill()
    const c = await ask()
    down = true
    clock += 10 * 60_000
    await shop.sync()
    expect(shop.get(c.checkoutId).status).toBe('awaiting_approval')
    expect(sim.reserved.get(PEN)).toBe(2)
    await expect(ok('cancel_checkout', { checkoutId: c.checkoutId })).rejects.toThrow('BROKER_UNAVAILABLE')
    down = false
    await shop.sync()
    expect(shop.get(c.checkoutId).status).toBe('expired')
  })
  it('saves nothing when checkout is not running', async () => {
    await fill()
    down = true
    await expect(ask()).rejects.toThrow('BROKER_UNAVAILABLE')
    expect(shop.latest()).toBeNull()
  })
})

describe('rules for the agent', () => {
  it('needs items and the register', async () => {
    await expect(ask()).rejects.toThrow('CART_EMPTY')
    await fill()
    await ok('walk_to', { target: 'electronics', pace: 'jog' })
    await expect(ask()).rejects.toThrow('NOT_AT_REGISTER')
  })
  it('keeps to the budget across purchases, tax included, even after a restart', async () => {
    shop.setGoal('Pens', 4000)
    await fill()
    await ask('key-budget-1')
    await approve()
    await shop.sync()
    expect((await ok('get_status')).budget).toEqual({ total: '$40.00', spent: '$32.38', left: '$7.62' })
    shop.close()
    openShop()
    await fill(1)
    await expect(ask('key-budget-2')).rejects.toThrow('OVER_BUDGET')
  })
  it('has no way to approve, change the budget, switch control or reset', async () => {
    for (const tool of ['approve', 'approve_checkout', 'set_budget', 'set_goal', 'set_mode', 'reset']) await expect(ok(tool, {})).rejects.toThrow('NOT_FOUND')
  })
})

describe('secrets', () => {
  it('never reach files, logs or replies', async () => {
    await fill()
    const c = await ask()
    const said = [c, await approve(), await ok('get_checkout', { checkoutId: c.checkoutId }), shop.latest()]
    expect(JSON.stringify(said)).not.toMatch(/4242424242424242|"987"|12\/30/)
    const files = readdirSync(dir)
    expect(files).toEqual(expect.arrayContaining(['broker.db', 'store.db', 'store.log', 'broker.log']))
    for (const f of files) {
      const bytes = readFileSync(join(dir, f)).toString('latin1')
      expect(bytes, f).not.toContain(card.number)
      expect(bytes, f).not.toContain('"987"')
    }
  })
  it('gateway takes only published test cards', () => {
    expect(charge(card)).toMatchObject({ ok: true, last4: '4242' })
    for (const number of ['4111111111111111', '5555555555554444', 'constructor', '']) expect(charge({ ...card, number })).toMatchObject({ ok: false })
    expect(charge({ ...card, expiry: '01/20' }).ok).toBe(false)
  })
  it('settings accept references only, and problems never repeat the value', () => {
    const r = Config.safeParse({ secretProvider: '1password', card: { holder: 'op://v/i/h', number: '4242424242424242', expiry: 'op://v/i/e', cvc: 'op://v/i/c' } })
    expect(r.success).toBe(false)
    expect(JSON.stringify(r.error!.issues)).not.toContain('42424242')
  })
  it('1Password provider needs a token, and hides the original error', async () => {
    const config = Config.parse(read('../config/broker.1password.example.json'))
    expect(() => createProvider(config, undefined)).toThrow(/OP_SERVICE_ACCOUNT_TOKEN/)
    const err = await createProvider(config, 'ops_not-a-real-token').readCard().catch((e) => e)
    expect(err).toBeInstanceOf(SecretError)
    expect(err.message).not.toContain('ops_')
  })
  it('refuses test mode with 1Password', async () => {
    await fill()
    await ask()
    const { quote } = broker.pending()!
    const real = new Broker(':memory:', { name: '1password', readCard: async () => card, canRead: async () => true }, { now: () => clock })
    expect(() => real.submit({ ...quote, testMode: true })).toThrow(/Test mode/)
  })
})

describe('the two doors', () => {
  it('lets the store ask, and only a signed-in person approve', async () => {
    await fill()
    await ask()
    let code = ''
    const { server, url } = await serve(broker, new Access({ secretProvider: 'fake', fakeOutcome: 'approve', autoApproveUnderCents: 0 }, provider), 0, 'store-key', (c) => { code = c })
    try {
      const file = join(dir, 'key.json')
      writeFileSync(file, JSON.stringify({ url, key: 'store-key' }))
      const { quote, hash } = broker.pending()!
      expect((await new HttpBroker(file).get(quote.id))!.status).toBe('awaiting_approval')
      writeFileSync(file, JSON.stringify({ url, key: 'agent-key' }))
      await expect(new HttpBroker(file).get(quote.id)).rejects.toThrow()

      const post = (path: string, body: unknown, headers: Record<string, string> = {}) => fetch(`${url}/person/${path}`, { method: 'POST', body: JSON.stringify(body), headers: { origin: url, ...headers } })
      const decision = { id: quote.id, hash, approve: true }
      expect((await post('decide', decision)).status).toBe(401)
      expect((await post('decide', decision, { authorization: 'Bearer store-key' })).status).toBe(401)
      expect((await post('sign-in', { code }, { origin: 'http://localhost:5173' })).status).toBe(403)
      const first = code
      for (let i = 0; i < 5; i++) expect((await post('sign-in', { code: 'nope' })).status).toBe(403)
      expect(code).not.toBe(first)
      const used = code
      const signedIn = await post('sign-in', { code })
      const cookie = signedIn.headers.get('set-cookie')!
      expect(cookie).toMatch(/HttpOnly; SameSite=Strict/)
      expect((await post('sign-in', { code: used })).status).toBe(403)
      const session = { cookie: cookie.split(';')[0]! }
      expect((await post('decide', decision, { ...session, origin: 'http://localhost:5173' })).status).toBe(403)
      expect(reads).toBe(0)
      expect(await (await post('decide', decision, session)).json()).toMatchObject({ status: 'paid' })
      expect((await fetch(url)).headers.get('content-security-policy')).toContain("frame-ancestors 'none'")
    } finally { server.close() }
  })
})
