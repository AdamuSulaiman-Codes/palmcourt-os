import { queryAll, queryOne, run } from "../db";
import { bad } from "../http";
import { getBusinessProfile, getLlmConfig, getVoiceConfig } from "../config";
import {
  findAvailableRooms,
  createReservation,
  getMenu,
  createOrder,
  checkTableAvailability,
  createTableReservation,
} from "../tools";
import { formatMoney, nowIso } from "../util";
import { respond, greeting } from "./brain";

function normPhone(p?: string | null): string {
  return String(p || "").replace(/[^\d]/g, "");
}

function findCustomerByPhone(phone?: string | null): { id: number; name?: string; phone?: string } | null {
  const target = normPhone(phone);
  if (!target) return null;
  const rows = queryAll<any>("SELECT id, name, phone FROM customers");
  return rows.find((c) => normPhone(c.phone) === target) || null;
}

export function parseCallRow(row: any): any {
  if (!row) return null;
  let transcript: any[] = [];
  let state: Record<string, any> = {};
  if (Array.isArray(row.transcript)) transcript = row.transcript;
  else if (typeof row.transcript === "string" && row.transcript.trim()) {
    try {
      const parsed = JSON.parse(row.transcript);
      if (Array.isArray(parsed)) transcript = parsed;
    } catch {
      transcript = [];
    }
  }
  if (row.state && typeof row.state === "object" && !Array.isArray(row.state)) state = row.state;
  else if (typeof row.state === "string" && row.state.trim()) {
    try {
      const parsed = JSON.parse(row.state);
      if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) state = parsed;
    } catch {
      state = {};
    }
  }
  return { ...row, transcript, state };
}

function normalizeTranscriptInput(raw: any): { role: string; text: string }[] {
  const out: { role: string; text: string }[] = [];
  if (!raw) return out;
  if (typeof raw === "string") {
    const lines = raw.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
    let lastRole = "caller";
    for (const line of lines) {
      const m = line.match(/^(ai|assistant|agent|bot|user|caller|customer|human)\s*:\s*(.+)$/i);
      if (m) {
        const who = m[1].toLowerCase();
        const role = ["ai", "assistant", "agent", "bot"].includes(who) ? "agent" : "caller";
        lastRole = role;
        out.push({ role, text: m[2].trim() });
      } else {
        const role = lastRole === "caller" ? "agent" : "caller";
        lastRole = role;
        out.push({ role, text: line });
      }
    }
    return out;
  }
  if (Array.isArray(raw)) {
    for (const entry of raw) {
      if (typeof entry === "string") {
        const m = entry.match(/^(ai|assistant|agent|bot|user|caller|customer|human)\s*:\s*(.+)$/i);
        if (m) {
          const who = m[1].toLowerCase();
          out.push({
            role: ["ai", "assistant", "agent", "bot"].includes(who) ? "agent" : "caller",
            text: m[2].trim(),
          });
        } else if (entry.trim()) {
          out.push({ role: "agent", text: entry.trim() });
        }
        continue;
      }
      if (!entry || typeof entry !== "object") continue;
      const rawRole = String(entry.role ?? entry.speaker ?? entry.type ?? entry.author ?? "").toLowerCase();
      const textRaw = entry.text ?? entry.message ?? entry.content ?? entry.transcript ?? "";
      const text = String(textRaw || "").trim();
      if (!text) continue;
      if (!rawRole) {
        const m = text.match(/^(ai|assistant|agent|bot|user|caller|customer|human)\s*:\s*(.+)$/i);
        if (m) {
          const who = m[1].toLowerCase();
          out.push({
            role: ["ai", "assistant", "agent", "bot"].includes(who) ? "agent" : "caller",
            text: m[2].trim(),
          });
        } else out.push({ role: "caller", text });
      } else if (["assistant", "ai", "bot", "agent"].includes(rawRole)) {
        out.push({ role: "agent", text });
      } else if (["user", "caller", "customer", "human"].includes(rawRole)) {
        out.push({ role: "caller", text });
      } else {
        out.push({ role: rawRole.includes("agent") || rawRole.includes("ai") ? "agent" : "caller", text });
      }
    }
  }
  return out;
}

