# Palmcourt OS — Build Contract

Repo: `/Users/adamusulaimanmuhammad/Documents/Random Collabs/Automation_stuff`

Palmcourt OS is a demo operations platform for a hotel + restaurant: AI WhatsApp concierge, AI phone agent, hotel reservations, restaurant menu/orders/table reservations, customers, staff + roles, admin dashboard, and social content studio (Instagram/TikTok).

**Stack:** Bun 1.4 (single process server), `bun:sqlite`, TypeScript, React 19 + TSX built with `Bun.build`, lucide-react icons. No Tailwind, no other frameworks. Never use npm/npx.

**Run:** `bun run build` (builds web → `dist/`), `bun run src/server.ts` (port 3000, seeds `data/app.db`), `bun test`, `bunx tsc --noEmit`.

## Foundation files (READ THESE FIRST — owned by the lead, do not edit)

- `src/db.ts` — schema, `db`, `queryAll`, `queryOne`, `run`, `addAudit`, `seedDatabase`, `safeParse` is in tools.
- `src/util.ts` — `today`, `nowIso`, `addDays`, `isoDate`, `nightsBetween`, `makeCode`, `formatMoney`.
- `src/types.ts` — shared row/user interfaces.
- `src/http.ts` — `Router` (`router.get/post/patch/delete(path, handler, { public?, roles? })`), `Ctx` (`{ req, url, params, user, body() }`), `HttpError`, `bad(msg, status?)`, `json(data, status?)`. All routes are auth-protected by default; pass `{ public: true }` for webhooks. Return plain objects or a `Response`; throwing `HttpError`/`bad()` returns `{ error }` JSON.
- `src/auth.ts` — `login`, `logout`, `hashPassword`, `verifyPassword`, `requireRole`, `actorName`, `publicUser`.
- `src/tools.ts` — **the shared business layer. Use these; do not re-implement DB logic in routes.** Exports:
  - Rooms/hotel: `listRooms`, `getRoomById`, `getRoomByNumber`, `getRoomsWithAvailability(checkIn?, checkOut?, guests?)`, `findAvailableRooms(checkIn, checkOut, guests)`, `createReservation(input)`, `getReservation(id)`, `listReservations({status?,q?,limit?})`, `updateReservation(id, patch, actor)`, `createRoom`, `updateRoom`, `setRoomStatus`.
  - Restaurant: `getMenu()` (categories with `items`), `createMenuItem`, `updateMenuItem`, `createMenuCategory`, `createOrder(input)`, `getOrder(id)`, `listOrders({status?,q?,date?,limit?})`, `updateOrderStatus(id, status, actor)`, `listTables()`, `checkTableAvailability(date, time, partySize)`, `createTableReservation(input)`, `getTableReservation(id)`, `listTableReservations({date?,status?,limit?})`, `updateTableReservation(id, patch, actor)`.
  - Customers: `upsertCustomer({name,phone,email})`, `listCustomers(q?)`, `getCustomerProfile(id)` (returns `{ customer, stats, reservations, orders, tableReservations, conversations, calls, timeline }`), `updateCustomer(id, patch, actor)`.
  - Knowledge: `lookupFaq(text)`, `safeParse(s)`.
  - Dashboard: `getDashboardOverview()`.
  - `addAudit(actor, action, entity?, entityId?, detail?)` from db.
- `src/server.ts` — imports route modules and registers them. It expects exactly these exports:
  `routes/{auth,hotel,restaurant,customers,staff,dashboard,inbox,whatsapp,calls,social,settings}.ts` each exporting `registerX(router: Router)`, and `social/generator.ts` exporting `tickSocialScheduler()`.
  **Do NOT edit `src/server.ts`.**

## Frontend foundation (READ, do not edit: `web/styles.css`, `web/components/ui.tsx`, `web/app.tsx`, `web/lib/api.ts`, `web/pages/Login.tsx`)

- `web/lib/api.ts`: `api(path, {method, body})`, `get`, `post`, `patch`, `del`, `fmtMoney`, `fmtMoneyShort`, `fmtDate`, `fmtTime`, `timeAgo`, `titleCase`. Sends auth token from `localStorage` (`pc_token`).
- `web/components/ui.tsx` exports: `PageHead({title, subtitle, actions})`, `Card({title, subtitle, actions, children, className, bodyClass, noPad})`, `Button({variant: primary|secondary|ghost|danger|amber, size?: "sm"})`, `Badge`, `StatusPill({status})`, `Field`, `Input`, `Select`, `Textarea`, `Modal({open, onClose, title, subtitle, children, footer, wide})` (right-side drawer), `Tabs({tabs, active, onChange})`, `EmptyState`, `Loading`, `ErrorNote`, `StatCard`, `Avatar`, `toast(message, tone?)`, `useAsync(loader, deps)`.
- CSS classes available: `grid grid-2 grid-3 grid-4 grid-2-1 grid-1-2`, `stack stack-sm row row-wrap between`, `card card-pad card-head card-body card-title card-sub`, `table-wrap table`, `btn ...`, `pill pill-*`, `form-grid span-2`, `tabs tab`, `inbox-layout convo-list convo-item chat-col chat-head chat-body bubble-row bubble bubble-meta chat-input`, `kanban kanban-col kanban-head order-card`, `menu-grid menu-item-card`, `social-preview`, `divider`, `list-item`, `banner`, `muted small semibold right nowrap truncate display`, `mt-8 mt-16 mt-24 mb-16`, `stat-card`, `avatar-lg`.
- Pages are hash-routed: `#/` Dashboard, `#/hotel`, `#/restaurant`, `#/customers`, `#/inbox`, `#/calls`, `#/social`, `#/staff`, `#/settings`. Pages default-export a component with no props. Navigate with `<a href="#/hotel">` or `location.hash = "#/inbox"`.
- Currency is Naira (₦). Dates `YYYY-MM-DD`; times `HH:MM` (24h). Statuses are snake_case strings rendered with `StatusPill`.

