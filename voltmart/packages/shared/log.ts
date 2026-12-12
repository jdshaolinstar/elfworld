import { appendFileSync } from 'node:fs'

// Writes only these fields, so a secret can't get in by accident.
export type LogEntry = { event: string; tool?: string; code?: string; checkoutId?: string; status?: string }

export function logger(file: string | null) {
  return ({ event, tool, code, checkoutId, status }: LogEntry) => {
    if (!file) return
    const line = JSON.stringify({ time: new Date().toISOString(), event, tool, code, checkoutId, status })
    try { appendFileSync(file, `${line}\n`, { mode: 0o600 }) } catch { /* A full disk must not stop the store. */ }
  }
}
