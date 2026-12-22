import { createHmac } from "node:crypto";
import { beforeAll, beforeEach, expect, test } from "bun:test";

process.env.DB_PATH = ":memory:";
delete process.env.LLM_PROVIDER;
delete process.env.LLM_API_KEY;
delete process.env.LLM_BASE_URL;
delete process.env.LLM_MODEL;
delete process.env.OPENAI_API_KEY;
delete process.env.DEEPSEEK_API_KEY;
delete process.env.GEMINI_API_KEY;
delete process.env.GROQ_API_KEY;
delete process.env.OPENROUTER_API_KEY;
delete process.env.WHATSAPP_TOKEN;
delete process.env.WHATSAPP_PHONE_NUMBER_ID;
delete process.env.WHATSAPP_APP_SECRET;
delete process.env.TWILIO_ACCOUNT_SID;
delete process.env.TWILIO_AUTH_TOKEN;
delete process.env.TWILIO_WHATSAPP_NUMBER;
delete process.env.TWILIO_PHONE_NUMBER;
delete process.env.VOICE_TRANSFER_NUMBER;
process.env.WHATSAPP_VERIFY_TOKEN = "palmcourt-demo";

const { fetchHandler } = await import("../server");
const { run } = await import("../db");
const { getLlmConfig, setSetting } = await import("../config");
const { resetSeenMessageIds } = await import("../agent/whatsapp");

let adminToken = "";

async function api(method: string, path: string, body?: any, token = adminToken) {
  const headers: Record<string, string> = {};
  if (token) headers.Authorization = `Bearer ${token}`;
  if (body !== undefined) headers["Content-Type"] = "application/json";
  const res = await fetchHandler(
    new Request(`http://localhost${path}`, {
      method,
      headers,
      body: body !== undefined ? JSON.stringify(body) : undefined,
    }),
  );
  const text = await res.text();
  let data: any = null;
  try {
    data = text ? JSON.parse(text) : null;
  } catch {
    data = text;
  }
  return { status: res.status, data, headers: res.headers };
}

beforeAll(async () => {
  const login = await api("POST", "/api/auth/login", { email: "admin@palmcourt.demo", password: "demo1234" }, "");
  expect(login.status).toBe(200);
  adminToken = login.data.token;
});

beforeEach(() => {
  run("DELETE FROM app_settings");
  resetSeenMessageIds();
});

test("LLM config auto-detects OpenAI, Gemini, Groq, and OpenRouter keys", () => {
  setSetting("LLM_API_KEY", "AIzaSyDemoGeminiKey123456");
  let cfg = getLlmConfig();
  expect(cfg.configured).toBe(true);
  expect(cfg.provider).toBe("gemini");
  expect(cfg.baseUrl).toContain("generativelanguage.googleapis.com");
  expect(cfg.model).toBe("gemini-2.5-flash");

  setSetting("LLM_API_KEY", "gsk_demoGroqKey123456");
  cfg = getLlmConfig();
  expect(cfg.provider).toBe("groq");
  expect(cfg.baseUrl).toContain("api.groq.com");

  setSetting("LLM_API_KEY", "sk-or-v1-demoOpenRouterKey");
  cfg = getLlmConfig();
  expect(cfg.provider).toBe("openrouter");
  expect(cfg.baseUrl).toContain("openrouter.ai");

  setSetting("LLM_API_KEY", "sk-proj-demoOpenAiKey");
  cfg = getLlmConfig();
  expect(cfg.provider).toBe("openai");
  expect(cfg.model).toBe("gpt-4o-mini");

  setSetting("LLM_PROVIDER", "deepseek");
  setSetting("LLM_API_KEY", "sk-demoDeepSeekKey");
  cfg = getLlmConfig();
  expect(cfg.provider).toBe("deepseek");
  expect(cfg.baseUrl).toBe("https://api.deepseek.com/v1");
  expect(cfg.model).toBe("deepseek-chat");
});

test("Settings API saves integration keys with masking and updates business phone/WhatsApp", async () => {
  const patchBiz = await api("PATCH", "/api/settings/business", {
    phone: "+234 809 000 1111",
    whatsapp: "+234 809 000 2222",
  });
  expect(patchBiz.status).toBe(200);
  expect(patchBiz.data.business.phone).toBe("+234 809 000 1111");
  expect(patchBiz.data.business.whatsapp).toBe("+234 809 000 2222");

  const patchInteg = await api("PATCH", "/api/settings/integrations", {
    LLM_API_KEY: "AIzaSyTestKeySecret9999",
    PUBLIC_BASE_URL: "https://demo.trycloudflare.com/",
    TWILIO_ACCOUNT_SID: "AC1234567890",
    TWILIO_AUTH_TOKEN: "twilio_secret_token_99",
    TWILIO_PHONE_NUMBER: "+14155550100",
  });
  expect(patchInteg.status).toBe(200);
  expect(patchInteg.data.llm.configured).toBe(true);
  expect(patchInteg.data.llm.provider).toBe("gemini");
  expect(patchInteg.data.llm.api_key_hint).toBe("AIza…9999");
  expect(patchInteg.data.public_base_url).toBe("https://demo.trycloudflare.com");
  expect(patchInteg.data.voice.configured).toBe(true);
  expect(patchInteg.data.voice.provider).toBe("twilio");
  expect(patchInteg.data.voice.full_webhook).toBe("https://demo.trycloudflare.com/api/voice/webhook");
});