function inferOutcome(text: string): string {
  const t = String(text || "").toLowerCase();
  if (/\btransfer(red|ring)?\b|\bspeak (?:to|with) (?:a )?(?:human|manager|agent|team|someone)\b/.test(t)) {
    return "transferred";
  }
  if (/\btable\b[^.]*\b(reserv|book)/.test(t) || /\breserved? (?:a )?table\b/.test(t)) return "table_booked";
  if (/\b(booked|booking|reservation|reserved)\b[^.]*\b(room|suite)\b/.test(t) || /\broom\b[^.]*\b(booked|reserved)\b/.test(t)) {
    return "booked";
  }
  if (/\bordered?\b|\border\b/.test(t)) return "order";
  if (/\bbook(?:ed|ing)?\b/.test(t)) return "booked";
  return "info";
}

function synthesizeSummary(
  state: Record<string, any>,
  transcript: { role: string; text: string }[],
  outcome: string,
  extraName?: string,
): string {
  const s = state && typeof state === "object" ? state : {};
  const name = s.lastGuestName || extraName || "the caller";
  if (outcome === "transferred" || s.handoffReason) {
    return `Caller asked to speak with the team${s.handoffReason ? `: ${s.handoffReason}` : ""}.`;
  }
  if (s.lastBooking && (outcome === "booked" || outcome === "info")) {
    const b = s.lastBooking;
    const guests = s.lastGuests ? ` for ${s.lastGuests} guest${Number(s.lastGuests) === 1 ? "" : "s"}` : "";
    return `Booked Room ${b.room} (${b.code}) for ${name}: ${b.check_in} to ${b.check_out}${guests}, total ${formatMoney(Number(b.total || 0))}. Confirmation sent by WhatsApp.`;
  }
  if (s.lastOrder && (outcome === "order" || outcome === "info")) {
    const o = s.lastOrder;
    const items = s.lastOrderSummary ? ` (${s.lastOrderSummary})` : "";
    return `Order ${o.code} placed for ${name}${items}, total ${formatMoney(Number(o.total || 0))}.`;
  }
  if (s.lastTable && (outcome === "table_booked" || outcome === "info")) {
    const tb = s.lastTable;
    return `Table ${tb.table} reserved for ${name} on ${tb.date} at ${tb.time} for ${tb.party_size} guest${Number(tb.party_size) === 1 ? "" : "s"} (${tb.code}).`;
  }
  const isFarewellOnly = (text: string) =>
    /^(?:thanks?|thank you|cheers|ok|okay|alright|bye|goodbye|good bye|that'?s all|that is all|that'?s it|nothing else|no|no that'?s all|that would be all)[\s,.!]*(?:(?:thanks|thank you|that'?s all|that'?s it|goodbye|bye)[\s,.!]*)*$/i.test(
      text.trim(),
    );
  const callerTurns = (transcript || [])
    .filter((t) => t.role === "caller" && t.text && t.text.trim())
    .map((t) => t.text.trim())
    .filter((text) => !isFarewellOnly(text));
  const lastQuestion = callerTurns.length ? callerTurns[callerTurns.length - 1] : "";
  const flowType = s.flow && typeof s.flow === "object" ? s.flow.type : null;
  if (flowType && lastQuestion) {
    const label = flowType === "hotel" ? "room booking" : flowType === "table" ? "table reservation" : "food order";
    const short = lastQuestion.length > 120 ? lastQuestion.slice(0, 117) + "…" : lastQuestion;
    return `Call ended before the ${label} was completed. Last thing the caller said: "${short}".`;
  }
  if (lastQuestion) {
    const short = lastQuestion.length > 160 ? lastQuestion.slice(0, 157) + "…" : lastQuestion;
    return `Caller called about: "${short}".`;
  }
  return "Call completed — no booking or order was made.";
}

function isFarewell(text: string, state: Record<string, any>): boolean {
  const t = String(text || "").toLowerCase().trim();
  if (!t) return false;
  if (/\b(goodbye|good bye|bye|bye-bye|hang up|end (?:the )?call|end it)\b/.test(t)) return true;
  if (/\b(that'?s all|that is all|nothing else|that'?s it|that will be all)\b/.test(t)) {
    return !state?.flow;
  }
  return false;
}

