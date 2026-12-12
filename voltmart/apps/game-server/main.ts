import { randomBytes, timingSafeEqual } from 'node:crypto'
import { mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http'
import { fileURLToPath } from 'node:url'
import { createServer as createVite } from 'vite'
import { WebSocketServer, type WebSocket } from 'ws'
import { ClientMessage, Layout, parseCatalog, type ServerMessage } from '../../packages/shared/schema.ts'
import { AgentApi } from './agent.ts'
import { Pictures } from './images.ts'
import { Sim, StoreError } from './sim.ts'

const PORT = Number(process.env.PORT ?? 5173)
const TICK = 1 / 20
const root = fileURLToPath(new URL('../../', import.meta.url))
const readJson = (name: string) => JSON.parse(readFileSync(`${root}data/${name}`, 'utf8'))

const layout = Layout.parse(readJson('layout.json'))
const catalog = parseCatalog(readJson('catalog.json'), layout)
const sim = new Sim(layout, catalog)

const agent = new AgentApi(sim, layout)
const pictures = new Pictures()

// The MCP server reads this file to prove it runs as the same person on this computer.
const key = randomBytes(32).toString('hex')
const keyFile = `${root}.voltmart/agent-${PORT}.json`
mkdirSync(`${root}.voltmart`, { recursive: true, mode: 0o700 })
rmSync(keyFile, { force: true })
writeFileSync(keyFile, JSON.stringify({ url: `http://127.0.0.1:${PORT}`, key }), { mode: 0o600 })

const http = createServer()
const vite = await createVite({
  root: `${root}apps/web`,
  server: { middlewareMode: true, hmr: { server: http }, fs: { allow: [root] } },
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
}
agent.onLog = (state) => broadcast({ t: 'agent', ...state })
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
  ws.on('close', () => { if (sim.mode === 'human') sim.setInput(0, 0, false) })
  ws.on('message', (data) => {
    let msg: ClientMessage
    try {
      msg = ClientMessage.parse(JSON.parse(String(data)))
    } catch {
      return send(ws, { t: 'notice', kind: 'error', code: 'BAD_REQUEST', message: 'That request was not understood.' })
    }
    try {
      if (msg.t === 'input') { if (sim.mode === 'human') sim.setInput(msg.x, msg.z, msg.jog) }
      else if (msg.t === 'mode') {
        sim.setMode(msg.mode)
        broadcast({ t: 'agent', ...agent.state() })
      } else if (msg.t === 'walkTo' && sim.mode === 'agent') throw new StoreError('AGENT_IN_CONTROL', 'The agent is in control. Press Tab to take over.')
      else if (msg.t === 'walkTo') sim.walkTo(msg.target)
      else if (msg.t === 'add') {
        sim.add(msg.id, msg.quantity)
        sendCart()
        send(ws, { t: 'notice', kind: 'ok', code: 'ADDED', message: `Added ${sim.catalog.get(msg.id)!.name}` })
      } else if (msg.t === 'remove') {
        sim.remove(msg.id, msg.quantity)
        sendCart()
      } else {
        sim.restock(layout, catalog)
        agent.forget()
        agent.onRestock()
      }
    } catch (err) {
      if (!(err instanceof StoreError)) throw err
      send(ws, { t: 'notice', kind: 'error', code: err.code, message: err.message })
    }
  })
}

let last = performance.now()
setInterval(() => {
  const now = performance.now()
  sim.tick(Math.min((now - last) / 1000, 0.15) || TICK)
  last = now
  if (sockets.clients.size) broadcast({ t: 'state', ...sim.poses() })
}, TICK * 1000)

http.listen(PORT, '127.0.0.1', () => console.log(`VoltMart is open at http://localhost:${PORT}`))
