import { z } from 'zod'
import { money } from '../../packages/shared/rules.ts'
import type { Layout, Product } from '../../packages/shared/schema.ts'

// Turns a web page's product data into stocked aisles. No AI: the same page always gives the same store.

const text = (max: number) => z.string().transform((s) => clean(s).slice(0, max))
export const PageProduct = z.object({
  name: text(140),
  price: z.union([z.string().max(60), z.number()]),
  currency: z.string().max(8).nullish(),
  image: z.string().max(4000).nullish(),
  url: z.string().max(4000).nullish(),
  category: text(80).nullish(),
  brand: text(60).nullish(),
  description: text(600).nullish(),
  rating: z.coerce.number().nullish(),
  reviewCount: z.coerce.number().nullish(),
  inStock: z.boolean().nullish(),
})
export const PageData = z.object({
  url: z.url({ protocol: /^https?$/ }).max(4000),
  title: text(120).optional(),
  products: z.array(z.unknown()).max(1000).optional(),
  html: z.string().max(4_000_000).optional(),
})
export type PageData = z.input<typeof PageData>
export type Stocked = { layout: Layout; catalog: Product[]; skipped: { name: string; reason: string }[] }

export class StockingError extends Error {}

const PER_AISLE = 36
const ASSUMED_STOCK = 12

function clean(s: string) {
  return s.replace(/[\u0000-\u001f\u007f​-‏‪-‮⁦-⁩]+/g, ' ').replace(/\s+/g, ' ').trim()
}

const SYMBOLS: [RegExp, string][] = [
  [/CA\$|C\$|\bCAD\b/i, 'CAD'], [/A\$|AU\$|\bAUD\b/i, 'AUD'], [/£|\bGBP\b/i, 'GBP'], [/€|\bEUR\b/i, 'EUR'],
  [/¥|\bJPY\b/i, 'JPY'], [/₹|\bINR\b/i, 'INR'], [/\$|\bUSD\b/i, 'USD'],
]

/** Reads "$1,299.00", "1.299,00 €" or "£12 - £20" (the lowest price wins). */
export function parsePrice(raw: string | number, currency?: string | null): { cents: number; currency: string } | null {
  const code = currency && /^[a-z]{3}$/i.test(currency.trim()) ? currency.trim().toUpperCase() : null
  if (typeof raw === 'number') return raw > 0 && raw < 1e7 ? { cents: Math.round(raw * 100), currency: code ?? 'USD' } : null
  const found = raw.match(/\d[\d.,\s]*/)?.[0].replace(/\s/g, '').replace(/[.,]+$/, '')
  if (!found) return null
  // A last separator followed by one or two digits is the decimal point. Others group thousands.
  const decimal = found.match(/[.,](\d{1,2})$/)
  const whole = (decimal ? found.slice(0, decimal.index) : found).replace(/[.,]/g, '')
  const value = Number(whole + '.' + (decimal?.[1] ?? '0'))
  if (!(value > 0 && value < 1e7)) return null
  return { cents: Math.round(value * 100), currency: code ?? SYMBOLS.find(([re]) => re.test(raw))?.[1] ?? 'USD' }
}

/** Finds schema.org products in a page's JSON-LD. */
export function productsFromHtml(html: string): unknown[] {
  const out: unknown[] = []
  const first = (v: any): any => (Array.isArray(v) ? v[0] : v)
  const name = (v: any): string | undefined => (typeof v === 'string' ? v : first(v)?.name)
  const visit = (node: any, depth = 0): void => {
    if (!node || typeof node !== 'object' || depth > 12) return
    if (Array.isArray(node)) return node.forEach((n) => visit(n, depth + 1))
    if ([node['@type']].flat().some((t) => t === 'Product' || t === 'ProductGroup') && node.name) {
      const offer = first(node.offers) ?? first(first(node.hasVariant)?.offers)
      const spec = first(offer?.priceSpecification)
      const image = first(node.image)
      out.push({
        name: node.name,
        price: offer?.price ?? offer?.lowPrice ?? spec?.price ?? '',
        currency: offer?.priceCurrency ?? spec?.priceCurrency,
        image: typeof image === 'string' ? image : image?.url ?? image?.contentUrl,
        url: node.url ?? offer?.url,
        category: name(node.category), brand: name(node.brand), description: node.description,
        rating: node.aggregateRating?.ratingValue,
        reviewCount: node.aggregateRating?.reviewCount ?? node.aggregateRating?.ratingCount,
        inStock: offer?.availability ? !/OutOfStock|SoldOut|Discontinued/i.test(String(offer.availability)) : undefined,
      })
      return
    }
    for (const value of Object.values(node)) visit(value, depth + 1)
  }
  for (const m of html.matchAll(/<script[^>]*application\/ld\+json[^>]*>([\s\S]*?)<\/script>/gi)) {
    try { visit(JSON.parse(m[1]!)) } catch { /* Many shops ship one broken block next to good ones. */ }
  }
  return out
}

