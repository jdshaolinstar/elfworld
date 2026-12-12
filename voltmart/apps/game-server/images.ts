import { lookup } from 'node:dns'
import { get as httpGet } from 'node:http'
import { get as httpsGet } from 'node:https'
import { BlockList, isIP, type LookupFunction } from 'node:net'

// Product images come from addresses found on web pages, so treat those addresses as hostile:
// never let one reach this computer or its private network.

const MAX_BYTES = 5 * 1024 * 1024
const TYPES = /^image\/(jpeg|png|webp|gif|avif)$/
export type Picture = { type: string; data: Buffer }

const priv = new BlockList()
for (const [net, bits] of [
  ['0.0.0.0', 8], ['10.0.0.0', 8], ['100.64.0.0', 10], ['127.0.0.0', 8], ['169.254.0.0', 16], ['172.16.0.0', 12],
  ['192.0.0.0', 24], ['192.168.0.0', 16], ['198.18.0.0', 15], ['224.0.0.0', 4], ['240.0.0.0', 4],
] as const) priv.addSubnet(net, bits, 'ipv4')

export function isPublic(ip: string): boolean {
  if (isIP(ip) === 4) return !priv.check(ip, 'ipv4')
  // Only ordinary global IPv6 addresses. This leaves out loopback, local, mapped and translated ranges.
  return isIP(ip) === 6 && /^[23]/.test(ip) && !/^(2002|2001:0*:|2001::)/i.test(ip)
}

// Checked on the address actually connected to, so a name cannot change its answer after the check.
const safeLookup: LookupFunction = (host, options, done) => {
  lookup(host, { ...options, all: true }, (err, found) => {
    if (err) return done(err, '', 4)
    const list = found as { address: string; family: number }[]
    if (!list.length || !list.every((a) => isPublic(a.address))) return done(new Error('Address is not public'), '', 4)
    if (options.all) return done(null, list as never)
    done(null, list[0]!.address, list[0]!.family)
  })
}

export function fetchPicture(address: string, hops = 3): Promise<Picture> {
  return new Promise((resolve, reject) => {
    const url = new URL(address)
    if (url.protocol !== 'https:' && url.protocol !== 'http:') return reject(new Error('Not a web address'))
    const host = url.hostname.replace(/^\[|\]$/g, '')
    if (isIP(host) && !isPublic(host)) return reject(new Error('Address is not public'))
    const get = url.protocol === 'https:' ? httpsGet : httpGet
    const req = get(url, {
      lookup: safeLookup, signal: AbortSignal.timeout(12_000),
      headers: { accept: 'image/avif,image/webp,image/png,image/jpeg,image/gif', 'user-agent': 'Mozilla/5.0 (compatible; VoltMart/0.1)' },
    }, (res) => {
      const status = res.statusCode ?? 0
      if (status >= 300 && status < 400 && res.headers.location) {
        res.destroy()
        if (!hops) return reject(new Error('Too many redirects'))
        let next: string
        try { next = new URL(res.headers.location, url).href } catch { return reject(new Error('Bad redirect')) }
        return fetchPicture(next, hops - 1).then(resolve, reject)
      }
      const type = (res.headers['content-type'] ?? '').split(';')[0]!.trim().toLowerCase()
      if (status !== 200 || !TYPES.test(type)) { res.destroy(); return reject(new Error(`Not a usable image (${status} ${type})`)) }
      const chunks: Buffer[] = []
      let size = 0
      res.on('data', (c: Buffer) => {
        size += c.length
        if (size > MAX_BYTES) res.destroy(new Error('Image is too large'))
        else chunks.push(c)
      })
      res.on('end', () => resolve({ type, data: Buffer.concat(chunks) }))
      res.on('error', reject)
    })
    req.on('error', reject)
  })
}

/** Remembers pictures for the products now in the store. */
export class Pictures {
  private kept = new Map<string, Promise<Picture>>()
  clear() { this.kept.clear() }
  get(url: string): Promise<Picture> {
    let p = this.kept.get(url)
    if (!p) {
      p = fetchPicture(url)
      this.kept.set(url, p)
      p.catch(() => this.kept.delete(url))
    }
    return p
  }
}
