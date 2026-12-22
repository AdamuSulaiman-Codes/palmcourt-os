import { queryAll, queryOne, run } from "./db";
import { nowIso } from "./util";

export const DEFAULT_BUSINESS = {
  name: "Palmcourt Hotel & Kitchen",
  address: "14 Adeola Odeku Street, Victoria Island, Lagos",
  phone: "+234 803 111 2202",
  whatsapp: "+234 803 111 2200",
  email: "hello@palmcourt.demo",
  currency: "NGN",
  check_in: "14:00",
  check_out: "12:00",
  restaurant_hours: "Breakfast 6:30–11:00, Lunch 12:00–16:00, Dinner 18:30–22:30",
  room_service_until: "22:00",
};

export const SECRET_KEYS = new Set([
  "LLM_API_KEY",
  "OPENAI_API_KEY",
  "DEEPSEEK_API_KEY",
  "GEMINI_API_KEY",
  "GROQ_API_KEY",
  "OPENROUTER_API_KEY",
  "WHATSAPP_TOKEN",
  "WHATSAPP_APP_SECRET",
  "TWILIO_AUTH_TOKEN",
  "VOICE_PROVIDER_API_KEY",
]);

export const EDITABLE_SETTING_KEYS = new Set([
  // Business profile
  "BUSINESS_NAME",
  "BUSINESS_ADDRESS",
  "BUSINESS_PHONE",
  "BUSINESS_WHATSAPP",
  "BUSINESS_EMAIL",
  "BUSINESS_CHECK_IN",
  "BUSINESS_CHECK_OUT",
  "BUSINESS_RESTAURANT_HOURS",
  "BUSINESS_ROOM_SERVICE_UNTIL",
  // Public URL for webhooks
  "PUBLIC_BASE_URL",
  // AI / LLM
  "LLM_PROVIDER",
  "LLM_API_KEY",
  "LLM_BASE_URL",
  "LLM_MODEL",
  // WhatsApp (Meta Cloud API)
  "WHATSAPP_TOKEN",
  "WHATSAPP_PHONE_NUMBER_ID",
  "WHATSAPP_VERIFY_TOKEN",
  "WHATSAPP_APP_SECRET",
  // Twilio (WhatsApp Sandbox & Voice Phone Number)
  "TWILIO_ACCOUNT_SID",
  "TWILIO_AUTH_TOKEN",
  "TWILIO_WHATSAPP_NUMBER",
  "TWILIO_PHONE_NUMBER",
  // Voice (Vapi / Retell / Transfer)
  "VOICE_PROVIDER_API_KEY",
  "VOICE_TRANSFER_NUMBER",
]);

export function getStoredSetting(key: string): string | null {
  try {
    const row = queryOne<{ value: string }>("SELECT value FROM app_settings WHERE key = ?", key);
    if (row && typeof row.value === "string" && row.value.trim().length > 0) {
      return row.value.trim();
    }
  } catch {
    // Table might not be ready in edge cases
  }
  return null;
}

export function getSetting(key: string): string | null {
  const stored = getStoredSetting(key);
  if (stored !== null) return stored;
  const envVal = process.env[key];
  if (typeof envVal === "string" && envVal.trim().length > 0) {
    return envVal.trim();
  }
  return null;
}

export function setSetting(key: string, value: string | null | undefined): void {
  if (value === null || value === undefined || String(value).trim() === "") {
    run("DELETE FROM app_settings WHERE key = ?", key);
    return;
  }
  const clean = String(value).trim();
  run(
    `INSERT INTO app_settings (key, value, updated_at) VALUES (?, ?, ?)
     ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at`,
    key,
    clean,
    nowIso(),
  );
}

export function listStoredSettings(): Record<string, string> {
  const rows = queryAll<{ key: string; value: string }>("SELECT key, value FROM app_settings");
  const out: Record<string, string> = {};
  for (const r of rows) out[r.key] = r.value;
  return out;
}

export function maskSecret(value: string | null): string | null {
  if (!value) return null;
  const s = value.trim();
  if (s.length <= 8) return "••••••••";
  return `${s.slice(0, 4)}…${s.slice(-4)}`;
}

export function getBusinessProfile() {
  return {
    name: getSetting("BUSINESS_NAME") || DEFAULT_BUSINESS.name,
    address: getSetting("BUSINESS_ADDRESS") || DEFAULT_BUSINESS.address,
    phone: getSetting("BUSINESS_PHONE") || getSetting("TWILIO_PHONE_NUMBER") || DEFAULT_BUSINESS.phone,
    whatsapp:
      getSetting("BUSINESS_WHATSAPP") ||
      (getSetting("TWILIO_WHATSAPP_NUMBER") || "").replace(/^whatsapp:/i, "") ||
      DEFAULT_BUSINESS.whatsapp,
    email: getSetting("BUSINESS_EMAIL") || DEFAULT_BUSINESS.email,
    currency: DEFAULT_BUSINESS.currency,
    check_in: getSetting("BUSINESS_CHECK_IN") || DEFAULT_BUSINESS.check_in,
    check_out: getSetting("BUSINESS_CHECK_OUT") || DEFAULT_BUSINESS.check_out,
    restaurant_hours: getSetting("BUSINESS_RESTAURANT_HOURS") || DEFAULT_BUSINESS.restaurant_hours,
    room_service_until: getSetting("BUSINESS_ROOM_SERVICE_UNTIL") || DEFAULT_BUSINESS.room_service_until,
  };
}

export type LlmProvider = "openai" | "deepseek" | "gemini" | "groq" | "openrouter" | "custom";

export interface ResolvedLlmConfig {
  configured: boolean;
  provider: LlmProvider;
  apiKey: string | null;
  baseUrl: string;
  model: string;
}

