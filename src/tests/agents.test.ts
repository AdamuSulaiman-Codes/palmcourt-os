import { test, expect, beforeAll } from "bun:test";

process.env.DB_PATH = `/tmp/palmcourt-test-${Date.now()}-${Math.random()}.db`;
delete process.env.LLM_API_KEY;
delete process.env.OPENAI_API_KEY;
delete process.env.WHATSAPP_TOKEN;
delete process.env.WHATSAPP_PHONE_NUMBER_ID;
process.env.WHATSAPP_VERIFY_TOKEN = "palmcourt-demo";

const { seedDatabase, queryOne, queryAll } = await import("../db");
await seedDatabase();
const { fetchHandler } = await import("../server");
const { verifyWebhook, parseMetaWebhook } = await import("../agent/whatsapp");
const { addDays, today } = await import("../util");

let token = "";

async function api(
  path: string,
  opts: { method?: string; body?: any; token?: string | null } = {},
): Promise<{ status: number; data: any; headers: Headers }> {
  const headers: Record<string, string> = { "Content-Type": "application/json" };
  if (opts.token !== null) headers.Authorization = `Bearer ${opts.token ?? token}`;
  const res = await fetchHandler(
    new Request(`http://localhost${path}`, {
      method: opts.method || "GET",
      headers,
      body: opts.body !== undefined ? JSON.stringify(opts.body) : undefined,
    }),
  );
  const text = await res.text();
  let data: any = text;
  try {
    data = JSON.parse(text);
  } catch {
    data = text;
  }
  return { status: res.status, data, headers: res.headers };
}

beforeAll(async () => {
  const res = await api("/api/auth/login", {
    method: "POST",
    token: null,
    body: { email: "admin@palmcourt.demo", password: "demo1234" },
  });
  token = res.data.token;
});

test("webhook verification and Meta payload parsing", async () => {
  const okReq = new Request(
    "http://localhost/api/whatsapp/webhook?hub.mode=subscribe&hub.verify_token=palmcourt-demo&hub.challenge=challenge-123",
  );
  const okRes = verifyWebhook(okReq, new URL(okReq.url));
  expect(okRes.status).toBe(200);
  expect(await okRes.text()).toBe("challenge-123");

  const badReq = new Request(
    "http://localhost/api/whatsapp/webhook?hub.mode=subscribe&hub.verify_token=nope&hub.challenge=x",
  );
  expect(verifyWebhook(badReq, new URL(badReq.url)).status).toBe(403);

  const meta = {
    object: "whatsapp_business_account",
    entry: [
      {
        changes: [
          {
            value: {
              contacts: [{ wa_id: "2348000000001", profile: { name: "Ada" } }],
              messages: [
                { from: "2348000000001", id: "wamid.1", type: "text", text: { body: "Hello there" } },
                { from: "2348000000001", id: "wamid.2", type: "image" },
              ],
            },
          },
        ],
      },
    ],
  };
  const parsed = parseMetaWebhook(meta);
  expect(parsed.length).toBe(1);
  expect(parsed[0].from).toBe("2348000000001");
  expect(parsed[0].name).toBe("Ada");
  expect(parsed[0].text).toBe("Hello there");
  expect(parsed[0].id).toBe("wamid.1");

  const simple = parseMetaWebhook({ from: "+2348000000002", name: "Bola", message: "Hi" });
  expect(simple.length).toBe(1);
  expect(simple[0]).toMatchObject({ from: "+2348000000002", name: "Bola", text: "Hi" });

  const r = await api(
    "/api/whatsapp/webhook?hub.mode=subscribe&hub.verify_token=palmcourt-demo&hub.challenge=abc",
    { token: null },
  );
  expect(r.status).toBe(200);
  expect(r.data).toBe("abc");
});

