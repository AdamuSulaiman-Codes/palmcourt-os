# Palmcourt OS

An AI-powered operations platform for a hotel and restaurant — built as a working demo.

One property, one database, three front doors: the **dashboard**, a **WhatsApp AI concierge**, and an **AI phone agent** — all sharing the same booking / ordering / customer tool layer.

## What's inside

- **Hotel & rooms** — room inventory, live availability (double-booking guard), reservation lifecycle (pending → confirmed → checked in → checked out / cancelled), room status board, calendar.
- **Restaurant** — menu management, kitchen order board (new → preparing → ready → served), table map + table reservations with conflict checks.
- **Customers** — one profile per guest, auto-linked from WhatsApp, phone calls, hotel stays and dining orders, with a unified timeline and spend stats.
- **WhatsApp AI concierge** — inbox with conversation threads, AI/human mode, human takeover, staff replies, and a built-in guest simulator. The agent books rooms, takes food orders, reserves tables, answers FAQs, tracks order status and hands off to staff. Speaks **English, Hausa, Igbo, Yoruba and Nigerian Pidgin** — it detects the guest's language and mirrors it.
- **AI phone agent** — simulated call console with live transcript, summaries, outcomes and a real webhook endpoint for Vapi / Retell / Twilio. Same brain and same tools as WhatsApp.
- **Social studio** — AI-generated Instagram/TikTok captions, hashtags and post visuals, approval → scheduling → publishing (simulated metrics), plus reach / engagement analytics.
- **Team & roles** — employee directory, logins with roles (admin / manager / staff), audit trail of every change.
- **Admin dashboard** — occupancy, revenue, arrivals/departures, live orders, AI channel status, weekly revenue chart, top dishes and recent activity.

## Quick start