export async function handleVoiceTurn(input: {
  call_id?: number | null;
  caller?: string | null;
  utterance?: string | null;
  fallback_state?: Record<string, any> | null;
  fallback_transcript?: { role: string; text: string }[] | null;
}): Promise<{ call: any; reply: string; done: boolean }> {
  let call: any;
  if (input.call_id != null) {
    const row = queryOne<any>("SELECT * FROM calls WHERE id = ?", Number(input.call_id));
    if (!row) {
      // On serverless (e.g. Vercel /tmp), a turn can hit a fresh container — restore call seamlessly if client sent state
      if (input.fallback_transcript || input.fallback_state) {
        const caller = String(input.caller || "+234 800 555 0199").trim() || "+234 800 555 0199";
        const cust = findCustomerByPhone(caller);
        const now = nowIso();
        const res = run(
          `INSERT INTO calls (caller, customer_id, direction, status, transcript, state, started_at)
           VALUES (?, ?, 'inbound', 'in_progress', ?, ?, ?)`,
          caller,
          cust?.id ?? null,
          JSON.stringify(Array.isArray(input.fallback_transcript) ? input.fallback_transcript : []),
          JSON.stringify(input.fallback_state && typeof input.fallback_state === "object" ? input.fallback_state : {}),
          now,
        );
        call = parseCallRow(queryOne<any>("SELECT * FROM calls WHERE id = ?", res.lastInsertRowid));
      } else {
        bad("Call not found", 404);
      }
    } else {
      call = parseCallRow(row);
    }
    if (call.status !== "in_progress") {
      const last = Array.isArray(call.transcript) && call.transcript.length
        ? call.transcript[call.transcript.length - 1].text
        : "This call has already ended.";
      return { call, reply: last || "This call has already ended.", done: true };
    }
  } else {
    const caller = String(input.caller || "+234 800 555 0199").trim() || "+234 800 555 0199";
    const greetingText = greeting("voice");
    const transcript = [{ role: "agent", text: greetingText }];
    const now = nowIso();
    const cust = findCustomerByPhone(caller);
    const res = run(
      `INSERT INTO calls (caller, customer_id, direction, status, transcript, state, started_at)
       VALUES (?, ?, 'inbound', 'in_progress', ?, '{}', ?)`,
      caller,
      cust?.id ?? null,
      JSON.stringify(transcript),
      now,
    );
    call = parseCallRow(queryOne<any>("SELECT * FROM calls WHERE id = ?", res.lastInsertRowid));
    if (!input.utterance || !String(input.utterance).trim()) {
      return { call, reply: greetingText, done: false };
    }
  }

  const text = String(input.utterance || "").trim();
  const transcript: { role: string; text: string }[] = Array.isArray(call.transcript) ? [...call.transcript] : [];
  const state: Record<string, any> = call.state && typeof call.state === "object" ? call.state : {};

  if (!text) {
    const lastAgent = [...transcript].reverse().find((t) => t.role === "agent");
    return { call, reply: lastAgent?.text || greeting("voice"), done: false };
  }

  transcript.push({ role: "caller", text });
  const history = transcript.map((t) => ({
    sender: t.role === "caller" ? "customer" : "ai",
    content: String(t.text || ""),
  }));

  const result = await respond({
    text,
    state,
    history,
    channel: "voice",
    customer: {
      name: state.lastGuestName || (state.flow && state.flow.name) || null,
      phone: call.caller,
      customer_id: call.customer_id ?? null,
    },
    onToolCall: () => {},
  });

  transcript.push({ role: "agent", text: result.reply });
  const newState: Record<string, any> =
    result.state && typeof result.state === "object" ? result.state : state;

  const mapped: string =
    result.handoff || result.outcome === "transferred"
      ? "transferred"
      : result.outcome === "booked"
        ? "booked"
        : result.outcome === "order"
          ? "order"
          : result.outcome === "table_booked"
            ? "table_booked"
            : "info";
  const keep = ["booked", "order", "table_booked", "transferred"];
  let outcome: string = mapped;
  if (mapped === "info" && call.outcome && keep.includes(call.outcome)) outcome = call.outcome;

  const now = nowIso();
  const startedMs = new Date(call.started_at || now).getTime();
  const elapsed = Number.isFinite(startedMs) ? Math.max(0, Math.round((Date.now() - startedMs) / 1000)) : 0;
  const duration = Math.max(Number(call.duration_sec || 0), elapsed);

  let status = "in_progress";
  let summary: string | null = call.summary ?? null;
  let endedAt: string | null = call.ended_at ?? null;
  let done = false;

  if (result.handoff) {
    status = "transferred";
    outcome = "transferred";
    endedAt = now;
    summary = synthesizeSummary(newState, transcript, "transferred");
    done = true;
  } else if (isFarewell(text, newState)) {
    status = "completed";
    endedAt = now;
    summary = synthesizeSummary(newState, transcript, outcome);
    done = true;
  }

  let customerId: number | null = call.customer_id ?? null;
  const cust = findCustomerByPhone(call.caller);
  if (cust?.id) customerId = cust.id;

  run(
    `UPDATE calls SET customer_id = ?, status = ?, outcome = ?, duration_sec = ?, summary = ?, transcript = ?, state = ?, ended_at = ?
     WHERE id = ?`,
    customerId,
    status,
    outcome,
    duration,
    summary,
    JSON.stringify(transcript),
    JSON.stringify(newState),
    endedAt,
    call.id,
  );

  const updated = parseCallRow(queryOne<any>("SELECT * FROM calls WHERE id = ?", call.id));
  return { call: updated, reply: result.reply, done };
}

