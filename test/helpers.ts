import type Anthropic from '@anthropic-ai/sdk'
import { business } from '../src/business.js'
import { createHandler, type HandlerDeps } from '../src/core/handler.js'
import type { IncomingMessage, Messenger, ModelClient } from '../src/core/types.js'
import { createMemoryStore } from '../src/stores/memory.js'

type Reply = Pick<Anthropic.Message, 'content' | 'stop_reason'>

export const text = (t: string): Reply => ({ content: [{ type: 'text', text: t, citations: null } as Anthropic.TextBlock], stop_reason: 'end_turn' })

export const toolCall = (name: string, input: object, id = `toolu_${name}`): Reply => ({
  content: [{ type: 'tool_use', id, name, input } as unknown as Anthropic.ToolUseBlock],
  stop_reason: 'tool_use',
})

/** A fake Claude that returns scripted replies in order and records every request. */
export function fakeModel(replies: Reply[]): ModelClient & { calls: Anthropic.MessageCreateParamsNonStreaming[] } {
  const calls: Anthropic.MessageCreateParamsNonStreaming[] = []
  return {
    calls,
    async create(params) {
      calls.push(structuredClone(params))
      const next = replies.shift()
      if (!next) throw new Error('fake model ran out of replies')
      return next
    },
  }
}

export function fakeMessenger(): Messenger & { sent: { to: string; text: string }[] } {
  const sent: { to: string; text: string }[] = []
  return {
    sent,
    async sendText(to, t) {
      sent.push({ to, text: t })
    },
    async markRead() {},
    async downloadMedia() {
      return { data: Buffer.from('fake-bytes'), mimeType: 'audio/ogg; codecs=opus' }
    },
  }
}

// Monday 2026-12-21, 10:00 in Lima (UTC-5)
export const MONDAY_10AM = new Date('2026-12-21T15:00:00Z')

export function setup(replies: Reply[], extra: Partial<HandlerDeps> = {}) {
  const store = createMemoryStore()
  const messenger = fakeMessenger()
  const model = fakeModel(replies)
  const handle = createHandler({
    store,
    messenger,
    model,
    modelName: 'claude-haiku-5-5',
    business,
    businessMd: '# Test clinic',
    ownerPhone: '51911111111',
    now: () => MONDAY_10AM,
    ...extra,
  })
  return { store, messenger, model, handle }
}

let n = 0
export const msg = (textBody: string, from = '51900000001', extra: Partial<IncomingMessage> = {}): IncomingMessage => ({
  id: `wamid.${++n}`,
  from,
  name: 'Ana',
  timestamp: 1766329200,
  kind: 'text',
  text: textBody,
  ...extra,
})
