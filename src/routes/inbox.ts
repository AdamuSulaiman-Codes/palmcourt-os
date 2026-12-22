import type { Router } from "../http";
import { bad } from "../http";
import { actorName } from "../auth";
import { addAudit, queryAll, queryOne, run } from "../db";
import { nowIso } from "../util";
import { getConversationWithMessages, handleIncomingWhatsapp, sendWhatsappDetailed } from "../agent/whatsapp";

function parseId(raw: string | undefined): number {
  const id = Number(raw);
  if (!Number.isFinite(id) || id <= 0) bad("Conversation not found", 404);
  return id;
}

function messagesFor(conversationId: number): any[] {
  return queryAll<any>("SELECT * FROM messages WHERE conversation_id = ? ORDER BY id ASC", conversationId);
}

export function registerInbox(router: Router) {
  router.get("/api/inbox/conversations", (ctx) => {
    const channel = ctx.url.searchParams.get("channel");
    const params: any[] = [];
    let where = "";
    if (channel && channel !== "all") {
      where = "WHERE c.channel = ?";
      params.push(channel);
    }
    const conversations = queryAll<any>(
      `SELECT c.*, cu.name as customer_name,
        (SELECT m.content FROM messages m WHERE m.conversation_id = c.id ORDER BY m.id DESC LIMIT 1) as last_message,
        (SELECT m.sender FROM messages m WHERE m.conversation_id = c.id ORDER BY m.id DESC LIMIT 1) as last_sender,
        (SELECT COUNT(*) FROM messages m WHERE m.conversation_id = c.id) as message_count
       FROM conversations c
       LEFT JOIN customers cu ON cu.id = c.customer_id
       ${where}
       ORDER BY c.last_message_at DESC, c.id DESC`,
      ...params,
    );
    return { conversations };
  });

  router.get("/api/inbox/conversations/:id", (ctx) => {
    const id = parseId(ctx.params.id);
    const result = getConversationWithMessages(id);
    if (!result) bad("Conversation not found", 404);
    return result;
  });

  router.post("/api/inbox/simulate", async (ctx) => {
    const body = await ctx.body<{ contact?: string; name?: string; message?: string }>();
    const message = typeof body?.message === "string" ? body.message.trim() : "";
    if (!message) bad("Message is required");
    const contact = (body?.contact && String(body.contact).trim()) || "+234 800 555 0101";
    const name = (body?.name && String(body.name).trim()) || "Demo Guest";
    const actor = actorName(ctx.user);
    const result = await handleIncomingWhatsapp({ from: contact, name, text: message });
    addAudit(actor, "whatsapp.simulated", "conversation", result.conversation?.id, {
      contact,
      message,
      reply: result.reply,
      handoff: result.handoff,
    });
    return result;
  });

  router.post("/api/inbox/conversations/:id/mode", async (ctx) => {
    const id = parseId(ctx.params.id);
    const body = await ctx.body<{ mode?: string; reason?: string }>();
    const mode = body?.mode;
    if (mode !== "ai" && mode !== "human") bad("mode must be 'ai' or 'human'");
    const conv = queryOne<any>("SELECT * FROM conversations WHERE id = ?", id);
    if (!conv) bad("Conversation not found", 404);
    const actor = actorName(ctx.user);
    const now = nowIso();
    if (mode === "human") {
      const reason = body?.reason && String(body.reason).trim() ? String(body.reason).trim() : "Taken over by staff";
      run("UPDATE conversations SET status = 'human', handoff_reason = ? WHERE id = ?", reason, id);
      run(
        "INSERT INTO messages (conversation_id, sender, content, created_at) VALUES (?, 'system', ?, ?)",
        id,
        `Taken over by ${actor}`,
        now,
      );
    } else {
      run("UPDATE conversations SET status = 'ai', handoff_reason = NULL WHERE id = ?", id);
      run(
        "INSERT INTO messages (conversation_id, sender, content, created_at) VALUES (?, 'system', ?, ?)",
        id,
        `AI assistant re-enabled by ${actor}`,
        now,
      );
    }
    run("UPDATE conversations SET last_message_at = ? WHERE id = ?", now, id);
    const conversation = queryOne<any>("SELECT * FROM conversations WHERE id = ?", id);
    return { conversation, messages: messagesFor(id) };
  });

  router.post("/api/inbox/conversations/:id/reply", async (ctx) => {
    const id = parseId(ctx.params.id);
    const body = await ctx.body<{ content?: string }>();
    const content = typeof body?.content === "string" ? body.content.trim() : "";
    if (!content) bad("Reply content is required");
    const conv = queryOne<any>("SELECT * FROM conversations WHERE id = ?", id);
    if (!conv) bad("Conversation not found", 404);
    const actor = actorName(ctx.user);
    const now = nowIso();
    run(
      "INSERT INTO messages (conversation_id, sender, content, meta, created_at) VALUES (?, 'staff', ?, ?, ?)",
      id,
      content,
      JSON.stringify({ author: actor }),
      now,
    );
    if (conv.status === "ai") {
      run("UPDATE conversations SET status = 'human' WHERE id = ?", id);
    }
    run("UPDATE conversations SET last_message_at = ? WHERE id = ?", now, id);
    let delivery: { ok: boolean; provider: string; error?: string; messageId?: string } | null = null;
    if (conv.channel === "whatsapp" && conv.contact) {
      delivery = await sendWhatsappDetailed(conv.contact, content);
    }
    addAudit(actor, "inbox.staff_reply", "conversation", id, {
      preview: content.slice(0, 160),
      delivered: delivery?.ok ?? false,
      provider: delivery?.provider ?? "demo",
    });
    const conversation = queryOne<any>("SELECT * FROM conversations WHERE id = ?", id);
    return { conversation, messages: messagesFor(id), delivery };
  });

  router.post("/api/inbox/conversations/:id/close", (ctx) => {
    const id = parseId(ctx.params.id);
    const conv = queryOne<any>("SELECT * FROM conversations WHERE id = ?", id);
    if (!conv) bad("Conversation not found", 404);
    const actor = actorName(ctx.user);
    const now = nowIso();
    run("UPDATE conversations SET status = 'closed', last_message_at = ? WHERE id = ?", now, id);
    run(
      "INSERT INTO messages (conversation_id, sender, content, created_at) VALUES (?, 'system', ?, ?)",
      id,
      `Conversation closed by ${actor}`,
      now,
    );
    const conversation = queryOne<any>("SELECT * FROM conversations WHERE id = ?", id);
    return { conversation };
  });
}
