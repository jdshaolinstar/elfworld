import { money, obstacles } from '../../../packages/shared/rules.ts'
import type { CartView, ClientMessage, Layout, Pose, Product } from '../../../packages/shared/schema.ts'

export const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T

function el(tag: string, text: string | number, parent: HTMLElement) {
  const node = document.createElement(tag)
  node.textContent = String(text)
  parent.append(node)
  return node
}

export class Hud {
  inspected: Product | null = null
  private layout: Layout
  private send: (m: ClientMessage) => void

  constructor(layout: Layout, send: (m: ClientMessage) => void) {
    this.layout = layout
    this.send = send
    const nav = $('directory')
    nav.replaceChildren()
    const places = [...layout.aisles.map((a) => ({ id: a.id, name: a.name, color: a.accent, key: String(a.number) })), { id: 'register', name: 'Registers', color: '#ffcf4a', key: '5' }]
    for (const p of places) {
      const button = el('button', '', nav) as HTMLButtonElement
      button.style.setProperty('--c', p.color)
      button.title = `Walk to ${p.name}`
      button.setAttribute('aria-label', `Walk to ${p.name}`)
      el('i', '', button); el('span', p.name, button); el('kbd', p.key, button)
      button.onclick = () => { send({ t: 'walkTo', target: p.id }); $('world').focus() }
    }
    document.querySelectorAll<HTMLButtonElement>('[data-close]').forEach((b) => { b.onclick = () => b.closest('dialog')!.close() })
    for (const id of ['inspect', 'cart']) $(id).addEventListener('close', () => { this.inspected = null; document.body.append($('toasts')); $('world').focus() })
    $('inspect-add').onclick = () => { if (this.inspected) send({ t: 'add', id: this.inspected.id, quantity: 1 }) }
    $('reset').onclick = () => { send({ t: 'reset' }); $<HTMLDialogElement>('cart').close() }
    $('cart-button').onclick = () => this.openCart()
  }

  get open() { return !!document.querySelector('dialog[open]') }

  openCart() {
    if (this.open) return
    document.exitPointerLock?.()
    $<HTMLDialogElement>('cart').showModal()
  }

  inspect(p: Product) {
    document.exitPointerLock?.()
    this.inspected = p
    $('inspect-brand').textContent = p.brand
    $('inspect-name').textContent = p.name
    $('inspect-rating').textContent = `Rated ${p.rating} out of 5 by ${p.reviewCount.toLocaleString()} shoppers`
    $('inspect-description').textContent = p.description
    const specs = $('inspect-specs')
    specs.replaceChildren()
    for (const [k, v] of Object.entries(p.specs)) {
      const words = k.replace(/([A-Z])/g, ' $1').toLowerCase()
      el('dt', words[0]!.toUpperCase() + words.slice(1), specs)
      el('dd', v, specs)
    }
    $('inspect-price').textContent = money(p.priceCents)
    $('inspect-stock').textContent = p.stock ? `${p.stock} in stock` : 'Out of stock'
    $<HTMLButtonElement>('inspect-add').disabled = !p.stock
    $<HTMLDialogElement>('inspect').showModal()
    if (p.stock) $('inspect-add').focus()
  }

  setCart(cart: CartView) {
    $('cart-count').textContent = `${cart.count} ${cart.count === 1 ? 'item' : 'items'}`
    $('cart-subtotal').textContent = money(cart.subtotalCents)
    const list = $('cart-lines')
    list.replaceChildren()
    if (!cart.lines.length) el('li', 'Your cart is empty. Walk up to a product and press E.', list)
    for (const line of cart.lines) {
      const li = el('li', '', list)
      el('span', line.quantity > 1 ? `${line.name} × ${line.quantity}` : line.name, li)
      el('span', money(line.totalCents), li)
      const button = el('button', 'Remove', li)
      button.setAttribute('aria-label', `Remove one ${line.name}`)
      button.onclick = () => this.send({ t: 'remove', id: line.id, quantity: 1 })
    }
    const totals = $('cart-totals')
    totals.replaceChildren()
    for (const [k, v] of [['Subtotal', cart.subtotalCents], ['Tax', cart.taxCents], ['Total', cart.totalCents]] as const) { el('dt', k, totals); el('dd', money(v), totals) }
  }

  prompt(p: Product | null) {
    const box = $('prompt')
    box.hidden = !p || this.open
    if (!p || box.dataset.id === p.id) return
    box.dataset.id = p.id
    box.replaceChildren()
    el('kbd', 'E', box)
    el('span', p.name, box)
    el('b', p.stock ? money(p.priceCents) : 'Out of stock', box)
  }

  toast(message: string, error = false) {
    const node = el('div', message, $('toasts'))
    if (error) node.className = 'error'
    // A modal dialog covers the page, so keep messages visible above it.
    const dialog = document.querySelector('dialog[open]')
    ;(dialog ?? document.body).append($('toasts'))
    setTimeout(() => node.remove(), 2600)
  }

  map(player: Pose, npcs: Pose[], path: { x: number; z: number }[]) {
    const canvas = $<HTMLCanvasElement>('minimap')
    const c = canvas.getContext('2d')!
    const size = canvas.width
    const scale = 13
    c.setTransform(1, 0, 0, 1, 0, 0)
    c.fillStyle = '#0d0a1a'
    c.fillRect(0, 0, size, size)
    c.setTransform(scale, 0, 0, scale, size / 2 - player[0] * scale, size / 2 - player[1] * scale)
    const l = this.layout
    c.fillStyle = '#322b52'
    c.fillRect(-l.width / 2, -l.depth / 2, l.width, l.depth)
    obstacles(l).forEach((b, i) => {
      c.fillStyle = l.aisles[Math.floor(i / 2)]?.accent ?? (i < l.aisles.length * 2 + l.registers.length ? '#ffcf4a' : '#ff4d8d')
      c.fillRect(b.x0, b.z0, b.x1 - b.x0, b.z1 - b.z0)
    })
    c.fillStyle = '#fff'
    c.font = '700 2px system-ui'
    c.textAlign = 'center'
    c.textBaseline = 'middle'
    for (const a of l.aisles) c.fillText(String(a.number), a.x, l.shelf.zStart + 7)
    if (path.length) {
      c.strokeStyle = '#fff'
      c.lineWidth = 0.35
      c.setLineDash([0.7, 0.5])
      c.beginPath()
      c.moveTo(player[0], player[1])
      for (const p of path) c.lineTo(p.x, p.z)
      c.stroke()
      c.setLineDash([])
      const end = path[path.length - 1]!
      c.beginPath(); c.arc(end.x, end.z, 0.6, 0, 7); c.fill()
    }
    c.fillStyle = '#b9b6cc'
    for (const n of npcs) { c.beginPath(); c.arc(n[0], n[1], 0.35, 0, 7); c.fill() }
    c.translate(player[0], player[1])
    c.rotate(-player[2])
    c.fillStyle = '#fff'
    c.strokeStyle = '#120e22'
    c.lineWidth = 0.25
    c.beginPath(); c.moveTo(0, 1.3); c.lineTo(0.85, -0.9); c.lineTo(0, -0.4); c.lineTo(-0.85, -0.9); c.closePath(); c.fill(); c.stroke()
  }
}