type Item = z.infer<typeof PageProduct> & { cents: number; currency: string; order: number; group: string }
type Group = { name: string; base: string; lo: number | null; hi: number | null; items: Item[] }

const DEPARTMENTS: [id: string, test: RegExp][] = [
  ['video-games', /\b(video ?games?|gaming|game consoles?|controllers?|playstation|xbox|nintendo)\b/i],
  ['office-supplies', /\b(office|stationery|copy paper|pens?|pencils?|printers?|notebooks?|desks?|staplers?|chairs?)\b/i],
  ['appliances', /\b(appliances?|refrigerators?|fridges?|washers?|dryers?|microwaves?|vacuums?|coffee (makers?|machines?)|blenders?|toasters?|ovens?|dishwashers?|air fryers?|kettles?)\b/i],
  ['electronics', /\b(electronics?|tvs?|televisions?|laptops?|computers?|tablets?|phones?|smartphones?|headphones?|earbuds?|cameras?|speakers?|monitors?|chargers?|smart ?watch(es)?)\b/i],
]

const slug = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 40)
const title = (s: string) => s.replace(/[-_]+/g, ' ').replace(/(^|\s)\p{Ll}/gu, (c) => c.toUpperCase()).slice(0, 28).trim()

function absolute(link: string | null | undefined, base: string): string | undefined {
  if (!link) return undefined
  try {
    const url = new URL(link, base)
    return url.protocol === 'https:' || url.protocol === 'http:' ? url.href : undefined
  } catch { return undefined }
}

export function stockFromPage(input: unknown, base: Layout): Stocked {
  const parsed = PageData.safeParse(input)
  if (!parsed.success) throw new StockingError(`The page data is not valid: ${parsed.error.issues[0]!.path.join('.')} ${parsed.error.issues[0]!.message}`)
  const page = parsed.data
  const raw = page.products?.length ? page.products : page.html ? productsFromHtml(page.html) : []
  const skipped: Stocked['skipped'] = []
  const seen = new Set<string>()
  let items: Item[] = []
  raw.forEach((entry, order) => {
    const label = clean(String((entry as any)?.name ?? `Product ${order + 1}`)).slice(0, 80)
    const p = PageProduct.safeParse(entry)
    if (!p.success || !p.data.name) return skipped.push({ name: label, reason: `Missing or invalid ${p.success ? 'name' : p.error.issues[0]!.path.join('.')}` })
    const price = parsePrice(p.data.price, p.data.currency)
    if (!price) return skipped.push({ name: label, reason: 'No usable price' })
    const same = `${p.data.name}|${price.cents}`
    if (seen.has(same)) return
    seen.add(same)
    const category = p.data.category?.split(/\s*(?:>|\/|›|»)\s*/).filter(Boolean).pop() ?? ''
    items.push({ ...p.data, ...price, order, group: title(category) })
  })

  const tally = new Map<string, number>()
  for (const i of items) tally.set(i.currency, (tally.get(i.currency) ?? 0) + 1)
  const currency = [...tally].sort((a, b) => b[1] - a[1])[0]?.[0]
  items = items.filter((i) => i.currency === currency || !skipped.push({ name: i.name, reason: `Priced in ${i.currency}, but this store uses ${currency}` }))
  if (!items.length) throw new StockingError('No usable products were found on this page. Each one needs a name and a price.')

  const { aisles, groups } = chooseAisles(items, base, page.title)
  const catalog: Product[] = []
  const usedBays = base.shelf.bays * 2
  groups.forEach((group, a) => {
    for (const extra of group.splice(PER_AISLE)) skipped.push({ name: extra.name, reason: 'No shelf space left' })
    // Keep subcategories together, in the order the page first showed them.
    const firstSeen = new Map<string, number>()
    for (const i of group) if (!firstSeen.has(i.group)) firstSeen.set(i.group, i.order)
    group.sort((x, y) => firstSeen.get(x.group)! - firstSeen.get(y.group)! || x.order - y.order)
    const perBay = Math.ceil(group.length / usedBays)
    group.forEach((item, i) => {
      const bay = Math.floor(i / perBay)
      const rating = item.rating != null && item.rating > 0 && item.rating <= 5 ? Math.round(item.rating * 10) / 10 : null
      catalog.push({
        id: `p${item.order + 1}-${slug(item.name) || 'item'}`,
        aisleId: aisles[a]!.id,
        subcategory: item.group || aisles[a]!.name,
        name: item.name, brand: item.brand ?? '', description: item.description ?? '',
        priceCents: item.cents, currency: item.currency, rating,
        reviewCount: item.reviewCount != null && item.reviewCount >= 0 ? Math.floor(item.reviewCount) : null,
        specs: {},
        stock: item.inStock === false ? 0 : ASSUMED_STOCK, stockAssumed: true,
        image: absolute(item.image, page.url), url: absolute(item.url, page.url),
        slot: {
          shelf: `${aisles[a]!.number}${bay % 2 ? 'B' : 'A'}`,
          bay: base.shelf.bays - Math.floor(bay / 2),
          level: (i % perBay) + 1,
          of: Math.min(perBay, group.length - bay * perBay),
        },
        model: 'box', color: '#c9a27a',
      })
    })
  })
  return { layout: { ...base, aisles }, catalog, skipped }
}