Requires **[Bun](https://bun.sh)** (v1.3+).

```bash
bun install
bun run dev        # builds the frontend, seeds the database, starts http://localhost:3000
```

Other scripts:

```bash
bun run build      # build web/ -> dist/
bun run start      # run the server (expects dist/ built)
bun test           # 33 API, agent-journey and multilingual tests
bun run typecheck  # tsc --noEmit
```

Environment variables (all optional — the demo runs with none):

```bash
PORT=3000
DB_PATH=./data/app.db            # use :memory: for throwaway runs
LLM_API_KEY=                     # optional OpenAI-compatible key for richer fallback replies
LLM_BASE_URL=https://api.openai.com/v1
LLM_MODEL=gpt-4o-mini
WHATSAPP_TOKEN=                  # Meta Cloud API token to send real WhatsApp replies
WHATSAPP_PHONE_NUMBER_ID=
WHATSAPP_VERIFY_TOKEN=palmcourt-demo
VOICE_PROVIDER_API_KEY=          # shows "Connected" on the settings page when set
```

## Demo accounts

Password for all three: `demo1234`

| Role    | Email                   | Access                                             |
| ------- | ----------------------- | -------------------------------------------------- |
| Admin   | `admin@palmcourt.demo`  | Everything, including adding/editing staff & rooms |
| Manager | `manager@palmcourt.demo`| Operations + rooms/menu/settings, no staff editing |
| Staff   | `staff@palmcourt.demo`  | Hotel, restaurant, customers, inbox, calls, social |

## 3-minute demo script

1. **Dashboard** — occupancy, today's revenue split, arrivals, live orders, AI takeovers, weekly chart.
2. **WhatsApp inbox** (`#/inbox`) — open **Ada Obi**, send *"I'd like to book a room this weekend for 2"* → pick a room → booking confirmed. Try *"I want to order food" → "2 jollof rice and 1 chapman" → "takeaway" → "yes"*. Then open **Grace Eze** (human mode) to see the take-over desk and reply as staff.
3. **Phone agent** (`#/calls`) — **Start demo call** → *"Hi, I'd like to book a room for tomorrow for 2 nights"* → *"deluxe"* → *"2"* → *"1"* → gives name → call ends with a **Booked** summary and reference.
4. **Hotel** (`#/hotel`) — the booking from the call appears in Reservations; create a new reservation and check availability/status actions.
5. **Restaurant** (`#/restaurant`) — the WhatsApp food order appears in the **New** column; advance it through the kitchen board. Browse Menu and Tables.
6. **Social studio** (`#/social`) — **Generate post** → **Suggest ideas** → **Generate content** → preview → **Send for approval** → **Approve** → **Publish now**; watch analytics update.
7. **Customers** (`#/customers`) — the new guest and their booking/order timeline. **Team** (`#/staff`) and **Settings** (`#/settings`) show roles, audit log, FAQ knowledge and integration status.

## Architecture

```
web/                     React 19 SPA (built with Bun.build, no framework)
  pages/                 Dashboard, Hotel, Restaurant, Customers, Inbox, Calls, Social, Staff, Settings
  components/ui.tsx      Shared UI kit (cards, drawer, tabs, pills, toasts)
  lib/api.ts             Fetch wrapper + formatters
  styles.css             Design tokens + component styles
src/
  server.ts              Bun.serve — API router + static dist/ + social scheduler tick
  db.ts                  SQLite schema + demo seed (bun:sqlite)
  tools.ts               Shared tool layer: availability, reservations, orders, tables, customers, dashboard
  auth.ts                Argon2id password hashing, session tokens, role checks
  http.ts                Tiny typed router with auth/role guards
  agent/
    brain.ts             Stateful concierge (intent + slot filling + tool calls, works without an LLM key)
    whatsapp.ts          Meta Cloud API webhook parsing, inbound pipeline, best-effort send
    voice.ts             Call session state, transcript, summary/outcome, Vapi/Retell-style webhook
    llm.ts               Optional OpenAI-compatible adapter (fallback replies only)
  routes/                hotel, restaurant, customers, staff, dashboard, inbox, whatsapp, calls, social, settings
  social/generator.ts    Content templates, SVG post visuals, simulated metrics, scheduler
  tests/                 ops.test.ts · agents.test.ts · social.test.ts (isolated in-memory/temp DBs)
```

**Why one tool layer:** the dashboard, WhatsApp agent and voice agent all call `src/tools.ts`. Availability, pricing, customer linking, audit logging and double-booking rules live in exactly one place, so the three surfaces can never disagree about room 201.

**AI design:** the concierge is a deterministic state machine with tolerant slot parsing (natural dates, quantities, room types, times) and a tool-calling boundary. It needs no API key and is predictable for demos. If `LLM_API_KEY` is set, it is used only for free-form fallback replies and optional caption polish. The state and tool calls are persisted per conversation/call, so human takeover resumes cleanly.

**Languages & conversational intelligence (no API key):** `src/agent/lang.ts` adds language detection (Hausa/Igbo/Yoruba/Pidgin/English + explicit "speak yoruba" switches), a canonicalisation layer that maps local-language phrases onto the English slot parsers, and a reply-localisation layer (prompts, confirmations, FAQs). This means a guest can write "Ẹ káàbọ̀, mo fẹ́ yàrá fún orù méjì, ọ̀la" and complete a booking in Yoruba, or "Sannu, ina son daki" in Hausa. The food flow understands edits like "make it 5", "i want 6 small chops", "remove one", "add one more chapman", "change the jollof to 1", "what's the total?", "cancel", plus price/availability/help questions without losing the cart. Add an LLM key later and it slots in as the polish/fallback layer on top of this — the journeys stay reliable with or without it.

## Connecting real channels

- **WhatsApp Business (Meta Cloud API)** — set `WHATSAPP_TOKEN`, `WHATSAPP_PHONE_NUMBER_ID` and `WHATSAPP_VERIFY_TOKEN`; point the WhatsApp webhook to `https://<your-host>/api/whatsapp/webhook`. Verification (`GET`) and messages (`POST`) are implemented; outbound replies go through the Graph API when credentials exist, otherwise they are logged.
- **Voice (Vapi / Retell / Twilio)** — point provider webhooks at `https://<your-host>/api/voice/webhook`. Supported: Vapi-style `assistant-request`, `tool-calls`, `end-of-call-report`, Retell-style call lifecycle summaries, and a simple `{ "type": "tool-call", name, arguments }` shape. Tools exposed: `check_room_availability`, `create_reservation`, `get_menu`, `create_order`, `check_table_availability`, `create_table_reservation`.
- **Social publishing** — the publisher is simulated by design (Meta/TikTok posting APIs require app review). Approving and scheduling, the scheduler tick, publish-now and metrics/analytics are all real; swap `routes/social.ts` publish handlers for Graph/TikTok Content Posting API calls once approved.

## Demo limitations

- Data resets: delete `data/app.db` to re-seed.
- Publishing, WhatsApp delivery and voice calls are simulated/logged unless provider credentials are supplied.
- Password reset and multi-property support are not included; sessions expire after 7 days.