export function endVoiceCall(callId: number, _actor?: string): any {
  const row = queryOne<any>("SELECT * FROM calls WHERE id = ?", Number(callId));
  if (!row) bad("Call not found", 404);
  const call = parseCallRow(row);
  if (call.status !== "in_progress") return call;

  const transcript: { role: string; text: string }[] = Array.isArray(call.transcript) ? call.transcript : [];
  const state: Record<string, any> = call.state && typeof call.state === "object" ? call.state : {};
  const callerTurns = transcript.filter((t) => t.role === "caller" && String(t.text || "").trim());
  const now = nowIso();
  const startedMs = new Date(call.started_at || now).getTime();
  const elapsed = Number.isFinite(startedMs) ? Math.max(0, Math.round((Date.now() - startedMs) / 1000)) : 0;
  const duration = Math.max(Number(call.duration_sec || 0), elapsed);

  let status = "completed";
  let outcome: string = call.outcome || "info";
  let summary: string | null = call.summary || null;

  if (callerTurns.length === 0) {
    status = "missed";
    outcome = "missed";
    summary = summary || "Missed call — no caller response.";
  } else {
    const keep = ["booked", "order", "table_booked", "transferred"];
    const stateOutcome = state.lastBooking
      ? "booked"
      : state.lastOrder
        ? "order"
        : state.lastTable
          ? "table_booked"
          : state.lastOutcome || null;
    if (!outcome || outcome === "info") {
      outcome = stateOutcome || "info";
    }
    if (keep.includes(outcome) || outcome === "info") {
      if (!summary) summary = synthesizeSummary(state, transcript, outcome);
    } else if (stateOutcome && keep.includes(stateOutcome) && outcome === "info") {
      outcome = stateOutcome;
    }
    if (!summary) summary = synthesizeSummary(state, transcript, outcome);
  }

  run(
    "UPDATE calls SET status = ?, outcome = ?, duration_sec = ?, summary = ?, ended_at = ? WHERE id = ?",
    status,
    outcome,
    duration,
    summary,
    now,
    call.id,
  );
  return parseCallRow(queryOne<any>("SELECT * FROM calls WHERE id = ?", call.id));
}

function pickArg(args: any, keys: string[]): any {
  for (const k of keys) {
    if (args[k] !== undefined && args[k] !== null && args[k] !== "") return args[k];
  }
  return undefined;
}

