import { spawn } from 'node:child_process'
import { createHash, randomBytes, randomUUID, timingSafeEqual } from 'node:crypto'
import { mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http'
import { fileURLToPath } from 'node:url'
import { createServer as createVite } from 'vite'
import { WebSocketServer, type WebSocket } from 'ws'
import type { CheckoutView } from '../../packages/shared/checkout.ts'
import { ClientMessage, Layout, parseCatalog, type ServerMessage } from '../../packages/shared/schema.ts'
import { logger } from '../../packages/shared/log.ts'
import { StoreAccess } from './access.ts'
import { AgentApi } from './agent.ts'
import { HttpBroker } from './broker-client.ts'
import { Checkouts } from './checkout.ts'
import { Pictures } from './images.ts'
import { Sim, StoreError } from './sim.ts'

// Only the broker may hold the 1Password token.
delete process.env.OP_SERVICE_ACCOUNT_TOKEN

const PORT = Number(process.env.PORT ?? 5173)
const BROKER_PORT = Number(process.env.BROKER_PORT ?? PORT + 1)
const TEST = process.env.VOLTMART_TEST === '1'
const TICK = 1 / 20
const root = fileURLToPath(new URL('../../', import.meta.url))
const readJson = (name: string) => JSON.parse(readFileSync(`${root}data/${name}`, 'utf8'))

const layout = Layout.parse(readJson('layout.json'))
const catalog = parseCatalog(readJson('catalog.json'), layout)
let seed = 7
const sim = new Sim(layout, structuredClone(catalog), TEST ? () => (seed = (seed * 16807) % 2147483647) / 2147483647 : Math.random)

const starter = createHash('sha256').update(JSON.stringify([layout, catalog])).digest('hex')
const data = `${root}.voltmart`
mkdirSync(data, { recursive: true, mode: 0o700 })
const log = logger(`${data}/store.log`)
const checkouts = new Checkouts(sim, `${data}/store-${PORT}.db`, new HttpBroker(`${data}/broker-${BROKER_PORT}.json`), { testMode: TEST, log })
checkouts.restore(starter)
const broker = new HttpBroker(`${data}/broker-${BROKER_PORT}.json`)
const access = new StoreAccess(broker, process.env.ELF_ID ?? 'elf-pip')
const agent = new AgentApi(sim, layout, checkouts, undefined, access)
agent.record = log
const pictures = new Pictures()

// The MCP server reads this file to prove it runs as the same person on this computer.
const key = randomBytes(32).toString('hex')
const keyFile = `${root}.voltmart/agent-${PORT}.json`

const http = createServer()
const vite = await createVite({
  root: `${root}apps/web`,
  server: { middlewareMode: true, hmr: { server: http }, // Never let a web page read keys or saved data.
    fs: { strict: true, allow: [`${root}apps/web`, `${root}packages`, `${root}node_modules`] } },
})
http.on('request', (req, res) => {
  const path = req.url?.split('?')[0] ?? ''
  if (path === '/api/agent') void agentRequest(req, res).catch(() => reply(res, 500, { ok: false, error: { code: 'SERVER_ERROR', message: 'The store had a problem.' } }))
  else if (path.startsWith('/api/image/')) void picture(decodeURIComponent(path.slice(11)), res)
  else vite.middlewares(req, res)
})

function reply(res: ServerResponse, status: number, body: unknown) {
  if (!res.headersSent) res.writeHead(status, { 'content-type': 'application/json' })
  res.end(JSON.stringify(body))
}

async function agentRequest(req: IncomingMessage, res: ServerResponse) {
  const given = Buffer.from(req.headers.authorization ?? '')
  const wanted = Buffer.from(`Bearer ${key}`)
  if (req.method !== 'POST' || given.length !== wanted.length || !timingSafeEqual(given, wanted)) return reply(res, 403, { ok: false, error: { code: 'FORBIDDEN', message: 'Not allowed.' } })
  const chunks: Buffer[] = []
  let size = 0
  for await (const c of req) {
    if ((size += c.length) > 8_000_000) return reply(res, 413, { ok: false, error: { code: 'BAD_REQUEST', message: 'That page is too large.' } })
    chunks.push(c)
  }
  let body: { tool?: unknown; input?: unknown }
  try { body = JSON.parse(Buffer.concat(chunks).toString()) } catch { return reply(res, 400, { ok: false, error: { code: 'BAD_REQUEST', message: 'Not valid JSON.' } }) }
  reply(res, 200, await agent.call(String(body?.tool), body?.input))
}

async function picture(id: string, res: ServerResponse) {
  // Only pictures of products in the store, never an address the browser asks for.
  const url = sim.catalog.get(id)?.image
  try {
    if (!url) throw new Error('No picture')
    const { type, data } = await pictures.get(url)
    res.writeHead(200, { 'content-type': type, 'x-content-type-options': 'nosniff', 'cache-control': 'no-cache' }).end(data)
  } catch { res.writeHead(404).end() }
}

const sockets = new WebSocketServer({ noServer: true, maxPayload: 4096 })
const allowed = new Set([`http://localhost:${PORT}`, `http://127.0.0.1:${PORT}`])
http.on('upgrade', (req, socket, head) => {
  if (req.url !== '/ws') return
  if (!allowed.has(req.headers.origin ?? '')) return socket.destroy()
  sockets.handleUpgrade(req, socket, head, (ws) => connect(ws))
})

const send = (ws: WebSocket, msg: ServerMessage) => ws.send(JSON.stringify(msg))
function broadcast(msg: ServerMessage) {
  const text = JSON.stringify(msg)
  for (const ws of sockets.clients) if (ws.readyState === ws.OPEN) ws.send(text)
}
const sendCart = () => broadcast({ t: 'cart', cart: sim.cartView() })

const sendInit = (to: (m: ServerMessage) => void) => {
  to({ t: 'init', layout: sim.layout, catalog: [...sim.catalog.values()], npcs: sim.npcs.map((n) => ({ staff: n.staff })) })
  to({ t: 'cart', cart: sim.cartView() })
  to({ t: 'agent', ...agent.state() })
  to({ t: 'goal', ...checkouts.goal })
  to({ t: 'access', ...access.view() })
  to({ t: 'gifts', gifts: agent.giftList() })
  to({ t: 'scams', reports: agent.scamReports() })
}
const checkoutMessage = (checkout: CheckoutView | null, fresh: boolean): ServerMessage => ({ t: 'checkout', checkout, fresh, approvalUrl: `http://127.0.0.1:${BROKER_PORT}` })
checkouts.onChange = (c) => broadcast(checkoutMessage(c, true))
checkouts.onPaid = () => sendInit(broadcast)
agent.onLog = (state) => broadcast({ t: 'agent', ...state })
agent.onGifts = (gifts) => broadcast({ t: 'gifts', gifts })
agent.onScams = (reports) => {
  broadcast({ t: 'scams', reports })
  const last = reports.at(-1)
  if (last) broadcast({ t: 'notice', kind: 'error', code: 'SCAM_REPORTED', message: `Security pulled "${last.name}" after ${last.by} reported it` })
}
access.onChange = (view) => broadcast({ t: 'access', ...view })
access.onEject = (aisleId, reason) => broadcast({ t: 'notice', kind: 'error', code: 'EJECTED', message: `Security walked the elf out: ${reason}` })
agent.onRestock = () => { pictures.clear(); sendInit(broadcast) }
agent.onCart = (cart, added) => {
  broadcast({ t: 'cart', cart })
  if (added) broadcast({ t: 'notice', kind: 'ok', code: 'ADDED', message: `Added ${added.name}` })
}

sim.onWalkEnd = (arrived) => {
  if (!arrived) broadcast({ t: 'notice', kind: 'error', code: 'PATH_BLOCKED', message: 'The way is blocked.' })
}

function connect(ws: WebSocket) {
  sendInit((m) => send(ws, m))
  send(ws, checkoutMessage(checkouts.latest(), false))
  ws.on('close', () => { if (sim.mode === 'human') sim.setInput(0, 0, false) })
  const refuse = (err: unknown) => {
    if (!(err instanceof StoreError)) throw err
    send(ws, { t: 'notice', kind: 'error', code: err.code, message: err.message })
  }
  ws.on('message', (data) => {
    let msg: ClientMessage
    try {
      msg = ClientMessage.parse(JSON.parse(String(data)))
    } catch {
      return send(ws, { t: 'notice', kind: 'error', code: 'BAD_REQUEST', message: 'That request was not understood.' })
    }
    try {
      if (msg.t === 'input') { if (sim.mode === 'human') sim.setInput(msg.x, msg.z, msg.jog) }
      else if (msg.t === 'elf') { void access.setElf(msg.elfId) }
      else if (msg.t === 'mode') {
        sim.setMode(msg.mode)
        broadcast({ t: 'agent', ...agent.state() })
      } else if (msg.t === 'goal') {
        checkouts.setGoal(msg.goal.trim(), msg.budgetCents)
        broadcast({ t: 'goal', ...checkouts.goal })
      } else if (msg.t === 'checkout') checkouts.request('human', '', randomUUID()).catch(refuse)
      else if (msg.t === 'cancelCheckout') checkouts.cancel(msg.id).catch(refuse)
      else if (msg.t === 'walkTo' && sim.mode === 'agent') throw new StoreError('AGENT_IN_CONTROL', 'The agent is in control. Press Tab to take over.')
      else if (msg.t === 'walkTo') sim.walkTo(msg.target)
      else if (msg.t === 'add') {
        sim.add(msg.id, msg.quantity)
        sendCart()
        send(ws, { t: 'notice', kind: 'ok', code: 'ADDED', message: `Added ${sim.catalog.get(msg.id)!.name}` })
      } else if (msg.t === 'remove') {
        sim.remove(msg.id, msg.quantity)
        sendCart()
      } else {
        checkouts.restock(starter, structuredClone(layout), structuredClone(catalog), true)
        agent.forget()
        agent.onRestock()
        broadcast(checkoutMessage(null, false))
      }
    } catch (err) { refuse(err) }
  })
}

let last = performance.now()
setInterval(() => {
  const now = performance.now()
  for (let i = 0; i < (TEST ? 8 : 1); i++) sim.tick(Math.min((now - last) / 1000, 0.15) || TICK)
  last = now
  if (sockets.clients.size) broadcast({ t: 'state', ...sim.poses() })
}, TICK * 1000)

setInterval(() => { checkouts.sync().catch(() => {}) }, 500)
// Re-ask the broker, so revoking an elf's access in 1Password closes the aisle while you watch.
setInterval(() => { void access.refresh() }, 2000)
void access.start()

if (!process.argv.includes('--no-broker')) {
  const brokerConfig = process.env.BROKER_CONFIG ? ['--config', process.env.BROKER_CONFIG] : []
  const broker = spawn(process.execPath, ['--disable-warning=ExperimentalWarning', `${root}apps/broker/main.ts`, '--with-store', ...brokerConfig], { stdio: ['pipe', 'inherit', 'inherit'], env: { ...process.env, BROKER_PORT: String(BROKER_PORT), STORE_PORT: String(PORT) } })
  process.on('exit', () => broker.kill())
}
for (const signal of ['SIGINT', 'SIGTERM', 'SIGHUP'] as const) process.on(signal, () => process.exit(0))

http.on('error', (err: NodeJS.ErrnoException) => {
  console.error(err.code === 'EADDRINUSE' ? `Port ${PORT} is already in use. Is the store already open?` : err.message)
  process.exit(1)
})
http.listen(PORT, '127.0.0.1', () => {
  // Only the copy that owns the port may replace the key.
  rmSync(keyFile, { force: true })
  writeFileSync(keyFile, JSON.stringify({ url: `http://127.0.0.1:${PORT}`, key }), { mode: 0o600 })
  console.log(`VoltMart is open at http://localhost:${PORT}`)
})
