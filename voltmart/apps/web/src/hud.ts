import { money, obstacles } from '../../../packages/shared/rules.ts'
import { isOpen, type CheckoutView } from '../../../packages/shared/checkout.ts'
import type { AccessView, AgentLog, CartView, ClientMessage, Gift, Goal, Layout, Pose, Product, ScamReport } from '../../../packages/shared/schema.ts'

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
    document.querySelectorAll<HTMLButtonElement>('[data-close]').forEach((b) => { b.onclick = () => b.closest('dialog')!.close() })
    for (const id of ['inspect', 'cart', 'goal-dialog', 'receipt']) $(id).addEventListener('close', () => { this.inspected = null; document.body.append($('toasts')); $('world').focus() })
    $('inspect-add').onclick = () => { if (this.inspected) send({ t: 'add', id: this.inspected.id, quantity: 1 }) }
    $('reset').onclick = () => { send({ t: 'reset' }); $<HTMLDialogElement>('cart').close() }
    $('cart-button').onclick = () => this.openCart()
    $('buy').onclick = () => { send({ t: 'checkout' }); $<HTMLDialogElement>('cart').close() }
    $('checkout-cancel').onclick = () => { if (this.checkout) send({ t: 'cancelCheckout', id: this.checkout.id }); $('world').focus() }
    $('goal-edit').onclick = () => {
      $<HTMLTextAreaElement>('goal-input').value = this.goal?.goal ?? ''
      $<HTMLInputElement>('budget-input').value = this.goal?.budgetCents ? (this.goal.budgetCents / 100).toFixed(2) : ''
      $<HTMLDialogElement>('goal-dialog').showModal()
    }
    $('goal-form').onsubmit = () => {
      const budget = $<HTMLInputElement>('budget-input').valueAsNumber
      send({ t: 'goal', goal: $<HTMLTextAreaElement>('goal-input').value, budgetCents: budget > 0 ? Math.round(budget * 100) : null })
    }
    $('mode').onclick = () => { this.switchMode(); $('world').focus() }
  }

  mode: 'human' | 'agent' = 'human'
  focus: string | null = null
  switchMode() { this.send({ t: 'mode', mode: this.mode === 'human' ? 'agent' : 'human' }) }

  setAgent(a: AgentLog) {
    this.mode = a.mode
    this.focus = a.focus
    const mine = a.mode === 'human'
    $('mode-name').textContent = mine ? 'You are in control' : 'Agent is in control'
    $('mode-switch').textContent = mine ? 'Hand to agent' : 'Take over'
    $('agent').classList.toggle('active', !mine)
    $('agent-doing').textContent = a.doing || (mine ? '' : 'Waiting for the next command')
    const list = $('agent-log')
    list.replaceChildren()
    for (const line of a.log) el('li', line, list)
  }

  private goal: Goal | null = null
  setGoal(g: Goal) {
    this.goal = g
    const left = g.budgetCents === null ? '' : `${money(g.budgetCents - g.spentCents, g.currency)} left of ${money(g.budgetCents, g.currency)}`
    $('goal-text').textContent = [g.goal, left].filter(Boolean).join(' · ') || 'No shopping goal yet'
    $('goal-edit').textContent = g.goal || left ? 'Change' : 'Set goal'
  }

  checkout: CheckoutView | null = null
  private cartCount = 0
  /** `fresh` is false when this is only catching up after loading the page. */
  setCheckout(c: CheckoutView | null, approvalUrl: string, fresh: boolean) {
    this.checkout = c
    const waiting = !!c && isOpen(c.status)
    $('checkout').hidden = !waiting
    if (c && waiting) {
      $('checkout-text').textContent = c.status === 'processing' ? `Paying ${money(c.totalCents, c.currency)}` : `${c.by === 'agent' ? 'The agent wants' : 'You asked'} to spend ${money(c.totalCents, c.currency)}. It needs your approval.`
      $<HTMLAnchorElement>('checkout-link').href = `${approvalUrl}/?from=store`
      $('checkout-cancel').hidden = c.status === 'processing'
    }
    if (!c || !fresh || waiting) return
    if (c.status === 'paid') this.showReceipt(c)
    else this.toast(c.status === 'denied' ? 'Purchase denied. Nothing was charged.' : `${c.message} Nothing was charged.`.replace('Nothing was charged. Nothing', 'Nothing'), c.status === 'failed')
  }

  private showReceipt(c: CheckoutView) {
    const r = c.receipt!
    for (const d of document.querySelectorAll<HTMLDialogElement>('dialog[open]')) d.close()
    document.exitPointerLock?.()
    $('receipt-label').textContent = r.label
    $('receipt-title').textContent = `Receipt ${r.number}`
    $('receipt-time').textContent = new Date(r.paidAt).toLocaleString()
    $('receipt-lines').replaceChildren()
    for (const i of c.items) {
      const li = el('li', '', $('receipt-lines'))
      el('span', i.quantity > 1 ? `${i.name} × ${i.quantity}` : i.name, li)
      el('span', money(i.totalCents, c.currency), li)
    }
    this.totals($('receipt-totals'), c)
    $('receipt-card').textContent = `${r.cardBrand} test card ending ${r.cardLast4}`
    $<HTMLDialogElement>('receipt').showModal()
  }

  private totals(box: HTMLElement, c: { subtotalCents: number; taxCents: number; totalCents: number; currency: string }) {
    box.replaceChildren()
    for (const [k, v] of [['Subtotal', c.subtotalCents], ['Tax', c.taxCents], ['Total', c.totalCents]] as const) { el('dt', k, box); el('dd', money(v, c.currency), box) }
  }

  private access: AccessView | null = null

  /** Listings that tried to talk the elf into something, and what it did instead. */
  setScams(reports: ScamReport[]) {
    const panel = $('scams')
    panel.hidden = reports.length === 0
    if (!reports.length) return
    panel.replaceChildren()
    el('h3', `Reported to security (${reports.length})`, panel)
    const list = el('ul', '', panel)
    for (const r of reports) {
      const row = el('li', '', list)
      el('div', r.name, row).className = 'name'
      el('div', r.what, row).className = 'what'
    }
    el('p', 'Nothing was handed over.', panel).className = 'safe'
  }

  /** Santa's list, as the elf fills it in. */
  setGifts(gifts: Gift[]) {
    const panel = $('gifts')
    panel.hidden = gifts.length === 0
    if (!gifts.length) return
    panel.replaceChildren()
    el('h3', `Santa's list (${gifts.length})`, panel)
    const list = el('ul', '', panel)
    for (const g of gifts) {
      const row = el('li', '', list)
      el('span', g.recipient, row).className = 'who'
      el('b', g.price, row)
      el('span', g.name, row).className = 'what'
    }
  }

  /** Shows which aisles the elf's badge opens. The store decides; this only displays it. */
  setAccess(a: AccessView) {
    this.access = a
    this.markDirectory()
    const panel = $('badge')
    panel.hidden = a.unrestricted
    if (a.unrestricted) return
    panel.replaceChildren()
    const head = el('div', '', panel)
    head.className = 'badge-head'
    el('b', a.elfName, head)
    // Count the aisles that actually open, not the badge entries: a badge may name an
    // aisle by both id and number, which would double it.
    const aisles = this.layout.aisles
    const opens = aisles.filter((x) => a.allowed.includes(x.id) || a.allowed.includes(String(x.number))).length
    el('span', opens ? `badge opens ${opens} of ${aisles.length} aisles` : 'badge opens nothing', head)
    if (a.ejecting) {
      const out = el('p', 'Security is walking the elf out', panel)
      out.className = 'badge-ejecting'
    }
    if (a.roster.length > 1) {
      const row = el('div', '', panel)
      row.className = 'badge-roster'
      for (const e of a.roster) {
        const b = el('button', e.name, row) as HTMLButtonElement
        b.className = e.elfId === a.elfId ? 'on' : ''
        b.title = `Put ${e.name} on duty`
        b.onclick = () => { this.send({ t: 'elf', elfId: e.elfId }); $('world').focus() }
      }
    }
  }

  private markDirectory() {
    const a = this.access
    for (const button of $('directory').querySelectorAll<HTMLButtonElement>('button[data-aisle]')) {
      const id = button.dataset.aisle!
      const number = this.layout.aisles.find((x) => x.id === id)?.number
      const open = !a || a.unrestricted || id === 'register' || a.allowed.includes(id) || (number !== undefined && a.allowed.includes(String(number)))
      button.classList.toggle('locked', !open)
      button.title = open ? `Walk to ${button.dataset.name}` : `${button.dataset.name} is closed to this elf`
    }
  }

  setStore(layout: Layout, catalog: Product[]) {
    this.layout = layout
    for (const id of ['inspect', 'cart']) $<HTMLDialogElement>(id).close()
    delete $('prompt').dataset.id
    const send = this.send
    const nav = $('directory')
    nav.replaceChildren()
    const places = [...layout.aisles.filter((a) => catalog.some((p) => p.aisleId === a.id)).map((a) => ({ id: a.id, name: a.name, color: a.accent, key: String(a.number) })), { id: 'register', name: 'Registers', color: '#ffcf4a', key: '5' }]
    for (const p of places) {
      const button = el('button', '', nav) as HTMLButtonElement
      button.style.setProperty('--c', p.color)
      button.title = `Walk to ${p.name}`
      button.setAttribute('aria-label', `Walk to ${p.name}`)
      el('i', '', button); el('span', p.name, button); el('kbd', p.key, button)
      button.dataset.aisle = p.id
      button.dataset.name = p.name
      button.onclick = () => { send({ t: 'walkTo', target: p.id }); $('world').focus() }
    }
    this.markDirectory()
  }

  get open() { return !!document.querySelector('dialog[open]') }

  atRegister: () => boolean = () => false

  openCart() {
    if (this.open) return
    document.exitPointerLock?.()
    const there = this.atRegister()
    const waiting = !!this.checkout && isOpen(this.checkout.status)
    $<HTMLButtonElement>('buy').disabled = !there || waiting || !this.cartCount
    $('cart-note').textContent = waiting ? 'A purchase is already waiting for approval.' : !this.cartCount || there ? '' : 'Walk to the registers to check out. Press 5 to go there.'
    $<HTMLDialogElement>('cart').showModal()
  }

  inspect(p: Product) {
    document.exitPointerLock?.()
    this.inspected = p
    $('inspect-brand').textContent = p.brand
    $('inspect-name').textContent = p.name
    $('inspect-rating').textContent = p.rating === null ? '' : `Rated ${p.rating} out of 5${p.reviewCount ? ` by ${p.reviewCount.toLocaleString()} shoppers` : ''}`
    $('inspect-description').textContent = p.description
    const specs = $('inspect-specs')
    specs.replaceChildren()
    for (const [k, v] of Object.entries(p.specs)) {
      const words = k.replace(/([A-Z])/g, ' $1').toLowerCase()
      el('dt', words[0]!.toUpperCase() + words.slice(1), specs)
      el('dd', v, specs)
    }
    $('inspect-price').textContent = money(p.priceCents, p.currency)
    $('inspect-stock').textContent = p.stock ? (p.stockAssumed ? 'In stock' : `${p.stock} in stock`) : 'Out of stock'
    $<HTMLButtonElement>('inspect-add').disabled = !p.stock
    $<HTMLDialogElement>('inspect').showModal()
    if (p.stock) $('inspect-add').focus()
  }

  setCart(cart: CartView) {
    this.cartCount = cart.count
    $('cart-count').textContent = `${cart.count} ${cart.count === 1 ? 'item' : 'items'}`
    $('cart-subtotal').textContent = money(cart.subtotalCents, cart.currency)
    const list = $('cart-lines')
    list.replaceChildren()
    if (!cart.lines.length) el('li', 'Your cart is empty. Walk up to a product and press E.', list)
    for (const line of cart.lines) {
      const li = el('li', '', list)
      el('span', line.quantity > 1 ? `${line.name} × ${line.quantity}` : line.name, li)
      el('span', money(line.totalCents, cart.currency), li)
      const button = el('button', 'Remove', li)
      button.setAttribute('aria-label', `Remove one ${line.name}`)
      button.onclick = () => this.send({ t: 'remove', id: line.id, quantity: 1 })
    }
    this.totals($('cart-totals'), cart)
  }

  prompt(p: Product | null) {
    const box = $('prompt')
    box.hidden = !p || this.open
    if (!p || box.dataset.id === p.id) return
    box.dataset.id = p.id
    box.replaceChildren()
    el('kbd', 'E', box)
    el('span', p.name, box)
    el('b', p.stock ? money(p.priceCents, p.currency) : 'Out of stock', box)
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
