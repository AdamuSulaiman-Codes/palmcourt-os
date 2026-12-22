import { addAudit, queryAll, queryOne, run } from "../db";
import { Router, bad, json } from "../http";
import {
  EDITABLE_SETTING_KEYS,
  SECRET_KEYS,
  getBusinessProfile,
  getLlmConfig,
  getSetting,
  getVoiceConfig,
  getWhatsappConfig,
  maskSecret,
  setSetting,
} from "../config";
import { testLlmConnection } from "../agent/llm";
import { sendWhatsappDetailed } from "../agent/whatsapp";

function actorOf(user: any): string {
  return user?.name || "system";
}

function parseId(raw: string): number {
  const id = Number(raw);
  if (!Number.isInteger(id) || id <= 0) bad("Not found", 404);
  return id;
}

async function readBody(ctx: { body: <T = any>() => Promise<T> }): Promise<any> {
  const body = await ctx.body<any>();
  if (!body || typeof body !== "object" || Array.isArray(body)) bad("Invalid request body");
  return body;
}

function normalizeKeywords(value: any): string {
  if (Array.isArray(value)) {
    return value.map((v) => String(v).trim()).filter(Boolean).join(",");
  }
  return value == null ? "" : String(value).trim();
}

function getFaq(id: number): any | null {
  return queryOne<any>("SELECT * FROM faqs WHERE id = ?", id);
}

function buildIntegrationsPayload() {
  const wa = getWhatsappConfig();
  const voice = getVoiceConfig();
  const llm = getLlmConfig();
  const publicBaseUrl = voice.publicBaseUrl || "";

  return {
    public_base_url: publicBaseUrl,
    whatsapp: {
      webhook: "/api/whatsapp/webhook",
      full_webhook: publicBaseUrl ? `${publicBaseUrl}/api/whatsapp/webhook` : "/api/whatsapp/webhook",
      configured: wa.configured,
      provider: wa.provider,
      meta_configured: wa.metaConfigured,
      twilio_configured: wa.twilioConfigured,
      phone_number_id: wa.phoneNumberId || "",
      verify_token: wa.verifyToken,
      has_token: Boolean(wa.token),
      token_hint: maskSecret(wa.token),
      has_app_secret: Boolean(wa.appSecret),
      twilio_account_sid: wa.twilioAccountSid || "",
      has_twilio_auth_token: Boolean(wa.twilioAuthToken),
      twilio_auth_token_hint: maskSecret(wa.twilioAuthToken),
      twilio_whatsapp_number: wa.twilioWhatsappNumber || "",
    },
    voice: {
      webhook: "/api/voice/webhook",
      full_webhook: publicBaseUrl ? `${publicBaseUrl}/api/voice/webhook` : "/api/voice/webhook",
      configured: voice.configured,
      provider: voice.provider,
      has_api_key: Boolean(voice.voiceApiKey),
      api_key_hint: maskSecret(voice.voiceApiKey),
      twilio_phone_number: voice.twilioPhoneNumber || "",
      transfer_number: voice.transferNumber || "",
    },
    llm: {
      configured: llm.configured,
      provider: llm.provider,
      model: llm.model,
      base_url: llm.baseUrl,
      has_api_key: Boolean(llm.apiKey),
      api_key_hint: maskSecret(llm.apiKey),
      explicit_provider: getSetting("LLM_PROVIDER") || "",
      explicit_base_url: getSetting("LLM_BASE_URL") || "",
      explicit_model: getSetting("LLM_MODEL") || "",
    },
  };
}

