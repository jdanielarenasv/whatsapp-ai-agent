import { createHmac } from 'node:crypto'
import { describe, expect, it } from 'vitest'
import { loadConfig } from '../src/config.js'
import type { IncomingMessage } from '../src/core/types.js'
import { createApp } from '../src/server.js'
import { parseWebhook, verifySignature } from '../src/whatsapp/webhook.js'

const SECRET = 'test-app-secret'
const sign = (body: string) => `sha256=${createHmac('sha256', SECRET).update(body).digest('hex')}`

const payload = {
  object: 'whatsapp_business_account',
  entry: [
    {
      id: '123',
      changes: [
        {
          field: 'messages',
          value: {
            messaging_product: 'whatsapp',
            metadata: { display_phone_number: '15550001111', phone_number_id: '106540352242922' },
            contacts: [{ wa_id: '51900000001', profile: { name: 'Ana' } }],
            messages: [
              { id: 'wamid.1', from: '51900000001', timestamp: '1766329200', type: 'text', text: { body: 'Hola' } },
              { id: 'wamid.2', from: '51900000001', timestamp: '1766329201', type: 'audio', audio: { id: 'm1', mime_type: 'audio/ogg; codecs=opus' } },
              { id: 'wamid.3', from: '51900000001', timestamp: '1766329202', type: 'sticker', sticker: { id: 's1' } },
            ],
          },
        },
      ],
    },
  ],
}

describe('webhook parsing', () => {
  it('extracts text, audio and unsupported messages with the contact name', () => {
    const msgs = parseWebhook(payload)
    expect(msgs.map((m) => [m.id, m.kind, m.name])).toEqual([
      ['wamid.1', 'text', 'Ana'],
      ['wamid.2', 'audio', 'Ana'],
      ['wamid.3', 'unsupported', 'Ana'],
    ])
    expect(msgs[1].mediaId).toBe('m1')
  })

  it('ignores delivery status updates and other objects', () => {
    const statuses = { object: 'whatsapp_business_account', entry: [{ changes: [{ field: 'messages', value: { statuses: [{ id: 'x', status: 'read' }] } }] }] }
    expect(parseWebhook(statuses)).toEqual([])
    expect(parseWebhook({ object: 'page' })).toEqual([])
  })

  it('verifies the signature over the raw body', () => {
    const body = JSON.stringify(payload)
    expect(verifySignature(body, sign(body), SECRET)).toBe(true)
    expect(verifySignature(body + ' ', sign(body), SECRET)).toBe(false)
    expect(verifySignature(body, 'sha256=00', SECRET)).toBe(false)
    expect(verifySignature(body, undefined, SECRET)).toBe(false)
  })
})

describe('HTTP server', () => {
  const received: IncomingMessage[] = []
  const app = createApp({ verifyToken: 'verify-me-123', appSecret: SECRET, onMessage: async (m) => void received.push(m) })

  it('completes the Meta verification handshake', async () => {
    const ok = await app.request('/webhook?hub.mode=subscribe&hub.verify_token=verify-me-123&hub.challenge=42')
    expect(await ok.text()).toBe('42')
    const bad = await app.request('/webhook?hub.mode=subscribe&hub.verify_token=wrong&hub.challenge=42')
    expect(bad.status).toBe(403)
  })

  it('accepts signed webhooks and rejects unsigned ones', async () => {
    const body = JSON.stringify(payload)
    const unsigned = await app.request('/webhook', { method: 'POST', body })
    expect(unsigned.status).toBe(401)

    const signed = await app.request('/webhook', { method: 'POST', body, headers: { 'x-hub-signature-256': sign(body) } })
    expect(signed.status).toBe(200)
    await new Promise((r) => setTimeout(r, 0))
    expect(received.map((m) => m.id)).toEqual(['wamid.1', 'wamid.2', 'wamid.3'])
  })
})

describe('config', () => {
  const base = {
    ANTHROPIC_API_KEY: 'k',
    WHATSAPP_TOKEN: 't',
    WHATSAPP_PHONE_NUMBER_ID: '1',
    WHATSAPP_VERIFY_TOKEN: 'long-enough',
    WHATSAPP_APP_SECRET: 's',
  }

  it('applies defaults and cleans the owner phone', () => {
    const c = loadConfig({ ...base, OWNER_PHONE: '+51 911 111 111' })
    expect(c.ANTHROPIC_MODEL).toBe('claude-haiku-5-5')
    expect(c.OWNER_PHONE).toBe('51911111111')
    expect(c.PORT).toBe(3000)
  })

  it('explains what is missing', () => {
    expect(() => loadConfig({ ...base, WHATSAPP_APP_SECRET: '' })).toThrow(/WHATSAPP_APP_SECRET: is required/)
    expect(() => loadConfig({ ...base, SUPABASE_URL: 'https://x.supabase.co' })).toThrow(/both SUPABASE_URL/)
  })
})
