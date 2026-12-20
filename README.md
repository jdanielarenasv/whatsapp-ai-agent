# whatsapp-ai-agent

**An open-source WhatsApp assistant built with Claude. It answers customers, books real appointments, understands voice notes and photos, and hands the chat to a person when it should.**

![Example conversation with the agent and the tool calls behind it](demo.png)

Most WhatsApp bots are either rigid menus or a language model with no guardrails that invents prices and times. This one sits in between. Claude talks naturally, but every booking goes through tools that check your real opening hours and calendar. When a question is out of scope, the agent stops and alerts you.

It is a small codebase you can read in an afternoon: TypeScript, [Hono](https://hono.dev), the official Anthropic SDK and the WhatsApp Cloud API. No bot platform, no monthly fee beyond the API usage.

## What it does

- **Natural conversation in the customer's language**, with short WhatsApp-style replies.
- **Real availability and bookings** through `check_availability` and `book_appointment`. The slot is re-checked when booking, and a unique index in Postgres stops double bookings.
- **Voice notes** transcribed with any OpenAI-compatible API (OpenAI, Groq and others).
- **Photos** sent to Claude as images, with their caption.
- **Human handoff**: `handoff_to_human` pauses the bot for that customer and sends you a WhatsApp alert. You reply from your phone with `/reply` and give the chat back with `/bot on`.
- **Production details handled**: webhook signature verification, duplicate delivery protection, one-at-a-time processing per customer, long message splitting, Markdown converted to WhatsApp formatting, and prompt caching for the business instructions.
- **Storage your way**: in memory for development, or Supabase with Row Level Security enabled.

## How it works

```mermaid
flowchart LR
  C[Customer on WhatsApp] -->|message| M[Meta Cloud API]
  M -->|signed webhook| W[/webhook\nverify signature\nskip duplicates\nqueue per customer/]
  W --> A[Agent loop\nClaude + tools]
  A -->|check_availability\nbook_appointment| S[(Supabase\nchats · appointments)]
  A -->|handoff_to_human| O[Owner's WhatsApp]
  W -.->|voice note| T[Transcription API]
  A -->|reply| M
```

| Path | What lives there |
|---|---|
| `business.md` | Everything the assistant knows: tone, address, prices, rules. Edit this first. |
| `src/business.ts` | Opening hours, slot length, services, time zone. |
| `src/core/` | The agent loop, tools, availability rules and message handler. No HTTP or database code. |
| `src/whatsapp/` | Webhook parsing, signature check and the Cloud API client. |
| `src/stores/` | Memory and Supabase storage behind one interface. |
| `supabase/migrations/` | Tables with RLS enabled. |

## Try it in your terminal (2 minutes)

You only need a [Claude API key](https://platform.claude.com/settings/keys) and Node.js 22 or newer.

```bash
git clone https://github.com/jdanielarenasv/whatsapp-ai-agent
cd whatsapp-ai-agent
npm install
ANTHROPIC_API_KEY=sk-ant-... npm run chat
```

Ask for a cleaning on Saturday, change your mind, ask about insurance. Type `/appointments` to see what was booked.

## Connect it to WhatsApp

1. **Create the Meta app.** In [Meta for Developers](https://developers.facebook.com/apps), create a Business app and add the WhatsApp product. In *WhatsApp > API Setup* you get a test number, its **Phone number ID** and a temporary access token.
2. **Configure.** `cp .env.example .env` and fill in `ANTHROPIC_API_KEY`, `WHATSAPP_TOKEN`, `WHATSAPP_PHONE_NUMBER_ID`, the **App secret** (*App settings > Basic*) and a `WHATSAPP_VERIFY_TOKEN` of your choice. Put your own number in `OWNER_PHONE`.
3. **Run and expose it.** `npm run dev`, then open a tunnel such as `cloudflared tunnel --url http://localhost:3000` or `ngrok http 3000`.
4. **Register the webhook.** In *WhatsApp > Configuration*, set the callback URL to `https://your-tunnel/webhook`, paste the same verify token, and subscribe to the **messages** field.
5. **Send a message** to the test number from your phone.

For production, create a permanent token with a System User in Business Settings and deploy the Docker image to any host that keeps a process running, such as Railway, Render or Fly.io.

```bash
docker build -t whatsapp-ai-agent .
docker run --env-file .env -p 3000:3000 whatsapp-ai-agent
```

### Keep data in Supabase

Run `supabase/migrations/20261220000000_whatsapp_agent.sql` in your project (SQL editor or `supabase db push`), then set `SUPABASE_URL` and `SUPABASE_SERVICE_ROLE_KEY`. The key stays on the server. RLS is enabled on every table with no policies, so your public anon key cannot read customer chats.

### Understand voice notes

Set `TRANSCRIBE_API_KEY`. It defaults to OpenAI's `whisper-1`. For Groq, also set `TRANSCRIBE_BASE_URL=https://api.groq.com/openai/v1` and `TRANSCRIBE_MODEL=whisper-large-v3-turbo`. Without a key, the agent politely asks customers to type.

## Make it yours

1. Rewrite `business.md` for your business. Keep it factual: Claude is told never to invent prices or availability.
2. Set hours, services and time zone in `src/business.ts`.
3. Translate the three fallback messages in `defaultTexts` (`src/core/handler.ts`) if your customers don't speak English.
4. The model defaults to `claude-haiku-5-5`, which is fast and inexpensive for chat. Set `ANTHROPIC_MODEL=claude-sonnet-5-5` for more complex conversations.

To add a capability, such as checking an order status, add a tool in `src/core/tools.ts` and a test in `test/agent.test.ts`.

## Owner commands

Send these from `OWNER_PHONE` to the business number:

| Command | Effect |
|---|---|
| `/reply 51987654321 Your message` | Sends your message to that customer and keeps the bot paused |
| `/bot on 51987654321` | Gives the conversation back to the assistant |
| `/bot off 51987654321` | Pauses the assistant for that customer |

## Development

```bash
npm test          # 23 tests; Claude and WhatsApp are faked, no API calls
npm run typecheck
npm run build && npm start
```

CI runs the tests on Node 22 and 24 and scans the repo with [vibe-audit](https://github.com/jdanielarenasv/vibe-audit).

## Limits worth knowing

- WhatsApp only lets businesses send free-form messages within 24 hours of the customer's last message. Reminders after that need approved templates, which this project does not send yet.
- The memory store forgets everything on restart. Use Supabase for anything real.
- Background processing assumes a long-running server. On serverless platforms, pass your runtime's `waitUntil` to `createApp`.

## Need this for your business?

I'm Daniel Arenas, a senior full-stack and AI engineer. I set up and customize WhatsApp assistants like this one: your services, your calendar, your tone, connected to the tools you already use.

- [WhatsApp AI chatbot for your business on Fiverr](https://www.fiverr.com/danielarenas675/build-a-whatsapp-ai-chatbot-for-your-business)
- Portfolio and case studies: [jdanielarenasv.github.io](https://jdanielarenasv.github.io)

## License

MIT
