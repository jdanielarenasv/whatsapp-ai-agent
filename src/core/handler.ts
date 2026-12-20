import type Anthropic from '@anthropic-ai/sdk'
import type { BusinessConfig } from '../business.js'
import { buildSystem, runAgent, splitMessage, toWhatsApp } from './agent.js'
import type { IncomingMessage, Logger, Messenger, ModelClient, Store, Transcriber } from './types.js'

export interface CustomerTexts {
  voiceNotSupported: string
  unsupported: string
  error: string
}

export const defaultTexts: CustomerTexts = {
  voiceNotSupported: "Sorry, I can't listen to voice notes yet. Could you type your message?",
  unsupported: 'I can read text messages, voice notes and photos. Could you write your question?',
  error: 'Sorry, something went wrong on our side. A person from our team will reply soon.',
}

export interface HandlerDeps {
  store: Store
  messenger: Messenger
  model: ModelClient
  modelName: string
  business: BusinessConfig
  businessMd: string
  transcriber?: Transcriber
  /** WhatsApp number (digits only) that receives handoff alerts and can send /commands. */
  ownerPhone?: string
  texts?: CustomerTexts
  historyLimit?: number
  logger?: Logger
  now?: () => Date
}

const imageTypes = ['image/jpeg', 'image/png', 'image/gif', 'image/webp'] as const
type ImageType = (typeof imageTypes)[number]

const OWNER_HELP = `Commands:
/reply <number> <message>  send a message to a customer
/bot on <number>  give the chat back to the assistant
/bot off <number>  stop the assistant for that customer`

export function createHandler(deps: HandlerDeps) {
  const texts = deps.texts ?? defaultTexts
  const now = deps.now ?? (() => new Date())
  const log = deps.logger ?? { info: () => {}, error: () => {} }
  const queues = new Map<string, Promise<void>>()

  const send = async (to: string, text: string) => {
    for (const part of splitMessage(toWhatsApp(text))) await deps.messenger.sendText(to, part)
  }

  async function ownerCommand(text: string): Promise<boolean> {
    const reply = text.match(/^\/reply\s+\+?(\d{6,15})\s+([\s\S]+)/)
    if (reply) {
      const [, phone, body] = reply
      await deps.store.setStatus(phone, 'human')
      await send(phone, body)
      await deps.store.addTurns(phone, [{ role: 'assistant', content: `[team] ${body}` }])
      return true
    }
    const bot = text.match(/^\/bot\s+(on|off)\s+\+?(\d{6,15})/)
    if (bot) {
      const [, mode, phone] = bot
      await deps.store.setStatus(phone, mode === 'on' ? 'bot' : 'human')
      await send(deps.ownerPhone!, mode === 'on' ? `The assistant is back on for +${phone}.` : `The assistant is paused for +${phone}.`)
      return true
    }
    if (text.startsWith('/')) {
      await send(deps.ownerPhone!, OWNER_HELP)
      return true
    }
    return false
  }

  /** Turns the WhatsApp message into what Claude reads. Returns null when the customer was already answered. */
  async function toUserContent(msg: IncomingMessage): Promise<{ content: string | Anthropic.ContentBlockParam[]; log: string } | null> {
    if (msg.kind === 'text' && msg.text) return { content: msg.text, log: msg.text }

    if (msg.kind === 'audio' && msg.mediaId) {
      if (!deps.transcriber) {
        await send(msg.from, texts.voiceNotSupported)
        return null
      }
      const media = await deps.messenger.downloadMedia(msg.mediaId)
      const transcript = (await deps.transcriber.transcribe(media.data, media.mimeType)).trim()
      const text = `[voice note] ${transcript}`
      return { content: text, log: text }
    }

    if (msg.kind === 'image' && msg.mediaId) {
      const media = await deps.messenger.downloadMedia(msg.mediaId)
      const type = media.mimeType.split(';')[0] as ImageType
      const caption = msg.text?.trim() || 'The customer sent this photo.'
      if (!imageTypes.includes(type)) return { content: caption, log: `[photo] ${caption}` }
      return {
        content: [
          { type: 'image', source: { type: 'base64', media_type: type, data: media.data.toString('base64') } },
          { type: 'text', text: caption },
        ],
        log: `[photo] ${caption}`,
      }
    }

    await send(msg.from, texts.unsupported)
    return null
  }

  async function process(msg: IncomingMessage): Promise<void> {
    if (!(await deps.store.claimMessage(msg.id))) return

    if (deps.ownerPhone && msg.from === deps.ownerPhone && msg.text && (await ownerCommand(msg.text.trim()))) return

    deps.messenger.markRead(msg.id).catch(() => {})

    if ((await deps.store.getStatus(msg.from)) === 'human') {
      const preview = msg.text ?? `[${msg.kind}]`
      await deps.store.addTurns(msg.from, [{ role: 'user', content: preview }])
      if (deps.ownerPhone) await send(deps.ownerPhone, `+${msg.from}${msg.name ? ` (${msg.name})` : ''}: ${preview}`)
      return
    }

    try {
      const user = await toUserContent(msg)
      if (!user) return

      const history = await deps.store.getHistory(msg.from, deps.historyLimit ?? 20)
      const at = now()
      const result = await runAgent({
        model: deps.model,
        modelName: deps.modelName,
        system: buildSystem(deps.businessMd, deps.business, at),
        history,
        user: user.content,
        tools: {
          phone: msg.from,
          store: deps.store,
          business: deps.business,
          now: at,
          onHandoff: async (reason, summary) => {
            await deps.store.setStatus(msg.from, 'human')
            if (deps.ownerPhone) {
              await send(
                deps.ownerPhone,
                `A customer needs a person.\n+${msg.from}${msg.name ? ` (${msg.name})` : ''}\nReason: ${reason}\nSummary: ${summary}\n\nReply with: /reply ${msg.from} your message\nGive it back to the assistant: /bot on ${msg.from}`,
              )
            }
          },
        },
      })

      const reply = result.reply || texts.error
      await send(msg.from, reply)
      await deps.store.addTurns(msg.from, [
        { role: 'user', content: user.log },
        { role: 'assistant', content: reply },
      ])
      log.info('replied', { to: msg.from, tools: result.toolCalls, handedOff: result.handedOff })
    } catch (error) {
      log.error('failed to handle message', { id: msg.id, error: String(error) })
      await send(msg.from, texts.error).catch(() => {})
    }
  }

  /** Messages from the same customer are handled one at a time, in order. */
  return function handle(msg: IncomingMessage): Promise<void> {
    const previous = queues.get(msg.from) ?? Promise.resolve()
    const next = previous.catch(() => {}).then(() => process(msg))
    const tracked = next.finally(() => {
      if (queues.get(msg.from) === tracked) queues.delete(msg.from)
    })
    queues.set(msg.from, tracked)
    return next
  }
}
