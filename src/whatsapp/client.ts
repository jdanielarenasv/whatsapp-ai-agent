import type { Messenger } from '../core/types.js'

export interface WhatsAppClientOptions {
  token: string
  phoneNumberId: string
  apiVersion?: string
  fetch?: typeof fetch
}

/** Minimal WhatsApp Cloud API client: send text, mark as read, download media. */
export function createWhatsAppClient(opts: WhatsAppClientOptions): Messenger {
  const f = opts.fetch ?? fetch
  const base = `https://graph.facebook.com/${opts.apiVersion ?? 'v27.0'}`
  const auth = { Authorization: `Bearer ${opts.token}` }

  async function call(path: string, body?: object) {
    const res = await f(`${base}/${path}`, {
      method: body ? 'POST' : 'GET',
      headers: body ? { ...auth, 'Content-Type': 'application/json' } : auth,
      body: body ? JSON.stringify(body) : undefined,
    })
    if (!res.ok) throw new Error(`WhatsApp API ${res.status}: ${(await res.text()).slice(0, 300)}`)
    return res.json() as Promise<Record<string, unknown>>
  }

  return {
    async sendText(to, text) {
      await call(`${opts.phoneNumberId}/messages`, {
        messaging_product: 'whatsapp',
        recipient_type: 'individual',
        to,
        type: 'text',
        text: { body: text, preview_url: false },
      })
    },

    async markRead(messageId) {
      await call(`${opts.phoneNumberId}/messages`, { messaging_product: 'whatsapp', status: 'read', message_id: messageId })
    },

    async downloadMedia(mediaId) {
      const meta = (await call(mediaId)) as { url?: string; mime_type?: string }
      if (!meta.url) throw new Error(`No download URL for media ${mediaId}`)
      const res = await f(meta.url, { headers: auth })
      if (!res.ok) throw new Error(`Media download failed: ${res.status}`)
      return { data: Buffer.from(await res.arrayBuffer()), mimeType: meta.mime_type ?? res.headers.get('content-type') ?? '' }
    },
  }
}
