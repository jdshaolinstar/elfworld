import { createHmac, randomBytes, randomInt, timingSafeEqual } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { createServer, type IncomingMessage, type Server, type ServerResponse } from 'node:http'
import type { AddressInfo } from 'node:net'
import type { Access } from './access.ts'
import { BrokerError, type Broker } from './broker.ts'

const asset = (name: string) => readFileSync(new URL(`./page/${name}`, import.meta.url))
const PAGES: Record<string, [string, Buffer]> = {
  '/': ['text/html; charset=utf-8', asset('index.html')],
  '/page.js': ['text/javascript; charset=utf-8', asset('page.js')],
  '/page.css': ['text/css; charset=utf-8', asset('page.css')],
}
const same = (a: string, b: string) => {
  const x = Buffer.from(a)
  const y = Buffer.from(b)
  return x.length === y.length && timingSafeEqual(x, y)
}

/**
 * Two doors. The game server uses a key and can only submit, read and cancel.
 * A person uses the page, signs in with a code from this terminal, and is the only one who can approve.
 */
export function serve(broker: Broker, access: Access, port: number, key: string, showCode: (code: string) => void, storeUrl = 'http://localhost:5173/'): Promise<{ server: Server; url: string }> {
  let origin = ''
  let code = ''
  let wrong = 0
  const sessions = new Set<string>()
  const newCode = () => {
    code = String(randomInt(0, 1_000_000)).padStart(6, '0')
    wrong = 0
    showCode(code)
  }

  const server = createServer((req, res) => {
    handle(req, res).catch((err) => {
      if (err instanceof BrokerError) return json(res, 409, { error: err.message })
      json(res, 500, { error: 'The checkout service had a problem.' })
    })
  })

  async function handle(req: IncomingMessage, res: ServerResponse): Promise<void> {
    res.setHeader('content-security-policy', "default-src 'none'; script-src 'self'; style-src 'self'; connect-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'none'")
    res.setHeader('x-content-type-options', 'nosniff')
    res.setHeader('cache-control', 'no-store')
    if (`http://${req.headers.host}` !== origin) return json(res, 403, { error: 'Not allowed.' })
    const path = req.url?.split('?')[0] ?? '/'
    const page = req.method === 'GET' && Object.hasOwn(PAGES, path) ? PAGES[path] : undefined
    if (page) { res.writeHead(200, { 'content-type': page[0] }).end(path === '/' ? page[1].toString().replace('{{STORE_URL}}', new URL(storeUrl).href) : page[1]); return }
    if (path.startsWith('/store/')) return store(req, res, path.slice(7))
    if (path.startsWith('/person/')) return person(req, res, path.slice(8))
    json(res, 404, { error: 'Not found.' })
  }

  async function store(req: IncomingMessage, res: ServerResponse, path: string) {
    if (!same(req.headers.authorization ?? '', `Bearer ${key}`)) return json(res, 403, { error: 'Not allowed.' })
    // Proves to the game server that it reached the real broker.
    const nonce = String(req.headers['x-nonce'] ?? '')
    if (nonce) res.setHeader('x-proof', createHmac('sha256', key).update(nonce).digest('hex'))
    if (req.method === 'GET' && path === 'health') return json(res, 200, { ok: true, provider: broker.provider.name })
    // Answers which aisles an elf may enter. Aisle IDs only: no credential ever leaves here.
    if (req.method === 'GET' && path === 'roster') return json(res, 200, { unrestricted: access.unrestricted, elves: access.roster() })
    const badgeFor = path.match(/^access\/([A-Za-z0-9_-]{1,60})$/)
    if (req.method === 'GET' && badgeFor) return json(res, 200, await access.badge(badgeFor[1]!))
    if (req.method === 'POST' && path === 'quotes') return json(res, 200, broker.submit(await body(req)))
    const [, id, cancel] = path.match(/^quotes\/(c-[a-f0-9]{16})(\/cancel)?$/) ?? []
    if (id && (cancel ? req.method === 'POST' : req.method === 'GET')) {
      const found = cancel ? broker.cancel(id) : broker.get(id)
      return found ? json(res, 200, found) : json(res, 404, { error: 'No such checkout.' })
    }
    json(res, 404, { error: 'Not found.' })
  }

  async function person(req: IncomingMessage, res: ServerResponse, path: string) {
    if (req.method === 'POST' && req.headers.origin !== origin) return json(res, 403, { error: 'Not allowed.' })
    if (req.method === 'POST' && path === 'sign-in') {
      const given = String((await body(req) as { code?: unknown })?.code ?? '').replace(/\s/g, '')
      if (!same(given, code)) {
        if (++wrong >= 5) newCode()
        return json(res, 403, { error: 'That code is not right. Check the terminal for the latest one.' })
      }
      const id = randomBytes(32).toString('hex')
      sessions.add(id)
      newCode()
      res.setHeader('set-cookie', `voltmart_approval=${id}; HttpOnly; SameSite=Strict; Path=/person`)
      return json(res, 200, { ok: true })
    }
    const session = req.headers.cookie?.match(/(?:^|;\s*)voltmart_approval=([a-f0-9]{64})/)?.[1]
    if (!session || !sessions.has(session)) return json(res, 401, { error: 'Enter the code first.' })
    if (req.method === 'GET' && path === 'pending') return json(res, 200, { provider: broker.provider.name, pending: broker.pending(), now: Date.now() })
    if (req.method === 'POST' && path === 'decide') {
      const d = await body(req) as { id?: unknown; hash?: unknown; approve?: unknown }
      const id = String(d?.id)
      const hash = String(d?.hash)
      return json(res, 200, d?.approve === true ? await broker.approve(id, hash) : broker.deny(id, hash))
    }
    json(res, 404, { error: 'Not found.' })
  }

  return new Promise((done, fail) => {
    server.once('error', fail)
    server.listen(port, '127.0.0.1', () => {
      origin = `http://127.0.0.1:${(server.address() as AddressInfo).port}`
      newCode()
      done({ server, url: origin })
    })
  })
}

function json(res: ServerResponse, status: number, value: unknown) {
  if (res.headersSent) { res.end(); return }
  res.writeHead(status, { 'content-type': 'application/json' }).end(JSON.stringify(value))
}

async function body(req: IncomingMessage): Promise<unknown> {
  const chunks: Buffer[] = []
  let size = 0
  for await (const c of req) {
    if ((size += c.length) > 200_000) throw new BrokerError('That request is too large.')
    chunks.push(c)
  }
  try { return JSON.parse(Buffer.concat(chunks).toString()) } catch { throw new BrokerError('That request is not valid.') }
}