## API surface (must match exactly)

### Auth (already built in src/routes/auth.ts)
`POST /api/auth/login {email,password}` → `{token,user}`; `GET /api/auth/me` → `{user}`; `POST /api/auth/logout`; `GET /api/health`.
Demo accounts (password `demo1234`): `admin@palmcourt.demo` (admin), `manager@palmcourt.demo` (manager), `staff@palmcourt.demo` (staff).
Roles: admin (everything), manager (everything except staff create/edit), staff (operations: hotel/restaurant/customers/inbox/calls/social). `requireRole(ctx.user, ["admin"])` for admin-only routes.

### Ops backend — files owned: `src/routes/{hotel,restaurant,customers,staff,dashboard,settings}.ts`, tests in `src/tests/ops.test.ts`
All handlers use ctx.user for actor name (`ctx.user?.name || "system"`). Validate with `bad()`.

**hotel.ts** (`registerHotel`) — all roles unless noted:
- `GET /api/hotel/rooms?check_in&check_out&guests` → `{ rooms: getRoomsWithAvailability(...) }`
- `POST /api/hotel/rooms` admin/manager → `createRoom(body)` → 201 `{ room }`
- `PATCH /api/hotel/rooms/:id` admin/manager → `updateRoom(id, body)` → `{ room }`
- `GET /api/hotel/availability?check_in&check_out&guests` → missing params → 400; → `{ rooms: findAvailableRooms(...) }`
- `GET /api/hotel/reservations?status&q` → `{ reservations }`
- `POST /api/hotel/reservations` → 201 `{ reservation }`; body = CreateReservationInput with `source` default `"dashboard"`.
- `GET /api/hotel/reservations/:id` → `{ reservation }` (404)
- `PATCH /api/hotel/reservations/:id` → `updateReservation(id, body, actor)` → `{ reservation }`
- `GET /api/hotel/calendar?month=YYYY-MM` → `{ reservations }` (reservations whose stay overlaps that month, with room info; default current month)

**restaurant.ts** (`registerRestaurant`):
- `GET /api/restaurant/menu` → `{ categories }` from `getMenu()`
- `POST /api/restaurant/menu/categories` admin/manager → 201 `{ category }`
- `POST /api/restaurant/menu/items` admin/manager → 201 `{ item }`
- `PATCH /api/restaurant/menu/items/:id` admin/manager → `{ item }`
- `GET /api/restaurant/tables` → `{ tables: listTables() }`
- `GET /api/restaurant/table-availability?date&time&party_size` → `{ tables: checkTableAvailability(date,time,Number(party_size||2)) }`
- `GET /api/restaurant/orders?status&q&date` → `{ orders }`
- `POST /api/restaurant/orders` → 201 `{ order }`; body CreateOrderInput; default `source: "dashboard"`.
- `GET /api/restaurant/orders/:id` → `{ order }`
- `PATCH /api/restaurant/orders/:id` `{status}` → `{ order }` via `updateOrderStatus`
- `GET /api/restaurant/table-reservations?date&status` → `{ reservations }`
- `POST /api/restaurant/table-reservations` → 201 `{ reservation }`; default source dashboard.
- `PATCH /api/restaurant/table-reservations/:id` → `{ reservation }`

**customers.ts** (`registerCustomers`):
- `GET /api/customers?q` → `{ customers: listCustomers(q) }`
- `GET /api/customers/:id` → `{ profile }` (404 if missing)
- `POST /api/customers` `{name, phone, email, notes, tags}` → 201 `{ customer }` (upsertCustomer then return the customer row)
- `PATCH /api/customers/:id` → `{ customer }`

