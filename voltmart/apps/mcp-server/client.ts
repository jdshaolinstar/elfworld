import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import type { Result } from '../game-server/agent.ts'

const PORT = Number(process.env.PORT ?? 5173)
const keyFile = fileURLToPath(new URL(`../../.voltmart/agent-${PORT}.json`, import.meta.url))

export async function callStore(tool: string, input: unknown): Promise<Result> {
  try {
    // Read each time, because the key changes whenever the store restarts.
    const { url, key } = JSON.parse(readFileSync(keyFile, 'utf8')) as { url: string; key: string }
    const res = await fetch(`${url}/api/agent`, {
      method: 'POST', signal: AbortSignal.timeout(30_000),
      headers: { 'content-type': 'application/json', authorization: `Bearer ${key}` },
      body: JSON.stringify({ tool, input }),
    })
    return (await res.json()) as Result
  } catch {
    return { ok: false, error: { code: 'STORE_CLOSED', message: 'The store is not running.', nextStep: 'Ask the person to run "npm run dev" in the voltmart folder.' } }
  }
}
