import { createHmac, timingSafeEqual } from "node:crypto";
import { queryAll, queryOne, run } from "../db";
import { getWhatsappConfig } from "../config";
import { safeParse, upsertCustomer } from "../tools";
import { nowIso } from "../util";
import { respond } from "./brain";

const seenMessageIds = new Set<string>();
const MAX_SEEN_IDS = 500;

export function isDuplicateMessageId(id?: string): boolean {
  if (!id) return false;
  if (seenMessageIds.has(id)) return true;
  seenMessageIds.add(id);
  if (seenMessageIds.size > MAX_SEEN_IDS) {
    const first = seenMessageIds.values().next().value;
    if (first) seenMessageIds.delete(first);
  }
  return false;
}

export function resetSeenMessageIds(): void {
  seenMessageIds.clear();
}

export function verifyWebhook(_req: Request, url: URL): Response {
  const mode = url.searchParams.get("hub.mode");
  const token = url.searchParams.get("hub.verify_token");
  const challenge = url.searchParams.get("hub.challenge") ?? "";
  const expected = getWhatsappConfig().verifyToken;
  if (mode === "subscribe" && token === expected) {
    return new Response(challenge, {
      status: 200,
      headers: { "Content-Type": "text/plain; charset=utf-8" },
    });
  }
  return new Response("Forbidden", { status: 403, headers: { "Content-Type": "text/plain; charset=utf-8" } });
}

export function verifyMetaSignature(rawBody: string, signatureHeader: string | null): boolean {
  const appSecret = getWhatsappConfig().appSecret;
  if (!appSecret) return true;
  if (!signatureHeader || !signatureHeader.startsWith("sha256=")) return false;
  const provided = signatureHeader.slice(7).trim();
  const expected = createHmac("sha256", appSecret).update(rawBody, "utf8").digest("hex");
  try {
    const a = Buffer.from(provided, "hex");
    const b = Buffer.from(expected, "hex");
    if (a.length !== b.length) return false;
    return timingSafeEqual(a, b);
  } catch {
    return false;
  }
}

export interface ParsedInbound {
  from: string;
  name?: string;
  text: string;
  id?: string;
}

function extractMetaMessageText(msg: any): string {
  if (!msg || typeof msg !== "object") return "";
  if (typeof msg.text?.body === "string" && msg.text.body.trim()) return msg.text.body.trim();
  if (typeof msg.interactive?.button_reply?.title === "string" && msg.interactive.button_reply.title.trim()) {
    return msg.interactive.button_reply.title.trim();
  }
  if (typeof msg.interactive?.list_reply?.title === "string" && msg.interactive.list_reply.title.trim()) {
    return msg.interactive.list_reply.title.trim();
  }
  if (typeof msg.button?.text === "string" && msg.button.text.trim()) return msg.button.text.trim();
  if (typeof msg.image?.caption === "string" && msg.image.caption.trim()) return msg.image.caption.trim();
  if (typeof msg.document?.caption === "string" && msg.document.caption.trim()) return msg.document.caption.trim();
  if (typeof msg.video?.caption === "string" && msg.video.caption.trim()) return msg.video.caption.trim();
  return "";
}

export function parseMetaWebhook(body: any): ParsedInbound[] {
  const out: ParsedInbound[] = [];
  if (!body || typeof body !== "object") return out;

  if (Array.isArray(body.entry)) {
    for (const entry of body.entry) {
      const changes = Array.isArray(entry?.changes) ? entry.changes : [];
      for (const change of changes) {
        const value = change?.value;
        if (!value || typeof value !== "object") continue;
        const nameByWaId = new Map<string, string>();
        const contacts = Array.isArray(value.contacts) ? value.contacts : [];
        for (const c of contacts) {
          const id = c?.wa_id ?? c?.user_id;
          const name = c?.profile?.name;
          if (id && name) nameByWaId.set(String(id), String(name));
        }
        const messages = Array.isArray(value.messages) ? value.messages : [];
        for (const msg of messages) {
          const from = msg?.from ? String(msg.from) : "";
          if (!from) continue;
          const text = extractMetaMessageText(msg);
          if (!text) continue;
          const item: ParsedInbound = { from, text };
          const nm = nameByWaId.get(from);
          if (nm) item.name = nm;
          if (msg?.id) item.id = String(msg.id);
          out.push(item);
        }
      }
    }
  }

  if (out.length === 0 && body.from && (typeof body.message === "string" || typeof body.text === "string")) {
    const text = typeof body.message === "string" ? body.message : body.text;
    if (typeof text === "string" && text.trim()) {
      const item: ParsedInbound = { from: String(body.from), text: text.trim() };
      if (body.name) item.name = String(body.name);
      if (body.id) item.id = String(body.id);
      out.push(item);
    }
  }

  return out;
}

export function parseTwilioWhatsappWebhook(params: URLSearchParams): ParsedInbound | null {
  const rawFrom = (params.get("From") || "").trim();
  const body = (params.get("Body") || "").trim();
  if (!rawFrom || !body) return null;
  const from = rawFrom.replace(/^whatsapp:/i, "").trim();
  const name = (params.get("ProfileName") || "").trim() || undefined;
  const id = (params.get("MessageSid") || "").trim() || undefined;
  return { from, name, text: body, id };
}