**staff.ts** (`registerStaff`):
- `GET /api/staff` (admin/manager) → `{ employees }` each row with attached `login: { user_id, email, role, active } | null` (join users on employee_id)
- `POST /api/staff` admin only → body `{name, role (job title), department, phone, email, shift, notes?, login_role?: "admin"|"manager"|"staff"|"none", password?}`. Creates employee; if `login_role` is admin/manager/staff, creates a user (hash password with `hashPassword(password || "demo1234")`, unique email check → 409). Returns 201 `{ employee }` (with login).
- `PATCH /api/staff/:id` admin only → patch employee fields (`name, role, department, phone, email, shift, status, notes`) and optional `login_role`/`login_active` updates the linked user. Returns `{ employee }`.
- `GET /api/audit?limit` (admin/manager) → `{ entries }` latest audit_log rows desc, `detail` parsed with `safeParse`.

**dashboard.ts** (`registerDashboard`):
- `GET /api/dashboard/overview` → `getDashboardOverview()` directly.

**settings.ts** (`registerSettings`):
- `GET /api/settings/faqs` → `{ faqs }`; `POST /api/settings/faqs` admin/manager `{question, answer, keywords}` → 201 `{ faq }`; `PATCH /api/settings/faqs/:id`; `DELETE /api/settings/faqs/:id` → `{ ok: true }`. Audit actions `settings.faq.*`.
- `GET /api/settings/business` → `{ business: { name: "Palmcourt Hotel & Kitchen", address: "14 Adeola Odeku Street, Victoria Island, Lagos", phone: "+234 803 111 2202", whatsapp: "+234 803 111 2200", email: "hello@palmcourt.demo", currency: "NGN", check_in: "14:00", check_out: "12:00", restaurant_hours: "Breakfast 6:30–11:00, Lunch 12:00–16:00, Dinner 18:30–22:30", room_service_until: "22:00" } }`
- `GET /api/settings/integrations` (admin/manager) → `{ whatsapp: { webhook: "/api/whatsapp/webhook", configured: Boolean(process.env.WHATSAPP_TOKEN && process.env.WHATSAPP_PHONE_NUMBER_ID) }, voice: { webhook: "/api/voice/webhook", configured: Boolean(process.env.VOICE_PROVIDER_API_KEY) }, llm: { configured: Boolean(process.env.LLM_API_KEY || process.env.OPENAI_API_KEY), model: process.env.LLM_MODEL || "gpt-4o-mini" } }`

### AI agents backend — files owned: `src/agent/{llm,brain,whatsapp,voice}.ts`, `src/routes/{inbox,whatsapp,calls}.ts`, tests in `src/tests/agents.test.ts`

**llm.ts** (optional external LLM, never required):
- `llmAvailable(): boolean` — true when `LLM_API_KEY` or `OPENAI_API_KEY` env exists.
- `llmText(system: string, user: string): Promise<string | null>` — OpenAI-compatible chat completions `POST ${LLM_BASE_URL||"https://api.openai.com/v1"}/chat/completions`, model `LLM_MODEL||"gpt-4o-mini"`, 8s AbortSignal timeout, returns content string or null on any failure.
- `llmJson<T>(system: string, user: string): Promise<T | null>` — asks for strict JSON, parses (strip code fences), null on failure.

