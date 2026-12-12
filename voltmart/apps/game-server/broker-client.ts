import { createHmac, randomBytes } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { Outcome, type Quote } from '../../packages/shared/checkout.ts'

/** The broker could not be reached, so what happened is unknown. */
export class BrokerDown extends Error {}
/** The broker answered no. Nothing will be charged. */
export class BrokerRefused extends Error {}

/** Aisle IDs only. The game server never learns what gates an aisle, just whether it opens. */
export type Badge = { elfId: string; name: string; allowed: string[]; known: boolean }
export type Roster = { unrestricted: boolean; elves: { elfId: string; name: string }[] }

export interface BrokerLink {
  health(): Promise<void>
  submit(q: Quote): Promise<Outcome>
  get(id: string): Promise<Outcome | null>
  cancel(id: string): Promise<Outcome | null>
  badge(elfId: string): Promise<Badge>
  roster(): Promise<Roster>
}

export class HttpBroker implements BrokerLink {
  private file: string
  constructor(file: string) { this.file = file }

  private async call(method: string, path: string, body?: unknown): Promise<unknown> {
    let res: Response
    let data: any
    try {
      // Read each time, because the key changes whenever the broker restarts.
      const { url, key } = JSON.parse(readFileSync(this.file, 'utf8')) as { url: string; key: string }
      const nonce = randomBytes(16).toString('hex')
      res = await fetch(`${url}/store/${path}`, {
        method, signal: AbortSignal.timeout(5000), redirect: 'error',
        headers: { authorization: `Bearer ${key}`, 'x-nonce': nonce, 'content-type': 'application/json' },
        body: body ? JSON.stringify(body) : undefined,
      })
      if (res.headers.get('x-proof') !== createHmac('sha256', key).update(nonce).digest('hex')) throw new Error('Not the broker')
      data = await res.json()
    } catch { throw new BrokerDown('Checkout is not running.') }
    if (res.status === 404) return null
    if (res.status === 409) throw new BrokerRefused(String(data.error))
    if (!res.ok) throw new BrokerDown('Checkout had a problem.')
    return data
  }

  async health() { await this.call('GET', 'health') }
  async submit(q: Quote) { return Outcome.parse(await this.call('POST', 'quotes', q)) }
  async get(id: string) { return Outcome.nullable().parse(await this.call('GET', `quotes/${id}`)) }
  async cancel(id: string) { return Outcome.nullable().parse(await this.call('POST', `quotes/${id}/cancel`)) }
  async badge(elfId: string) { return (await this.call('GET', `access/${encodeURIComponent(elfId)}`)) as Badge }
  async roster() { return (await this.call('GET', 'roster')) as Roster }
}
