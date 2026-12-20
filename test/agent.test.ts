import { describe, expect, it } from 'vitest'
import { business } from '../src/business.js'
import { normalizeHistory, splitMessage, toWhatsApp } from '../src/core/agent.js'
import { freeSlots, localNow } from '../src/core/availability.js'
import { MONDAY_10AM, msg, setup, text, toolCall } from './helpers.js'

describe('availability', () => {
  it('reads the wall clock in the business time zone', () => {
    expect(localNow(MONDAY_10AM, 'America/Lima')).toEqual({ date: '2026-12-21', time: '10:00', weekday: 1 })
  })

  it('skips past times today, booked slots and closed days', () => {
    const today = freeSlots('2026-12-21', ['11:00'], business, MONDAY_10AM)
    expect(today[0]).toBe('10:30')
    expect(today).not.toContain('11:00')
    expect(today.at(-1)).toBe('17:30')
    expect(freeSlots('2026-12-26', [], business, MONDAY_10AM)).toHaveLength(8) // Saturday 9 to 13
    expect(freeSlots('2026-12-27', [], business, MONDAY_10AM)).toEqual([]) // Sunday
    expect(freeSlots('2026-12-20', [], business, MONDAY_10AM)).toEqual([]) // past
    expect(freeSlots('2027-03-01', [], business, MONDAY_10AM)).toEqual([]) // beyond the booking window
  })
})

describe('booking conversation', () => {
  it('checks availability, books the slot and saves the chat', async () => {
    const { handle, store, messenger, model } = setup([
      toolCall('check_availability', { date: '2026-12-22' }),
      text('Tomorrow I have *9:00*, *9:30* or *10:00*. Which one works for you?'),
    ])
    await handle(msg('Hi! Can I get a cleaning tomorrow?'))
    expect(messenger.sent.at(-1)?.text).toContain('*9:00*')

    // The tool result Claude saw lists the free times
    const toolResult = model.calls[1].messages.at(-1)!.content as { content: string }[]
    expect(toolResult[0].content).toMatch(/^Free times on Tuesday 2026-12-22: 09:00, 09:30/)

    const second = setup([
      toolCall('book_appointment', { name: 'Ana Torres', service: 'Checkup and cleaning', date: '2026-12-22', time: '09:30' }),
      text('Done, Ana! See you on *Tuesday 22* at *9:30*.'),
    ], { store, messenger })
    await second.handle(msg('9:30 please, my name is Ana Torres'))

    expect(store.appointments).toEqual([
      { phone: '51900000001', name: 'Ana Torres', service: 'Checkup and cleaning', date: '2026-12-22', time: '09:30' },
    ])
    // Earlier turns were sent back to Claude as history
    expect(second.model.calls[0].messages[0]).toEqual({ role: 'user', content: 'Hi! Can I get a cleaning tomorrow?' })
    expect(await store.getHistory('51900000001', 10)).toHaveLength(4)
  })

  it('refuses a slot that is already taken and lets Claude recover', async () => {
    const { handle, store, model } = setup([
      toolCall('book_appointment', { name: 'Luis', service: 'Filling', date: '2026-12-22', time: '09:00' }),
      text('Sorry, 9:00 was just taken. I can offer 9:30 or 10:00.'),
    ])
    await store.addAppointment({ phone: '51999', name: 'Other', service: 'Whitening', date: '2026-12-22', time: '09:00' })
    await handle(msg('Book me tomorrow at 9'))

    const result = (model.calls[1].messages.at(-1)!.content as { content: string; is_error: boolean }[])[0]
    expect(result.is_error).toBe(true)
    expect(result.content).toContain('not available')
    expect(store.appointments).toHaveLength(1)
  })

  it('sends the business prompt as a cached block and the current time separately', async () => {
    const { handle, model } = setup([text('Hello!')])
    await handle(msg('hola'))
    const system = model.calls[0].system as { text: string; cache_control?: object }[]
    expect(system[0].cache_control).toEqual({ type: 'ephemeral' })
    expect(system[1].text).toBe('Right now it is Monday 2026-12-21, 10:00 (America/Lima).')
    expect(model.calls[0].model).toBe('claude-haiku-5-5')
  })
})

