import { randomBytes } from 'node:crypto'
import { mkdirSync, rmSync, writeFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { logger } from '../../packages/shared/log.ts'
import { Access } from './access.ts'
import { Broker } from './broker.ts'
import { serve } from './http.ts'
import { createProvider, loadConfig } from './secrets.ts'

const root = fileURLToPath(new URL('../../', import.meta.url))
const port = Number(process.env.BROKER_PORT ?? 5174)
const storePort = Number(process.env.STORE_PORT ?? port - 1)
const token = process.env.OP_SERVICE_ACCOUNT_TOKEN
delete process.env.OP_SERVICE_ACCOUNT_TOKEN

// Started by the store: close with it, however it ends.
if (process.argv.includes('--with-store')) process.stdin.on('end', () => process.exit(0)).resume()

try {
  const at = process.argv.indexOf('--config')
  const config = loadConfig(at > 0 ? resolve(process.argv[at + 1]!) : `${root}config/broker.fake.json`)
  if (process.env.VOLTMART_TEST === '1' && config.secretProvider === '1password') throw new Error('Test mode cannot be used with 1Password.')
  const provider = createProvider(config, token)
  mkdirSync(`${root}.voltmart`, { recursive: true, mode: 0o700 })
  const broker = new Broker(`${root}.voltmart/broker-${port}.db`, provider, {
    autoApproveUnderCents: config.autoApproveUnderCents, log: logger(`${root}.voltmart/broker.log`),
  })
  const access = new Access(config, provider)
  const key = randomBytes(32).toString('hex')
  const { url } = await serve(broker, access, port, key, (code) => console.log(`\n  Approval code: ${code}\n  Enter it at http://127.0.0.1:${port}\n`), `http://localhost:${storePort}/`)
  const keyFile = `${root}.voltmart/broker-${port}.json`
  rmSync(keyFile, { force: true })
  writeFileSync(keyFile, JSON.stringify({ url, key }), { mode: 0o600 })
  console.log(`Checkout is ready. Card source: ${provider.name === 'fake' ? 'fake test card' : '1Password'}`)
  const roster = access.roster()
  if (roster.length) console.log(`Badges: ${roster.map((e) => e.name).join(', ')} (access checked against ${provider.name === 'fake' ? 'the badge list' : '1Password'})`)
} catch (err) {
  const e = err as NodeJS.ErrnoException
  console.error(e.code === 'EADDRINUSE' ? `Checkout could not start: port ${port} is already in use. Stop the other broker first.` : `Checkout could not start: ${e.message}`)
  process.exit(1)
}
