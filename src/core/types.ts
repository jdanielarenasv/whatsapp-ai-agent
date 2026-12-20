import type Anthropic from '@anthropic-ai/sdk'

/** A message from a customer, already parsed out of the WhatsApp webhook. */
export interface IncomingMessage {
  id: string
  from: string
  name?: string
  timestamp: number
  kind: 'text' | 'audio' | 'image' | 'unsupported'
  text?: string
  mediaId?: string
  mimeType?: string
}

export interface ChatTurn {
  role: 'user' | 'assistant'
  content: string
}

export type ConversationStatus = 'bot' | 'human'

export interface Appointment {
  phone: string
  name: string
  service: string
  date: string // YYYY-MM-DD in the business time zone
  time: string // HH:MM
  notes?: string
}

/** Where conversations, appointments and processed message ids live. */
export interface Store {
  /** Returns false if this WhatsApp message id was already handled (Meta retries webhooks). */
  claimMessage(id: string): Promise<boolean>
  getHistory(phone: string, limit: number): Promise<ChatTurn[]>
  addTurns(phone: string, turns: ChatTurn[]): Promise<void>
  getStatus(phone: string): Promise<ConversationStatus>
  setStatus(phone: string, status: ConversationStatus): Promise<void>
  appointmentsOn(date: string): Promise<Appointment[]>
  /** Returns false if the slot was taken in the meantime. */
  addAppointment(appointment: Appointment): Promise<boolean>
}

/** Sends messages back to WhatsApp (or to the terminal in the local simulator). */
export interface Messenger {
  sendText(to: string, text: string): Promise<void>
  markRead(messageId: string): Promise<void>
  downloadMedia(mediaId: string): Promise<{ data: Buffer; mimeType: string }>
}

export interface Transcriber {
  transcribe(audio: Buffer, mimeType: string): Promise<string>
}

/** The slice of the Anthropic client the agent needs, so tests can pass a fake. */
export interface ModelClient {
  create(params: Anthropic.MessageCreateParamsNonStreaming): Promise<Pick<Anthropic.Message, 'content' | 'stop_reason'>>
}

export interface Logger {
  info(msg: string, data?: object): void
  error(msg: string, data?: object): void
}
