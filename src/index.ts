import Anthropic from '@anthropic-ai/sdk'
import { serve } from '@hono/node-server'
import { readFileSync } from 'node:fs'
import { business } from './business.js'
import { loadConfig } from './config.js'
import { createHandler } from './core/handler.js'
import type { Logger } from './core/types.js'
import { createApp } from './server.js'
import { createMemoryStore } from './stores/memory.js'
import { createSupabaseStore } from './stores/supabase.js'
import { createTranscriber } from './transcribe.js'
import { createWhatsAppClient } from './whatsapp/client.js'

const config = loadConfig()

const logger: Logger = {
  info: (msg, data) => console.log(JSON.stringify({ level: 'info', msg, ...data })),
  error: (msg, data) => console.error(JSON.stringify({ level: 'error', msg, ...data })),
}

const store =
  config.SUPABASE_URL && config.SUPABASE_SERVICE_ROLE_KEY
    ? createSupabaseStore(config.SUPABASE_URL, config.SUPABASE_SERVICE_ROLE_KEY)
    : createMemoryStore()

const anthropic = new Anthropic({ apiKey: config.ANTHROPIC_API_KEY })

const handle = createHandler({
  store,
  messenger: createWhatsAppClient({
    token: config.WHATSAPP_TOKEN,
    phoneNumberId: config.WHATSAPP_PHONE_NUMBER_ID,
    apiVersion: config.GRAPH_API_VERSION,
  }),
  model: { create: (params) => anthropic.messages.create(params) },
  modelName: config.ANTHROPIC_MODEL,
  business,
  businessMd: readFileSync(new URL('../business.md', import.meta.url), 'utf8'),
  transcriber: config.TRANSCRIBE_API_KEY
    ? createTranscriber({ apiKey: config.TRANSCRIBE_API_KEY, baseUrl: config.TRANSCRIBE_BASE_URL, model: config.TRANSCRIBE_MODEL })
    : undefined,
  ownerPhone: config.OWNER_PHONE,
  logger,
})

const app = createApp({
  verifyToken: config.WHATSAPP_VERIFY_TOKEN,
  appSecret: config.WHATSAPP_APP_SECRET,
  onMessage: handle,
  logger,
})

serve({ fetch: app.fetch, port: config.PORT }, (info) => {
  logger.info('listening', {
    port: info.port,
    store: config.SUPABASE_URL ? 'supabase' : 'memory',
    voiceNotes: Boolean(config.TRANSCRIBE_API_KEY),
    model: config.ANTHROPIC_MODEL,
  })
})