export function registerSettings(router: Router) {
  router.get("/api/settings/faqs", () => {
    return { faqs: queryAll<any>("SELECT * FROM faqs ORDER BY id") };
  });

  router.post(
    "/api/settings/faqs",
    async (ctx) => {
      const body = await readBody(ctx);
      const question = String(body.question ?? "").trim();
      const answer = String(body.answer ?? "").trim();
      if (!question || !answer) bad("Question and answer are required");
      const keywords = normalizeKeywords(body.keywords);
      const res = run(
        "INSERT INTO faqs (question, answer, keywords) VALUES (?,?,?)",
        question,
        answer,
        keywords,
      );
      addAudit(actorOf(ctx.user), "settings.faq.created", "faq", res.lastInsertRowid, { question });
      return json({ faq: getFaq(res.lastInsertRowid) }, 201);
    },
    { roles: ["admin", "manager"] },
  );

  router.patch(
    "/api/settings/faqs/:id",
    async (ctx) => {
      const id = parseId(ctx.params.id);
      const existing = getFaq(id);
      if (!existing) bad("FAQ not found", 404);
      const body = await readBody(ctx);
      const question = body.question !== undefined ? String(body.question).trim() : existing.question;
      const answer = body.answer !== undefined ? String(body.answer).trim() : existing.answer;
      if (!question || !answer) bad("Question and answer are required");
      const keywords =
        body.keywords !== undefined ? normalizeKeywords(body.keywords) : existing.keywords ?? "";
      run("UPDATE faqs SET question = ?, answer = ?, keywords = ? WHERE id = ?", question, answer, keywords, id);
      addAudit(actorOf(ctx.user), "settings.faq.updated", "faq", id, { question });
      return { faq: getFaq(id) };
    },
    { roles: ["admin", "manager"] },
  );

  router.delete(
    "/api/settings/faqs/:id",
    (ctx) => {
      const id = parseId(ctx.params.id);
      const existing = getFaq(id);
      if (!existing) bad("FAQ not found", 404);
      run("DELETE FROM faqs WHERE id = ?", id);
      addAudit(actorOf(ctx.user), "settings.faq.deleted", "faq", id, { question: existing.question });
      return { ok: true };
    },
    { roles: ["admin", "manager"] },
  );

  router.get("/api/settings/business", () => ({ business: getBusinessProfile() }));

  router.patch(
    "/api/settings/business",
    async (ctx) => {
      const body = await readBody(ctx);
      const map: Record<string, string> = {
        name: "BUSINESS_NAME",
        address: "BUSINESS_ADDRESS",
        phone: "BUSINESS_PHONE",
        whatsapp: "BUSINESS_WHATSAPP",
        email: "BUSINESS_EMAIL",
        check_in: "BUSINESS_CHECK_IN",
        check_out: "BUSINESS_CHECK_OUT",
        restaurant_hours: "BUSINESS_RESTAURANT_HOURS",
        room_service_until: "BUSINESS_ROOM_SERVICE_UNTIL",
      };
      const updated: string[] = [];
      for (const [field, key] of Object.entries(map)) {
        if (body[field] !== undefined) {
          setSetting(key, body[field] == null ? "" : String(body[field]));
          updated.push(field);
        }
      }
      addAudit(actorOf(ctx.user), "settings.business.updated", "settings", "business", { fields: updated });
      return { business: getBusinessProfile() };
    },
    { roles: ["admin", "manager"] },
  );

  router.get("/api/settings/integrations", () => buildIntegrationsPayload(), { roles: ["admin", "manager"] });

  router.patch(
    "/api/settings/integrations",
    async (ctx) => {
      const body = await readBody(ctx);
      const updated: string[] = [];
      for (const [key, rawVal] of Object.entries(body)) {
        if (!EDITABLE_SETTING_KEYS.has(key)) continue;
        if (rawVal === undefined) continue;
        // Skip unchanged masked placeholders for secrets
        if (SECRET_KEYS.has(key) && typeof rawVal === "string" && (rawVal.includes("…") || rawVal.includes("••"))) {
          continue;
        }
        setSetting(key, rawVal == null ? "" : String(rawVal));
        updated.push(key);
      }
      addAudit(actorOf(ctx.user), "settings.integrations.updated", "settings", "integrations", {
        keys: updated,
      });
      return buildIntegrationsPayload();
    },
    { roles: ["admin", "manager"] },
  );

  router.post(
    "/api/settings/test/llm",
    async (ctx) => {
      const result = await testLlmConnection();
      addAudit(actorOf(ctx.user), "settings.test.llm", "settings", "llm", {
        ok: result.ok,
        provider: result.provider,
        model: result.model,
        latencyMs: result.latencyMs,
      });
      return result;
    },
    { roles: ["admin", "manager"] },
  );

  router.post(
    "/api/settings/test/whatsapp",
    async (ctx) => {
      const body = await readBody(ctx);
      const to = String(body.to ?? "").trim();
      if (!to) bad("Recipient phone number is required");
      const biz = getBusinessProfile();
      const message =
        String(body.message ?? "").trim() ||
        `Hello from ${biz.name}! Your WhatsApp bot integration is connected and ready for testing.`;
      const result = await sendWhatsappDetailed(to, message);
      addAudit(actorOf(ctx.user), "settings.test.whatsapp", "settings", "whatsapp", {
        to,
        ok: result.ok,
        provider: result.provider,
      });
      return result;
    },
    { roles: ["admin", "manager"] },
  );
}