const PROVIDER_DEFAULTS: Record<Exclude<LlmProvider, "custom">, { baseUrl: string; model: string }> = {
  openai: { baseUrl: "https://api.openai.com/v1", model: "gpt-4o-mini" },
  deepseek: { baseUrl: "https://api.deepseek.com/v1", model: "deepseek-chat" },
  gemini: { baseUrl: "https://generativelanguage.googleapis.com/v1beta/openai", model: "gemini-2.5-flash" },
  groq: { baseUrl: "https://api.groq.com/openai/v1", model: "llama-3.3-70b-versatile" },
  openrouter: { baseUrl: "https://openrouter.ai/api/v1", model: "openai/gpt-4o-mini" },
};

export function getLlmConfig(): ResolvedLlmConfig {
  const explicitProvider = (getSetting("LLM_PROVIDER") || "").toLowerCase() as LlmProvider | "";
  const llmKey = getSetting("LLM_API_KEY");
  const openaiKey = getSetting("OPENAI_API_KEY");
  const deepseekKey = getSetting("DEEPSEEK_API_KEY");
  const geminiKey = getSetting("GEMINI_API_KEY");
  const groqKey = getSetting("GROQ_API_KEY");
  const openrouterKey = getSetting("OPENROUTER_API_KEY");

  const apiKey = llmKey || deepseekKey || openaiKey || geminiKey || groqKey || openrouterKey || null;

  let provider: LlmProvider = "openai";
  if (explicitProvider && ["openai", "deepseek", "gemini", "groq", "openrouter", "custom"].includes(explicitProvider)) {
    provider = explicitProvider as LlmProvider;
  } else if (llmKey) {
    if (llmKey.startsWith("AIza")) provider = "gemini";
    else if (llmKey.startsWith("gsk_")) provider = "groq";
    else if (llmKey.startsWith("sk-or-")) provider = "openrouter";
    else provider = "openai";
  } else if (deepseekKey) {
    provider = "deepseek";
  } else if (openaiKey) {
    provider = "openai";
  } else if (geminiKey) {
    provider = "gemini";
  } else if (groqKey) {
    provider = "groq";
  } else if (openrouterKey) {
    provider = "openrouter";
  }

  const defaults = provider === "custom" ? PROVIDER_DEFAULTS.openai : PROVIDER_DEFAULTS[provider];
  const baseUrl = (getSetting("LLM_BASE_URL") || defaults.baseUrl).replace(/\/+$/, "");
  const model = getSetting("LLM_MODEL") || defaults.model;

  return {
    configured: Boolean(apiKey),
    provider,
    apiKey,
    baseUrl,
    model,
  };
}

export interface ResolvedWhatsappConfig {
  metaConfigured: boolean;
  twilioConfigured: boolean;
  configured: boolean;
  provider: "meta" | "twilio" | "demo";
  token: string | null;
  phoneNumberId: string | null;
  verifyToken: string;
  appSecret: string | null;
  twilioAccountSid: string | null;
  twilioAuthToken: string | null;
  twilioWhatsappNumber: string | null;
}

export function getWhatsappConfig(): ResolvedWhatsappConfig {
  const token = getSetting("WHATSAPP_TOKEN");
  const phoneNumberId = getSetting("WHATSAPP_PHONE_NUMBER_ID");
  const verifyToken = getSetting("WHATSAPP_VERIFY_TOKEN") || "palmcourt-demo";
  const appSecret = getSetting("WHATSAPP_APP_SECRET");
  const twilioAccountSid = getSetting("TWILIO_ACCOUNT_SID");
  const twilioAuthToken = getSetting("TWILIO_AUTH_TOKEN");
  const twilioWhatsappNumber = getSetting("TWILIO_WHATSAPP_NUMBER");

  const metaConfigured = Boolean(token && phoneNumberId);
  const twilioConfigured = Boolean(twilioAccountSid && twilioAuthToken && twilioWhatsappNumber);
  const configured = metaConfigured || twilioConfigured;
  const provider = metaConfigured ? "meta" : twilioConfigured ? "twilio" : "demo";

  return {
    metaConfigured,
    twilioConfigured,
    configured,
    provider,
    token,
    phoneNumberId,
    verifyToken,
    appSecret,
    twilioAccountSid,
    twilioAuthToken,
    twilioWhatsappNumber,
  };
}

export interface ResolvedVoiceConfig {
  configured: boolean;
  provider: "twilio" | "vapi" | "demo";
  voiceApiKey: string | null;
  twilioAccountSid: string | null;
  twilioAuthToken: string | null;
  twilioPhoneNumber: string | null;
  transferNumber: string | null;
  publicBaseUrl: string | null;
}

export function getVoiceConfig(): ResolvedVoiceConfig {
  const voiceApiKey = getSetting("VOICE_PROVIDER_API_KEY");
  const twilioAccountSid = getSetting("TWILIO_ACCOUNT_SID");
  const twilioAuthToken = getSetting("TWILIO_AUTH_TOKEN");
  const twilioPhoneNumber = getSetting("TWILIO_PHONE_NUMBER");
  const transferNumber = getSetting("VOICE_TRANSFER_NUMBER");
  const publicBaseUrl = getSetting("PUBLIC_BASE_URL")?.replace(/\/+$/, "") || null;

  const twilioConfigured = Boolean(twilioAccountSid && twilioAuthToken && twilioPhoneNumber);
  const vapiConfigured = Boolean(voiceApiKey);
  const configured = twilioConfigured || vapiConfigured;
  const provider = twilioConfigured ? "twilio" : vapiConfigured ? "vapi" : "demo";

  return {
    configured,
    provider,
    voiceApiKey,
    twilioAccountSid,
    twilioAuthToken,
    twilioPhoneNumber,
    transferNumber,
    publicBaseUrl,
  };
}
