import { readFileSync } from 'node:fs'
import { z } from 'zod'
import type { Card } from './gateway.ts'

const ref = z.string().regex(/^op:\/\/[^/]+\/[^/]+(\/[^/]+)?\/[^/]+$/, 'must be a 1Password reference such as op://vault/item/field')
/**
 * Which aisles an elf may enter. The value is how the broker checks: with the
 * 1Password provider it is a secret reference that must resolve, with the fake
 * provider its presence is enough. The game server never sees these values.
 */
const badge = z.strictObject({
  name: z.string().min(1).max(60),
  access: z.record(z.string().min(1), z.string().min(1)),
})
const badges = z.record(z.string().min(1), badge).optional()

export const Config = z.discriminatedUnion('secretProvider', [
  z.strictObject({
    secretProvider: z.literal('fake'),
    fakeOutcome: z.enum(['approve', 'decline']).default('approve'),
    autoApproveUnderCents: z.number().int().nonnegative().default(0),
    badges,
  }),
  z.strictObject({
    secretProvider: z.literal('1password'),
    card: z.strictObject({ holder: ref, number: ref, expiry: ref, cvc: ref }),
    autoApproveUnderCents: z.number().int().nonnegative().default(0),
    badges,
  }),
])
export type Config = z.infer<typeof Config>

export interface SecretProvider {
  readonly name: 'fake' | '1password'
  /** Called only after approval. Nothing may keep the result. */
  readCard(): Promise<Card>
  /**
   * Whether a credential exists and this account may read it. Answers yes or no and
   * never returns the value, so a caller learns only that access is permitted.
   */
  canRead(reference: string): Promise<boolean>
}

/** A failure that is safe to show. It never carries the original error, which could hold private details. */
export class SecretError extends Error {}

export function loadConfig(file: string): Config {
  let raw: unknown
  try { raw = JSON.parse(readFileSync(file, 'utf8')) } catch { throw new Error(`Could not read the broker settings in ${file}`) }
  const parsed = Config.safeParse(raw)
  if (parsed.success) return parsed.data
  const issue = parsed.error.issues[0]!
  // Names the field, never its value, in case someone pasted a secret there.
  throw new Error(`Broker settings problem in "${issue.path.join('.')}": ${issue.message}`)
}

export function createProvider(config: Config, token: string | undefined): SecretProvider {
  if (config.secretProvider === 'fake') {
    const number = config.fakeOutcome === 'decline' ? '4000000000000002' : '4242424242424242'
    return {
      name: 'fake',
      readCard: async () => ({ holder: 'Test Shopper', number, expiry: '12/99', cvc: '123' }),
      // The badge already says which aisles are open; there is nothing to look up.
      canRead: async (reference: string) => reference.length > 0,
    }
  }
  if (!token) throw new Error('OP_SERVICE_ACCOUNT_TOKEN is not set. See docs/1password-setup.md')
  const refs = config.card
  return {
    name: '1password',
    async canRead(reference: string) {
      try {
        const { createClient } = await import('@1password/sdk')
        const client = await createClient({ auth: token, integrationName: 'VoltMart Access', integrationVersion: 'v0.1.0' })
        const value = await client.secrets.resolve(reference)
        return typeof value === 'string' && value.length > 0
      } catch {
        // No item, no permission, or 1Password is unreachable: all mean "cannot enter".
        return false
      }
    },
    async readCard() {
      const read = async (): Promise<Card> => {
        const { createClient } = await import('@1password/sdk')
        const client = await createClient({ auth: token, integrationName: 'VoltMart Checkout', integrationVersion: 'v0.1.0' })
        const [holder, number, expiry, cvc] = await Promise.all([refs.holder, refs.number, refs.expiry, refs.cvc].map((r) => client.secrets.resolve(r)))
        return { holder: holder!, number: number!, expiry: expiry!, cvc: cvc! }
      }
      let timer: NodeJS.Timeout | undefined
      const slow = new Promise<never>((_, no) => { timer = setTimeout(() => no(new SecretError('1Password did not answer in time.')), 20_000) })
      try {
        return await Promise.race([read(), slow])
      } catch (err) {
        if (err instanceof SecretError) throw err
        if ((err as Error)?.constructor?.name === 'RateLimitExceededError') throw new SecretError('1Password is limiting requests. Try again later.')
        throw new SecretError('The card could not be read from 1Password. Check the token, vault and item names.')
      } finally { clearTimeout(timer) }
    },
  }
}
