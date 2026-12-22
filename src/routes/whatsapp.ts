import type { Router } from "../http";
import { bad } from "../http";
import {
  verifyWebhook,
  verifyMetaSignature,
  parseMetaWebhook,
  parseTwilioWhatsappWebhook,
  twimlMessageResponse,
  isDuplicateMessageId,
  handleIncomingWhatsapp,
} from "../agent/whatsapp";

export function registerWhatsapp(router: Router) {
  router.get("/api/whatsapp/webhook", (ctx) => verifyWebhook(ctx.req, ctx.url), { public: true });

  router.post(
    "/api/whatsapp/webhook",
    async (ctx) => {
      const contentType = (ctx.req.headers.get("content-type") || "").toLowerCase();
      const rawBody = await ctx.req.text();

      // Twilio WhatsApp Sandbox / Business sends application/x-www-form-urlencoded
      if (contentType.includes("application/x-www-form-urlencoded")) {
        const params = new URLSearchParams(rawBody);
        const msg = parseTwilioWhatsappWebhook(params);
        if (!msg) return twimlMessageResponse(null);
        if (isDuplicateMessageId(msg.id)) return twimlMessageResponse(null);
        const result = await handleIncomingWhatsapp({
          from: msg.from,
          name: msg.name,
          text: msg.text,
          skipOutbound: true,
        });
        return twimlMessageResponse(result.reply);
      }

      // Meta Cloud API (or direct JSON test payload)
      if (!verifyMetaSignature(rawBody, ctx.req.headers.get("x-hub-signature-256"))) {
        bad("Invalid webhook signature", 403);
      }

      let body: any;
      try {
        body = rawBody.trim() ? JSON.parse(rawBody) : {};
      } catch {
        bad("Invalid JSON body", 400);
      }

      const incoming = parseMetaWebhook(body);
      let received = 0;
      let skipped = 0;
      for (const msg of incoming) {
        if (isDuplicateMessageId(msg.id)) {
          skipped++;
          continue;
        }
        try {
          await handleIncomingWhatsapp({ from: msg.from, name: msg.name, text: msg.text });
          received++;
        } catch (err) {
          console.error("[whatsapp:webhook] message failed", err instanceof Error ? err.message : String(err));
        }
      }
      return { received, skipped };
    },
    { public: true },
  );
}
