import { readFileSync } from 'node:fs'
import { createServer } from 'node:http'
import { fileURLToPath } from 'node:url'
import { createServer as createVite } from 'vite'
import { WebSocketServer, type WebSocket } from 'ws'
import { ClientMessage, Layout, parseCatalog, type ServerMessage } from '../../packages/shared/schema.ts'
import { Sim, StoreError } from './sim.ts'

const PORT = Number(process.env.PORT ?? 5173)
const TICK = 1 / 20
const root = fileURLToPath(new URL('../../', import.meta.url))
const readJson = (name: string) => JSON.parse(readFileSync(`${root}data/${name}`, 'utf8'))

const layout = Layout.parse(readJson('layout.json'))
const catalog = parseCatalog(readJson('catalog.json'), layout)
const sim = new Sim(layout, catalog)

const http = createServer()
const vite = await createVite({
  root: `${root}apps/web`,
  server: { middlewareMode: true, hmr: { server: http }, fs: { allow: [root] } },
})
http.on('request', vite.middlewares)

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

sim.onWalkEnd = (arrived) => {
  if (!arrived) broadcast({ t: 'notice', kind: 'error', code: 'PATH_BLOCKED', message: 'The way is blocked.' })
}

function connect(ws: WebSocket) {
  send(ws, { t: 'init', layout, catalog, npcs: sim.npcs.map((n) => ({ staff: n.staff })) })
  send(ws, { t: 'cart', cart: sim.cartView() })
  ws.on('close', () => sim.setInput(0, 0, false))
  ws.on('message', (data) => {
    let msg: ClientMessage
    try {
      msg = ClientMessage.parse(JSON.parse(String(data)))
    } catch {
      return send(ws, { t: 'notice', kind: 'error', code: 'BAD_REQUEST', message: 'That request was not understood.' })
    }
    try {
      if (msg.t === 'input') sim.setInput(msg.x, msg.z, msg.jog)
      else if (msg.t === 'walkTo') sim.walkTo(msg.target)
      else if (msg.t === 'add') {
        sim.add(msg.id, msg.quantity)
        sendCart()
        send(ws, { t: 'notice', kind: 'ok', code: 'ADDED', message: `Added ${sim.catalog.get(msg.id)!.name}` })
      } else if (msg.t === 'remove') {
        sim.remove(msg.id, msg.quantity)
        sendCart()
      } else {
        sim.reset()
        sendCart()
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
