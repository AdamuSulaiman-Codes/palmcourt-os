import { MsEdgeTTS, OUTPUT_FORMAT } from "msedge-tts";
import type { Router } from "../http";
import { bad } from "../http";
import { actorName } from "../auth";
import { queryAll, queryOne } from "../db";
import { endVoiceCall, handleTwilioVoiceWebhook, handleVoiceTurn, handleVoiceWebhook, parseCallRow } from "../agent/voice";

const ALLOWED_VOICES: Record<string, string> = {
  ava: "en-US-AvaMultilingualNeural",
  ezinne: "en-NG-EzinneNeural",
  andrew: "en-US-AndrewMultilingualNeural",
  sonia: "en-GB-SoniaNeural",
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
    const body = await ctx.body<{ call_id?: number | null; caller?: string | null; utterance?: string | null }>();
    const result = await handleVoiceTurn({
      call_id: body?.call_id != null ? Number(body.call_id) : null,
      caller: body?.caller ?? null,
      utterance: body?.utterance ?? "",
    });
    return result;
  });

  router.post("/api/calls/:id/end", (ctx) => {
    const id = parseId(ctx.params.id);
    const call = endVoiceCall(id, actorName(ctx.user));
    return { call };
  });

  router.post("/api/voice/webhook", async (ctx) => {
    const contentType = (ctx.req.headers.get("content-type") || "").toLowerCase();
    if (contentType.includes("application/x-www-form-urlencoded")) {
      const raw = await ctx.req.text();
      return handleTwilioVoiceWebhook(new URLSearchParams(raw));
    }
    const body = await ctx.body();
    return handleVoiceWebhook(body);
  }, { public: true });

  router.post("/api/voice/start", async (ctx) => {
    const body = await ctx.body<{ caller?: string | null }>();
    const result = await handleVoiceTurn({ caller: body?.caller ?? null, utterance: "" });
    return result;
  });

  router.post("/api/voice/tts", async (ctx) => {
    const body = await ctx.body<{ text?: string; voice?: string }>();
    const text = cleanForSpeech(body?.text || "");
    if (!text) bad("Text is required", 400);
    const voiceKey = String(body?.voice || "ava").toLowerCase();
    const voiceName = ALLOWED_VOICES[voiceKey] || ALLOWED_VOICES.ava;

    const tts = new MsEdgeTTS();
    try {
      await tts.setMetadata(voiceName, OUTPUT_FORMAT.AUDIO_24KHZ_48KBITRATE_MONO_MP3);
      const { audioStream } = tts.toStream(text);
      const chunks: Buffer[] = [];
      await Promise.race([
        (async () => {
          for await (const chunk of audioStream) {
            chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk));
          }
        })(),
        new Promise((_, reject) => setTimeout(() => reject(new Error("TTS timeout")), 10000)),
      ]);
      const mp3 = Buffer.concat(chunks);
      if (!mp3.length) return new Response("Empty audio", { status: 503 });
      return new Response(mp3, {
        status: 200,
        headers: {
          "Content-Type": "audio/mpeg",
          "Cache-Control": "no-store",
        },
      });
    } catch (err) {
      console.error("[voice:tts] failed:", err instanceof Error ? err.message : String(err));
      return new Response("TTS unavailable", { status: 503 });
    } finally {
      try {
        tts.close();
      } catch {
        // ignore close error
      }
    }
  });
}
