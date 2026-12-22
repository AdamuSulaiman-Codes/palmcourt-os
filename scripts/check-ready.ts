import { existsSync } from "node:fs";
import { resolve } from "node:path";
import { getBusinessProfile, getLlmConfig, getVoiceConfig, getWhatsappConfig, maskSecret } from "../src/config";
import { testLlmConnection } from "../src/agent/llm";

const ROOT = resolve(import.meta.dir, "..");
const livePing = process.argv.includes("--ping");

console.log("\n=== Palmcourt OS — Live Testing Readiness Check ===\n");

// 1. Frontend build
const distBuilt = existsSync(resolve(ROOT, "dist/index.html")) && existsSync(resolve(ROOT, "dist/assets/client.js"));
console.log(`[${distBuilt ? "OK" : "!!"}] Frontend build (dist/): ${distBuilt ? "built" : "not built — run bun run build"}`);

// 2. Business profile
const biz = getBusinessProfile();
console.log(`[OK] Business: ${biz.name}`);
console.log(`     Phone: ${biz.phone} | WhatsApp: ${biz.whatsapp}`);

// 3. AI API Key
const llm = getLlmConfig();
if (llm.configured) {
  console.log(`[OK] AI API Key: configured (${llm.provider} · ${llm.model} · key ${maskSecret(llm.apiKey)})`);
  if (livePing) {
    process.stdout.write("     Testing live AI completion... ");
    const res = await testLlmConnection();
    if (res.ok) {
      console.log(`PASS (${res.latencyMs}ms, reply: "${res.reply}")`);
    } else {
      console.log(`FAIL (${res.error})`);
    }
  } else {
    console.log("     Tip: run `bun run check -- --ping` to verify the API key live.");
  }
} else {
  console.log("[--] AI API Key: not set (running deterministic concierge; set LLM_API_KEY in .env or Settings)");
}

// 4. WhatsApp Bot
const wa = getWhatsappConfig();
if (wa.configured) {
  console.log(`[OK] WhatsApp Bot: live via ${wa.provider.toUpperCase()}`);
  if (wa.metaConfigured) {
    console.log(`     Meta Phone Number ID: ${wa.phoneNumberId} | Verify Token: ${wa.verifyToken}`);
  }
  if (wa.twilioConfigured) {
    console.log(`     Twilio WhatsApp Number: ${wa.twilioWhatsappNumber}`);
  }
} else {
  console.log("[--] WhatsApp Bot: demo mode (set Meta WHATSAPP_TOKEN + WHATSAPP_PHONE_NUMBER_ID, or Twilio credentials)");
}

// 5. Voice / Phone Agent
const voice = getVoiceConfig();
if (voice.configured) {
  console.log(`[OK] Voice / Phone Agent: live via ${voice.provider.toUpperCase()}`);
  if (voice.twilioPhoneNumber) console.log(`     Twilio Phone Number: ${voice.twilioPhoneNumber}`);
  if (voice.transferNumber) console.log(`     Human Transfer Number: ${voice.transferNumber}`);
} else {
  console.log("[--] Voice / Phone Agent: demo mode (set TWILIO_* phone credentials or VOICE_PROVIDER_API_KEY)");
}

// 6. Webhooks & Tunnel
const baseUrl = voice.publicBaseUrl || `http://localhost:${process.env.PORT || 3000}`;
console.log(`\nWebhook URLs (base: ${baseUrl}):`);
console.log(`  WhatsApp (GET verify + POST Meta/Twilio): ${baseUrl}/api/whatsapp/webhook`);
console.log(`  Voice    (POST Twilio TwiML / Vapi):      ${baseUrl}/api/voice/webhook`);

const hasCloudflared = Boolean(Bun.which("cloudflared"));
const hasNgrok = Boolean(Bun.which("ngrok"));
console.log("\nLocal tunnel tools:");
console.log(`  cloudflared: ${hasCloudflared ? "installed (cloudflared tunnel --url http://localhost:3000)" : "not installed"}`);
console.log(`  ngrok:       ${hasNgrok ? "installed (ngrok http 3000)" : "not installed"}`);
console.log("");
