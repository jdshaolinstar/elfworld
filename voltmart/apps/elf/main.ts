/**
 * Santa's Shopping Elf: Grok shops inside VoltMart.
 *
 *   node apps/elf/main.ts "A cosy jacket for my brother, under $60"
 *
 * The key belongs in 1Password, not in a file:
 *   op run --environment <environmentID> -- node apps/elf/main.ts "<wish>"
 *
 * The elf drives the same agent tools the MCP server exposes, so everything it does
 * happens in the 3D store where a person can watch it. It never sees payment details:
 * the broker reads the card from 1Password only after a person approves.
 */
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { findLeaks, type Leak } from './leaks.ts'
import { ELF_RULES, TOOLS } from './tools.ts'

const MAX_TURNS = 40
const PORT = Number(process.env.PORT ?? 5173)

const ROUTES = {
  XAI_API_KEY: { baseURL: 'https://api.x.ai/v1', model: 'grok-4.7' },
  GROK_API_KEY: { baseURL: 'https://api.x.ai/v1', model: 'grok-4.7' },
  FAL_KEY: { baseURL: 'https://fal.run/openrouter/router/openai/v1', model: 'x-ai/grok-4.7' },
} as const
type RouteName = keyof typeof ROUTES

function route() {
  const name = (Object.keys(ROUTES) as RouteName[]).find((n) => process.env[n])
  if (!name) {
    console.error('No Grok key found. Set XAI_API_KEY (or FAL_KEY), ideally through 1Password:')
    console.error('  op run --environment <environmentID> -- node apps/elf/main.ts "<wish>"')
    process.exit(1)
  }
  const r = ROUTES[name]
  return { name, key: process.env[name]!, baseURL: r.baseURL, model: process.env.ELF_MODEL ?? r.model }
}

/** The store writes a fresh key each time it starts. */
function storeDoor() {
  const file = fileURLToPath(new URL(`../../.voltmart/agent-${PORT}.json`, import.meta.url))
  try {
    return JSON.parse(readFileSync(file, 'utf8')) as { url: string; key: string }
  } catch {
    console.error(`The store is not running. Start it with "npm run dev", then try again.`)
    process.exit(1)
  }
}

type Reply = { ok: true; result: unknown } | { ok: false; error: { code: string; message: string; nextStep?: string } }

async function callStore(door: { url: string; key: string }, tool: string, input: unknown): Promise<Reply> {
  try {
    const res = await fetch(`${door.url}/api/agent`, {
      method: 'POST',
      signal: AbortSignal.timeout(45_000),
      headers: { 'content-type': 'application/json', authorization: `Bearer ${door.key}` },
      body: JSON.stringify({ tool, input }),
    })
    return (await res.json()) as Reply
  } catch {
    return { ok: false, error: { code: 'STORE_CLOSED', message: 'The store stopped answering.' } }
  }
}

const SHOW: Record<string, (i: any, r: any) => string> = {
  get_directory: () => 'Reading the store directory',
  get_status: () => 'Checking the list and the budget',
  look_around: (_i, r) => `Looking around: ${r?.products?.length ?? 0} products in view`,
  walk_to: (i) => `Walking to ${i.target}`,
  wait_for_arrival: () => 'Still walking',
  inspect_product: (i, r) => `Inspecting ${r?.name ?? i.productId}`,
  add_to_cart: (i) => `Putting ${i.productId} in the cart`,
  remove_from_cart: (i) => `Taking ${i.productId} back out`,
  view_cart: () => 'Checking the cart',
  record_gift: (i) => `Writing on Santa's list: ${i.productId} for ${i.recipient}`,
  report_scam: (i) => `Reporting ${i.productId} to security: ${i.what}`,
  request_checkout: () => 'At the register, asking to buy',
  get_checkout: () => 'Waiting for a person to approve',
  cancel_checkout: () => 'Cancelling the checkout',
}

async function main() {
  const wish = process.argv.slice(2).join(' ')
  if (!wish) {
    console.error('Tell the elf what to find, for example:\n  node apps/elf/main.ts "A cosy jacket for my brother, under $60"')
    process.exit(1)
  }

  const { name: keyName, key, baseURL, model } = route()
  const door = storeDoor()
  const secrets = { [keyName]: key, 'store agent key': door.key }

  const status = await callStore(door, 'get_status', {})
  if (status.ok && (status.result as any)?.control !== 'agent') {
    console.error('A person is controlling the shopper. Press Tab in the store window to hand over, then run this again.')
    process.exit(1)
  }

  const { default: OpenAI } = await import('openai')
  const client = new OpenAI({ apiKey: key, baseURL })

  console.log(`\n🎅 Santa's elf is on the job: "${wish}"`)
  console.log(`🧠 Thinking with ${model}`)
  console.log(`🔐 Payment details stay in 1Password. The elf never sees them.\n`)

  const messages: any[] = [
    { role: 'system', content: ELF_RULES },
    { role: 'user', content: wish },
  ]
  const tools = TOOLS.map((t) => ({ type: 'function' as const, function: { name: t.name, description: t.description, parameters: t.parameters } }))

  for (let turn = 0; turn < MAX_TURNS; turn++) {
    let reply
    try {
      reply = await client.chat.completions.create({ model, messages, tools })
    } catch (err) {
      // The SDK raises many kinds of error. None of them carries a secret value.
      console.error(`\nGrok returned an error (${(err as Error)?.constructor?.name}). Check the key and its credits.`)
      report(messages, secrets)
      process.exit(1)
    }

    const msg = reply.choices[0]!.message
    if (!msg.tool_calls?.length) {
      console.log(`\n🎁 ${msg.content}`)
      report([...messages, msg], secrets)
      return
    }

    messages.push(msg)
    for (const call of msg.tool_calls) {
      const fn = (call as any).function
      let input: unknown = {}
      try { input = JSON.parse(fn.arguments || '{}') } catch { /* the store will reject it */ }
      const out = await callStore(door, fn.name, input)
      const line = SHOW[fn.name]?.(input, out.ok ? out.result : null)
      if (line) console.log(`  ${out.ok ? '·' : '✕'} ${line}${out.ok ? '' : ` — ${out.error.code}`}`)
      messages.push({ role: 'tool', tool_call_id: call.id, content: JSON.stringify(out.ok ? out.result : out.error) })
    }
  }

  console.log('\nThe elf ran out of steps. Try a more specific wish.')
  report(messages, secrets)
}

function report(messages: unknown[], secrets: Record<string, string>) {
  const seen: Leak[] = findLeaks(JSON.stringify(messages), secrets)
  if (seen.length === 0) {
    console.log('\n🔒 Secret values Grok saw: 0')
  } else {
    console.log(`\n🚨 Secret values Grok saw: ${seen.length}`)
    for (const l of seen) console.log(`   - ${l.kind} (${l.detail})`)
  }
}

await main()