function executeVoiceTool(name: string, rawArgs: any): any {
  let args: any = rawArgs;
  if (typeof args === "string") {
    try {
      args = JSON.parse(args);
    } catch {
      args = {};
    }
  }
  if (!args || typeof args !== "object") args = {};

  try {
    switch (name) {
      case "check_room_availability": {
        const ci = String(pickArg(args, ["check_in", "checkIn", "checkin", "from", "start_date"]) ?? "");
        const co = String(pickArg(args, ["check_out", "checkOut", "checkout", "to", "end_date"]) ?? "");
        const guests = Number(pickArg(args, ["guests", "guests_count", "guest_count", "party_size"]) ?? 1) || 1;
        return findAvailableRooms(ci, co, guests);
      }
      case "create_reservation": {
        const input: any = {
          room_id: pickArg(args, ["room_id", "roomId", "room"]) ?? null,
          room_type: pickArg(args, ["room_type", "roomType", "type"]) ?? null,
          guest_name: String(pickArg(args, ["guest_name", "guestName", "name", "guest"]) ?? "Guest"),
          phone: pickArg(args, ["phone", "customer_phone", "guest_phone"]) ?? null,
          email: pickArg(args, ["email"]) ?? null,
          check_in: pickArg(args, ["check_in", "checkIn", "checkin", "from"]),
          check_out: pickArg(args, ["check_out", "checkOut", "checkout", "to"]),
          guests: Number(pickArg(args, ["guests", "guest_count", "guests_count"]) ?? 1) || 1,
          notes: pickArg(args, ["notes", "note"]) ?? null,
          source: pickArg(args, ["source"]) || "phone",
        };
        if (input.room_id && !Number.isFinite(Number(input.room_id))) delete input.room_id;
        if (input.room_id) input.room_id = Number(input.room_id);
        return createReservation(input);
      }
      case "get_menu":
        return getMenu();
      case "create_order": {
        const rawItems = Array.isArray(args.items)
          ? args.items
          : Array.isArray(args.order)
            ? args.order
            : Array.isArray(args.products)
              ? args.products
              : [];
        const items = rawItems.map((it: any) => {
          if (typeof it === "string") {
            const m = it.match(/^(\d+)\s*[x×]?\s+(.+)$/i);
            if (m) return { qty: Number(m[1]), name: m[2].trim() };
            return { name: it.trim(), qty: 1 };
          }
          return {
            item_id: it?.item_id ?? it?.id ?? undefined,
            name: it?.name ?? it?.item ?? it?.title ?? undefined,
            qty: Number(it?.qty ?? it?.quantity ?? 1) || 1,
            notes: it?.notes,
          };
        });
        const rawType = String(pickArg(args, ["type", "order_type", "fulfillment"]) ?? "dine_in")
          .toLowerCase()
          .replace(/[-\s]/g, "_");
        let type = "dine_in";
        if (rawType === "takeaway" || rawType === "take_away" || rawType === "pickup") type = "takeaway";
        else if (rawType === "room_service" || rawType === "roomservice" || rawType === "room") type = "room_service";
        const customer =
          args.customer && typeof args.customer === "object"
            ? args.customer
            : {
                name: pickArg(args, ["customer_name", "name", "guest_name"]) ?? undefined,
                phone: pickArg(args, ["phone", "customer_phone"]) ?? undefined,
                email: pickArg(args, ["email"]) ?? undefined,
              };
        return createOrder({
          customer,
          type: type as any,
          room_number: pickArg(args, ["room_number", "roomNumber", "room"]) ?? null,
          items,
          notes: pickArg(args, ["notes", "note"]) ?? null,
          source: pickArg(args, ["source"]) || "phone",
        });
      }
      case "check_table_availability": {
        const date = String(pickArg(args, ["date", "day"]) ?? "");
        const time = String(pickArg(args, ["time", "slot"]) ?? "");
        const party = Number(pickArg(args, ["party_size", "partySize", "party", "guests"]) ?? 2) || 2;
        return checkTableAvailability(date, time, party);
      }
      case "create_table_reservation": {
        const input: any = {
          name: String(pickArg(args, ["name", "guest_name", "guestName"]) ?? "Guest"),
          phone: pickArg(args, ["phone", "customer_phone"]) ?? null,
          email: pickArg(args, ["email"]) ?? null,
          date: pickArg(args, ["date", "day"]),
          time: pickArg(args, ["time", "slot"]),
          party_size: Number(pickArg(args, ["party_size", "partySize", "party", "guests"]) ?? 2) || 2,
          notes: pickArg(args, ["notes", "note"]) ?? null,
          source: pickArg(args, ["source"]) || "phone",
        };
        const tableId = pickArg(args, ["table_id", "tableId"]);
        if (tableId != null) input.table_id = Number(tableId);
        return createTableReservation(input);
      }
      default:
        return { error: `Unknown tool: ${name}` };
    }
  } catch (err) {
    return { error: err instanceof Error ? err.message : String(err) };
  }
}