test("Twilio WhatsApp form-urlencoded webhook responds with TwiML and logs conversation", async () => {
  const form = new URLSearchParams({
    From: "whatsapp:+2348012345678",
    ProfileName: "Chidi Twilio",
    Body: "What time is check-in?",
    MessageSid: "SM_TEST_WA_1",
  });
  const res = await fetchHandler(
    new Request("http://localhost/api/whatsapp/webhook", {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: form.toString(),
    }),
  );
  expect(res.status).toBe(200);
  expect(res.headers.get("content-type")).toContain("text/xml");
  const xml = await res.text();
  expect(xml).toContain("<Response><Message>");
  expect(xml).toContain("2:00 PM");

  // Duplicate MessageSid should be ignored
  const dup = await fetchHandler(
    new Request("http://localhost/api/whatsapp/webhook", {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: form.toString(),
    }),
  );
  const dupXml = await dup.text();
  expect(dupXml).toBe('<?xml version="1.0" encoding="UTF-8"?><Response></Response>');
});

test("Meta WhatsApp webhook enforces HMAC signature when WHATSAPP_APP_SECRET is set and parses interactive replies", async () => {
  setSetting("WHATSAPP_APP_SECRET", "super-secret-meta");
  const payload = JSON.stringify({
    entry: [
      {
        changes: [
          {
            value: {
              contacts: [{ wa_id: "2348009998888", profile: { name: "Meta Button Guest" } }],
              messages: [
                {
                  id: "wamid.interactive.1",
                  from: "2348009998888",
                  type: "interactive",
                  interactive: { button_reply: { id: "btn_checkin", title: "What time is check-in?" } },
                },
              ],
            },
          },
        ],
      },
    ],
  });

  // Missing signature -> 403
  const badRes = await fetchHandler(
    new Request("http://localhost/api/whatsapp/webhook", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: payload,
    }),
  );
  expect(badRes.status).toBe(403);

  // Valid signature -> 200
  const sig = "sha256=" + createHmac("sha256", "super-secret-meta").update(payload, "utf8").digest("hex");
  const okRes = await fetchHandler(
    new Request("http://localhost/api/whatsapp/webhook", {
      method: "POST",
      headers: { "Content-Type": "application/json", "X-Hub-Signature-256": sig },
      body: payload,
    }),
  );
  expect(okRes.status).toBe(200);
  const data = await okRes.json();
  expect(data.received).toBe(1);
});

test("Twilio Voice webhook handles inbound ring, speech turn, and human transfer Dial", async () => {
  setSetting("VOICE_TRANSFER_NUMBER", "+2348031112202");

  // 1. Initial inbound call
  const ring = await fetchHandler(
    new Request("http://localhost/api/voice/webhook", {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({
        CallSid: "CA_TEST_VOICE_1",
        From: "+2348099990000",
        CallStatus: "ringing",
      }).toString(),
    }),
  );
  expect(ring.status).toBe(200);
  const ringXml = await ring.text();
  expect(ringXml).toContain("<Gather");
  expect(ringXml).toContain("Palmcourt Hotel");

  // 2. Caller asks for a human -> transfers via <Dial>
  const handoff = await fetchHandler(
    new Request("http://localhost/api/voice/webhook", {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({
        CallSid: "CA_TEST_VOICE_1",
        From: "+2348099990000",
        SpeechResult: "I want to speak to a human manager please",
      }).toString(),
    }),
  );
  expect(handoff.status).toBe(200);
  const handoffXml = await handoff.text();
  expect(handoffXml).toContain("<Dial>+2348031112202</Dial>");
});

test("Vapi assistant-request returns full tool definitions with server URL", async () => {
  setSetting("PUBLIC_BASE_URL", "https://palmcourt.example.com");
  const res = await api("POST", "/api/voice/webhook", { message: { type: "assistant-request" } }, "");
  expect(res.status).toBe(200);
  expect(res.data.assistant.firstMessage).toContain("Palmcourt");
  expect(res.data.assistant.serverUrl).toBe("https://palmcourt.example.com/api/voice/webhook");
  expect(Array.isArray(res.data.assistant.model.tools)).toBe(true);
  expect(res.data.assistant.model.tools.length).toBe(6);
});