**brain.ts** — deterministic, stateful concierge with tool calls; the heart of the demo. Export:
```ts
export interface BrainInput {
  text: string;                       // latest customer message/utterance
  state: Record<string, any>;         // conversation/call state JSON (persisted by caller)
  history?: { sender: string; content: string }[];
  channel: "whatsapp" | "voice";
  customer?: { name?: string | null; phone?: string | null; customer_id?: number | null };
  onToolCall?: (name: string, args: any, result: any) => void;
}
export interface BrainResult {
  reply: string;                      // natural response, channel-appropriate
  state: Record<string, any>;         // updated state to persist
  handoff?: boolean;                  // true → caller should switch conversation to human
  handoffReason?: string;
  toolCalls?: { name: string; args: any; result: any }[];
  outcome?: "booked" | "order" | "table_booked" | "info" | "transferred"; // for voice call summary
}
export async function respond(input: BrainInput): Promise<BrainResult>;
export function greeting(channel: "whatsapp" | "voice"): string;
```
Must handle these journeys reliably with natural-ish copy, tool calls via `src/tools.ts`, slot-filling in `state` (e.g. `state.flow = { type: "hotel"|"food"|"table", stage, ...slots }`), tolerant parsing, and graceful intent switching:
1. **Room booking**: understand "book a room", dates in natural language ("today", "tonight", "tomorrow", "this weekend", "Friday to Sunday", "20th to 22nd", "Dec 20 to Dec 22", "for 2 nights", "for 3 guests"), guests, room type mentions (standard/deluxe/suite/family) or "any room". Ask for missing slots one at a time. Call `findAvailableRooms(checkIn, checkOut, guests)`; if none, say so and suggest next available dates or different type; if rooms, present up to 3 options with room number, type, `fmtMoney`-style ₦ price per night and total (nights). On selection (number, "first", room number, or type) ask for guest name if unknown (phone comes from `customer.phone`, or state.phone). Then `createReservation({room_id, guest_name, phone, check_in, check_out, guests, source: channel, notes})` and confirm with code, room, dates, total. For voice: say confirmation will be sent by WhatsApp. Track `state.lastBooking = { code, room, check_in, check_out, total }` and set result `outcome: "booked"`.
2. **Food ordering**: show menu summary when asked ("menu", "food", "order food", "eat"). Parse orders like "2 jollof rice and 1 chapman", "suya platter, zobo", "pounded yam", matching item names fuzzily (use `getMenu()` items; word overlap/contains). If item unavailable say so. Then ask fulfillment: dine-in / takeaway / room service (if room service ask room number). Ask name if unknown. Confirm with line items + total; on confirmation ("yes", "confirm", "that's all", "place it") call `createOrder({ customer: { name, phone }, type, room_number, items: [{item_id, qty}], notes, source: channel })`, confirm code + total + rough prep time (`max prep_minutes`), set `state.lastOrder = { code, total }`, outcome `"order"`.
3. **Table reservation**: "book a table", "reserve a table", "dinner for 4 tomorrow at 7pm". Slot-fill date, time (24h `HH:MM`), party size, name. Call `checkTableAvailability(date, time, party)`; call `createTableReservation({name, phone, date, time, party_size, notes, source: channel})` (tools auto-pick a fitting table) → confirm code, table name, date/time. Outcome `"table_booked"`.
4. **FAQ / info**: rates ("how much is a room"), check-in/out times, wifi, parking, restaurant hours, breakfast, policies → `lookupFaq` and/or live rates. Answer from `getMenu`, `listRooms` rates.
5. **Order status**: "where is my order", "order status" → latest order for customer phone via `listOrders({q?, limit})` filter `customer_phone`/customer_id → report status; or lastOrder from state.
6. **Human handoff**: text matches human/agent/person/manager/speak to someone/complaint/refund/emergency → `{ reply: "I'm connecting you with a member of our team now — someone will reply here shortly.", handoff: true, handoffReason: <short reason> }`.
7. **Fallback**: if `llmAvailable()` use `llmText` with a concise system prompt about Palmcourt (hotel + restaurant + services) for a helpful reply; otherwise reply briefly listing what it can do (book room, order food, reserve table, answer questions, connect to team). When an LLM key exists you MAY use it, but all slot-filling/tool journeys above MUST work without any API key.
State must always be JSON-serializable. Keep replies concise (WhatsApp: a few lines, no markdown tables; voice: 1–2 short spoken sentences, no bullet lists/emoji). Never invent reservations/orders — only confirm after the tool returned success. Handle tool errors (`bad()` throws HttpError) by replying with the error message and offering alternatives.

**whatsapp.ts** exports:
- `verifyWebhook(req: Request, url: URL): Response` — Meta GET verification: `hub.mode=subscribe` and `hub.verify_token === (process.env.WHATSAPP_VERIFY_TOKEN || "palmcourt-demo")` → return plain text `hub.challenge` (200), else 403.
- `parseMetaWebhook(body: any): { from: string; name?: string; text: string; id?: string }[]` — extract from Meta Cloud API shape `entry[].changes[].value.messages[]` (text body; skip non-text) + `contacts[].profile.name`; also tolerate a simple body `{ from, name, message }`.
- `sendWhatsappText(to: string, text: string): Promise<boolean>` — if `WHATSAPP_TOKEN` and `WHATSAPP_PHONE_NUMBER_ID` are set, POST to `https://graph.facebook.com/v21.0/${id}/messages`; otherwise log `[whatsapp:out]` and return false. Never throw.
- `handleIncomingWhatsapp({ from, name?, text }): Promise<{ conversation: any; messages: any[]; reply: string | null; handoff: boolean }>` — find/create `conversations` row (`channel='whatsapp'`, `contact=from`); link/create customer via `upsertCustomer` (phone=from, name=name || existing || "WhatsApp guest") and set `customer_id` on conversation; insert customer message; if `conversation.status === "human"` don't invoke AI (reply null); else call `respond()` with persisted `agent_state`, history (last 20 messages), customer; insert AI reply as sender `ai`; if result.handoff set conversation status `human`, `handoff_reason`; persist `agent_state`; update `last_message_at`; call `sendWhatsappText` (best-effort). If conversation status `closed`, reopen to `ai` on new inbound. Return `{ conversation, messages, reply, handoff }` (messages = full thread asc). System messages sender `system` are fine for handoff notices.
- Helper `getConversationWithMessages(id)` maybe exported for routes.