export async function handleVoiceWebhook(body: any): Promise<any> {
  if (!body || typeof body !== "object") return { ok: true, ignored: true };

  // Simple custom tool-call shape: { type: "tool-call", name, arguments }
  if (
    body.type === "tool-call" ||
    body.type === "tool_call" ||
    (body.name && (body.arguments !== undefined || body.args !== undefined) && !body.message)
  ) {
    const name = String(body.name || body.tool || "");
    if (!name) return { ok: true, ignored: true };
    const result = executeVoiceTool(name, body.arguments ?? body.args ?? {});
    return { result };
  }

  const message: any = body.message && typeof body.message === "object" ? body.message : body;
  const mtype = message.type;

  if (mtype === "assistant-request") {
    const biz = getBusinessProfile();
    const llm = getLlmConfig();
    const voiceCfg = getVoiceConfig();
    const serverUrl = voiceCfg.publicBaseUrl ? `${voiceCfg.publicBaseUrl}/api/voice/webhook` : undefined;
    const tools = [
      {
        type: "function",
        function: {
          name: "check_room_availability",
          description: "Check available hotel rooms for check-in/check-out dates and guest count.",
          parameters: {
            type: "object",
            properties: {
              check_in: { type: "string", description: "YYYY-MM-DD" },
              check_out: { type: "string", description: "YYYY-MM-DD" },
              guests: { type: "number" },
            },
            required: ["check_in", "check_out"],
          },
        },
        ...(serverUrl ? { server: { url: serverUrl } } : {}),
      },
      {
        type: "function",
        function: {
          name: "create_reservation",
          description: "Create a confirmed hotel room reservation.",
          parameters: {
            type: "object",
            properties: {
              room_id: { type: "number" },
              room_type: { type: "string" },
              guest_name: { type: "string" },
              phone: { type: "string" },
              check_in: { type: "string" },
              check_out: { type: "string" },
              guests: { type: "number" },
            },
            required: ["guest_name", "check_in", "check_out"],
          },
        },
        ...(serverUrl ? { server: { url: serverUrl } } : {}),
      },
      {
        type: "function",
        function: {
          name: "get_menu",
          description: "Get the current restaurant menu and prices.",
          parameters: { type: "object", properties: {} },
        },
        ...(serverUrl ? { server: { url: serverUrl } } : {}),
      },
      {
        type: "function",
        function: {
          name: "create_order",
          description: "Place a restaurant food order (dine_in, takeaway, or room_service).",
          parameters: {
            type: "object",
            properties: {
              customer_name: { type: "string" },
              phone: { type: "string" },
              type: { type: "string", enum: ["dine_in", "takeaway", "room_service"] },
              room_number: { type: "string" },
              items: {
                type: "array",
                items: {
                  type: "object",
                  properties: { name: { type: "string" }, qty: { type: "number" } },
                  required: ["name", "qty"],
                },
              },
            },
            required: ["items"],
          },
        },
        ...(serverUrl ? { server: { url: serverUrl } } : {}),
      },
      {
        type: "function",
        function: {
          name: "check_table_availability",
          description: "Check available restaurant tables for a date, time, and party size.",
          parameters: {
            type: "object",
            properties: {
              date: { type: "string", description: "YYYY-MM-DD" },
              time: { type: "string", description: "HH:MM" },
              party_size: { type: "number" },
            },
            required: ["date", "time", "party_size"],
          },
        },
        ...(serverUrl ? { server: { url: serverUrl } } : {}),
      },
      {
        type: "function",
        function: {
          name: "create_table_reservation",
          description: "Reserve a restaurant table.",
          parameters: {
            type: "object",
            properties: {
              name: { type: "string" },
              phone: { type: "string" },
              date: { type: "string" },
              time: { type: "string" },
              party_size: { type: "number" },
            },
            required: ["name", "date", "time", "party_size"],
          },
        },
        ...(serverUrl ? { server: { url: serverUrl } } : {}),
      },
    ];
    return {
      assistant: {
        name: `${biz.name} Voice Concierge`,
        firstMessage: greeting("voice"),
        model: {
          provider: "openai",
          model: llm.model || "gpt-4o-mini",
          messages: [
            {
              role: "system",
              content: `You are the warm, concise phone concierge for ${biz.name} at ${biz.address}. Check-in ${biz.check_in}, check-out ${biz.check_out}. Restaurant hours: ${biz.restaurant_hours}. Use the provided tools to check room availability, book rooms, browse the menu, place food orders, and reserve tables. Keep responses short and natural for voice.`,
            },
          ],
          tools,
        },
        ...(serverUrl ? { serverUrl } : {}),
      },
    };
  }

  if (mtype === "tool-calls" || mtype === "tool_calls" || mtype === "function-call") {
    const list: any[] = Array.isArray(message.toolCallList)
      ? message.toolCallList
      : Array.isArray(message.toolCalls)
        ? message.toolCalls
        : Array.isArray(message.toolCallsList)
          ? message.toolCallsList
          : message.functionCall
            ? [message.functionCall]
            : [];
    const results: { toolCallId: string; result: any }[] = [];
    for (const tc of list) {
      const fn = tc && tc.function && typeof tc.function === "object" ? tc.function : tc;
      const name = fn?.name ?? tc?.name;
      if (!name) continue;
      const args = fn?.arguments ?? tc?.arguments ?? tc?.parameters ?? tc?.args ?? {};
      const result = executeVoiceTool(String(name), args);
      results.push({
        toolCallId: String(tc?.id ?? tc?.toolCallId ?? tc?.callId ?? results.length + 1),
        result,
      });
    }
    return { results };
  }

  if (mtype === "end-of-call-report" || body.type === "end-of-call-report") {
    const call: any =
      message.call && typeof message.call === "object"
        ? message.call
        : body.call && typeof body.call === "object"
          ? body.call
          : message;
    const caller = String(
      call?.customer?.number || message?.customer?.number || body?.customer?.number || call?.phoneNumber || "unknown",
    );
    const durationSec = Math.round(
      Number(
        message.durationSeconds ??
          call.durationSeconds ??
          body.durationSeconds ??
          message.artifact?.durationSeconds ??
          0,
      ) || 0,
    );
    const transcript = normalizeTranscriptInput(
      message.transcript ?? message.artifact?.transcript ?? call.transcript ?? body.transcript ?? [],
    );
    const rawSummary = message.summary ?? message.analysis?.summary ?? call.summary ?? body.summary ?? null;
    const endedReason = String(message.endedReason ?? call.endedReason ?? body.endedReason ?? "");
    const endedRaw = message.endedAt ?? call.endedAt ?? message.createdAt ?? null;
    const endedAt = typeof endedRaw === "string" && endedRaw ? endedRaw : nowIso();
    const startRaw = message.startedAt ?? call.startedAt ?? message.createdAt ?? null;
    let startedAt: string;
    if (typeof startRaw === "string" && startRaw) startedAt = startRaw;
    else {
      const t = new Date(endedAt).getTime();
      startedAt = new Date((Number.isFinite(t) ? t : Date.now()) - durationSec * 1000).toISOString();
    }
    const structuredOutcome = String(
      message.analysis?.structuredData?.outcome ??
        message.analysis?.structuredData?.result ??
        message.analysis?.structuredData?.call_outcome ??
        "",
    );
    const outcome = inferOutcome(
      structuredOutcome || String(rawSummary || "") || transcript.map((t) => t.text).join(" "),
    );
    const summary =
      typeof rawSummary === "string" && rawSummary.trim()
        ? rawSummary.trim()
        : synthesizeSummary({}, transcript, outcome);
    let status = "completed";
    if (/no[-_ ]?answer|missed|customer-did-not-answer/i.test(endedReason) && transcript.length === 0) {
      status = "missed";
    }
    const cust = findCustomerByPhone(caller);
    const res = run(
      `INSERT INTO calls (caller, customer_id, direction, status, outcome, duration_sec, summary, transcript, state, started_at, ended_at)
       VALUES (?, ?, 'inbound', ?, ?, ?, ?, ?, ?, ?, ?)`,
      caller,
      cust?.id ?? null,
      status,
      status === "missed" ? "missed" : outcome,
      durationSec,
      summary,
      JSON.stringify(transcript),
      JSON.stringify({ source: "webhook", ...(endedReason ? { endedReason } : {}) }),
      startedAt,
      endedAt,
    );
    const row = parseCallRow(queryOne<any>("SELECT * FROM calls WHERE id = ?", res.lastInsertRowid));
    return { ok: true, call: row };
  }

  return { ok: true, ignored: true };
}