function chooseAisles(items: Item[], base: Layout, pageTitle?: string): { aisles: Layout['aisles']; groups: Item[][] } {
  const department = (i: Item) => DEPARTMENTS.find(([, re]) => re.test(i.group))?.[0] ?? DEPARTMENTS.find(([, re]) => re.test(i.name))?.[0]
  const matched = items.map(department)
  const known = matched.filter(Boolean)
  if (known.length >= items.length * 0.7 && new Set(known).size >= 2) {
    const groups = base.aisles.map((a) => items.filter((_, i) => matched[i] === a.id))
    // Anything else goes wherever there is most room.
    items.forEach((item, i) => { if (!matched[i]) groups.reduce((x, y) => (y.length < x.length ? y : x)).push(item) })
    return { aisles: base.aisles, groups }
  }

  const byCategory = new Map<string, Item[]>()
  const fallback = title(pageTitle || 'Products')
  for (const i of items) {
    const key = i.group || (items.some((x) => x.group) ? 'More' : fallback)
    byCategory.set(key, [...(byCategory.get(key) ?? []), i])
  }
  let groups: Group[] = [...byCategory].map(([name, list]) => ({ name, base: name, lo: null, hi: null, items: list }))
  groups.sort((a, b) => Number(a.name === 'More') - Number(b.name === 'More') || b.items.length - a.items.length)
  if (groups.length > 4) {
    const rest = groups.slice(3).flatMap((g) => g.items)
    groups = [...groups.slice(0, 3), { name: 'More', base: 'More', lo: null, hi: null, items: rest }]
  }
  const single = groups.length === 1 && items.length >= 8
  while (groups.length < 4) {
    const big = groups.reduce((a, b) => (b.items.length > a.items.length ? b : a))
    if (!single && big.items.length <= PER_AISLE) break
    const halves = splitByPrice(big)
    if (!halves) break
    groups.splice(groups.indexOf(big), 1, ...halves)
  }
  const ids = new Set<string>()
  const aisles = base.aisles.map((a, i) => {
    const name = groups[i]?.name ?? 'Empty'
    let id = `aisle-${slug(name) || a.number}`
    if (ids.has(id)) id += `-${a.number}`
    ids.add(id)
    return { ...a, id, name }
  })
  return { aisles, groups: groups.map((g) => g.items) }
}

function splitByPrice(g: Group): [Group, Group] | null {
  const sorted = [...g.items].sort((a, b) => a.cents - b.cents || a.order - b.order)
  const half = sorted.length / 2
  let cut = -1
  for (let i = 1; i < sorted.length; i++) {
    if (sorted[i]!.cents !== sorted[i - 1]!.cents && (cut < 0 || Math.abs(i - half) < Math.abs(cut - half))) cut = i
  }
  if (cut < 0) return null
  const at = sorted[cut]!.cents
  const currency = sorted[0]!.currency
  const show = (c: number) => money(c, currency).replace(/\.00$/, '')
  const make = (lo: number | null, hi: number | null, items: Item[]): Group => ({
    base: g.base, lo, hi, items: items.sort((a, b) => a.order - b.order),
    name: lo === null ? `${g.base} under ${show(hi!)}` : hi === null ? `${g.base} ${show(lo)} and up` : `${g.base} ${show(lo)} to ${show(hi)}`,
  })
  return [make(g.lo, at, sorted.slice(0, cut)), make(at, g.hi, sorted.slice(cut))]
}
