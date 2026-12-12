import { readFileSync } from 'node:fs'
import { callStore } from '../mcp-server/client.ts'

// For people: npm run stock -- data/sample-page.json
const file = process.argv[2]
if (!file) {
  console.error('Usage: npm run stock -- <page.json>')
  process.exit(1)
}
const reply = await callStore('stock_store', JSON.parse(readFileSync(file, 'utf8')))
if (!reply.ok) {
  console.error(`${reply.error.message} ${reply.error.nextStep ?? ''}`)
  process.exit(1)
}
const r = reply.result as { placed: number; aisles: { number: number; name: string }[]; skipped: unknown[] }
console.log(`Stocked ${r.placed} products. Skipped ${r.skipped.length}.`)
for (const a of r.aisles) console.log(`  Aisle ${a.number}: ${a.name}`)
