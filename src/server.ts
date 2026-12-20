import { Hono } from 'hono'
import type { IncomingMessage, Logger } from './core/types.js'
import { parseWebhook, verifySignature, verifySubscription } from './whatsapp/webhook.js'

export interface AppOptions {
  verifyToken: string
  appSecret: string
  onMessage: (msg: IncomingMessage) => Promise<void>
  logger?: Logger
  /** Keeps background work alive on serverless runtimes (e.g. Vercel's waitUntil). */
  waitUntil?: (p: Promise<unknown>) => void
}

export function createApp(opts: AppOptions) {
  const app = new Hono()
  const log = opts.logger ?? { info: () => {}, error: () => {} }

  app.get('/health', (c) => c.json({ ok: true }))

  app.get('/webhook', (c) => {
    const challenge = verifySubscription(c.req.query(), opts.verifyToken)
    return challenge ? c.text(challenge) : c.text('Forbidden', 403)
  })

  app.post('/webhook', async (c) => {
    const raw = await c.req.text()
    if (!verifySignature(raw, c.req.header('x-hub-signature-256'), opts.appSecret)) {
      log.error('rejected webhook with an invalid signature')
      return c.text('Invalid signature', 401)
    }

    let payload: unknown
    try {
      payload = JSON.parse(raw)
    } catch {
      return c.text('Bad request', 400)
    }

    // Answer Meta right away; Claude can take a few seconds and Meta retries slow webhooks.
    const work = Promise.allSettled(parseWebhook(payload).map((m) => opts.onMessage(m)))
    if (opts.waitUntil) opts.waitUntil(work)
    else void work
    return c.text('OK')
  })

  return app
}
