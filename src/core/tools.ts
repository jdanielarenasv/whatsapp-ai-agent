import type Anthropic from '@anthropic-ai/sdk'
import { z } from 'zod'
import type { BusinessConfig } from '../business.js'
import { dayName, freeSlots, isDate, isTime } from './availability.js'
import type { Store } from './types.js'

export const toolDefinitions: Anthropic.Tool[] = [
  {
    name: 'check_availability',
    description:
      'List the free appointment times for one date. Call this before offering any time to the customer. Dates are YYYY-MM-DD in the clinic time zone.',
    input_schema: {
      type: 'object',
      properties: { date: { type: 'string', description: 'Date to check, YYYY-MM-DD' } },
      required: ['date'],
    },
  },
  {
    name: 'book_appointment',
    description:
      'Book an appointment once the customer has confirmed the date, time and service. Fails if the time is no longer free.',
    input_schema: {
      type: 'object',
      properties: {
        name: { type: 'string', description: "Customer's full name" },
        service: { type: 'string', description: 'One of the services the clinic offers' },
        date: { type: 'string', description: 'YYYY-MM-DD' },
        time: { type: 'string', description: 'HH:MM, 24-hour clock, one of the free times' },
        notes: { type: 'string', description: 'Anything the team should know, such as pain or allergies' },
      },
      required: ['name', 'service', 'date', 'time'],
    },
  },
  {
    name: 'handoff_to_human',
    description:
      'Pass the conversation to a person on the team. After this, the assistant stops replying until the team gives it back.',
    input_schema: {
      type: 'object',
      properties: {
        reason: { type: 'string', description: 'Why a person is needed, in a few words' },
        summary: { type: 'string', description: 'One or two sentences with what the customer wants so far' },
      },
      required: ['reason', 'summary'],
    },
  },
]

const schemas = {
  check_availability: z.object({ date: z.string() }),
  book_appointment: z.object({
    name: z.string().trim().min(2),
    service: z.string().trim().min(2),
    date: z.string(),
    time: z.string(),
    notes: z.string().optional(),
  }),
  handoff_to_human: z.object({ reason: z.string(), summary: z.string() }),
}

export interface ToolContext {
  phone: string
  store: Store
  business: BusinessConfig
  now: Date
  onHandoff: (reason: string, summary: string) => Promise<void>
}

export interface ToolResult {
  content: string
  isError?: boolean
  /** True when the agent handed the chat to a person, so the reply is the last bot message. */
  handedOff?: boolean
}

export async function runTool(name: string, input: unknown, ctx: ToolContext): Promise<ToolResult> {
  if (!(name in schemas)) return { content: `Unknown tool ${name}.`, isError: true }
  const parsed = schemas[name as keyof typeof schemas].safeParse(input)
  if (!parsed.success) return { content: `Invalid input: ${z.prettifyError(parsed.error)}`, isError: true }

  if (name === 'check_availability') {
    const { date } = parsed.data as z.infer<typeof schemas.check_availability>
    if (!isDate(date)) return { content: 'Use a date in YYYY-MM-DD format.', isError: true }
    const booked = (await ctx.store.appointmentsOn(date)).map((a) => a.time)
    const slots = freeSlots(date, booked, ctx.business, ctx.now)
    return {
      content: slots.length
        ? `Free times on ${dayName(date)} ${date}: ${slots.join(', ')}.`
        : `No free times on ${dayName(date)} ${date}. The clinic may be closed or fully booked; suggest another day.`,
    }
  }

  if (name === 'book_appointment') {
    const a = parsed.data as z.infer<typeof schemas.book_appointment>
    if (!isDate(a.date) || !isTime(a.time)) return { content: 'Use YYYY-MM-DD for the date and HH:MM for the time.', isError: true }
    const booked = (await ctx.store.appointmentsOn(a.date)).map((x) => x.time)
    const free = freeSlots(a.date, booked, ctx.business, ctx.now)
    if (!free.includes(a.time)) {
      return {
        content: `${a.time} on ${a.date} is not available. Free times that day: ${free.join(', ') || 'none'}.`,
        isError: true,
      }
    }
    if (!(await ctx.store.addAppointment({ phone: ctx.phone, ...a }))) {
      return { content: `${a.time} on ${a.date} was just taken by someone else. Check availability again.`, isError: true }
    }
    return { content: `Booked: ${a.service} for ${a.name} on ${dayName(a.date)} ${a.date} at ${a.time}.` }
  }

  const { reason, summary } = parsed.data as z.infer<typeof schemas.handoff_to_human>
  await ctx.onHandoff(reason, summary)
  return {
    content: 'Done. A person from the team will continue this chat. Tell the customer briefly and warmly that someone will reply soon.',
    handedOff: true,
  }
}