**voice.ts** exports:
- `handleVoiceTurn(input: { call_id?: number | null; caller?: string | null; utterance?: string | null }): Promise<{ call: any; reply: string; done: boolean }>` — manages a call row in `calls` as the session: on new call create row `{ caller: caller || "+234 800 555 0199", status: "in_progress", started_at: now, transcript: [], state: {} }`; add greeting from `greeting("voice")` as `{ role: "agent", text }`; if utterance is empty return `{ call, reply: greeting, done: false }`. For each caller utterance: append `{ role: "caller", text }`, call `respond({ text, state, history, channel: "voice", customer, onToolCall })`, append `{ role: "agent", text: reply }`, persist state + transcript; update `duration_sec` from elapsed; compute `outcome` from result.outcome (booked→"booked", order→"order", table_booked→"table_booked", handoff/transferred→"transferred", else "info"); if handoff set call status "transferred" and finalize summary; if caller says goodbye/end/"that's all, thanks"/"bye" (or result indicates farewell) mark `status: "completed"`, `ended_at`, and set `summary` (concise handover summary: what was booked/asked, guest name, outcome). Track `caller` customer by phone via `upsertCustomer` when booking/ordering flows require it? The brain gets `customer: { phone: caller }`; reservation/order tools create/link customers; after a booking, set calls.customer_id to the customer with that phone. Return updated call (with transcript/state parsed), reply, done.
- `endVoiceCall(callId: number, actor?: string): any` — finalize an in-progress call: status completed (or "missed" if no caller turns), ended_at, duration_sec, outcome from state/outcome, summary synthesized if absent; returns parsed call.
- `parseCallRow(row)` — JSON-parse transcript/state; used by routes.
- `handleVoiceWebhook(body: any): Promise<any>` — accepts Vapi-style payloads (`message.type`: `tool-calls` → execute tool functions `check_room_availability`, `create_reservation`, `get_menu`, `create_order`, `check_table_availability`, `create_table_reservation` against tools.ts and return `{ results: [{ toolCallId, result }] }`; `end-of-call-report` → store a completed call row from `call.customer.number`, `transcript`, `summary`, `durationSeconds`, `endedReason`; `assistant-request` → `{ assistant: { firstMessage: greeting("voice") } }`), and simple custom payload `{ type: "tool-call", name, arguments }` → `{ result }`. Be defensive: unknown shapes → `{ ok: true, ignored: true }`.

**routes/whatsapp.ts** (`registerWhatsapp`):
- `GET /api/whatsapp/webhook` public → `verifyWebhook(req, ctx.url)`
- `POST /api/whatsapp/webhook` public → read raw JSON via `ctx.body()`, `parseMetaWebhook`, loop `handleIncomingWhatsapp`, return `{ received }`. (Errors inside one message must not 500 the webhook — catch and log.)

**routes/inbox.ts** (`registerInbox`):
- `GET /api/inbox/conversations?channel` → `{ conversations }`: conversations sorted `last_message_at DESC`, each with `customer_name` (join customers), `last_message` (latest message content), `last_sender`, `message_count`.
- `GET /api/inbox/conversations/:id` → `{ conversation, messages }` (asc; 404 if missing).
- `POST /api/inbox/simulate` `{ contact?, name?, message }` → calls `handleIncomingWhatsapp` (default contact `+234 800 555 0101`, default name "Demo Guest"); returns `{ conversation, messages, reply, handoff }` (full thread asc). Audit `whatsapp.simulated`.
- `POST /api/inbox/conversations/:id/mode` `{ mode: "ai"|"human", reason? }` → sets status (human sets handoff_reason = reason || "Taken over by staff"; ai clears handoff_reason); inserts a `system` message ("Taken over by <staff name>" / "AI assistant re-enabled by <name>" / "Conversation closed"); update last_message_at. Returns `{ conversation, messages }`.
- `POST /api/inbox/conversations/:id/reply` `{ content }` → inserts `staff` message (meta `{author: ctx.user.name}`), sets status `human` if it was `ai`, updates last_message_at, audit `inbox.staff_reply`. Returns `{ conversation, messages }`.
- `POST /api/inbox/conversations/:id/close` → status `closed`; returns `{ conversation }`.

**routes/calls.ts** (`registerCalls`):
- `GET /api/calls` → `{ calls }` desc by started_at, parsed transcript/state, limit 100.
- `GET /api/calls/:id` → `{ call }` parsed (404).
- `POST /api/voice/simulate` `{ call_id?, caller?, utterance? }` → `handleVoiceTurn` → `{ call, reply, done }`.
- `POST /api/calls/:id/end` → `endVoiceCall(id)` → `{ call }`.
- `POST /api/voice/webhook` public → `handleVoiceWebhook(ctx.body())`.
- `POST /api/voice/start` `{ caller? }` → create a new call via simulate with empty utterance → `{ call, reply, done }` (optional convenience; or UI uses simulate).

