import { createClient } from '@supabase/supabase-js'
import type { Store } from '../core/types.js'

/**
 * Postgres store on Supabase. Uses the service_role key, so it must only run on the server.
 * The tables have RLS enabled with no policies: the public anon key cannot read them.
 */
export function createSupabaseStore(url: string, serviceRoleKey: string): Store {
  const db = createClient(url, serviceRoleKey, { auth: { persistSession: false } })
  const check = <T extends { error: { message: string; code?: string } | null }>(r: T) => {
    if (r.error) throw new Error(`Supabase: ${r.error.message}`)
    return r
  }

  return {
    async claimMessage(id) {
      const { error } = await db.from('processed_messages').insert({ id })
      if (!error) return true
      if (error.code === '23505') return false // unique violation: already handled
      throw new Error(`Supabase: ${error.message}`)
    },

    async getHistory(phone, limit) {
      const { data } = check(
        await db.from('messages').select('role, content').eq('phone', phone).order('id', { ascending: false }).limit(limit),
      )
      return (data ?? []).reverse() as { role: 'user' | 'assistant'; content: string }[]
    },

    async addTurns(phone, turns) {
      if (turns.length) check(await db.from('messages').insert(turns.map((t) => ({ phone, ...t }))))
    },

    async getStatus(phone) {
      const { data } = check(await db.from('conversations').select('status').eq('phone', phone).maybeSingle())
      return (data?.status as 'bot' | 'human' | undefined) ?? 'bot'
    },

    async setStatus(phone, status) {
      check(await db.from('conversations').upsert({ phone, status, updated_at: new Date().toISOString() }))
    },

    async appointmentsOn(date) {
      const { data } = check(
        await db.from('appointments').select('phone, name, service, date, time, notes').eq('date', date).eq('status', 'booked'),
      )
      return (data ?? []).map((a) => ({ ...a, time: String(a.time).slice(0, 5), notes: a.notes ?? undefined }))
    },

    async addAppointment(a) {
      const { error } = await db.from('appointments').insert({ ...a, status: 'booked' })
      if (!error) return true
      if (error.code === '23505') return false // another customer took the slot a moment ago
      throw new Error(`Supabase: ${error.message}`)
    },
  }
}
