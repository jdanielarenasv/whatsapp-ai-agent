import type { BusinessConfig } from '../business.js'

export interface LocalNow {
  date: string // YYYY-MM-DD
  time: string // HH:MM
  weekday: number // 0 = Sunday
}

/** The current date and time as seen on a wall clock in the business time zone. */
export function localNow(now: Date, timeZone: string): LocalNow {
  const parts = Object.fromEntries(
    new Intl.DateTimeFormat('en-CA', {
      timeZone,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      hourCycle: 'h23',
    })
      .formatToParts(now)
      .map((p) => [p.type, p.value]),
  )
  const date = `${parts.year}-${parts.month}-${parts.day}`
  return { date, time: `${parts.hour}:${parts.minute}`, weekday: weekdayOf(date) }
}

export function weekdayOf(date: string): number {
  return new Date(`${date}T12:00:00Z`).getUTCDay()
}

export function addDays(date: string, days: number): string {
  const d = new Date(`${date}T12:00:00Z`)
  d.setUTCDate(d.getUTCDate() + days)
  return d.toISOString().slice(0, 10)
}

const toMinutes = (t: string) => Number(t.slice(0, 2)) * 60 + Number(t.slice(3, 5))
const toTime = (m: number) => `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`

export const isDate = (s: string) => /^\d{4}-\d{2}-\d{2}$/.test(s) && !Number.isNaN(Date.parse(`${s}T00:00:00Z`))
export const isTime = (s: string) => /^([01]\d|2[0-3]):[0-5]\d$/.test(s)

/** Free appointment times on a date, excluding booked slots and times already past. */
export function freeSlots(date: string, booked: string[], config: BusinessConfig, now: Date): string[] {
  if (!isDate(date)) return []
  const today = localNow(now, config.timeZone)
  if (date < today.date || date > addDays(today.date, config.bookingWindowDays)) return []
  const hours = config.hours[weekdayOf(date) as keyof BusinessConfig['hours']]
  if (!hours) return []

  const taken = new Set(booked)
  const slots: string[] = []
  for (let m = toMinutes(hours[0]); m + config.slotMinutes <= toMinutes(hours[1]); m += config.slotMinutes) {
    const time = toTime(m)
    if (taken.has(time)) continue
    if (date === today.date && m <= toMinutes(today.time)) continue
    slots.push(time)
  }
  return slots
}

const dayNames = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday']
export const dayName = (date: string) => dayNames[weekdayOf(date)]
