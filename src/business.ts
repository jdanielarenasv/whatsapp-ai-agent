/**
 * Everything specific to one business lives here and in business.md.
 * Change these values to adapt the agent to a new client.
 */
export interface BusinessConfig {
  name: string
  timeZone: string
  /** Length of one appointment slot in minutes. */
  slotMinutes: number
  /** Opening hours per weekday (0 = Sunday). Missing days are closed. */
  hours: Partial<Record<0 | 1 | 2 | 3 | 4 | 5 | 6, [open: string, close: string]>>
  services: string[]
  /** How many days ahead customers can book. */
  bookingWindowDays: number
}

export const business: BusinessConfig = {
  name: 'Bright Smile Dental',
  timeZone: 'America/Lima',
  slotMinutes: 30,
  hours: {
    1: ['09:00', '18:00'],
    2: ['09:00', '18:00'],
    3: ['09:00', '18:00'],
    4: ['09:00', '18:00'],
    5: ['09:00', '18:00'],
    6: ['09:00', '13:00'],
  },
  services: ['Checkup and cleaning', 'Whitening', 'Filling', 'Orthodontics consultation', 'Emergency visit'],
  bookingWindowDays: 30,
}
