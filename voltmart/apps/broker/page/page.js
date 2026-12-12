const $ = (id) => document.getElementById(id)
const show = (id) => { for (const s of ['sign-in', 'idle', 'ask']) $(s).hidden = s !== id }
let shown = null
let busy = false
// Opened with the store's "Review purchase" button, so go back there afterwards.
// When someone keeps this page open by itself, it stays put.
const cameFromStore = new URLSearchParams(location.search).get('from') === 'store'

async function api(path, data) {
  const res = await fetch(`/person/${path}`, data ? { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(data) } : undefined)
  return { status: res.status, data: await res.json() }
}

function line(parent, tag, left, right) {
  const row = document.createElement(tag)
  const a = document.createElement(tag === 'li' ? 'span' : 'dt')
  const b = document.createElement(tag === 'li' ? 'span' : 'dd')
  a.textContent = left
  b.textContent = right
  row.append(a, b)
  parent.append(row)
}

function render(p) {
  const q = p.quote
  const money = (c) => (c / 100).toLocaleString('en-US', { style: 'currency', currency: q.currency })
  shown = p
  $('who').textContent = q.by === 'agent' ? 'The agent wants to buy:' : 'You asked to buy:'
  // Written by the agent, so it is shown as a quote and only ever as plain text.
  $('reason').textContent = q.reason ? `${q.by === 'agent' ? "Agent's reason: " : ''}${q.reason}` : ''
  $('items').replaceChildren()
  for (const i of q.items) line($('items'), 'li', i.quantity > 1 ? `${i.name} × ${i.quantity}` : i.name, money(i.totalCents))
  $('totals').replaceChildren()
  for (const [k, v] of [['Subtotal', q.subtotalCents], ['Tax', q.taxCents], ['Total', q.totalCents]]) line($('totals'), 'div', k, money(v))
  $('approve').textContent = `Approve ${money(q.totalCents)}`
  $('message').textContent = ''
  show('ask')
}

async function refresh() {
  if (busy) return
  let r
  try { r = await api('pending') } catch { $('message').textContent = 'Checkout is not running.'; return }
  if (busy) return
  if (r.status === 401) { if ($('sign-in').hidden) { show('sign-in'); $('code').focus() } return }
  const { pending, provider, now } = r.data
  $('source').textContent = provider === 'fake' ? 'Card source: fake test card' : 'Card source: 1Password. The card is read only after you approve.'
  if (!pending) {
    if (shown) $('message').textContent ||= 'That request is no longer waiting.'
    shown = null
    return show('idle')
  }
  if (shown?.hash !== pending.hash) render(pending)
  const left = Math.max(0, Math.ceil((pending.quote.expiresAt - now) / 1000))
  $('time').textContent = pending.status === 'processing' ? 'Paying' : `Expires in ${Math.floor(left / 60)}:${String(left % 60).padStart(2, '0')}`
  for (const b of ['approve', 'deny']) $(b).disabled = pending.status === 'processing'
}

async function decide(approve) {
  if (!shown || busy) return
  busy = true
  for (const b of ['approve', 'deny']) $(b).disabled = true
  $('time').textContent = approve ? 'Paying' : ''
  try {
    const { data } = await api('decide', { id: shown.quote.id, hash: shown.hash, approve })
    $('message').textContent = data.error ?? (data.status === 'paid' ? `Paid. Receipt ${data.receipt.number}, card ending ${data.receipt.cardLast4}.` : data.status === 'denied' ? 'Denied. Nothing was charged.' : data.message)
    if (!data.error) {
      shown = null
      show('idle')
      if (cameFromStore) {
        const store = new URL($('back').href)
        store.searchParams.set('checkout', data.id)
        location.assign(store.href)
      }
    }
  } catch { $('message').textContent = 'Checkout is not running.' }
  busy = false
}

$('approve').onclick = () => decide(true)
$('deny').onclick = () => decide(false)
$('sign-in').onsubmit = async (e) => {
  e.preventDefault()
  const { status, data } = await api('sign-in', { code: $('code').value })
  $('code').value = ''
  $('message').textContent = status === 200 ? '' : data.error
  if (status === 200) { $('sign-in').hidden = true; await refresh() }
}
refresh()
setInterval(refresh, 1000)