test("WhatsApp multi-turn room booking creates a reservation", async () => {
  const contact = "+234 800 555 0201";
  const first = await api("/api/inbox/simulate", {
    method: "POST",
    body: { contact, message: "I'd like to book a room this weekend for 2" },
  });
  expect(first.status).toBe(200);
  expect(first.data.reply).toMatch(/available/i);
  expect(first.data.handoff).toBe(false);
  expect(first.data.conversation.status).toBe("ai");
  expect(first.data.messages.length).toBe(2);
  const state1 = JSON.parse(first.data.conversation.agent_state);
  expect(state1.flow.type).toBe("hotel");
  expect(state1.flow.guests).toBe(2);
  expect(state1.flow.check_in).toBeTruthy();
  expect(state1.flow.check_out).toBeTruthy();
  expect(state1.flow.options.length).toBeGreaterThan(0);

  const second = await api("/api/inbox/simulate", {
    method: "POST",
    body: { contact, message: "I'll take the first one" },
  });
  expect(second.data.reply).toMatch(/name/i);
  expect(second.data.messages.length).toBe(4);

  const third = await api("/api/inbox/simulate", {
    method: "POST",
    body: { contact, message: "Ada Booking" },
  });
  expect(third.data.reply).toMatch(/Booked!/);
  expect(third.data.reply).toMatch(/RSV-/);
  expect(third.data.conversation.status).toBe("ai");
  const resv = queryOne<any>(
    "SELECT r.*, rm.number as room_number FROM reservations r JOIN rooms rm ON rm.id = r.room_id WHERE r.guest_name = ? ORDER BY r.id DESC LIMIT 1",
    "Ada Booking",
  );
  expect(resv).toBeTruthy();
  expect(resv.source).toBe("whatsapp");
  expect(resv.check_in).toBe(state1.flow.check_in);
  expect(resv.check_out).toBe(state1.flow.check_out);
  expect(resv.guests).toBe(2);
  expect(resv.phone).toBe(contact);
  const finalState = JSON.parse(third.data.conversation.agent_state);
  expect(finalState.lastBooking.code).toBe(resv.code);
  expect(finalState.lastBooking.room).toBe(resv.room_number);
});

test("WhatsApp food order flow creates an order", async () => {
  const contact = "+234 800 555 0202";
  const first = await api("/api/inbox/simulate", {
    method: "POST",
    body: { contact, message: "2 jollof rice and 1 chapman" },
  });
  expect(first.data.reply).toMatch(/dine-in, takeaway, or room service/i);
  const st1 = JSON.parse(first.data.conversation.agent_state);
  expect(st1.flow.type).toBe("food");
  expect(st1.flow.items.length).toBe(2);
  expect(st1.flow.items[0].name).toBe("Smoked Jollof Rice");
  expect(st1.flow.items[0].qty).toBe(2);
  expect(st1.flow.items[1].name).toBe("Chapman");
  expect(st1.flow.items[1].qty).toBe(1);

  const second = await api("/api/inbox/simulate", {
    method: "POST",
    body: { contact, message: "takeaway" },
  });
  expect(second.data.reply).toMatch(/name/i);
  expect(second.data.reply).toMatch(/20,500/);

  const third = await api("/api/inbox/simulate", {
    method: "POST",
    body: { contact, message: "Chidi Food" },
  });
  expect(third.data.reply).toMatch(/20,500/);
  expect(third.data.reply).toMatch(/place the order/i);

  const fourth = await api("/api/inbox/simulate", {
    method: "POST",
    body: { contact, message: "yes, confirm" },
  });
  expect(fourth.data.reply).toMatch(/Order confirmed!/);
  expect(fourth.data.reply).toMatch(/ORD-/);

  const codeMatch = fourth.data.reply.match(/ORD-[A-Z0-9]{4}/);
  expect(codeMatch).toBeTruthy();
  const order = queryOne<any>(
    "SELECT o.*, c.name as customer_name, c.phone as customer_phone FROM orders o LEFT JOIN customers c ON c.id = o.customer_id WHERE o.code = ?",
    codeMatch![0],
  );
  expect(order).toBeTruthy();
  expect(order.type).toBe("takeaway");
  expect(order.total).toBe(20500);
  expect(order.source).toBe("whatsapp");
  const items = queryAll<any>("SELECT * FROM order_items WHERE order_id = ?", order.id);
  expect(items.length).toBe(2);
  const jollof = items.find((i) => i.name === "Smoked Jollof Rice");
  expect(jollof.qty).toBe(2);
  const chapman = items.find((i) => i.name === "Chapman");
  expect(chapman.qty).toBe(1);
  const finalState = JSON.parse(fourth.data.conversation.agent_state);
  expect(finalState.lastOrder.code).toBe(order.code);
  expect(finalState.lastOrder.total).toBe(20500);
});

