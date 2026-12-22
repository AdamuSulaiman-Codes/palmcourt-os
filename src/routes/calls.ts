import type { Router } from "../http";
import { bad } from "../http";
import { actorName } from "../auth";
import { queryAll, queryOne } from "../db";
import { endVoiceCall, handleTwilioVoiceWebhook, handleVoiceTurn, handleVoiceWebhook, parseCallRow } from "../agent/voice";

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
}