### Social backend — files owned: `src/social/generator.ts`, `src/routes/social.ts`, tests in `src/tests/social.test.ts`
**generator.ts** exports:
- `generateContent({ platform, topic?, kind? }): Promise<{ topic: string; format: string; caption: string; hashtags: string; media_prompt: string; media: string }>` — hotel/restaurant content in Palmcourt's voice: warm, specific, Lagos hospitality. Rich rotating templates (rooms/suite/brunch/jollof/suya/chef/events/weekend offer) + varied hooks; optional LLM polish when `llmAvailable()` (must never fail without it). `format`: instagram → `image`|`story`|`carousel`, tiktok → `reel`. Hashtags string space-separated `#Tag`. `media`: an inline SVG data URL (`data:image/svg+xml;charset=utf-8,` + `encodeURIComponent(svg)`) — a good-looking 800×500 "post tile" (deep green/gold palette, topic text, Palmcourt wordmark, simple decorative shapes), works as `<img src={media}>`.
- `generateIdeas(platform: string, count?: number): { topic: string; hook: string; format: string }[]`
- `tickSocialScheduler(): number` — publishes due `scheduled` posts (`scheduled_at <= now`): set `status='published'`, `published_at=now`, seed `metrics` (realistic simulated: reach 1500–20000, likes ~4–8% of reach, comments, shares, saves), addAudit("system", "social.published", "social_post", id, ...). Returns count. Must be idempotent/safe when table empty.
- `generateMetrics(platform: string, seed?: number)` internal helper.
**routes/social.ts** (`registerSocial`) — any signed-in role:
- `GET /api/social/posts?platform&status` → run `tickSocialScheduler()` then `{ posts }` desc created_at with parsed metrics.
- `POST /api/social/generate` `{ platform, topic?, kind? }` → `generateContent` result.
- `GET /api/social/ideas?platform&count` → `{ ideas }`.
- `POST /api/social/posts` `{ platform, format, topic, caption, hashtags, media_prompt, media, scheduled_at?, status? }` → create (default status `draft`; if `scheduled_at` in future and status omitted → `scheduled`; allow `pending_approval`/`draft`/`scheduled`). Audit `social.post.created`. → 201 `{ post }`.
- `PATCH /api/social/posts/:id` editable fields `platform, format, topic, caption, hashtags, media_prompt, media, scheduled_at, status` (validate status ∈ draft|pending_approval|scheduled|published). Status changes audit `social.post.<status>`. If status `scheduled` without scheduled_at, default to now+1h. → `{ post }`.
- `POST /api/social/posts/:id/publish` → publish now with seeded metrics, audit `social.published` → `{ post }`.
- `DELETE /api/social/posts/:id` → `{ ok: true }` (audit).
- `GET /api/social/analytics` → `{ totals: { reach, likes, comments, shares, saves, engagement, engagementRate, published }, followers: { instagram, tiktok }, byPlatform: [{ platform, reach, engagement, engagementRate, published, followers }], topPosts: [top 5 published by engagement with metrics], trend: [{ label, date, reach, engagement }] (last 7 days from published_at of published posts), queue: { draft, pending_approval, scheduled, published } }`.

## Frontend page specs (do not edit app.tsx; page files owned as listed)

All pages: fetch real API data, handle loading (`<Loading/>`), error (`<ErrorNote/>`), empty (`<EmptyState/>`) states; mutations show `toast(...)` on success/error and reload data; use existing `ui.tsx` components & CSS classes (inline style allowed for layout/visuals; do not edit styles.css). Do not invent endpoints beyond the contract. Currency `fmtMoney`. Dates `fmtDate`/`fmtTime`/`timeAgo`. Icons from `lucide-react`. Accessible labels on icon buttons. Responsive (grids collapse via existing classes).

