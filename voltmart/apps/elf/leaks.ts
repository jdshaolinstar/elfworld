/**
 * Proof that nothing secret reached the model.
 *
 * Two kinds of check:
 *   - exact: values this process holds (the store key, the model API key) must never appear.
 *   - shaped: anything that merely looks like a card number or a key, even values we do not
 *     hold, such as the card the broker reads from 1Password after approval.
 *
 * The shaped check is the honest one for VoltMart: the elf never receives the card, so we
 * cannot compare against it. We look for its shape instead.
 */
export type Leak = { kind: string; detail: string }

const SHAPES: { kind: string; re: RegExp }[] = [
  { kind: 'card number', re: /\b(?:\d[ -]?){13,19}\b/g },
  { kind: 'xAI key', re: /\bxai-[A-Za-z0-9]{10,}/g },
  { kind: 'fal key', re: /\bfal-[A-Za-z0-9-]{10,}/g },
  { kind: 'OpenAI-style key', re: /\bsk-[A-Za-z0-9]{20,}/g },
  { kind: '1Password token', re: /\bops_[A-Za-z0-9._-]{20,}/g },
  { kind: '1Password secret reference', re: /\bop:\/\/[^\s"']+/g },
  { kind: 'CVC next to a card word', re: /\b(?:cvc|cvv|security code)\D{0,4}\d{3,4}\b/gi },
]

/** Luhn, so order numbers and long IDs do not read as card numbers. */
function looksLikeCard(digits: string): boolean {
  if (digits.length < 13 || digits.length > 19) return false
  let sum = 0
  let double = false
  for (let i = digits.length - 1; i >= 0; i--) {
    let d = digits.charCodeAt(i) - 48
    if (double) { d *= 2; if (d > 9) d -= 9 }
    sum += d
    double = !double
  }
  return sum % 10 === 0
}

export function findLeaks(text: string, exact: Record<string, string>): Leak[] {
  const found: Leak[] = []
  for (const [name, value] of Object.entries(exact)) {
    if (value && value.length >= 8 && text.includes(value)) found.push({ kind: 'known secret', detail: name })
  }
  for (const { kind, re } of SHAPES) {
    for (const m of text.matchAll(re)) {
      const hit = m[0]
      if (kind === 'card number') {
        const digits = hit.replace(/\D/g, '')
        if (!looksLikeCard(digits)) continue
        found.push({ kind, detail: `ending ${digits.slice(-4)}` })
      } else {
        found.push({ kind, detail: `${hit.slice(0, 6)}…` })
      }
    }
  }
  return found
}