function escapeXml(str: string): string {
  return String(str)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&apos;");
}

export function twimlMessageResponse(reply: string | null): Response {
  const xml = reply
    ? `<?xml version="1.0" encoding="UTF-8"?><Response><Message>${escapeXml(reply)}</Message></Response>`
    : `<?xml version="1.0" encoding="UTF-8"?><Response></Response>`;
  return new Response(xml, {
    status: 200,
    headers: { "Content-Type": "text/xml; charset=utf-8" },
  });
}

function normalizeMetaPhone(phone: string): string {
  return String(phone || "").replace(/^whatsapp:/i, "").replace(/[^\d]/g, "");
}

function normalizeTwilioWhatsapp(phone: string): string {
  const clean = String(phone || "").replace(/^whatsapp:/i, "").replace(/[\s()-]/g, "");
  const withPlus = clean.startsWith("+") ? clean : `+${clean}`;
  return `whatsapp:${withPlus}`;
}

export interface WhatsappDeliveryResult {
  ok: boolean;
  provider: "meta" | "twilio" | "demo";
  messageId?: string;
  error?: string;
}

export async function sendWhatsappDetailed(to: string, text: string): Promise<WhatsappDeliveryResult> {
  const cfg = getWhatsappConfig();

  if (cfg.metaConfigured && cfg.token && cfg.phoneNumberId) {
    const recipient = normalizeMetaPhone(to);
    if (!recipient) {
      return { ok: false, provider: "meta", error: "Invalid recipient phone number" };
    }
    try {
      const res = await fetch(`https://graph.facebook.com/v21.0/${cfg.phoneNumberId}/messages`, {
        method: "POST",
        headers: {
          Authorization: `Bearer ${cfg.token}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          messaging_product: "whatsapp",
          to: recipient,
          type: "text",
          text: { preview_url: false, body: text },
        }),
        signal: AbortSignal.timeout(10000),
      });
      const raw = await res.text().catch(() => "");
      if (!res.ok) {
        let detail = raw;
        try {
          const parsed = JSON.parse(raw);
          detail = parsed?.error?.message || raw;
        } catch {
          // keep raw
        }
        console.error("[whatsapp:meta] send failed", res.status, detail.slice(0, 240));
        return { ok: false, provider: "meta", error: `Meta API HTTP ${res.status}: ${String(detail).slice(0, 240)}` };
      }
      let messageId: string | undefined;
      try {
        const parsed = JSON.parse(raw);
        messageId = parsed?.messages?.[0]?.id;
      } catch {
        // ignore
      }
      return { ok: true, provider: "meta", messageId };
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      console.error("[whatsapp:meta] send error", msg);
      return { ok: false, provider: "meta", error: msg };
    }
  }

  if (cfg.twilioConfigured && cfg.twilioAccountSid && cfg.twilioAuthToken && cfg.twilioWhatsappNumber) {
    try {
      const form = new URLSearchParams();
      form.set("From", normalizeTwilioWhatsapp(cfg.twilioWhatsappNumber));
      form.set("To", normalizeTwilioWhatsapp(to));
      form.set("Body", text);

      const auth = Buffer.from(`${cfg.twilioAccountSid}:${cfg.twilioAuthToken}`).toString("base64");
      const res = await fetch(
        `https://api.twilio.com/2010-04-01/Accounts/${cfg.twilioAccountSid}/Messages.json`,
        {
          method: "POST",
          headers: {
            Authorization: `Basic ${auth}`,
            "Content-Type": "application/x-www-form-urlencoded",
          },
          body: form.toString(),
          signal: AbortSignal.timeout(10000),
        },
      );
      const raw = await res.text().catch(() => "");
      if (!res.ok) {
        let detail = raw;
        try {
          const parsed = JSON.parse(raw);
          detail = parsed?.message || raw;
        } catch {
          // keep raw
        }
        console.error("[whatsapp:twilio] send failed", res.status, detail.slice(0, 240));
        return { ok: false, provider: "twilio", error: `Twilio HTTP ${res.status}: ${String(detail).slice(0, 240)}` };
      }
      let messageId: string | undefined;
      try {
        const parsed = JSON.parse(raw);
        messageId = parsed?.sid;
      } catch {
        // ignore
      }
      return { ok: true, provider: "twilio", messageId };
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      console.error("[whatsapp:twilio] send error", msg);
      return { ok: false, provider: "twilio", error: msg };
    }
  }

  console.log("[whatsapp:out]", to, text);
  return { ok: false, provider: "demo", error: "Demo mode — configure Meta Cloud API or Twilio WhatsApp credentials." };
}

export async function sendWhatsappText(to: string, text: string): Promise<boolean> {
  const res = await sendWhatsappDetailed(to, text);
  return res.ok;
}

export function getConversationWithMessages(id: number): { conversation: any; messages: any[] } | null {
  const conversation = queryOne<any>("SELECT * FROM conversations WHERE id = ?", id);
  if (!conversation) return null;
  const messages = queryAll<any>(
    "SELECT * FROM messages WHERE conversation_id = ? ORDER BY id ASC",
    conversation.id,
  );
  return { conversation, messages };
}

export interface IncomingResult {
  conversation: any;
  messages: any[];
  reply: string | null;
  handoff: boolean;
}

export async function handleIncomingWhatsapp(input: {
  from: string;
  name?: string;
  text: string;
  skipOutbound?: boolean;
}): Promise<IncomingResult> {
  const from = String(input.from || "").trim();
  const text = String(input.text || "").trim();
  const now = nowIso();

  let conversation = queryOne<any>(
    "SELECT * FROM conversations WHERE channel = 'whatsapp' AND contact = ? ORDER BY id DESC LIMIT 1",
    from,
  );

  let existingCustomer: any = null;
  if (conversation?.customer_id) {
    existingCustomer = queryOne<any>("SELECT * FROM customers WHERE id = ?", conversation.customer_id);
  }

  const customerName = input.name?.trim() || existingCustomer?.name || "WhatsApp guest";
  let customerId: number | null = conversation?.customer_id ?? null;
  if (!customerId || !existingCustomer) {
    customerId = upsertCustomer({ name: customerName, phone: from });
    existingCustomer = queryOne<any>("SELECT * FROM customers WHERE id = ?", customerId);
  } else if (input.name && input.name.trim() && existingCustomer && (!existingCustomer.name || existingCustomer.name === "Guest")) {
    upsertCustomer({ name: input.name.trim(), phone: from });
    existingCustomer = queryOne<any>("SELECT * FROM customers WHERE id = ?", customerId);
  }

  if (!conversation) {
    const res = run(
      `INSERT INTO conversations (channel, contact, customer_id, status, last_message_at, created_at)
       VALUES ('whatsapp', ?, ?, 'ai', ?, ?)`,
      from,
      customerId,
      now,
      now,
    );
    conversation = queryOne<any>("SELECT * FROM conversations WHERE id = ?", res.lastInsertRowid);
  } else if (!conversation.customer_id && customerId) {
    run("UPDATE conversations SET customer_id = ? WHERE id = ?", customerId, conversation.id);
    conversation.customer_id = customerId;
  }

  // Reopen a closed conversation on a new inbound message
  if (conversation.status === "closed") {
    run("UPDATE conversations SET status = 'ai', handoff_reason = NULL WHERE id = ?", conversation.id);
    conversation.status = "ai";
    conversation.handoff_reason = null;
  }

  run(
    "INSERT INTO messages (conversation_id, sender, content, created_at) VALUES (?, 'customer', ?, ?)",
    conversation.id,
    text,
    now,
  );
  run("UPDATE conversations SET last_message_at = ? WHERE id = ?", now, conversation.id);

  if (conversation.status === "human") {
    const fresh = queryOne<any>("SELECT * FROM conversations WHERE id = ?", conversation.id);
    const messages = queryAll<any>(
      "SELECT * FROM messages WHERE conversation_id = ? ORDER BY id ASC",
      conversation.id,
    );
    return { conversation: fresh, messages, reply: null, handoff: false };
  }

  const recentDesc = queryAll<any>(
    "SELECT sender, content FROM messages WHERE conversation_id = ? ORDER BY id DESC LIMIT 20",
    conversation.id,
  );
  const history = recentDesc.reverse().map((m) => ({ sender: String(m.sender), content: String(m.content) }));
  let state: Record<string, any> = {};
  const parsedState = safeParse(conversation.agent_state);
  if (parsedState && typeof parsedState === "object" && !Array.isArray(parsedState)) state = parsedState;

  const result = await respond({
    text,
    state,
    history,
    channel: "whatsapp",
    customer: {
      name: existingCustomer?.name ?? input.name ?? null,
      phone: from,
      customer_id: customerId,
    },
  });

  const replyAt = nowIso();
  run(
    "INSERT INTO messages (conversation_id, sender, content, created_at) VALUES (?, 'ai', ?, ?)",
    conversation.id,
    result.reply,
    replyAt,
  );

  const nextStatus = result.handoff ? "human" : conversation.status === "human" ? "human" : "ai";
  const nextReason = result.handoff ? result.handoffReason || "Guest requested a human" : conversation.handoff_reason ?? null;

  run(
    "UPDATE conversations SET status = ?, handoff_reason = ?, agent_state = ?, last_message_at = ? WHERE id = ?",
    nextStatus,
    nextReason,
    JSON.stringify(result.state ?? state),
    replyAt,
    conversation.id,
  );

  if (!input.skipOutbound) {
    try {
      await sendWhatsappText(from, result.reply);
    } catch {
      // sendWhatsappText never throws, but never let delivery break the flow
    }
  }

  const fresh = queryOne<any>("SELECT * FROM conversations WHERE id = ?", conversation.id);
  const messages = queryAll<any>(
    "SELECT * FROM messages WHERE conversation_id = ? ORDER BY id ASC",
    conversation.id,
  );
  return { conversation: fresh, messages, reply: result.reply, handoff: !!result.handoff };
}