describe('handoff to a person', () => {
  it('pauses the bot, alerts the owner and forwards later messages', async () => {
    const { handle, store, messenger, model } = setup([
      toolCall('handoff_to_human', { reason: 'Asks about insurance', summary: 'Ana wants to know if Pacífico covers whitening.' }),
      text('Let me pass you to our team, they will reply shortly.'),
    ])
    await handle(msg('Do you accept Pacífico insurance?'))
    expect(await store.getStatus('51900000001')).toBe('human')
    const alert = messenger.sent.find((s) => s.to === '51911111111')
    expect(alert?.text).toContain('Reason: Asks about insurance')
    expect(alert?.text).toContain('/reply 51900000001')

    await handle(msg('Hello? Anyone there?'))
    expect(model.calls).toHaveLength(2) // Claude was not called again
    expect(messenger.sent.at(-1)).toEqual({ to: '51911111111', text: '+51900000001 (Ana): Hello? Anyone there?' })
  })

  it('lets the owner reply and give the chat back with commands', async () => {
    const { handle, store, messenger } = setup([text('Hi again!')])
    await store.setStatus('51900000001', 'human')

    await handle(msg('/reply 51900000001 Yes, we accept Pacífico.', '51911111111'))
    expect(messenger.sent.at(-1)).toEqual({ to: '51900000001', text: 'Yes, we accept Pacífico.' })

    await handle(msg('/bot on 51900000001', '51911111111'))
    expect(await store.getStatus('51900000001')).toBe('bot')

    await handle(msg('Great, thanks'))
    expect(messenger.sent.at(-1)).toEqual({ to: '51900000001', text: 'Hi again!' })
  })
})

describe('message types and reliability', () => {
  it('handles a duplicate webhook delivery only once', async () => {
    const { handle, messenger } = setup([text('Hello!')])
    const m = msg('hi')
    await handle(m)
    await handle(m)
    expect(messenger.sent).toHaveLength(1)
  })

  it('asks for text when a voice note arrives and no transcriber is set', async () => {
    const { handle, messenger, model } = setup([])
    await handle(msg('', undefined, { kind: 'audio', text: undefined, mediaId: 'media-1' }))
    expect(messenger.sent[0].text).toContain("can't listen to voice notes")
    expect(model.calls).toHaveLength(0)
  })

  it('transcribes voice notes and marks them for Claude', async () => {
    const { handle, model } = setup([text('Sure!')], {
      transcriber: { transcribe: async () => 'quiero una cita el sábado' },
    })
    await handle(msg('', undefined, { kind: 'audio', text: undefined, mediaId: 'media-1' }))
    expect(model.calls[0].messages.at(-1)).toEqual({ role: 'user', content: '[voice note] quiero una cita el sábado' })
  })

  it('sends photos to Claude as images with the caption', async () => {
    const { handle, model } = setup([text('That looks like a chipped tooth.')], {
      messenger: {
        sent: [],
        async sendText() {},
        async markRead() {},
        async downloadMedia() {
          return { data: Buffer.from('jpeg'), mimeType: 'image/jpeg' }
        },
      } as never,
    })
    await handle(msg('', undefined, { kind: 'image', text: 'my tooth broke', mediaId: 'img-1' }))
    const content = model.calls[0].messages.at(-1)!.content as { type: string }[]
    expect(content.map((b) => b.type)).toEqual(['image', 'text'])
  })

  it('apologizes instead of going silent when Claude fails', async () => {
    const { handle, messenger } = setup([]) // the fake model throws when it has no replies
    await handle(msg('hello'))
    expect(messenger.sent[0].text).toContain('something went wrong')
  })

  it('keeps messages from one customer in order', async () => {
    const { handle, messenger } = setup([text('first'), text('second')])
    await Promise.all([handle(msg('a')), handle(msg('b'))])
    expect(messenger.sent.map((s) => s.text)).toEqual(['first', 'second'])
  })
})

describe('formatting', () => {
  it('converts Markdown bold and drops headings', () => {
    expect(toWhatsApp('## Hours\n**Monday** to Friday')).toBe('Hours\n*Monday* to Friday')
  })

  it('splits long messages under the WhatsApp limit', () => {
    const parts = splitMessage('word. '.repeat(1500))
    expect(parts.length).toBeGreaterThan(1)
    expect(parts.every((p) => p.length <= 4000)).toBe(true)
  })

  it('repairs history so roles alternate and start with the user', () => {
    expect(
      normalizeHistory([
        { role: 'assistant', content: 'stray' },
        { role: 'user', content: 'a' },
        { role: 'user', content: 'b' },
        { role: 'assistant', content: 'c' },
      ]),
    ).toEqual([
      { role: 'user', content: 'a\nb' },
      { role: 'assistant', content: 'c' },
    ])
  })
})
