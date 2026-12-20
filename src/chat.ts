/**
 * Talk to the agent in your terminal, without WhatsApp. Needs only ANTHROPIC_API_KEY.
 *   npm run chat
 */
import Anthropic from '@anthropic-ai/sdk'
import { readFileSync } from 'node:fs'
import { createInterface } from 'node:readline/promises'
import { business } from './business.js'
import { createHandler } from './core/handler.js'
import { createMemoryStore } from './stores/memory.js'

if (!process.env.ANTHROPIC_API_KEY) {
  console.error('Set ANTHROPIC_API_KEY first, for example: ANTHROPIC_API_KEY=... npm run chat')
  process.exit(1)
}

const customer = '51900000001'
const store = createMemoryStore()
const anthropic = new Anthropic()
const dim = (s: string) => `\x1b[2m${s}\x1b[0m`

const handle = createHandler({
  store,
  messenger: {
    async sendText(_to, text) {
      console.log(`\n\x1b[32m${business.name}:\x1b[0m ${text}\n`)
    },
    async markRead() {},
    async downloadMedia() {
      throw new Error('Media is not available in the terminal simulator')
    },
  },
  model: { create: (params) => anthropic.messages.create(params) },
  modelName: process.env.ANTHROPIC_MODEL ?? 'claude-haiku-5-5',
  business,
  businessMd: readFileSync(new URL('../business.md', import.meta.url), 'utf8'),
  logger: { info: (_m, d) => console.log(dim(`  ${JSON.stringify(d)}`)), error: (m, d) => console.error(m, d) },
})

console.log(`Chatting with the ${business.name} assistant. Type /appointments to see bookings, Ctrl+C to quit.\n`)
const rl = createInterface({ input: process.stdin, output: process.stdout })
let n = 0
for (;;) {
  const text = (await rl.question('You: ')).trim()
  if (!text) continue
  if (text === '/appointments') {
    console.log(store.appointments.length ? store.appointments : 'No appointments yet.')
    continue
  }
  await handle({ id: `local-${++n}`, from: customer, name: 'You', timestamp: Date.now() / 1000, kind: 'text', text })
  if ((await store.getStatus(customer)) === 'human') console.log(dim('  (the assistant handed this chat to a person)'))
}