**frontend-core agent owns:** `web/pages/Dashboard.tsx`, `web/pages/Hotel.tsx`, `web/pages/Restaurant.tsx`
- **Dashboard:** `GET /api/dashboard/overview`. Header with date + quick links. 4 StatCards: Occupancy (rate %, sub "X of Y rooms occupied · Z in-house"), Revenue today (split restaurant/hotel sub), Arrivals today (count, sub departures today), Orders today (count, sub top dish or active convos). Attention banner when `humanTakeovers > 0` with link to `#/inbox`. Weekly revenue chart (hand-built CSS/SVG bars, hotel vs restaurant stacked/grouped, legend, values via fmtMoneyShort). Two-column grid: "Today's arrivals & departures" list (guest, room, status pill), "Live orders" list (code, table/room/type, total, StatusPill, link to #/restaurant); "Recent bookings" table; "AI & team activity" (activity feed with action label + time + actor); "Top dishes (7 days)" little bar list; "AI channels" summary cards (WhatsApp active conversations + takeovers, calls today, social pending posts) linking to #/inbox, #/calls, #/social.
- **Hotel:** tabs: Reservations | Rooms | Calendar.
  - Reservations: filter by status tabs or select + search input; table (guest + phone, room, dates, nights, guests, status, total, source, booked time). Row click opens drawer with full details and status action buttons: pending → Confirm / Cancel; confirmed → Check in / Cancel; checked_in → Check out; plus editable notes save. "New reservation" button opens drawer with: guest name, phone, check-in date, check-out date, guests, room selector populated from `GET /api/hotel/availability?check_in&check_out&guests` (show room number, type, rate, total nights × rate) — auto-refresh availability when dates/guests change; submit POST /api/hotel/reservations; toast + reload; show live total. Uses today as default date.
  - Rooms: grid of room cards grouped or list: number, type, floor, capacity, rate, amenities, StatusPill; status quick-change select/buttons via PATCH /api/hotel/rooms/:id {status} (available/occupied/cleaning/maintenance) for admin/manager; staff gets read-only or disabled with tooltip (user role isn't passed as prop — check `GET /api/auth/me` or just allow attempt and show error toast; simplest: call and let API reject; or fetch me). Also "Add room" drawer for admin/manager.
  - Calendar: month selector (prev/next) showing date cells/list of reservations in that month from `GET /api/hotel/calendar?month=YYYY-MM` — a simple month grid with reservation chips (guest · room) or grouped list by week; keep robust and readable.
- **Restaurant:** tabs: Orders | Menu | Tables.
  - Orders: 4-column kanban (New, Preparing, Ready, Served) from `GET /api/restaurant/orders`; each card: code, type icon/label (dine-in/room service/takeaway), table or room number, customer, items list (qty× name), total, time ago; action button to advance status (Start preparing → Mark ready → Mark served; Cancel in small ghost/danger); reload after PATCH. "New order" button → drawer: order type select (dine-in/takeaway/room service), table select, room number input (if room service), guest name & phone optional, menu picker grouped by category with add/remove qty controls, notes, live total, submit POST /api/restaurant/orders. Optional: if dine-in pick a table from `listTables` (only free ones selectable). Also a search/status filter optional.
  - Menu: categories with item cards: name, description, price, tags, prep minutes, availability toggle switch (PATCH available), edit button (drawer editing name/description/price/prep/tags), "Add item" and "Add category" for admin/manager (hide for staff). Reload after changes. Show unavailable items visually dimmed (`.menu-item-card.off`).
  - Tables: table cards (name, capacity, zone, status pill), today's table reservations list from `GET /api/restaurant/table-reservations?date=today` with status actions (Confirm/Seat/Cancel/No-show via PATCH), "New table reservation" drawer: name, phone, date, time, party size, availability check (`GET /api/restaurant/table-availability`) with table picker (auto or choose available), notes, submit POST. Date picker for reservations list (default today).

**frontend-other agent owns:** `web/pages/Customers.tsx`, `web/pages/Inbox.tsx`, `web/pages/Calls.tsx`, `web/pages/Social.tsx`, `web/pages/Staff.tsx`, `web/pages/Settings.tsx`
- **Customers:** search bar + customer table/cards showing name, phone, email, tags, stays, orders, total spend, last activity; click opens profile drawer: header with avatar/name/contact, stat row (stays, orders, table bookings, total spend), notes/tags editing (PATCH /api/customers/:id), timeline list from `profile.timeline` (icons per type hotel/order/table/call; title, detail, amount, time), plus sections/lists for reservations, orders (with items), table reservations. Empty state.
- **Inbox:** the WhatsApp demo. Layout `inbox-layout`: left card with conversation list (`GET /api/inbox/conversations`): avatar, customer name/contact, last message preview (truncate), StatusPill ai/human, relative time; active highlight; "New chat" button (resets to fresh demo number or starts via simulate after first message). Right card `chat-col`: header with customer name/contact + status pill + mode toggle (if ai: "Take over" → POST mode human; if human: "Return to AI" → POST mode ai) + close; scrollable `chat-body` bubbles: customer left (`.bubble.in`), ai right green (`.bubble.out`), staff right blue (`.bubble.out.staff`) with sender/time meta; system messages centered small muted. Bottom: quick-reply chips when thread is short/empty ("Book a room for this weekend", "What's on the menu?", "Reserve a table for 2 tomorrow at 7pm", "Where is my order?", "I want to speak to a human") that send as guest via `/api/inbox/simulate`; guest simulator input always available (placeholder "Demo: message as guest on WhatsApp…", Enter sends POST /api/inbox/simulate with current contact; creates/uses conversation; reload thread; toast on handoff "Handed to human team"); when active conversation status is human show an additional staff reply input ("Reply as staff…" → POST /api/inbox/conversations/:id/reply) with Send button; "New chat" creates a fresh contact: e.g. clears selection and shows empty thread with note; first guest message uses `contact: "+234 800 555 0" + random 3 digits`, name "New Guest". Poll conversation list every ~5s optional. Handle 404/empty gracefully. Keep auto-scroll to bottom on new messages.
- **Calls:** the phone agent demo. Left column: card listing calls (`GET /api/calls`): caller, outcome/status pill, relative time, duration; click selects call (shows transcript + summary read-only); top "Start demo call" button → POST /api/voice/start → active call panel on right. Right column: active demo call card: header caller number + status; transcript bubbles (agent left/neutral, caller right green, matching chat styling), caller text input ("Speak as caller…" + Send → POST /api/voice/simulate {call_id, utterance}) with quick phrase chips ("Hi, I'd like to book a room for this weekend", "How much is a Deluxe room?", "I'll take the first one, my name is …", "What time is checkout?", "What's on the menu?", "Thanks, that's all. Goodbye."); "End call" button → POST /api/calls/:id/end; when done show summary card with outcome pill, duration, summary, and "Booked / Order" reference if present in state. Also info card explaining webhook: "Connect Vapi / Retell / Twilio to POST /api/voice/webhook". Selecting a past call shows its transcript & summary in right panel.
- **Social:** Instagram/TikTok studio. Header actions: "Generate post" (opens drawer). Stats row from `GET /api/social/analytics`: total reach, engagement, engagement rate, published count (with per-platform followers in subs). "Generate post" drawer: platform select (Instagram/TikTok), topic input optional, "Suggest ideas" button (`GET /api/social/ideas`) listing clickable idea chips; "Generate content" (`POST /api/social/generate`) shows editable caption textarea, hashtags, format, generated media preview (`<img src={media}>`); actions: Save draft (POST status draft), Send for approval (pending_approval), Schedule (datetime-local → status scheduled), or Publish now (create then publish). Posts board: filter tabs All / Draft / Pending approval / Scheduled / Published with counts; grid of post cards: media preview img (social-preview style container), platform badge, topic, caption (line-clamp), hashtags, StatusPill, scheduled/published time, metrics row for published (reach, likes, comments, shares) and engagement; actions per status: pending_approval → Approve (PATCH status scheduled, scheduled_at default now+2h) + Delete; draft → Schedule (opens small prompt/datetime? simplest: PATCH to scheduled with scheduled_at now+1h and toast "Scheduled") + Delete; scheduled → Publish now (`POST publish`) + Delete; published → Delete only. Reload list after actions. Analytics section: per-platform breakdown cards, top posts list, 7-day trend mini bar chart (hand-built). Refresh tick: reload posts on mount.
- **Staff:** header + "Add employee" (admin only; detect via `GET /api/auth/me` role === admin). Employee table: name+avatar, job role, department, contact, shift, status pill, login (role badge / "No login"), edit button (admin). Add/Edit drawer: name, role (job title), department, phone, email, shift (Morning/Evening/Night), status (active/on_leave), notes, login role select (none/admin/manager/staff) + password (default demo1234 hint) when adding; edit allows login_role/login_active changes. Save via POST/PATCH /api/staff; reload; toast. Non-admin (manager) sees read-only table. Below: "Audit log" card (`GET /api/audit?limit=30`): actor, action, entity, time ago, detail summary (compact). 
- **Settings:** business profile card (`GET /api/settings/business` — name, address, contact, hours, check-in/out). Integrations card (`GET /api/settings/integrations`): rows for WhatsApp, Voice agent, AI model with configured pill (green "Connected" / gray "Demo mode"), webhook path code text and short explanation. FAQ editor card: list of FAQs with question, answer, keywords, edit/delete (admin/manager); "Add FAQ" drawer/modal with question, answer, keywords (comma separated); saves via POST/PATCH/DELETE /api/settings/faqs; toast + reload. 

## Testing pattern (for backend agents)

Create tests using `bun:test` with an isolated DB. Pattern (must be at the very top before importing app modules):
```ts
import { test, expect, beforeAll } from "bun:test";
process.env.DB_PATH = `/tmp/palmcourt-test-${Date.now()}-${Math.random()}.db`;
const { seedDatabase } = await import("../db");
await seedDatabase();
const { fetchHandler } = await import("../server");
// helper: login as admin → token; call fetchHandler(new Request("http://localhost/api/...", { headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" }, ... }))
```
`import.meta.main` guard in server.ts means importing server does not listen. Test the contract endpoints + key journeys:
- ops.test: login/roles (staff blocked from creating room → 403), availability, createReservation double-book conflict (409), updateReservation check-in/out updates room status, order create + status transitions + table freeing, table reservation conflict, customer profile timeline, staff create admin-only, dashboard overview fields, faq CRUD/settings.
- agents.test: WhatsApp simulate text "I'd like to book a room this weekend for 2" → multi-turn replies completing a reservation (verify reservation appears via API/db), food order flow ("2 jollof rice and 1 chapman" → type takeaway → confirm) creates order, table flow, handoff sets conversation status human and stops AI reply (subsequent simulate returns reply null), staff reply + return to AI, voice simulate multi-turn booking completes call with outcome booked + summary, end call works, /api/voice/simulate. Also check webhook verification and meta payload parsing if reasonable.
- social.test: generate returns caption/hashtags/media data URL, create post, approve/schedule, publish sets metrics, analytics totals reflect published post, tick publishes due scheduled post (set scheduled_at past via PATCH).

Run `bun test` (all suites) and `bunx tsc --noEmit` before reporting. Only fix failures in files you own; if a foundation bug blocks you, report it in your final message rather than editing lead-owned files. Keep the existing handlers/styles consistent. Final message: list files created, endpoints, tests run + results, and any issues/assumptions.
