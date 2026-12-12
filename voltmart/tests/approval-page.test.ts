import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { Broker } from '../apps/broker/broker.ts'
import { Access } from '../apps/broker/access.ts'
import { serve } from '../apps/broker/http.ts'

/** No badges configured, so every aisle is open. */
const openAccess = () => new Access({ secretProvider: 'fake', fakeOutcome: 'approve', autoApproveUnderCents: 0 }, { name: 'fake', readCard: () => Promise.reject(), canRead: async () => true })

const script = readFileSync(new URL('../apps/broker/page/page.js', import.meta.url), 'utf8')
const quote = { id: 'c-00000000000000aa', items: [{ name: 'Mug', quantity: 1, totalCents: 1000 }], subtotalCents: 1000, taxCents: 80, totalCents: 1080, currency: 'USD', reason: '', by: 'agent', expiresAt: 60_000 }

/** Runs the real page script with a stand-in page, presses a button and reports where it went. */
async function press(button: 'approve' | 'deny', search: string, reply: object) {
  const made = new Map<string, any>()
  const node = (): any => ({ hidden: false, textContent: '', append() {}, replaceChildren() {}, focus() {} })
  const $ = (id: string) => { if (!made.has(id)) made.set(id, node()); return made.get(id) }
  $('back').href = 'http://localhost:5173/'
  let went: string | null = null
  const fetch = async (path: string) => ({
    status: 200, json: async () => (path.endsWith('pending') ? { provider: 'fake', pending: { quote, hash: 'h', status: 'awaiting_approval' }, now: 0 } : reply),
  })
  new Function('document', 'fetch', 'location', 'setInterval', script)(
    { getElementById: $, createElement: node }, fetch, { search, assign: (to: string) => { went = to } }, () => {},
  )
  const settle = () => new Promise((r) => setTimeout(r, 5))
  await settle()
  $(button).onclick()
  await settle()
  return went
}
const paid = { id: quote.id, status: 'paid', message: 'Paid.', receipt: { number: 'VM-1001', cardLast4: '4242' } }
const back = `http://localhost:5173/?checkout=${quote.id}`

describe('going back to the store', () => {
  it('returns after approving or denying', async () => {
    expect(await press('approve', '?from=store', paid)).toBe(back)
    expect(await press('deny', '?from=store', { ...paid, status: 'denied', receipt: null })).toBe(back)
  })
  it('stays put after an error, or when the page was opened by itself', async () => {
    expect(await press('approve', '?from=store', { error: 'No longer waiting.' })).toBeNull()
    expect(await press('approve', '', paid)).toBeNull()
  })
  it('never takes the address from the link', async () => {
    expect(await press('approve', '?from=store&back=https://evil.example&store=https://evil.example', paid)).toBe(back)
  })
  it('always links to the store', async () => {
    const broker = new Broker(':memory:', { name: 'fake', readCard: () => Promise.reject(), canRead: async () => true })
    const { server, url } = await serve(broker, openAccess(), 0, 'key', () => {}, 'http://localhost:6000/')
    expect(await (await fetch(url)).text()).toContain('<a id="back" href="http://localhost:6000/">Back to the store</a>')
    server.close()
    broker.close()
  })
})