test("WhatsApp table reservation flow", async () => {
  const contact = "+234 800 555 0203";
  const first = await api("/api/inbox/simulate", {
    method: "POST",
    body: { contact, message: "Reserve a table for 4 tomorrow at 7pm" },
  });
  expect(first.data.reply).toMatch(/name/i);
  const state = JSON.parse(first.data.conversation.agent_state);
  expect(state.flow.type).toBe("table");
  expect(state.flow.party_size).toBe(4);
  expect(state.flow.time).toBe("19:00");
  expect(state.flow.date).toBe(addDays(today(), 1));

  const second = await api("/api/inbox/simulate", {
    method: "POST",
    body: { contact, message: "Ngozi Guest" },
  });
  expect(second.data.reply).toMatch(/Table confirmed!/);
  expect(second.data.reply).toMatch(/TR-/);
  const row = queryOne<any>(
    "SELECT * FROM table_reservations WHERE name = ? ORDER BY id DESC LIMIT 1",
    "Ngozi Guest",
  );
  expect(row).toBeTruthy();
  expect(row.party_size).toBe(4);
  expect(row.time).toBe("19:00");
  expect(row.date).toBe(addDays(today(), 1));
  expect(row.source).toBe("whatsapp");
  expect(row.table_id).toBeTruthy();
});

test("human handoff pauses AI until mode switched back; staff reply works", async () => {
  const contact = "+234 800 555 0204";
  const first = await api("/api/inbox/simulate", {
    method: "POST",
    body: { contact, message: "I want to speak to a human about a refund" },
  });
  expect(first.data.handoff).toBe(true);
  expect(first.data.reply).toContain("connecting you with a member of our team");
  expect(first.data.conversation.status).toBe("human");
  const convId = first.data.conversation.id;
  const countAfterHandoff = first.data.messages.length;

  const second = await api("/api/inbox/simulate", {
    method: "POST",
    body: { contact, message: "Hello? Anyone there?" },
  });
  expect(second.data.reply).toBeNull();
  expect(second.data.conversation.status).toBe("human");
  expect(second.data.messages.length).toBe(countAfterHandoff + 1);
  expect(second.data.messages[second.data.messages.length - 1].sender).toBe("customer");

  const staffReply = await api(`/api/inbox/conversations/${convId}/reply`, {
    method: "POST",
    body: { content: "Hi, Kelechi from the front desk here — I'll process that refund for you." },
  });
  expect(staffReply.status).toBe(200);
  expect(staffReply.data.conversation.status).toBe("human");
  const staffMsg = staffReply.data.messages.find((m: any) => m.sender === "staff");
  expect(staffMsg).toBeTruthy();
  expect(staffMsg.content).toContain("Kelechi");
  expect(JSON.parse(staffMsg.meta).author).toBe("Adaeze Balogun");

  const backToAi = await api(`/api/inbox/conversations/${convId}/mode`, {
    method: "POST",
    body: { mode: "ai" },
  });
  expect(backToAi.status).toBe(200);
  expect(backToAi.data.conversation.status).toBe("ai");
  expect(backToAi.data.conversation.handoff_reason).toBeNull();
  expect(
    backToAi.data.messages.some(
      (m: any) => m.sender === "system" && /AI assistant re-enabled/.test(m.content),
    ),
  ).toBe(true);

  const afterAi = await api("/api/inbox/simulate", {
    method: "POST",
    body: { contact, message: "hello" },
  });
  expect(afterAi.data.reply).toBeTruthy();
  expect(afterAi.data.handoff).toBe(false);
  expect(afterAi.data.conversation.status).toBe("ai");

  const takeover = await api(`/api/inbox/conversations/${convId}/mode`, {
    method: "POST",
    body: { mode: "human", reason: "Manager requested" },
  });
  expect(takeover.data.conversation.status).toBe("human");
  expect(takeover.data.conversation.handoff_reason).toBe("Manager requested");

  const paused = await api("/api/inbox/simulate", {
    method: "POST",
    body: { contact, message: "Can you hear me?" },
  });
  expect(paused.data.reply).toBeNull();
});

