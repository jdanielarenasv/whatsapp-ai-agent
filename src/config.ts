import { z } from 'zod'

const optional = z
  .string()
  .optional()
  .transform((v) => (v?.trim() ? v.trim() : undefined))

const required = () => z.string({ error: 'is required' }).trim().min(1, 'is required')

const schema = z
  .object({
    ANTHROPIC_API_KEY: required(),
    ANTHROPIC_MODEL: z.string().default('claude-haiku-5-5'),
    WHATSAPP_TOKEN: required(),
    WHATSAPP_PHONE_NUMBER_ID: required(),
    WHATSAPP_VERIFY_TOKEN: required().min(8, 'must be at least 8 characters'),
    WHATSAPP_APP_SECRET: required(),
    GRAPH_API_VERSION: z.string().default('v27.0'),
    OWNER_PHONE: optional.transform((v) => v?.replace(/\D/g, '')),
    SUPABASE_URL: optional,
    SUPABASE_SERVICE_ROLE_KEY: optional,
    TRANSCRIBE_API_KEY: optional,
    TRANSCRIBE_BASE_URL: z.string().default('https://api.openai.com/v1'),
    TRANSCRIBE_MODEL: z.string().default('whisper-1'),
    PORT: z.coerce.number().int().positive().default(3000),
  })
  .refine((c) => Boolean(c.SUPABASE_URL) === Boolean(c.SUPABASE_SERVICE_ROLE_KEY), {
    message: 'Set both SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY, or neither',
  })

export type Config = z.infer<typeof schema>

export function loadConfig(env: Record<string, string | undefined> = process.env): Config {
  const result = schema.safeParse(env)
  if (!result.success) {
    const lines = result.error.issues.map((i) => `  ${i.path.join('.') || 'config'}: ${i.message}`)
    throw new Error(`Invalid configuration. Check your .env file:\n${lines.join('\n')}`)
  }
  return result.data
}
