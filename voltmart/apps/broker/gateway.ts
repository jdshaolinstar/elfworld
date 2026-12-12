// A pretend payment company. It makes no network calls and knows only published test cards,
// so a real card can never be used here by mistake.

export type Card = { holder: string; number: string; expiry: string; cvc: string }
export type Charge = { ok: true; brand: string; last4: string } | { ok: false; message: string }

const CARDS: Record<string, 'approve' | 'decline'> = {
  '4242424242424242': 'approve',
  '4000000000000002': 'decline',
}

export function charge(card: Card, now = new Date()): Charge {
  const number = card.number.replace(/[\s-]/g, '')
  if (!Object.hasOwn(CARDS, number)) return { ok: false, message: 'This is not a supported test card. Real cards are never accepted.' }
  const expiry = card.expiry.trim().match(/^(\d{2})\s*\/\s*(?:20)?(\d{2})$/)
  if (!expiry || Number(expiry[1]) < 1 || Number(expiry[1]) > 12 || new Date(2000 + Number(expiry[2]), Number(expiry[1]), 1) <= now) return { ok: false, message: 'The test card has expired or its date is not valid.' }
  if (!/^\d{3,4}$/.test(card.cvc.trim())) return { ok: false, message: 'The test card security code is not valid.' }
  if (CARDS[number] === 'decline') return { ok: false, message: 'The card was declined.' }
  return { ok: true, brand: 'Visa', last4: number.slice(-4) }
}