test("voice multi-turn booking completes the call with outcome and summary", async () => {
  const start = await api("/api/voice/start", {
    method: "POST",
    body: { caller: "+234 800 555 0301" },
  });
  expect(start.status).toBe(200);
  expect(start.data.done).toBe(false);
  expect(start.data.reply).toMatch(/Palmcourt/i);
  const callId = start.data.call.id;
  expect(start.data.call.status).toBe("in_progress");
  expect(start.data.call.transcript[0].role).toBe("agent");

  const t1 = await api("/api/voice/simulate", {
    method: "POST",
    body: { call_id: callId, utterance: "I'd like to book a room this weekend for 2" },
  });
  expect(t1.data.done).toBe(false);
  expect(t1.data.reply).toMatch(/Which one would you like|Room/i);
  expect(t1.data.call.transcript.length).toBe(3);

  const t2 = await api("/api/voice/simulate", {
    method: "POST",
    body: { call_id: callId, utterance: "I'll take the first one, my name is Tunde Voice" },
  });
  expect(t2.data.reply).toMatch(/all set|reference|RSV-/);
  expect(t2.data.call.state.lastBooking.code).toMatch(/^RSV-/);
  expect(t2.data.done).toBe(false);

  const t3 = await api("/api/voice/simulate", {
    method: "POST",
    body: { call_id: callId, utterance: "Thanks, that's all. Goodbye." },
  });
  expect(t3.data.done).toBe(true);
  expect(t3.data.call.status).toBe("completed");
  expect(t3.data.call.outcome).toBe("booked");
  expect(t3.data.call.summary).toMatch(/Booked/);
  expect(t3.data.call.summary).toMatch(/Tunde Voice/);
  expect(t3.data.call.ended_at).toBeTruthy();
  expect(t3.data.call.duration_sec).toBeGreaterThanOrEqual(0);

  const row = queryOne<any>(
    "SELECT * FROM reservations WHERE guest_name = ? ORDER BY id DESC LIMIT 1",
    "Tunde Voice",
  );
  expect(row).toBeTruthy();
  expect(row.source).toBe("voice");
});

test("ending a call finalizes it", async () => {
  const start = await api("/api/voice/start", {
    method: "POST",
    body: { caller: "+234 800 555 0302" },
  });
  const callId = start.data.call.id;
  const turn = await api("/api/voice/simulate", {
    method: "POST",
    body: { call_id: callId, utterance: "What time is checkout?" },
  });
  expect(turn.data.done).toBe(false);
  expect(turn.data.reply).toMatch(/check-out|noon|12:00/i);

  const ended = await api(`/api/calls/${callId}/end`, { method: "POST", body: {} });
  expect(ended.status).toBe(200);
  expect(ended.data.call.status).toBe("completed");
  expect(ended.data.call.ended_at).toBeTruthy();
  expect(ended.data.call.summary).toBeTruthy();
  expect(ended.data.call.transcript.length).toBeGreaterThanOrEqual(3);

  const missedStart = await api("/api/voice/start", {
    method: "POST",
    body: { caller: "+234 800 555 0303" },
  });
  const missedEnd = await api(`/api/calls/${missedStart.data.call.id}/end`, {
    method: "POST",
    body: {},
  });
  expect(missedEnd.status).toBe(200);
  expect(missedEnd.data.call.status).toBe("missed");
});

