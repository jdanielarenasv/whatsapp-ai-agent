import { createHmac, timingSafeEqual } from 'node:crypto'
import type { IncomingMessage } from '../core/types.js'

/** Meta's one-time GET handshake when you register the webhook URL. Returns the challenge to echo, or null. */
export function verifySubscription(query: Record<string, string | undefined>, verifyToken: string): string | null {
  if (query['hub.mode'] === 'subscribe' && query['hub.verify_token'] === verifyToken && query['hub.challenge']) {
    return query['hub.challenge']
  }
  return null
}

/** Checks X-Hub-Signature-256: an HMAC-SHA256 of the raw body, keyed with the app secret. */
export function verifySignature(rawBody: string, header: string | undefined, appSecret: string): boolean {
  if (!header?.startsWith('sha256=')) return false
  const expected = createHmac('sha256', appSecret).update(rawBody, 'utf8').digest()
  const received = Buffer.from(header.slice(7), 'hex')
  return received.length === expected.length && timingSafeEqual(received, expected)
}

interface WebhookPayload {
  object?: string
  entry?: {
    changes?: {
      field?: string
      value?: {
        contacts?: { wa_id?: string; profile?: { name?: string } }[]
        messages?: WaMessage[]
      }
    }[]
  }[]
}

interface WaMessage {
  id: string
  from: string
  timestamp: string
  type: string
  text?: { body: string }
  audio?: { id: string; mime_type?: string }
  image?: { id: string; mime_type?: string; caption?: string }
  button?: { text: string }
  interactive?: { button_reply?: { title: string }; list_reply?: { title: string } }
}

/** Pulls customer messages out of a webhook body. Status updates (sent, delivered, read) are ignored. */
export function parseWebhook(payload: unknown): IncomingMessage[] {
  const body = payload as WebhookPayload
  if (body?.object !== 'whatsapp_business_account') return []
  const out: IncomingMessage[] = []

  for (const entry of body.entry ?? []) {
    for (const change of entry.changes ?? []) {
      if (change.field !== 'messages') continue
      const names = new Map((change.value?.contacts ?? []).map((c) => [c.wa_id, c.profile?.name]))
      for (const m of change.value?.messages ?? []) {
        const base = { id: m.id, from: m.from, name: names.get(m.from), timestamp: Number(m.timestamp) }
        if (m.type === 'text' && m.text) out.push({ ...base, kind: 'text', text: m.text.body })
        else if (m.type === 'audio' && m.audio) out.push({ ...base, kind: 'audio', mediaId: m.audio.id, mimeType: m.audio.mime_type })
        else if (m.type === 'image' && m.image)
          out.push({ ...base, kind: 'image', mediaId: m.image.id, mimeType: m.image.mime_type, text: m.image.caption })
        else if (m.type === 'button' && m.button) out.push({ ...base, kind: 'text', text: m.button.text })
        else if (m.type === 'interactive' && m.interactive) {
          const title = m.interactive.button_reply?.title ?? m.interactive.list_reply?.title
          out.push(title ? { ...base, kind: 'text', text: title } : { ...base, kind: 'unsupported' })
        } else out.push({ ...base, kind: 'unsupported' })
      }
    }
  }
  return out
}
