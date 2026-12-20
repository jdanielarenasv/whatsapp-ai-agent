import type { Appointment, ChatTurn, ConversationStatus, Store } from '../core/types.js'

/** In-memory store for local development and tests. Data is lost on restart. */
export function createMemoryStore(): Store & { appointments: Appointment[] } {
  const seen = new Set<string>()
  const history = new Map<string, ChatTurn[]>()
  const status = new Map<string, ConversationStatus>()
  const appointments: Appointment[] = []

  return {
    appointments,
    async claimMessage(id) {
      if (seen.has(id)) return false
      seen.add(id)
      return true
    },
    async getHistory(phone, limit) {
      return (history.get(phone) ?? []).slice(-limit)
    },
    async addTurns(phone, turns) {
      history.set(phone, [...(history.get(phone) ?? []), ...turns])
    },
    async getStatus(phone) {
      return status.get(phone) ?? 'bot'
    },
    async setStatus(phone, s) {
      status.set(phone, s)
    },
    async appointmentsOn(date) {
      return appointments.filter((a) => a.date === date)
    },
    async addAppointment(a) {
      if (appointments.some((x) => x.date === a.date && x.time === a.time)) return false
      appointments.push(a)
      return true
    },
  }
}