test("voice webhook supports custom tool calls, Vapi assistant request and end-of-call report", async () => {
  const menuRes = await api("/api/voice/webhook", {
    method: "POST",
    token: null,
    body: { type: "tool-call", name: "get_menu", arguments: {} },
  });
  expect(menuRes.status).toBe(200);
  expect(Array.isArray(menuRes.data.result)).toBe(true);
  expect(menuRes.data.result.length).toBeGreaterThan(0);

  const tom = addDays(today(), 1);
  const availRes = await api("/api/voice/webhook", {
    method: "POST",
    token: null,
    body: { type: "tool-call", name: "check_table_availability", arguments: { date: tom, time: "19:00", party_size: 2 } },
  });
  expect(Array.isArray(availRes.data.result)).toBe(true);
  expect(availRes.data.result.every((t: any) => typeof t.capacity === "number")).toBe(true);

  const vapiTools = await api("/api/voice/webhook", {
    method: "POST",
    token: null,
    body: {
      message: {
        type: "tool-calls",
        toolCallList: [
          {
            id: "tc-1",
            function: {
              name: "check_room_availability",
              arguments: JSON.stringify({ check_in: tom, check_out: addDays(tom, 1), guests: 2 }),
            },
          },
        ],
      },
    },
  });
  expect(vapiTools.data.results.length).toBe(1);
  expect(vapiTools.data.results[0].toolCallId).toBe("tc-1");
  expect(Array.isArray(vapiTools.data.results[0].result)).toBe(true);

  const assistant = await api("/api/voice/webhook", {
    method: "POST",
    token: null,
    body: { message: { type: "assistant-request" } },
  });
  expect(assistant.data.assistant.firstMessage).toMatch(/Palmcourt/);

  const report = await api("/api/voice/webhook", {
    method: "POST",
    token: null,
    body: {
      message: {
        type: "end-of-call-report",
        call: { customer: { number: "+234 800 555 0304" } },
        transcript: "AI: Welcome to Palmcourt.\nUser: I booked a Deluxe room for two nights.",
        summary: "Booked a Deluxe room for two nights.",
        durationSeconds: 42,
        endedReason: "assistant-ended-call",
      },
    },
  });
  expect(report.status).toBe(200);
  expect(report.data.ok).toBe(true);
  expect(report.data.call.status).toBe("completed");
  expect(report.data.call.outcome).toBe("booked");
  expect(report.data.call.duration_sec).toBe(42);
  expect(report.data.call.transcript.length).toBe(2);
  expect(report.data.call.summary).toContain("Deluxe");
});

test("Meta webhook POST processes incoming message and replies", async () => {
  const from = "2348005550205";
  const res = await api("/api/whatsapp/webhook", {
    method: "POST",
    token: null,
    body: {
      entry: [
        {
          changes: [
            {
              value: {
                contacts: [{ wa_id: from, profile: { name: "Meta Guest" } }],
                messages: [
                  { from, id: "wamid.1", type: "text", text: { body: "What time is checkout?" } },
                ],
              },
            },
          ],
        },
      ],
    },
  });
  expect(res.status).toBe(200);
  expect(res.data.received).toBe(1);
  const conv = queryOne<any>("SELECT * FROM conversations WHERE contact = ? ORDER BY id DESC LIMIT 1", from);
  expect(conv).toBeTruthy();
  expect(conv.status).toBe("ai");
  const msgs = queryAll<any>("SELECT * FROM messages WHERE conversation_id = ? ORDER BY id ASC", conv.id);
  expect(msgs.length).toBe(2);
  expect(msgs[0].sender).toBe("customer");
  expect(msgs[1].sender).toBe("ai");
  expect(msgs[1].content).toMatch(/check-in|check-out|noon/i);
});