function escapeXml(str: string): string {
  return String(str)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&apos;");
}

function twimlXml(inner: string): Response {
  return new Response(`<?xml version="1.0" encoding="UTF-8"?><Response>${inner}</Response>`, {
    status: 200,
    headers: { "Content-Type": "text/xml; charset=utf-8" },
  });
}

function findActiveCallBySid(callSid: string): any | null {
  if (!callSid) return null;
  const rows = queryAll<any>(
    "SELECT * FROM calls WHERE status = 'in_progress' ORDER BY id DESC LIMIT 50",
  );
  for (const row of rows) {
    const parsed = parseCallRow(row);
    if (parsed?.state?.callSid === callSid) return parsed;
  }
  return null;
}

function attachCallSid(callId: number, callSid: string): void {
  if (!callSid) return;
  const row = queryOne<any>("SELECT state FROM calls WHERE id = ?", callId);
  if (!row) return;
  const parsed = parseCallRow(row);
  const nextState = { ...(parsed.state || {}), callSid, source: "twilio" };
  run("UPDATE calls SET state = ? WHERE id = ?", JSON.stringify(nextState), callId);
}

export async function handleTwilioVoiceWebhook(params: URLSearchParams): Promise<Response> {
  const callSid = (params.get("CallSid") || "").trim();
  const caller = (params.get("From") || "+234 800 555 0199").trim();
  const speech = (params.get("SpeechResult") || "").trim();
  const callStatus = (params.get("CallStatus") || "").toLowerCase().trim();
  const voice = "Polly.Joanna";

  const existing = findActiveCallBySid(callSid);

  // Status callback when call ends on Twilio's side
  if (!speech && ["completed", "busy", "no-answer", "canceled", "failed"].includes(callStatus)) {
    if (existing) endVoiceCall(existing.id, "twilio");
    return twimlXml("");
  }

  // Initial call answer (no speech yet)
  if (!speech) {
    if (!existing) {
      const started = await handleVoiceTurn({ caller, utterance: "" });
      attachCallSid(started.call.id, callSid);
      return twimlXml(
        `<Gather input="speech" action="/api/voice/webhook" method="POST" speechTimeout="auto" language="en-NG">` +
          `<Say voice="${voice}">${escapeXml(started.reply)}</Say>` +
        `</Gather>` +
        `<Say voice="${voice}">I didn&apos;t catch that. How can I help you today?</Say>` +
        `<Redirect method="POST">/api/voice/webhook</Redirect>`,
      );
    }
    return twimlXml(
      `<Gather input="speech" action="/api/voice/webhook" method="POST" speechTimeout="auto" language="en-NG">` +
        `<Say voice="${voice}">How can I help you today?</Say>` +
      `</Gather>` +
      `<Say voice="${voice}">Goodbye for now.</Say><Hangup/>`,
    );
  }

  // Caller spoke — run through the shared concierge brain
  const turn = await handleVoiceTurn({
    call_id: existing?.id ?? null,
    caller,
    utterance: speech,
  });
  if (callSid) attachCallSid(turn.call.id, callSid);

  if (turn.done) {
    const transferTo = getVoiceConfig().transferNumber;
    if (turn.call?.status === "transferred" && transferTo) {
      return twimlXml(
        `<Say voice="${voice}">${escapeXml(turn.reply)}</Say>` +
        `<Dial>${escapeXml(transferTo)}</Dial>`,
      );
    }
    return twimlXml(`<Say voice="${voice}">${escapeXml(turn.reply)}</Say><Hangup/>`);
  }

  return twimlXml(
    `<Gather input="speech" action="/api/voice/webhook" method="POST" speechTimeout="auto" language="en-NG">` +
      `<Say voice="${voice}">${escapeXml(turn.reply)}</Say>` +
    `</Gather>` +
    `<Say voice="${voice}">Are you still there? How else can I help?</Say>` +
    `<Redirect method="POST">/api/voice/webhook</Redirect>`,
  );
}
