import { z } from 'zod'

export const APPROVAL_MS = 5 * 60_000

export const Quote = z.strictObject({
  id: z.string().regex(/^c-[a-f0-9]{16}$/),
  items: z.array(z.strictObject({
    productId: z.string().max(120),
    name: z.string().min(1).max(140),
    quantity: z.number().int().min(1).max(5),
    unitCents: z.number().int().positive(),
    totalCents: z.number().int().positive(),
  })).min(1).max(144),
  subtotalCents: z.number().int().positive(),
  taxCents: z.number().int().nonnegative(),
  totalCents: z.number().int().positive(),
  currency: z.string().length(3),
  reason: z.string().max(500),
  by: z.enum(['agent', 'human']),
  expiresAt: z.number().int(),
  testMode: z.boolean(),
})
export type Quote = z.infer<typeof Quote>

export const Status = z.enum(['awaiting_approval', 'processing', 'paid', 'denied', 'expired', 'cancelled', 'failed'])
export type Status = z.infer<typeof Status>
export const isOpen = (s: Status) => s === 'awaiting_approval' || s === 'processing'

export const Receipt = z.strictObject({
  number: z.string(),
  label: z.literal('SIMULATED PURCHASE'),
  paidAt: z.string(),
  cardBrand: z.string(),
  cardLast4: z.string().regex(/^\d{4}$/),
})
export type Receipt = z.infer<typeof Receipt>

/** The only things the broker ever tells the rest of the store. */
export const Outcome = z.strictObject({
  id: z.string(), status: Status, message: z.string(), receipt: Receipt.nullable(),
})
export type Outcome = z.infer<typeof Outcome>

export type CheckoutView = Outcome & Pick<Quote, 'items' | 'subtotalCents' | 'taxCents' | 'totalCents' | 'currency' | 'by' | 'expiresAt'>
