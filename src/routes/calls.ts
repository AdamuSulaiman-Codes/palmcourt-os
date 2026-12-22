import type { Router } from "../http";
import { bad } from "../http";
import { actorName } from "../auth";
import { queryAll, queryOne } from "../db";
import { endVoiceCall, handleTwilioVoiceWebhook, handleVoiceTurn, handleVoiceWebhook, parseCallRow } from "../agent/voice";

const VOICE_LOCALES: Record<string, string> = {
  ng: "en-NG",
  us: "en-US",
  gb: "en-GB",
  au: "en-AU",
};

function cleanForSpeech(raw: string): string {
  return String(raw || "")
    .replace(/₦\s*([\d,]+)/g, "$1 naira")
    .replace(/(\d+)\s*×\s*/g, "$1 ")
    .replace(/[—–]/g, ", ")
    .replace(/\n+/g, ". ")
    .replace(/\s{2,}/g, " ")
    .trim()
    .slice(0, 1200);
}

function splitSpeechChunks(text: string, maxLen = 180): string[] {
  const chunks: string[] = [];
  let remaining = text.trim();
  while (remaining.length > maxLen) {
    let cut = remaining.lastIndexOf(". ", maxLen);
    if (cut < 40) cut = remaining.lastIndexOf(", ", maxLen);
    if (cut < 40) cut = remaining.lastIndexOf(" ", maxLen);
    if (cut < 1) cut = maxLen;
    else cut += 1;
    chunks.push(remaining.slice(0, cut).trim());
    remaining = remaining.slice(cut).trim();
  }
  if (remaining) chunks.push(remaining);
  return chunks;
}

async function fetchGoogleTtsMp3(text: string, tl: string): Promise<Buffer> {
  const chunks = splitSpeechChunks(text, 180);
  const buffers: Buffer[] = [];
  for (const chunk of chunks) {
    const url = `https://translate.google.com/translate_tts?ie=UTF-8&client=tw-ob&tl=${encodeURIComponent(tl)}&q=${encodeURIComponent(chunk)}`;
    const res = await fetch(url, {
      headers: {
        "User-Agent": "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36",
        Referer: "https://translate.google.com/",
      },
      signal: AbortSignal.timeout(8000),
    });
    if (!res.ok) throw new Error(`TTS upstream HTTP ${res.status}`);
    const arr = await res.arrayBuffer();
    buffers.push(Buffer.from(arr));
  }
  return Buffer.concat(buffers);
}

function parseId(raw: string | undefined): number {
  const id = Number(raw);
  if (!Number.isFinite(id) || id <= 0) bad("Call not found", 404);
  return id;
}

export function registerCalls(router: Router) {
  router.get("/api/calls", () => {
    const rows = queryAll<any>("SELECT * FROM calls ORDER BY started_at DESC, id DESC LIMIT 100");
    return { calls: rows.map(parseCallRow) };
  });

  router.get("/api/calls/:id", (ctx) => {
    const id = parseId(ctx.params.id);
    const row = queryOne<any>("SELECT * FROM calls WHERE id = ?", id);
    if (!row) bad("Call not found", 404);
    return { call: parseCallRow(row) };
  });

  router.post("/api/voice/simulate", async (ctx) => {
    const body = await ctx.body<{
      call_id?: number | null;
      caller?: string | null;
      utterance?: string | null;
      fallback_state?: Record<string, any> | null;
      fallback_transcript?: { role: string; text: string }[] | null;
    }>();
    const result = await handleVoiceTurn({
      call_id: body?.call_id != null ? Number(body.call_id) : null,
      caller: body?.caller ?? null,
      utterance: body?.utterance ?? "",
      fallback_state: body?.fallback_state ?? null,
      fallback_transcript: body?.fallback_transcript ?? null,
    });
    return result;
  });

  router.post("/api/calls/:id/end", (ctx) => {
    const id = parseId(ctx.params.id);
    const call = endVoiceCall(id, actorName(ctx.user));
    return { call };
  });

  router.post(
    "/api/voice/webhook",
    async (ctx) => {
      const contentType = (ctx.req.headers.get("content-type") || "").toLowerCase();
      if (contentType.includes("application/x-www-form-urlencoded")) {
        const raw = await ctx.req.text();
        return handleTwilioVoiceWebhook(new URLSearchParams(raw));
      }
      const body = await ctx.body();
      return handleVoiceWebhook(body);
    },
    { public: true },
  );

  router.post("/api/voice/start", async (ctx) => {
    const body = await ctx.body<{ caller?: string | null }>();
    const result = await handleVoiceTurn({ caller: body?.caller ?? null, utterance: "" });
    return result;
  });

  router.post("/api/voice/tts", async (ctx) => {
    const body = await ctx.body<{ text?: string; voice?: string }>();
    const text = cleanForSpeech(body?.text || "");
    if (!text) bad("Text is required", 400);
    const voiceKey = String(body?.voice || "ng").toLowerCase();
    const tl = VOICE_LOCALES[voiceKey] || VOICE_LOCALES.ng;

    try {
      const mp3 = await fetchGoogleTtsMp3(text, tl);
      if (!mp3.length) return new Response("Empty audio", { status: 503 });
      return new Response(new Uint8Array(mp3), {
        status: 200,
        headers: {
          "Content-Type": "audio/mpeg",
          "Cache-Control": "no-store",
        },
      });
    } catch (err) {
      console.error("[voice:tts] failed:", err instanceof Error ? err.message : String(err));
      return new Response("TTS unavailable", { status: 503 });
    }
  });
}
