import type { Transcriber } from './core/types.js'

export interface TranscriberOptions {
  apiKey: string
  /** Any OpenAI-compatible endpoint: OpenAI, Groq (https://api.groq.com/openai/v1) and others. */
  baseUrl: string
  model: string
  fetch?: typeof fetch
}

/** Transcribes WhatsApp voice notes (OGG/Opus) with an OpenAI-compatible /audio/transcriptions endpoint. */
export function createTranscriber(opts: TranscriberOptions): Transcriber {
  const f = opts.fetch ?? fetch
  return {
    async transcribe(audio, mimeType) {
      const type = mimeType.split(';')[0] || 'audio/ogg'
      const ext = type.includes('mpeg') ? 'mp3' : type.includes('mp4') ? 'm4a' : 'ogg'
      const form = new FormData()
      form.append('file', new Blob([new Uint8Array(audio)], { type }), `voice.${ext}`)
      form.append('model', opts.model)
      const res = await f(`${opts.baseUrl.replace(/\/$/, '')}/audio/transcriptions`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${opts.apiKey}` },
        body: form,
      })
      if (!res.ok) throw new Error(`Transcription failed ${res.status}: ${(await res.text()).slice(0, 200)}`)
      return ((await res.json()) as { text?: string }).text ?? ''
    },
  }
}
